package site.cloudguard.cloudguard_mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.media.MediaMetadataRetriever
import android.media.MediaScannerConnection
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.PowerManager
import android.provider.MediaStore
import android.util.Base64
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class CloudGuardTransferService : Service() {

    companion object {
        private const val API_BASE_URL = "https://api.cloudguard.site/api"
        private const val WEB_ORIGIN = "https://cloudguard.site"
        private const val NOTIF_CHANNEL_ID = "cg_background_transfers"
        private const val NOTIF_ID = 7401
        private const val MULTIPART_THRESHOLD_BYTES = 50L * 1024L * 1024L
        private const val STREAM_BUFFER_SIZE = 64 * 1024
        private const val PART_CONCURRENCY = 3
        private const val MAX_PART_RETRIES = 6
        private const val MAX_DOWNLOAD_RETRIES = 8
        private const val CHECKPOINT_PREFS = "cg_transfer_checkpoints"
        private const val CHECKPOINT_KEY = "jobs_json"

        const val ACTION_PROCESS_QUEUE = "site.cloudguard.action.PROCESS_QUEUE"
        const val ACTION_CANCEL_ALL = "site.cloudguard.action.CANCEL_ALL"
        const val ACTION_CANCEL_JOB = "site.cloudguard.action.CANCEL_JOB"
        const val EXTRA_JOB_ID = "job_id"

        private val queueLock = Any()
        private val jobQueue = ConcurrentLinkedQueue<TransferJob>()
        private val allJobs = ConcurrentHashMap<String, TransferJob>()
        private val cancelledIds = ConcurrentHashMap.newKeySet<String>()
        private val isRunningFlag = AtomicBoolean(false)

        @Volatile
        private var activeListener: ((Map<String, Any?>) -> Unit)? = null

        @Volatile
        private var currentContext: Context? = null

        fun setProgressListener(listener: ((Map<String, Any?>) -> Unit)?) {
            activeListener = listener
        }

        fun getActiveSnapshot(): List<Map<String, Any?>> {
            return allJobs.values
                .sortedBy { it.createdAtMs }
                .map { it.toEventMap() }
        }

        fun enqueueUploads(
            context: Context,
            jobs: List<Map<String, Any?>>,
            folderId: String?,
            authCookie: String,
            authToken: String
        ): List<String> {
            val appCtx = context.applicationContext
            currentContext = appCtx
            val enqueuedIds = mutableListOf<String>()
            for (raw in jobs) {
                val id = (raw["id"]?.toString()?.trim()).takeUnless { it.isNullOrEmpty() }
                    ?: "up_${System.currentTimeMillis()}_${enqueuedIds.size}"
                val uriOrPath = raw["uriOrPath"]?.toString()?.trim().orEmpty()
                val name = raw["name"]?.toString()?.trim().orEmpty().ifEmpty { "file" }
                val mimeType = raw["mimeType"]?.toString()?.trim().orEmpty()
                    .ifEmpty { "application/octet-stream" }
                val size = (raw["size"] as? Number)?.toLong() ?: 0L
                val jobFolder = raw["folderId"]?.toString()?.trim()?.takeIf { it.isNotEmpty() } ?: folderId
                if (uriOrPath.isEmpty()) continue

                val job = TransferJob(
                    id = id,
                    kind = "upload",
                    name = name,
                    mimeType = mimeType,
                    totalBytes = max(0L, size),
                    uriOrPath = uriOrPath,
                    folderId = jobFolder,
                    authCookie = authCookie,
                    authToken = authToken
                )
                cancelledIds.remove(id)
                allJobs[id] = job
                jobQueue.add(job)
                enqueuedIds.add(id)
                emitJobEvent(job)
            }
            if (enqueuedIds.isNotEmpty()) {
                persistCheckpoints(appCtx)
                startServiceQueue(appCtx)
            }
            return enqueuedIds
        }

        fun enqueueDownload(
            context: Context,
            id: String?,
            url: String,
            fileId: String?,
            isShared: Boolean,
            name: String,
            mimeType: String?,
            totalSizeHint: Long,
            authCookie: String,
            authToken: String
        ): String {
            val appCtx = context.applicationContext
            currentContext = appCtx
            val jobId = id?.trim()?.takeIf { it.isNotEmpty() }
                ?: "dl_${System.currentTimeMillis()}"
            val job = TransferJob(
                id = jobId,
                kind = "download",
                name = name.ifBlank { "download" },
                mimeType = mimeType?.trim()?.takeIf { it.isNotEmpty() } ?: "application/octet-stream",
                totalBytes = max(0L, totalSizeHint),
                downloadUrl = url,
                fileId = fileId?.trim()?.takeIf { it.isNotEmpty() },
                isShared = isShared,
                authCookie = authCookie,
                authToken = authToken
            )
            cancelledIds.remove(jobId)
            allJobs[jobId] = job
            jobQueue.add(job)
            emitJobEvent(job)
            persistCheckpoints(appCtx)
            startServiceQueue(appCtx)
            return jobId
        }

        fun hasActiveTransfers(): Boolean {
            return allJobs.values.any { job ->
                job.status == "queued" || job.status == "active" || job.status == "paused"
            }
        }

        fun cancelJob(context: Context, jobId: String) {
            val appCtx = context.applicationContext
            cancelledIds.add(jobId)
            allJobs[jobId]?.let { job ->
                job.status = "cancelled"
                emitJobEvent(job)
            }
            persistCheckpoints(appCtx)
            val intent = Intent(appCtx, CloudGuardTransferService::class.java).apply {
                action = ACTION_CANCEL_JOB
                putExtra(EXTRA_JOB_ID, jobId)
            }
            try {
                appCtx.startService(intent)
            } catch (_: Throwable) {
            }
        }

        private fun startServiceQueue(context: Context) {
            val intent = Intent(context, CloudGuardTransferService::class.java).apply {
                action = ACTION_PROCESS_QUEUE
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Throwable) {
            }
        }

        private fun emitJobEvent(job: TransferJob) {
            val map = job.toEventMap()
            Handler(Looper.getMainLooper()).post {
                try {
                    activeListener?.invoke(map)
                } catch (_: Throwable) {
                }
            }
        }

        private fun persistCheckpoints(context: Context) {
            try {
                val arr = JSONArray()
                for (job in allJobs.values) {
                    if (job.status == "queued" || job.status == "active" || job.status == "paused") {
                        arr.put(job.toCheckpointJson())
                    }
                }
                context.getSharedPreferences(CHECKPOINT_PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putString(CHECKPOINT_KEY, arr.toString())
                    .apply()
            } catch (_: Throwable) {
            }
        }
    }

    private data class TransferJob(
        val id: String,
        val kind: String,
        var name: String,
        var mimeType: String,
        var totalBytes: Long,
        val uriOrPath: String = "",
        val folderId: String? = null,
        var downloadUrl: String = "",
        var fileId: String? = null,
        val isShared: Boolean = false,
        val authCookie: String = "",
        val authToken: String = "",
        val createdAtMs: Long = System.currentTimeMillis(),
        @Volatile var status: String = "queued",
        @Volatile var stage: String = "preparing",
        @Volatile var bytesTransferred: Long = 0L,
        @Volatile var progress: Double = 0.0,
        @Volatile var speedBps: Double = 0.0,
        @Volatile var errorMessage: String? = null,
        @Volatile var isMalicious: Boolean = false,
        @Volatile var savedUri: String? = null,
        @Volatile var displayPath: String? = null,
        @Volatile var s3Key: String? = null,
        @Volatile var uploadId: String? = null,
        @Volatile var sha256Hex: String? = null,
        @Volatile var partSize: Long = 0L,
        @Volatile var totalParts: Int = 0,
        @Volatile var pendingDownloadUri: String? = null,
        @Volatile var tempStagingPath: String? = null,
        val completedParts: ConcurrentHashMap<Int, String> = ConcurrentHashMap()
    ) {
        fun toEventMap(): Map<String, Any?> = mapOf(
            "jobId" to id,
            "kind" to kind,
            "name" to name,
            "mimeType" to mimeType,
            "fileId" to fileId,
            "folderId" to folderId,
            "status" to status,
            "stage" to stage,
            "bytesTransferred" to bytesTransferred,
            "totalBytes" to totalBytes,
            "progress" to progress,
            "speedBps" to speedBps,
            "error" to errorMessage,
            "isMalicious" to isMalicious,
            "savedUri" to savedUri,
            "displayPath" to displayPath
        )

        fun toCheckpointJson(): JSONObject = JSONObject().apply {
            put("id", id)
            put("kind", kind)
            put("name", name)
            put("mimeType", mimeType)
            put("totalBytes", totalBytes)
            put("uriOrPath", uriOrPath)
            put("folderId", folderId ?: JSONObject.NULL)
            put("fileId", fileId ?: JSONObject.NULL)
            put("s3Key", s3Key ?: JSONObject.NULL)
            put("uploadId", uploadId ?: JSONObject.NULL)
            put("sha256Hex", sha256Hex ?: JSONObject.NULL)
            put("bytesTransferred", bytesTransferred)
            put("pendingDownloadUri", pendingDownloadUri ?: JSONObject.NULL)
            val partsObj = JSONObject()
            for ((partNo, etag) in completedParts) {
                partsObj.put(partNo.toString(), etag)
            }
            put("completedParts", partsObj)
        }
    }

    private val queueExecutor = Executors.newSingleThreadExecutor()
    private val partPool = Executors.newFixedThreadPool(PART_CONCURRENCY)
    private val notifHandler = Handler(Looper.getMainLooper())
    private val lockGuard = Any()
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    @Volatile
    private var lastNotifUpdateMs: Long = 0L
    @Volatile
    private var activeJobForNotif: TransferJob? = null
    @Volatile
    private var serviceDestroyed = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        currentContext = applicationContext
        ensureNotificationChannel()
        startForegroundCompat(buildNotification(activeJobForNotif ?: jobQueue.peek()))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureNotificationChannel()
        when (intent?.action) {
            ACTION_CANCEL_ALL -> {
                for (id in allJobs.keys) {
                    val job = allJobs[id]
                    if (job != null && (job.status == "queued" || job.status == "active")) {
                        cancelledIds.add(id)
                        job.status = "cancelled"
                        emitJobEvent(job)
                    }
                }
                jobQueue.clear()
                releaseLocks()
                stopSelfSafe()
                return START_NOT_STICKY
            }

            ACTION_CANCEL_JOB -> {
                val targetId = intent.getStringExtra(EXTRA_JOB_ID).orEmpty()
                if (targetId.isNotEmpty()) {
                    cancelledIds.add(targetId)
                    allJobs[targetId]?.let { job ->
                        if (job.status == "queued" || job.status == "active") {
                            job.status = "cancelled"
                            emitJobEvent(job)
                        }
                    }
                }
                if (jobQueue.isEmpty() && !isRunningFlag.get()) {
                    releaseLocks()
                    stopSelfSafe()
                }
                return START_NOT_STICKY
            }

            else -> {
                startForegroundCompat(buildNotification(activeJobForNotif ?: jobQueue.peek()))
                drainQueueAsync()
                return START_NOT_STICKY
            }
        }
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // Android 15+ dataSync FGS timeout safeguard: save checkpoints and stop cleanly
        for (job in allJobs.values) {
            if (job.status == "active" || job.status == "queued") {
                cancelledIds.add(job.id)
                job.status = "paused"
                job.errorMessage = "Paused by system background limit; checkpoint saved."
                emitJobEvent(job)
            }
        }
        persistCheckpoints(applicationContext)
        releaseLocks()
        stopSelfSafe()
    }

    override fun onDestroy() {
        serviceDestroyed = true
        releaseLocks()
        try {
            queueExecutor.shutdownNow()
        } catch (_: Throwable) {
        }
        try {
            partPool.shutdownNow()
        } catch (_: Throwable) {
        }
        super.onDestroy()
    }

    private fun startForegroundCompat(notification: Notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(NOTIF_ID, notification)
            }
        } catch (_: Throwable) {
        }
    }

    private fun stopSelfSafe() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Throwable) {
        }
        stopSelf()
    }

    private fun ensureLocksHeld() {
        synchronized(lockGuard) {
            try {
                if (wakeLock == null) {
                    val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
                    wakeLock = pm?.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "CloudGuard:TransferWakeLock"
                    )?.apply {
                        setReferenceCounted(false)
                    }
                }
                if (wakeLock?.isHeld == false) {
                    wakeLock?.acquire(6L * 60L * 60L * 1000L)
                }
            } catch (_: Throwable) {
            }

            try {
                if (wifiLock == null) {
                    val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    } else {
                        @Suppress("DEPRECATION")
                        WifiManager.WIFI_MODE_FULL_HIGH_PERF
                    }
                    wifiLock = wm?.createWifiLock(mode, "CloudGuard:TransferWifiLock")?.apply {
                        setReferenceCounted(false)
                    }
                }
                if (wifiLock?.isHeld == false) {
                    wifiLock?.acquire()
                }
            } catch (_: Throwable) {
            }
        }
    }

    private fun releaseLocks() {
        synchronized(lockGuard) {
            try {
                if (wakeLock?.isHeld == true) {
                    wakeLock?.release()
                }
            } catch (_: Throwable) {
            }
            try {
                if (wifiLock?.isHeld == true) {
                    wifiLock?.release()
                }
            } catch (_: Throwable) {
            }
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            if (nm.getNotificationChannel(NOTIF_CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    NOTIF_CHANNEL_ID,
                    "CloudGuard Background Transfers",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Shows progress for background vault uploads and downloads"
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun updateNotification(job: TransferJob?, force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastNotifUpdateMs < 400L) return
        lastNotifUpdateMs = now
        notifHandler.post {
            if (serviceDestroyed) return@post
            try {
                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                    ?: return@post
                nm.notify(NOTIF_ID, buildNotification(job))
            } catch (_: Throwable) {
            }
        }
    }

    private fun buildNotification(job: TransferJob?): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val cancelIntent = Intent(this, CloudGuardTransferService::class.java).apply {
            action = ACTION_CANCEL_ALL
        }
        val cancelPending = PendingIntent.getService(
            this,
            1,
            cancelIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val queuedRemaining = jobQueue.size
        val title: String
        val body: String
        val pct: Int
        val indeterminate: Boolean

        if (job == null) {
            title = "CloudGuard Vault"
            body = "Preparing background transfer..."
            pct = 0
            indeterminate = true
        } else {
            val verb = if (job.kind == "upload") "Uploading" else "Downloading"
            title = if (queuedRemaining > 0) {
                "$verb ${job.name} (+$queuedRemaining queued)"
            } else {
                "$verb ${job.name}"
            }
            pct = job.progress.roundToInt().coerceIn(0, 100)
            indeterminate = job.totalBytes <= 0L && job.progress <= 0.0
            val bytesText = if (job.totalBytes > 0L) {
                "${formatBytes(job.bytesTransferred)} / ${formatBytes(job.totalBytes)}"
            } else {
                formatBytes(job.bytesTransferred)
            }
            val speedText = if (job.speedBps > 1024.0) " • ${formatBytes(job.speedBps.toLong())}/s" else ""
            body = "$bytesText ($pct%)$speedText"
        }

        return NotificationCompat.Builder(this, NOTIF_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setProgress(100, pct, indeterminate)
            .setContentIntent(contentPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Cancel", cancelPending)
            .build()
    }

    private fun drainQueueAsync() {
        if (!isRunningFlag.compareAndSet(false, true)) return
        queueExecutor.execute {
            ensureLocksHeld()
            try {
                while (!serviceDestroyed) {
                    val job = jobQueue.poll() ?: break
                    if (cancelledIds.contains(job.id)) {
                        job.status = "cancelled"
                        emitJobEvent(job)
                        continue
                    }
                    activeJobForNotif = job
                    job.status = "active"
                    job.stage = if (job.kind == "upload") "uploading" else "downloading"
                    emitJobEvent(job)
                    updateNotification(job, force = true)
                    try {
                        if (job.kind == "upload") {
                            executeStreamingUpload(job)
                        } else {
                            executeStreamingDownload(job)
                        }
                    } catch (err: Throwable) {
                        if (cancelledIds.contains(job.id)) {
                            job.status = "cancelled"
                            cleanupCancelledUploadServerSide(job)
                        } else {
                            job.status = "error"
                            job.errorMessage = err.message ?: "Transfer failed"
                        }
                        emitJobEvent(job)
                    } finally {
                        cleanupTempStagingFile(job)
                        persistCheckpoints(applicationContext)
                    }
                }
            } finally {
                activeJobForNotif = null
                isRunningFlag.set(false)
                if (jobQueue.isNotEmpty() && !serviceDestroyed) {
                    drainQueueAsync()
                } else {
                    releaseLocks()
                    stopSelfSafe()
                }
            }
        }
    }

    // =========================================================================
    // STREAMING 5+ GB UPLOAD ENGINE (SINGLE-PUT < 50MB / MULTIPART >= 50MB)
    // =========================================================================

    private fun executeStreamingUpload(job: TransferJob) {
        job.stage = "uploading"
        job.progress = if (job.progress <= 0.0) 1.0 else job.progress
        emitJobEvent(job)
        updateNotification(job, force = true)

        val seekableSource = prepareSeekableSource(job)
        val totalSize = seekableSource.length
        if (totalSize <= 0L) {
            throw IOException("Source file is empty (0 bytes) or unreadable")
        }
        job.totalBytes = totalSize

        // Compute SHA-256 fast fingerprint (full <= 50 MB, 10 MB slice > 50 MB matching cryptoHelper.js)
        // in parallel with lightweight thumbnail without blocking upload start on multi-GB files
        val shaHex = job.sha256Hex ?: computeStreamingSha256(seekableSource, job).also {
            job.sha256Hex = it
            persistCheckpoints(applicationContext)
        }
        checkNotCancelled(job)

        val thumbnailDataUrl = generateMediaThumbnailLightweight(seekableSource, job)
        checkNotCancelled(job)

        if (totalSize >= MULTIPART_THRESHOLD_BYTES) {
            executeMultipartUpload(job, seekableSource, shaHex, thumbnailDataUrl)
        } else {
            executeSinglePutUpload(job, seekableSource, shaHex, thumbnailDataUrl)
        }

        if (job.status != "error" && job.status != "cancelled") {
            job.status = "completed"
            job.stage = "completed"
            job.progress = 100.0
            job.bytesTransferred = totalSize
            job.speedBps = 0.0
            emitJobEvent(job)
        }
    }

    private fun executeSinglePutUpload(
        job: TransferJob,
        source: SeekableSource,
        shaHex: String,
        thumbnailDataUrl: String?
    ) {
        val reqBody = JSONObject().apply {
            put("fileName", job.name)
            put("fileSize", source.length)
            put("mimeType", job.mimeType)
            if (!job.folderId.isNullOrBlank()) put("folderId", job.folderId)
        }
        val ticket = apiPostJson("/files/presigned-url", reqBody, job)
        val presignedUrl = ticket.optString("presignedUrl")
            .ifBlank { ticket.optString("signedUrl") }
        val fileId = ticket.optString("fileId")
        val s3Key = ticket.optString("s3Key").ifBlank { ticket.optString("fileKey") }
        if (presignedUrl.isBlank() || fileId.isBlank() || s3Key.isBlank()) {
            throw IOException("Invalid upload ticket from server")
        }
        job.fileId = fileId
        job.s3Key = s3Key
        persistCheckpoints(applicationContext)

        var putUrl = presignedUrl
        var attempt = 0
        var lastSpeedAt = System.currentTimeMillis()
        var lastSpeedBytes = 0L
        while (true) {
            checkNotCancelled(job)
            try {
                streamSlicePut(
                    targetUrl = putUrl,
                    contentType = job.mimeType,
                    source = source,
                    offset = 0L,
                    length = source.length,
                    requireETag = false
                ) { sentNow ->
                    val now = System.currentTimeMillis()
                    val dt = now - lastSpeedAt
                    if (dt >= 300L) {
                        val delta = sentNow - lastSpeedBytes
                        if (delta >= 0L) {
                            val inst = (delta * 1000.0) / dt
                            job.speedBps = if (job.speedBps > 0) (0.6 * job.speedBps + 0.4 * inst) else inst
                        }
                        lastSpeedAt = now
                        lastSpeedBytes = sentNow
                    }
                    job.bytesTransferred = sentNow
                    job.progress = ((sentNow.toDouble() / source.length) * 94.0).coerceIn(1.0, 94.0)
                    emitJobEvent(job)
                    updateNotification(job)
                    now
                }
                break
            } catch (e: HttpStatusException) {
                attempt++
                if (attempt >= MAX_PART_RETRIES || e.code in 400..499 && e.code != 403 && e.code != 429) {
                    throw e
                }
                waitForNetworkIfOffline(job)
                if (e.code == 403) {
                    val refreshed = apiPostJson(
                        "/files/refresh-presigned-url",
                        JSONObject().put("fileId", fileId),
                        job
                    )
                    putUrl = refreshed.optString("presignedUrl").ifBlank { putUrl }
                } else {
                    sleepBackoff(attempt)
                }
            } catch (e: IOException) {
                attempt++
                if (attempt >= MAX_PART_RETRIES) throw e
                waitForNetworkIfOffline(job)
                sleepBackoff(attempt)
            }
        }

        finalizeUploadedFile(job, fileId, s3Key, shaHex, thumbnailDataUrl)
    }

    private fun executeMultipartUpload(
        job: TransferJob,
        source: SeekableSource,
        shaHex: String,
        thumbnailDataUrl: String?
    ) {
        val partUrls = mutableMapOf<Int, String>()
        if (job.fileId.isNullOrBlank() || job.uploadId.isNullOrBlank() || job.s3Key.isNullOrBlank()) {
            val initBody = JSONObject().apply {
                put("fileName", job.name)
                put("fileSize", source.length)
                put("mimeType", job.mimeType)
                if (!job.folderId.isNullOrBlank()) put("folderId", job.folderId)
            }
            val initJson = apiPostJson("/files/multipart/init", initBody, job)
            job.fileId = initJson.optString("fileId")
            job.s3Key = initJson.optString("s3Key")
            job.uploadId = initJson.optString("uploadId")
            job.partSize = initJson.optLong("partSize", initJson.optLong("chunkSize", 16L * 1024L * 1024L))
            job.totalParts = initJson.optInt("totalParts", 1)
            val urlsArr = initJson.optJSONArray("partUrls") ?: JSONArray()
            for (i in 0 until urlsArr.length()) {
                val p = urlsArr.optJSONObject(i) ?: continue
                val pNum = p.optInt("partNumber", i + 1)
                val u = p.optString("signedUrl").ifBlank { p.optString("uploadUrl") }
                if (u.isNotEmpty()) partUrls[pNum] = u
            }
            persistCheckpoints(applicationContext)
        }

        val fileId = job.fileId ?: throw IOException("Missing fileId for multipart upload")
        val s3Key = job.s3Key ?: throw IOException("Missing s3Key for multipart upload")
        val uploadId = job.uploadId ?: throw IOException("Missing uploadId for multipart upload")
        val partSize = max(5L * 1024L * 1024L, job.partSize)
        val totalParts = max(1, job.totalParts)

        val totalSentAtomic = AtomicLong(
            job.completedParts.keys.sumOf { partNo ->
                val start = (partNo - 1).toLong() * partSize
                min(partSize, max(0L, source.length - start))
            }
        )
        val lastSpeedAt = AtomicLong(System.currentTimeMillis())
        val lastSpeedBytes = AtomicLong(totalSentAtomic.get())
        val inFlightPartBytes = ConcurrentHashMap<Int, Long>()

        fun emitMultipartProgress() {
            val inFlightSum = inFlightPartBytes.values.sum()
            val committed = min(source.length, totalSentAtomic.get() + inFlightSum)
            val now = System.currentTimeMillis()
            val elapsed = now - lastSpeedAt.get()
            if (elapsed >= 350L) {
                val delta = committed - lastSpeedBytes.get()
                if (delta >= 0L) {
                    val inst = (delta * 1000.0) / elapsed
                    job.speedBps = if (job.speedBps > 0) (0.6 * job.speedBps + 0.4 * inst) else inst
                }
                lastSpeedAt.set(now)
                lastSpeedBytes.set(committed)
            }
            job.bytesTransferred = committed
            job.progress = ((committed.toDouble() / source.length) * 94.0).coerceIn(1.0, 94.0)
            emitJobEvent(job)
            updateNotification(job)
        }

        val nextPartCounter = AtomicLong(1L)
        val workerError = ConcurrentHashMap<String, Throwable>()
        val futures = (0 until PART_CONCURRENCY).map {
            partPool.submit {
                while (workerError.isEmpty() && !serviceDestroyed && !cancelledIds.contains(job.id)) {
                    val partNo = nextPartCounter.getAndIncrement().toInt()
                    if (partNo > totalParts) break
                    if (job.completedParts.containsKey(partNo)) continue

                    val offset = (partNo - 1).toLong() * partSize
                    val length = min(partSize, source.length - offset)
                    if (length <= 0L) break

                    try {
                        var partUrl = partUrls[partNo]
                        var attempt = 0
                        while (true) {
                            checkNotCancelled(job)
                            if (partUrl.isNullOrBlank()) {
                                partUrl = refreshMultipartPartUrl(job, fileId, s3Key, uploadId, partNo)
                            }
                            try {
                                inFlightPartBytes[partNo] = 0L
                                val etag = streamSlicePut(
                                    targetUrl = partUrl,
                                    contentType = null,
                                    source = source,
                                    offset = offset,
                                    length = length,
                                    requireETag = true
                                ) { sentInPart ->
                                    inFlightPartBytes[partNo] = sentInPart
                                    emitMultipartProgress()
                                    System.currentTimeMillis()
                                }
                                inFlightPartBytes.remove(partNo)
                                job.completedParts[partNo] = etag ?: "\"part-$partNo\""
                                totalSentAtomic.addAndGet(length)
                                persistCheckpoints(applicationContext)
                                emitMultipartProgress()
                                break
                            } catch (e: HttpStatusException) {
                                inFlightPartBytes.remove(partNo)
                                attempt++
                                if (attempt >= MAX_PART_RETRIES || (e.code in 400..499 && e.code != 403 && e.code != 429)) {
                                    throw e
                                }
                                waitForNetworkIfOffline(job)
                                if (e.code == 403) {
                                    partUrl = refreshMultipartPartUrl(job, fileId, s3Key, uploadId, partNo)
                                } else {
                                    sleepBackoff(attempt)
                                }
                            } catch (e: IOException) {
                                inFlightPartBytes.remove(partNo)
                                attempt++
                                if (attempt >= MAX_PART_RETRIES) throw e
                                waitForNetworkIfOffline(job)
                                sleepBackoff(attempt)
                            }
                        }
                    } catch (t: Throwable) {
                        workerError.putIfAbsent("err", t)
                        break
                    }
                }
            }
        }

        for (f in futures) {
            try {
                f.get()
            } catch (_: Throwable) {
            }
        }

        checkNotCancelled(job)
        workerError["err"]?.let { throw it }

        job.progress = 96.0
        emitJobEvent(job)
        updateNotification(job, force = true)

        val sortedPartsJson = JSONArray()
        job.completedParts.keys.sorted().forEach { partNo ->
            sortedPartsJson.put(JSONObject().apply {
                put("PartNumber", partNo)
                put("ETag", job.completedParts[partNo])
            })
        }

        val completeBody = JSONObject().apply {
            put("fileId", fileId)
            put("s3Key", s3Key)
            put("uploadId", uploadId)
            put("parts", sortedPartsJson)
        }

        var completeAttempt = 0
        while (true) {
            checkNotCancelled(job)
            try {
                apiPostJson("/files/multipart/complete", completeBody, job)
                break
            } catch (e: IOException) {
                completeAttempt++
                if (completeAttempt >= 4) throw e
                waitForNetworkIfOffline(job)
                sleepBackoff(completeAttempt)
            }
        }

        finalizeUploadedFile(job, fileId, s3Key, shaHex, thumbnailDataUrl)
    }

    private fun refreshMultipartPartUrl(
        job: TransferJob,
        fileId: String,
        s3Key: String,
        uploadId: String,
        partNumber: Int
    ): String {
        val body = JSONObject().apply {
            put("fileId", fileId)
            put("s3Key", s3Key)
            put("uploadId", uploadId)
            put("partNumber", partNumber)
        }
        val res = apiPostJson("/files/multipart/refresh-part-url", body, job)
        return res.optString("signedUrl").ifBlank { res.optString("uploadUrl") }
            .ifBlank { throw IOException("Failed to refresh signed URL for part $partNumber") }
    }

    private fun finalizeUploadedFile(
        job: TransferJob,
        fileId: String,
        s3Key: String,
        shaHex: String,
        thumbnailDataUrl: String?
    ) {
        job.stage = "finalizing"
        job.progress = 98.0
        emitJobEvent(job)
        updateNotification(job, force = true)
        val body = JSONObject().apply {
            put("fileId", fileId)
            put("s3Key", s3Key)
            put("sha256", shaHex)
            if (!thumbnailDataUrl.isNullOrBlank()) put("thumbnail", thumbnailDataUrl)
        }
        val res = apiPostJson("/files/finalize-upload", body, job, allowClientError = true)
        if (res.optBoolean("isMalicious", false)) {
            job.isMalicious = true
            job.status = "error"
            job.errorMessage = res.optString("message").ifBlank { "Threat detected and removed." }
            emitJobEvent(job)
            throw IOException(job.errorMessage)
        }
        if (!res.optBoolean("success", false)) {
            val msg = res.optString("error").ifBlank { res.optString("message") }
                .ifBlank { "Upload finalization failed" }
            throw IOException(msg)
        }
    }

    private fun cleanupCancelledUploadServerSide(job: TransferJob) {
        val fileId = job.fileId
        val s3Key = job.s3Key
        val uploadId = job.uploadId
        if (fileId.isNullOrBlank() && uploadId.isNullOrBlank()) return
        try {
            val endpoint = if (!uploadId.isNullOrBlank()) "/files/multipart/abort" else "/files/cancel-upload"
            val body = JSONObject().apply {
                if (!fileId.isNullOrBlank()) put("fileId", fileId)
                if (!s3Key.isNullOrBlank()) put("s3Key", s3Key)
                if (!uploadId.isNullOrBlank()) put("uploadId", uploadId)
            }
            apiPostJson(endpoint, body, job, ignoreCancel = true, allowClientError = true)
        } catch (_: Throwable) {
        }
    }

    // =========================================================================
    // STREAMING 5+ GB DOWNLOAD ENGINE WITH HTTP RANGE RESUME
    // =========================================================================

    private fun executeStreamingDownload(job: TransferJob) {
        var currentUrl = job.downloadUrl.trim()
        if (currentUrl.isEmpty() && !job.fileId.isNullOrBlank()) {
            currentUrl = resolveFreshDownloadUrl(job)
        }
        if (currentUrl.isEmpty()) {
            throw IOException("Missing download URL")
        }

        var attempt = 0
        var downloadedBytes = job.bytesTransferred
        var totalBytes = job.totalBytes

        while (true) {
            checkNotCancelled(job)
            var conn: HttpURLConnection? = null
            try {
                conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    instanceFollowRedirects = true
                    connectTimeout = 25_000
                    readTimeout = 30_000
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36")
                    val host = (URL(currentUrl).host ?: "").lowercase(Locale.US)
                    if (host.endsWith("cloudguard.site")) {
                        setRequestProperty("Origin", WEB_ORIGIN)
                        setRequestProperty("Referer", "$WEB_ORIGIN/")
                        if (job.authCookie.isNotBlank()) setRequestProperty("Cookie", job.authCookie)
                        if (job.authToken.isNotBlank()) setRequestProperty("Authorization", "Bearer ${job.authToken}")
                    }
                    if (downloadedBytes > 0L) {
                        setRequestProperty("Range", "bytes=$downloadedBytes-")
                    }
                }

                val code = conn.responseCode
                if (code == 401 || code == 403 || code == 416) {
                    conn.disconnect()
                    if (code == 416 && downloadedBytes > 0L && totalBytes > 0L && downloadedBytes >= totalBytes) {
                        break
                    }
                    attempt++
                    if (attempt >= MAX_DOWNLOAD_RETRIES || job.fileId.isNullOrBlank()) {
                        throw HttpStatusException(code, "Download failed with HTTP $code")
                    }
                    waitForNetworkIfOffline(job)
                    currentUrl = resolveFreshDownloadUrl(job)
                    continue
                }

                if (code !in 200..299) {
                    throw HttpStatusException(code, "Download failed with HTTP $code")
                }

                val isPartial = (code == 206)
                if (!isPartial && downloadedBytes > 0L) {
                    // Server ignored Range header; reset stream cleanly to byte 0
                    downloadedBytes = 0L
                    job.bytesTransferred = 0L
                }

                val headerDisp = conn.getHeaderField("Content-Disposition")
                extractFilenameFromDisposition(headerDisp)?.let { job.name = sanitizeFileName(it) }
                val respMime = conn.contentType?.substringBefore(';')?.trim()
                if (!respMime.isNullOrBlank() && respMime != "application/octet-stream") {
                    job.mimeType = respMime
                }
                if (job.mimeType == "application/pdf" && !job.name.lowercase(Locale.US).endsWith(".pdf")) {
                    job.name = "${job.name}.pdf"
                }

                val contentLen = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    conn.contentLengthLong
                } else {
                    conn.contentLength.toLong()
                }
                if (isPartial) {
                    val rangeTotal = parseContentRangeTotal(conn.getHeaderField("Content-Range"))
                    if (rangeTotal > 0L) {
                        totalBytes = rangeTotal
                    } else if (contentLen > 0L && totalBytes <= 0L) {
                        totalBytes = downloadedBytes + contentLen
                    }
                } else if (contentLen > 0L) {
                    totalBytes = contentLen
                }
                job.totalBytes = totalBytes

                val targetSink = openOrResumeDownloadSink(job, resetToStart = !isPartial)
                targetSink.use { sink ->
                    if (!isPartial) {
                        sink.truncateToZero()
                    } else {
                        sink.seekTo(downloadedBytes)
                    }

                    val buffer = ByteArray(STREAM_BUFFER_SIZE)
                    var lastEmitMs = System.currentTimeMillis()
                    var lastSpeedAt = lastEmitMs
                    var lastSpeedBytes = downloadedBytes

                    conn.inputStream.use { input ->
                        while (true) {
                            checkNotCancelled(job)
                            val read = input.read(buffer)
                            if (read == -1) break
                            sink.write(buffer, read)
                            downloadedBytes += read
                            job.bytesTransferred = downloadedBytes

                            val now = System.currentTimeMillis()
                            val speedDt = now - lastSpeedAt
                            if (speedDt >= 300L) {
                                val delta = downloadedBytes - lastSpeedBytes
                                if (delta >= 0L) {
                                    val inst = (delta * 1000.0) / speedDt
                                    job.speedBps = if (job.speedBps > 0) (0.6 * job.speedBps + 0.4 * inst) else inst
                                }
                                lastSpeedAt = now
                                lastSpeedBytes = downloadedBytes
                            }
                            if (now - lastEmitMs >= 250L) {
                                lastEmitMs = now
                                job.progress = if (totalBytes > 0L) {
                                    ((downloadedBytes.toDouble() / totalBytes) * 99.0).coerceIn(1.0, 99.0)
                                } else {
                                    50.0
                                }
                                persistCheckpoints(applicationContext)
                                emitJobEvent(job)
                                updateNotification(job)
                            }
                        }
                    }
                    sink.flush()
                }
                break
            } catch (e: HttpStatusException) {
                attempt++
                if (attempt >= MAX_DOWNLOAD_RETRIES || (e.code in 400..499 && e.code != 403 && e.code != 429)) {
                    if (cancelledIds.contains(job.id)) {
                        cleanupPartialDownload(job)
                    }
                    throw e
                }
                waitForNetworkIfOffline(job)
                if (!job.fileId.isNullOrBlank()) {
                    try {
                        currentUrl = resolveFreshDownloadUrl(job)
                    } catch (_: Throwable) {
                    }
                }
                sleepBackoff(attempt)
            } catch (e: IOException) {
                if (cancelledIds.contains(job.id)) {
                    cleanupPartialDownload(job)
                    throw e
                }
                attempt++
                if (attempt >= MAX_DOWNLOAD_RETRIES) throw e
                waitForNetworkIfOffline(job)
                sleepBackoff(attempt)
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Throwable) {
                }
            }
        }

        finalizeDownloadSink(job)
        job.status = "completed"
        job.progress = 100.0
        job.speedBps = 0.0
        emitJobEvent(job)
    }

    private fun resolveFreshDownloadUrl(job: TransferJob): String {
        val fileId = job.fileId ?: throw IOException("Missing fileId")
        val path = if (job.isShared) {
            "/shares/file/$fileId/access?download=true"
        } else {
            "/files/$fileId/access?download=true"
        }
        val json = apiGetJson(path, job)
        return json.optString("accessUrl")
            .ifBlank { json.optString("downloadUrl") }
            .ifBlank { json.optString("url") }
            .ifBlank { json.optJSONObject("file")?.optString("url").orEmpty() }
            .ifBlank { throw IOException("Unable to resolve signed download URL") }
    }

    // =========================================================================
    // LOW-LEVEL STREAMING, CHECKPOINTS & SEEKABLE FILE HELPERS
    // =========================================================================

    private sealed class SeekableSource {
        abstract val length: Long
        abstract fun openSliceStream(offset: Long, length: Long): InputStream
        data class FileBacked(val file: File) : SeekableSource() {
            override val length: Long get() = file.length()
            override fun openSliceStream(offset: Long, length: Long): InputStream {
                val fis = FileInputStream(file)
                fis.channel.position(offset)
                return BoundedInputStream(fis, length)
            }
        }
        data class ContentUriBacked(val ctx: Context, val uri: Uri, override val length: Long) : SeekableSource() {
            override fun openSliceStream(offset: Long, length: Long): InputStream {
                val pfd = ctx.contentResolver.openFileDescriptor(uri, "r")
                    ?: throw IOException("Cannot open content URI")
                val fis = ParcelFileDescriptor.AutoCloseInputStream(pfd)
                fis.channel.position(offset)
                return BoundedInputStream(fis, length)
            }
        }
    }

    private class BoundedInputStream(
        private val delegate: InputStream,
        private var remaining: Long
    ) : InputStream() {
        override fun read(): Int {
            if (remaining <= 0L) return -1
            val b = delegate.read()
            if (b != -1) remaining--
            return b
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (remaining <= 0L) return -1
            val toRead = min(len.toLong(), remaining).toInt()
            val n = delegate.read(b, off, toRead)
            if (n > 0) remaining -= n
            return n
        }

        override fun close() {
            delegate.close()
        }
    }

    private fun prepareSeekableSource(job: TransferJob): SeekableSource {
        val raw = job.uriOrPath
        if (raw.startsWith("/")) {
            val f = File(raw)
            if (f.exists()) return SeekableSource.FileBacked(f)
        }
        if (raw.startsWith("file://")) {
            val path = Uri.parse(raw).path
            if (!path.isNullOrBlank()) {
                val f = File(path)
                if (f.exists()) return SeekableSource.FileBacked(f)
            }
        }
        val uri = Uri.parse(raw)
        var size = job.totalBytes
        if (size <= 0L) {
            try {
                contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                    if (pfd.statSize > 0L) size = pfd.statSize
                }
            } catch (_: Throwable) {
            }
        }
        var seekable = false
        if (size > 0L) {
            try {
                contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                    ParcelFileDescriptor.AutoCloseInputStream(pfd).use { fis ->
                        fis.channel.position(max(0L, size - 1L))
                        seekable = true
                    }
                }
            } catch (_: Throwable) {
                seekable = false
            }
        }
        if (seekable && size > 0L) {
            return SeekableSource.ContentUriBacked(applicationContext, uri, size)
        }

        // Non-seekable stream (e.g. cloud document provider): spool once with 64 KB buffer
        val tmpDir = File(applicationContext.cacheDir, "cg_tx_tmp").apply { mkdirs() }
        val tmpFile = File(tmpDir, "${job.id}.bin")
        job.tempStagingPath = tmpFile.absolutePath
        contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(tmpFile).use { out ->
                val buf = ByteArray(STREAM_BUFFER_SIZE)
                while (true) {
                    checkNotCancelled(job)
                    val n = input.read(buf)
                    if (n == -1) break
                    out.write(buf, 0, n)
                }
                out.flush()
            }
        } ?: throw IOException("Unable to open shared stream")
        return SeekableSource.FileBacked(tmpFile)
    }

    private fun cleanupTempStagingFile(job: TransferJob) {
        val p = job.tempStagingPath
        if (!p.isNullOrBlank()) {
            try {
                File(p).delete()
            } catch (_: Throwable) {
            }
        }
    }

    private fun computeStreamingSha256(source: SeekableSource, job: TransferJob): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(STREAM_BUFFER_SIZE)
        val maxHashBytes = if (source.length <= MULTIPART_THRESHOLD_BYTES) {
            source.length
        } else {
            10L * 1024L * 1024L
        }
        source.openSliceStream(0L, maxHashBytes).use { input ->
            while (true) {
                checkNotCancelled(job)
                val n = input.read(buf)
                if (n == -1) break
                digest.update(buf, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun generateMediaThumbnailLightweight(source: SeekableSource, job: TransferJob): String? {
        val lowerMime = job.mimeType.lowercase(Locale.US)
        val isImg = lowerMime.startsWith("image/")
        val isVid = lowerMime.startsWith("video/")
        if (!isImg && !isVid) return null
        return try {
            if (isVid) {
                val retriever = MediaMetadataRetriever()
                try {
                    when (source) {
                        is SeekableSource.FileBacked -> retriever.setDataSource(source.file.absolutePath)
                        is SeekableSource.ContentUriBacked -> retriever.setDataSource(applicationContext, source.uri)
                    }
                    val bmp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                        retriever.getScaledFrameAtTime(-1L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 360, 360)
                    } else {
                        retriever.getFrameAtTime(-1L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                    } ?: return null
                    bitmapToJpegDataUrl(bmp, 360)
                } finally {
                    try {
                        retriever.release()
                    } catch (_: Throwable) {
                    }
                }
            } else {
                // Skip giant RAW/image files (> 80 MB) or decode downsampled directly
                val bmp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    val imgSrc = when (source) {
                        is SeekableSource.FileBacked -> ImageDecoder.createSource(source.file)
                        is SeekableSource.ContentUriBacked -> ImageDecoder.createSource(contentResolver, source.uri)
                    }
                    ImageDecoder.decodeBitmap(imgSrc) { decoder, info, _ ->
                        val w = info.size.width
                        val h = info.size.height
                        val longEdge = max(w, h)
                        if (longEdge > 360) {
                            val scale = 360.0 / longEdge
                            decoder.setTargetSize((w * scale).roundToInt().coerceAtLeast(1), (h * scale).roundToInt().coerceAtLeast(1))
                        }
                    }
                } else {
                    source.openSliceStream(0L, min(source.length, 30L * 1024L * 1024L)).use { input ->
                        BitmapFactory.decodeStream(input)
                    } ?: return null
                }
                bitmapToJpegDataUrl(bmp, 360)
            }
        } catch (_: Throwable) {
            null
        }
    }

    private fun bitmapToJpegDataUrl(src: Bitmap, maxEdge: Int): String {
        val w = src.width
        val h = src.height
        val scaled = if (max(w, h) > maxEdge) {
            val ratio = maxEdge.toFloat() / max(w, h).toFloat()
            Bitmap.createScaledBitmap(
                src,
                (w * ratio).roundToInt().coerceAtLeast(1),
                (h * ratio).roundToInt().coerceAtLeast(1),
                true
            )
        } else {
            src
        }
        val baos = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 78, baos)
        if (scaled != src) scaled.recycle()
        return "data:image/jpeg;base64,${Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)}"
    }

    private fun streamSlicePut(
        targetUrl: String,
        contentType: String?,
        source: SeekableSource,
        offset: Long,
        length: Long,
        requireETag: Boolean,
        onChunkSent: (Long) -> Long
    ): String? {
        val conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "PUT"
            doOutput = true
            connectTimeout = 25_000
            readTimeout = 60_000
            setFixedLengthStreamingMode(length)
            if (!contentType.isNullOrBlank()) {
                setRequestProperty("Content-Type", contentType)
            }
        }
        try {
            source.openSliceStream(offset, length).use { input ->
                conn.outputStream.use { out ->
                    val buf = ByteArray(STREAM_BUFFER_SIZE)
                    var sent = 0L
                    var lastEmit = System.currentTimeMillis()
                    while (true) {
                        val n = input.read(buf)
                        if (n == -1) break
                        out.write(buf, 0, n)
                        sent += n
                        val now = System.currentTimeMillis()
                        if (now - lastEmit >= 250L) {
                            lastEmit = onChunkSent(sent)
                        }
                    }
                    out.flush()
                }
            }
            val code = conn.responseCode
            if (code !in 200..299) {
                throw HttpStatusException(code, "B2 PUT failed with HTTP $code")
            }
            val etag = conn.getHeaderField("ETag")?.trim()
            if (requireETag && etag.isNullOrBlank()) {
                throw IOException("Storage response missing ETag for part")
            }
            return etag
        } finally {
            conn.disconnect()
        }
    }

    private interface DownloadSink : java.io.Closeable {
        fun truncateToZero()
        fun seekTo(position: Long)
        fun write(buf: ByteArray, len: Int)
        fun flush()
    }

    private fun openOrResumeDownloadSink(job: TransferJob, resetToStart: Boolean): DownloadSink {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            var uriStr = job.pendingDownloadUri
            if (uriStr.isNullOrBlank() || resetToStart) {
                if (resetToStart && !uriStr.isNullOrBlank()) {
                    try {
                        contentResolver.delete(Uri.parse(uriStr), null, null)
                    } catch (_: Throwable) {
                    }
                }
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, job.name)
                    put(MediaStore.MediaColumns.MIME_TYPE, job.mimeType)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/CloudGuard")
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val created = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IOException("Unable to create MediaStore download entry")
                uriStr = created.toString()
                job.pendingDownloadUri = uriStr
                job.savedUri = uriStr
                job.displayPath = "Download/CloudGuard/${job.name}"
                persistCheckpoints(applicationContext)
            }
            val pfd = contentResolver.openFileDescriptor(Uri.parse(uriStr), "rw")
                ?: throw IOException("Unable to open MediaStore file descriptor")
            val fos = FileOutputStream(pfd.fileDescriptor)
            return object : DownloadSink {
                override fun truncateToZero() {
                    fos.channel.truncate(0L)
                    fos.channel.position(0L)
                }
                override fun seekTo(position: Long) {
                    fos.channel.position(position)
                }
                override fun write(buf: ByteArray, len: Int) {
                    fos.write(buf, 0, len)
                }
                override fun flush() {
                    fos.flush()
                }
                override fun close() {
                    try { fos.close() } catch (_: Throwable) {}
                    try { pfd.close() } catch (_: Throwable) {}
                }
            }
        } else {
            @Suppress("DEPRECATION")
            val downloadsRoot = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            val dir = File(downloadsRoot, "CloudGuard").apply { mkdirs() }
            val partFile = File(dir, "${job.name}.${job.id}.part")
            job.pendingDownloadUri = partFile.absolutePath
            val fos = FileOutputStream(partFile, true)
            return object : DownloadSink {
                override fun truncateToZero() {
                    fos.channel.truncate(0L)
                    fos.channel.position(0L)
                }
                override fun seekTo(position: Long) {
                    fos.channel.position(position)
                }
                override fun write(buf: ByteArray, len: Int) {
                    fos.write(buf, 0, len)
                }
                override fun flush() {
                    fos.flush()
                }
                override fun close() {
                    fos.close()
                }
            }
        }
    }

    private fun finalizeDownloadSink(job: TransferJob) {
        val pending = job.pendingDownloadUri ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val publish = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                contentResolver.update(Uri.parse(pending), publish, null, null)
                job.savedUri = pending
                job.displayPath = "Download/CloudGuard/${job.name}"
            } catch (_: Throwable) {
            }
        } else {
            val partFile = File(pending)
            val parent = partFile.parentFile ?: return
            var finalFile = File(parent, job.name)
            if (finalFile.exists()) {
                val dot = job.name.lastIndexOf('.')
                val base = if (dot > 0) job.name.substring(0, dot) else job.name
                val ext = if (dot > 0) job.name.substring(dot) else ""
                var idx = 1
                while (finalFile.exists()) {
                    finalFile = File(parent, "$base ($idx)$ext")
                    idx++
                }
            }
            if (partFile.renameTo(finalFile)) {
                job.savedUri = Uri.fromFile(finalFile).toString()
                job.displayPath = "Download/CloudGuard/${finalFile.name}"
                MediaScannerConnection.scanFile(applicationContext, arrayOf(finalFile.absolutePath), arrayOf(job.mimeType), null)
            }
        }
    }

    private fun cleanupPartialDownload(job: TransferJob) {
        val pending = job.pendingDownloadUri ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                contentResolver.delete(Uri.parse(pending), null, null)
            } else {
                File(pending).delete()
            }
        } catch (_: Throwable) {
        }
    }

    private fun apiPostJson(
        endpoint: String,
        body: JSONObject,
        job: TransferJob,
        ignoreCancel: Boolean = false,
        allowClientError: Boolean = false
    ): JSONObject {
        if (!ignoreCancel) checkNotCancelled(job)
        val conn = (URL("$API_BASE_URL$endpoint").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = 20_000
            readTimeout = 60_000
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Origin", WEB_ORIGIN)
            setRequestProperty("Referer", "$WEB_ORIGIN/")
            if (job.authCookie.isNotBlank()) setRequestProperty("Cookie", job.authCookie)
            if (job.authToken.isNotBlank()) setRequestProperty("Authorization", "Bearer ${job.authToken}")
        }
        try {
            conn.outputStream.use { out ->
                out.write(body.toString().toByteArray(Charsets.UTF_8))
                out.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            val json = try {
                if (text.isNotBlank()) JSONObject(text) else JSONObject()
            } catch (_: Throwable) {
                JSONObject()
            }
            if (code in 200..299 || (allowClientError && code in 400..499)) {
                return json
            }
            val errMsg = json.optString("error").ifBlank { json.optString("message") }
                .ifBlank { "HTTP $code from $endpoint" }
            throw HttpStatusException(code, errMsg)
        } finally {
            conn.disconnect()
        }
    }

    private fun apiGetJson(endpoint: String, job: TransferJob): JSONObject {
        checkNotCancelled(job)
        val conn = (URL("$API_BASE_URL$endpoint").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 20_000
            readTimeout = 30_000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("Origin", WEB_ORIGIN)
            setRequestProperty("Referer", "$WEB_ORIGIN/")
            if (job.authCookie.isNotBlank()) setRequestProperty("Cookie", job.authCookie)
            if (job.authToken.isNotBlank()) setRequestProperty("Authorization", "Bearer ${job.authToken}")
        }
        try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            val json = try {
                if (text.isNotBlank()) JSONObject(text) else JSONObject()
            } catch (_: Throwable) {
                JSONObject()
            }
            if (code in 200..299) return json
            val errMsg = json.optString("error").ifBlank { "HTTP $code from $endpoint" }
            throw HttpStatusException(code, errMsg)
        } finally {
            conn.disconnect()
        }
    }

    private fun checkNotCancelled(job: TransferJob) {
        if (serviceDestroyed || cancelledIds.contains(job.id)) {
            throw IOException("Transfer cancelled")
        }
    }

    private fun waitForNetworkIfOffline(job: TransferJob) {
        var waited = 0
        while (!isNetworkConnected() && waited < 600) {
            checkNotCancelled(job)
            try {
                Thread.sleep(1000L)
            } catch (_: InterruptedException) {
                break
            }
            waited++
        }
    }

    private fun isNetworkConnected(): Boolean {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Throwable) {
            true
        }
    }

    private fun sleepBackoff(attempt: Int) {
        val delayMs = when (attempt) {
            1 -> 1000L
            2 -> 2500L
            3 -> 5000L
            4 -> 10_000L
            else -> 20_000L
        }
        try {
            Thread.sleep(delayMs)
        } catch (_: InterruptedException) {
        }
    }

    private fun extractFilenameFromDisposition(disposition: String?): String? {
        if (disposition.isNullOrBlank()) return null
        val utf8Match = Regex("""filename\*=UTF-8''([^;]+)""", RegexOption.IGNORE_CASE).find(disposition)
        if (utf8Match != null) {
            return try {
                java.net.URLDecoder.decode(utf8Match.groupValues[1].trim(), "UTF-8")
            } catch (_: Throwable) {
                null
            }
        }
        val plainMatch = Regex("""filename="?([^";]+)"?""", RegexOption.IGNORE_CASE).find(disposition)
        return plainMatch?.groupValues?.getOrNull(1)?.trim()
    }

    private fun sanitizeFileName(raw: String): String {
        return raw.replace(Regex("""[\\/:*?"<>|]"""), "_").trim().ifEmpty { "file" }
    }

    private fun parseContentRangeTotal(header: String?): Long {
        if (header.isNullOrBlank()) return -1L
        val slash = header.lastIndexOf('/')
        if (slash == -1 || slash == header.length - 1) return -1L
        return header.substring(slash + 1).trim().toLongOrNull() ?: -1L
    }

    private fun formatBytes(bytes: Long): String {
        if (bytes < 1024L) return "$bytes B"
        val kb = bytes / 1024.0
        if (kb < 1024.0) return String.format(Locale.US, "%.1f KB", kb)
        val mb = kb / 1024.0
        if (mb < 1024.0) return String.format(Locale.US, "%.1f MB", mb)
        val gb = mb / 1024.0
        return String.format(Locale.US, "%.2f GB", gb)
    }

    private class HttpStatusException(val code: Int, message: String) : IOException(message)
}
