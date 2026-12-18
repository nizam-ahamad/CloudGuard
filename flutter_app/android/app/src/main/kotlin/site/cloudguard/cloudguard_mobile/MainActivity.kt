package site.cloudguard.cloudguard_mobile

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ComponentCallbacks2
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import android.os.SystemClock
import android.os.storage.StorageManager
import android.print.PrintAttributes
import android.print.PrintManager
import android.util.Base64
import android.util.Log
import android.view.Display
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.annotation.OptIn
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.WindowCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheWriter
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.io.OutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.net.URLDecoder
import java.util.ArrayDeque
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class MainActivity : FlutterActivity() {
    companion object {
        private const val THUMB_CHANNEL = "site.cloudguard/native_thumb"
        private const val DOWNLOADS_CHANNEL = "site.cloudguard/downloads"
        private const val SHARE_CHANNEL = "site.cloudguard.cloudguard_mobile/share"
        private const val GOOGLE_AUTH_CHANNEL = "site.cloudguard.cloudguard_mobile/google_auth"
        private const val TRANSFERS_CHANNEL = "site.cloudguard.cloudguard_mobile/transfers"
        private const val TRANSFER_EVENTS_CHANNEL = "site.cloudguard.cloudguard_mobile/transfer_events"
        private const val AUTH_PREFS_NAME = "cg_native_auth"
        private const val SHARE_STAGING_DIR = "cg_share_staging"
        private const val EXTRA_SHARE_HANDLED = "cg_share_intent_handled"
        private const val RC_PICK_WEBVIEW_FILES = 9101
        private const val RC_PICK_WEBVIEW_DIRECTORY = 9102
        private const val RC_POST_NOTIFICATIONS = 9103
        private const val MAX_THUMB_EDGE = 512
        private const val MAX_LIGHTBOX_EDGE = 2048
        private const val JPEG_QUALITY = 80
        private const val HEIC_JPEG_QUALITY = 85
        private const val LIGHTBOX_JPEG_QUALITY = 85
        private const val INLINE_JPEG_MAX_BYTES = 450_000L
        private const val MAX_CACHE_AGE_MS = 7L * 24L * 60L * 60L * 1000L
        private const val STALE_PART_AGE_MS = 24L * 60L * 60L * 1000L
        private const val UNIFIED_CACHE_MAX_BYTES = 300L * 1024L * 1024L
        private const val MEDIA_DISK_CACHE_MAX_BYTES = 190L * 1024L * 1024L
        private const val WEBVIEW_CACHE_MAX_BYTES = 40L * 1024L * 1024L
        private const val EXO_CACHE_MAX_BYTES = 110L * 1024L * 1024L
        private const val DEFAULT_VIDEO_PREFETCH_BYTES = 1_048_576
        private const val MOBILE_BROWSER_UA =
            "Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        private val VIDEO_EXTENSIONS = setOf("mp4", "mov", "webm", "mkv", "avi", "m4v", "3gp")
        private val IMAGE_EXTENSIONS = setOf(
            "jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "heif", "avif", "tif", "tiff"
        )
    }

    private data class DynamicCacheBudget(
        val totalBytes: Long,
        val mediaBytes: Long,
        val videoBytes: Long,
        val webViewBytes: Long
    )

    private data class CachedVideoTarget(
        val url: String,
        val cacheKey: String,
        val headers: Map<String, String>
    )

    private val bgExecutor = Executors.newFixedThreadPool(2)
    private val mediaPrefetchExecutor = Executors.newFixedThreadPool(2)
    private val imageDecodeExecutor = Executors.newFixedThreadPool(3)
    private val shareExecutor = Executors.newSingleThreadExecutor()
    private val videoProxyExecutor = Executors.newCachedThreadPool()
    private val inFlightImageFileJobs = ConcurrentHashMap<String, Any>()
    private val heicDecodeLocks = ConcurrentHashMap<String, Any>()
    private val mediaCacheLock = Any()
    private val exoCacheLock = Any()
    private val videoProxyLock = Any()
    private val videoTokenSeq = AtomicLong(1L)
    private val videoTargets = ConcurrentHashMap<String, CachedVideoTarget>()
    private var videoProxyServer: ServerSocket? = null
    private var videoProxyPort: Int = 0
    @Volatile
    private var exoSimpleCache: SimpleCache? = null
    private var exoDbProvider: StandaloneDatabaseProvider? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val configuredWebViewIds = HashSet<Int>()
    private var webViewLayoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null
    private var pendingFilePickerResult: MethodChannel.Result? = null
    private var pendingCameraImageFile: File? = null
    private var pendingCameraImageUri: Uri? = null
    private var pendingCameraVideoFile: File? = null
    private var pendingCameraVideoUri: Uri? = null
    private var downloadsChannel: MethodChannel? = null
    private var shareChannel: MethodChannel? = null
    private var transferEventSink: EventChannel.EventSink? = null
    private var pendingNotifPermissionResult: MethodChannel.Result? = null
    private val pendingShareLock = Any()
    private var pendingSharedFiles: List<Map<String, Any>>? = null
    @Volatile
    private var launchedPurelyFromShare: Boolean = false
    private data class CheckoutSessionTarget(
        val paymentSessionId: String,
        val environment: String,
        val orderId: String
    )

    private val checkoutSessionTargets = ConcurrentHashMap<String, CheckoutSessionTarget>()
    @Volatile
    private var pendingPaymentReturnOrderId: String? = null
    @Volatile
    private var isFlutterUiReady: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        splashScreen.setKeepOnScreenCondition { !isFlutterUiReady }
        mainHandler.postDelayed({
            isFlutterUiReady = true
        }, 2500L)
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        enableHighestRefreshRate()
        attachWebViewMixedContentWatcher()
        bgExecutor.execute {
            cleanupLegacyAndDuplicateCaches()
            enforceUnifiedCacheBudget()
        }
        handleShareIntentIfPresent(intent, emitToFlutter = false)
        handlePaymentReturnIntent(intent, emitToFlutter = false)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShareIntentIfPresent(intent, emitToFlutter = true)
        handlePaymentReturnIntent(intent, emitToFlutter = true)
    }

    override fun onFlutterUiDisplayed() {
        super.onFlutterUiDisplayed()
        isFlutterUiReady = true
    }

    override fun onResume() {
        super.onResume()
        enableHighestRefreshRate()
        configureAllWebViews(window?.decorView)
        wakeEmbeddedWebViews(window?.decorView)
        mainHandler.postDelayed({
            if (!isFinishing && !isDestroyed) {
                wakeEmbeddedWebViews(window?.decorView)
            }
        }, 80L)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            wakeEmbeddedWebViews(window?.decorView)
            mainHandler.postDelayed({
                if (!isFinishing && !isDestroyed) {
                    wakeEmbeddedWebViews(window?.decorView)
                }
            }, 80L)
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN ||
            level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            bgExecutor.execute {
                enforceUnifiedCacheBudget(extraBytes = 0L, trimLevel = level)
            }
        }
    }

    @OptIn(UnstableApi::class)
    override fun onDestroy() {
        pendingFilePickerResult?.let { pending ->
            pendingFilePickerResult = null
            try {
                pending.success(emptyList<Map<String, String>>())
            } catch (_: Throwable) {
            }
        }
        webViewLayoutListener?.let { listener ->
            window?.decorView?.viewTreeObserver?.removeOnGlobalLayoutListener(listener)
        }
        webViewLayoutListener = null
        try {
            videoProxyServer?.close()
        } catch (_: Throwable) {
        }
        videoProxyServer = null
        synchronized(exoCacheLock) {
            try {
                exoSimpleCache?.release()
            } catch (_: Throwable) {
            }
            exoSimpleCache = null
            try {
                exoDbProvider?.close()
            } catch (_: Throwable) {
            }
            exoDbProvider = null
        }
        bgExecutor.shutdown()
        mediaPrefetchExecutor.shutdown()
        shareExecutor.shutdown()
        videoProxyExecutor.shutdown()
        super.onDestroy()
        CloudGuardTransferService.setProgressListener(null)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, THUMB_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "generateThumbnail" -> {
                        val filePath = call.argument<String>("filePath")
                        val mimeType = call.argument<String>("mimeType")
                        if (filePath.isNullOrBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val dataUrl = try {
                                generateThumbnailDataUrl(filePath, mimeType)
                            } catch (_: Throwable) {
                                null
                            }
                            mainHandler.post {
                                result.success(dataUrl)
                            }
                        }
                    }

                    "decodeHeicToJpeg" -> {
                        val inputPath = call.argument<String>("inputPath")
                        val outputPath = call.argument<String>("outputPath")
                        if (inputPath.isNullOrBlank() || outputPath.isNullOrBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val outPath = try {
                                decodeHeicFileToJpeg(inputPath, outputPath)
                            } catch (_: Throwable) {
                                null
                            }
                            mainHandler.post {
                                result.success(outPath)
                            }
                        }
                    }

                    "prepareLightboxImage" -> {
                        val inputPath = call.argument<String>("inputPath")
                        val outputPath = call.argument<String>("outputPath")
                        if (inputPath.isNullOrBlank() || outputPath.isNullOrBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val outPath = try {
                                prepareLightboxImageFile(inputPath, outputPath)
                            } catch (_: Throwable) {
                                null
                            }
                            mainHandler.post {
                                result.success(outPath)
                            }
                        }
                    }

                    "appendHeicChunk" -> {
                        val transferId = call.argument<String>("transferId")
                        val base64Chunk = call.argument<String>("base64Chunk")
                        val reset = call.argument<Boolean>("reset") ?: false
                        if (transferId.isNullOrBlank() || base64Chunk == null) {
                            result.error("INVALID_ARGS", "Missing transferId or base64Chunk", null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            try {
                                appendHeicChunkToTemp(transferId, base64Chunk, reset)
                                mainHandler.post {
                                    result.success(true)
                                }
                            } catch (t: Throwable) {
                                mainHandler.post {
                                    result.error(
                                        "HEIC_CHUNK_APPEND_ERROR",
                                        t.message ?: "Failed to append HEIC chunk",
                                        null
                                    )
                                }
                            }
                        }
                    }

                    "decodeHeicChunksToJpeg",
                    "decodeImageChunksToJpeg" -> {
                        val transferId = call.argument<String>("transferId")
                        val cacheKey = call.argument<String>("cacheKey")
                        if (transferId.isNullOrBlank() || cacheKey.isNullOrBlank()) {
                            result.error("INVALID_ARGS", "Missing transferId or cacheKey", null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            try {
                                val decoded = decodeHeicTempToCachedJpeg(transferId, cacheKey)
                                mainHandler.post {
                                    result.success(decoded)
                                }
                            } catch (t: Throwable) {
                                mainHandler.post {
                                    result.error(
                                        "HEIC_DECODE_ERROR",
                                        t.message ?: "Failed to decode image chunks",
                                        null
                                    )
                                }
                            }
                        }
                    }

                    "readJpegChunk" -> {
                        val jpegPath = call.argument<String>("jpegPath")
                        val offset = call.argument<Int>("offset") ?: 0
                        val length = call.argument<Int>("length") ?: 0
                        if (jpegPath.isNullOrBlank() || offset < 0 || length <= 0) {
                            result.error("INVALID_ARGS", "Invalid jpegPath, offset, or length", null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            try {
                                val b64 = readJpegSliceBase64(jpegPath, offset, length)
                                mainHandler.post {
                                    result.success(b64)
                                }
                            } catch (t: Throwable) {
                                mainHandler.post {
                                    result.error(
                                        "JPEG_CHUNK_READ_ERROR",
                                        t.message ?: "Failed to read JPEG chunk",
                                        null
                                    )
                                }
                            }
                        }
                    }

                    "getDiskCachedJpeg" -> {
                        val fileId = call.argument<String>("fileId")
                        if (fileId.isNullOrBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val hit = try {
                                getDiskCachedJpegEntry(fileId)
                            } catch (_: Throwable) {
                                null
                            }
                            mainHandler.post {
                                result.success(hit)
                            }
                        }
                    }

                    "saveDiskCachedJpeg" -> {
                        val fileId = call.argument<String>("fileId")
                        val base64Data = call.argument<String>("base64Data")
                        val transferId = call.argument<String>("transferId")
                        if (fileId.isNullOrBlank() || (base64Data.isNullOrBlank() && transferId.isNullOrBlank())) {
                            result.success(false)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val ok = try {
                                saveDiskCachedJpegEntry(fileId, base64Data, transferId)
                            } catch (_: Throwable) {
                                false
                            }
                            mainHandler.post {
                                result.success(ok)
                            }
                        }
                    }

                    "prefetchVideoHead" -> {
                        val url = call.argument<String>("url")
                        val cacheKey = call.argument<String>("cacheKey")
                        val maxBytes = call.argument<Int>("maxBytes") ?: DEFAULT_VIDEO_PREFETCH_BYTES
                        if (url.isNullOrBlank() || cacheKey.isNullOrBlank()) {
                            result.success(false)
                            return@setMethodCallHandler
                        }
                        mediaPrefetchExecutor.execute {
                            val ok = try {
                                prefetchVideoHeadToCache(url, cacheKey, maxBytes.coerceIn(65_536, 4 * 1024 * 1024))
                            } catch (_: Throwable) {
                                false
                            }
                            mainHandler.post {
                                result.success(ok)
                            }
                        }
                    }

                    "getCachedVideoProxyUrl" -> {
                        val url = call.argument<String>("url")
                        val cacheKey = call.argument<String>("cacheKey")
                        @Suppress("UNCHECKED_CAST")
                        val rawHeaders = call.argument<Map<String, String>>("headers") ?: emptyMap()
                        if (url.isNullOrBlank() || cacheKey.isNullOrBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val proxyUrl = try {
                                registerCachedVideoProxyUrl(url, cacheKey, rawHeaders)
                            } catch (_: Throwable) {
                                null
                            }
                            mainHandler.post {
                                result.success(proxyUrl)
                            }
                        }
                    }

                    "evictVideoCache" -> {
                        val cacheKey = call.argument<String>("cacheKey") ?: ""
                        bgExecutor.execute {
                            try {
                                if (cacheKey.isNotBlank()) {
                                    val safeKey = sanitizeCacheToken(cacheKey)
                                    val partFile = File(getMediaCacheDir(), "vid_$safeKey.part")
                                    if (partFile.exists()) partFile.delete()
                                    synchronized(exoCacheLock) {
                                        exoSimpleCache?.removeResource("vid_$safeKey")
                                    }
                                }
                            } catch (_: Throwable) {
                            }
                            mainHandler.post {
                                result.success(true)
                            }
                        }
                    }

                    "resolveCachedImageFile" -> {
                        val fileId = call.argument<String>("fileId") ?: ""
                        val signedUrl = call.argument<String>("signedUrl") ?: ""
                        val rawHeaders = call.argument<Map<*, *>>("headers")
                        if (fileId.isBlank() && signedUrl.isBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        imageDecodeExecutor.execute {
                            val resolvedPath = try {
                                resolveCachedImageFilePath(fileId, signedUrl, rawHeaders)
                            } catch (t: Throwable) {
                                Log.w("CloudGuardImg", "resolveCachedImageFile exception: ${t.message}")
                                null
                            }
                            mainHandler.post {
                                result.success(resolvedPath)
                            }
                        }
                    }

                    "saveDiskCachedJpegBuffer" -> {
                        val fileId = call.argument<String>("fileId") ?: ""
                        val rawBytes = call.argument<ByteArray>("bytes")
                        val base64Data = call.argument<String>("base64Data")
                        if (fileId.isBlank() || (rawBytes == null && base64Data.isNullOrBlank())) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        imageDecodeExecutor.execute {
                            val resolvedPath = try {
                                val bytes = rawBytes ?: Base64.decode(base64Data, Base64.DEFAULT)
                                saveRawImageBytesToDiskCache(fileId, bytes)
                            } catch (t: Throwable) {
                                Log.w("CloudGuardImg", "saveDiskCachedJpegBuffer exception: ${t.message}")
                                null
                            }
                            mainHandler.post {
                                result.success(resolvedPath)
                            }
                        }
                    }

                    "extractVideoThumbnail" -> {
                        val url = call.argument<String>("url") ?: ""
                        val cacheKey = call.argument<String>("cacheKey") ?: ""
                        if (cacheKey.isBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val b64 = try {
                                extractVideoThumbnailBase64(url, cacheKey)
                            } catch (_: Throwable) {
                                null
                            }
                            mainHandler.post {
                                result.success(b64)
                            }
                        }
                    }

                    "decodePhotoThumb360" -> {
                        val cacheKey = call.argument<String>("cacheKey") ?: ""
                        val base64Data = call.argument<String>("base64Data")
                        val transferId = call.argument<String>("transferId")
                        if (cacheKey.isBlank()) {
                            result.success(null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            val b64 = try {
                                decodePhotoThumb360Base64(cacheKey, base64Data, transferId)
                            } catch (_: Throwable) {
                                null
                            }
                            mainHandler.post {
                                result.success(b64)
                            }
                        }
                    }

                    else -> result.notImplemented()
                }
            }

        downloadsChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, DOWNLOADS_CHANNEL).apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "saveToCloudGuardFolder" -> {
                        val fileName = call.argument<String>("fileName")
                        val mimeType = call.argument<String>("mimeType")
                        val tempFilePath = call.argument<String>("tempFilePath")
                        if (fileName.isNullOrBlank() || tempFilePath.isNullOrBlank()) {
                            result.error("INVALID_ARGS", "fileName and tempFilePath are required", null)
                            return@setMethodCallHandler
                        }
                        bgExecutor.execute {
                            try {
                                val saved = saveFileToCloudGuardDownloads(fileName, mimeType, tempFilePath)
                                mainHandler.post {
                                    if (saved != null) {
                                        result.success(saved)
                                    } else {
                                        result.error("SAVE_FAILED", "Failed to save file to Downloads/CloudGuard", null)
                                    }
                                }
                            } catch (err: Throwable) {
                                mainHandler.post {
                                    result.error("SAVE_FAILED", err.message ?: "Failed to save file", null)
                                }
                            }
                        }
                    }

                    "openSavedFile" -> {
                        val uriString = call.argument<String>("uri")
                        val mimeType = call.argument<String>("mimeType")
                        if (uriString.isNullOrBlank()) {
                            result.success(false)
                            return@setMethodCallHandler
                        }
                        val opened = openSavedUri(uriString, mimeType)
                        result.success(opened)
                    }

                    "printWebView" -> {
                        val jobName = call.argument<String>("jobName") ?: "CloudGuard_Invoice"
                        val printed = printActiveWebView(jobName)
                        result.success(printed)
                    }

                    "configureWebView" -> {
                        configureAllWebViews(window?.decorView)
                        result.success(true)
                    }

                    "wakeWebViewSurface" -> {
                        wakeEmbeddedWebViews(window?.decorView)
                        result.success(true)
                    }

                    "getLauncherIconBytes" -> {
                        bgExecutor.execute {
                            val bytes = loadLauncherIconPngBytes()
                            mainHandler.post {
                                result.success(bytes)
                            }
                        }
                    }

                    "cancelNativeDownload" -> {
                        val rawId = call.argument<Number>("downloadId")?.toLong() ?: -1L
                        bgExecutor.execute {
                            val removed = try {
                                if (rawId > 0L) {
                                    val dm = getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager
                                    (dm?.remove(rawId) ?: 0) > 0
                                } else {
                                    false
                                }
                            } catch (_: Throwable) {
                                false
                            }
                            mainHandler.post {
                                result.success(removed)
                            }
                        }
                    }

                    "pickWebViewFiles" -> {
                        val allowMultiple = call.argument<Boolean>("allowMultiple") ?: false
                        val isDirectory = call.argument<Boolean>("isDirectory") ?: false
                        val isCaptureEnabled = call.argument<Boolean>("isCaptureEnabled") ?: false
                        val acceptTypes = call.argument<List<String>>("acceptTypes") ?: emptyList()
                        launchWebViewFileChooser(
                            allowMultiple = allowMultiple,
                            isDirectory = isDirectory,
                            isCaptureEnabled = isCaptureEnabled,
                            acceptTypes = acceptTypes,
                            result = result
                        )
                    }

                    "launchUpiIntent" -> {
                        val url = call.argument<String>("url") ?: ""
                        result.success(launchUpiIntent(url))
                    }

                    "launchExternalUri" -> {
                        val url = call.argument<String>("url") ?: ""
                        result.success(launchExternalUri(url))
                    }

                    "openCheckoutCustomTab" -> {
                        val url = call.argument<String>("url")?.trim() ?: ""
                        val paymentSessionId = call.argument<String>("paymentSessionId")?.trim() ?: ""
                        val environment = call.argument<String>("environment")?.trim() ?: "production"
                        val orderId = call.argument<String>("orderId")?.trim() ?: ""
                        result.success(
                            openCheckoutCustomTab(
                                explicitUrl = url,
                                paymentSessionId = paymentSessionId,
                                environment = environment,
                                orderId = orderId
                            )
                        )
                    }

                    "consumePendingPaymentReturn" -> {
                        val pending = pendingPaymentReturnOrderId
                        pendingPaymentReturnOrderId = null
                        if (pending != null) {
                            result.success(mapOf("hasPending" to true, "orderId" to pending))
                        } else {
                            result.success(mapOf("hasPending" to false, "orderId" to ""))
                        }
                    }

                    else -> result.notImplemented()
                }
            }
        }

        shareChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, SHARE_CHANNEL).apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "getPendingSharedFiles" -> {
                        shareExecutor.execute {
                            val items = synchronized(pendingShareLock) {
                                val current = pendingSharedFiles
                                pendingSharedFiles = null
                                current ?: emptyList()
                            }
                            mainHandler.post {
                                result.success(items)
                            }
                        }
                    }

                    "clearSharedStaging" -> {
                        val paths = call.argument<List<String>>("paths")
                        shareExecutor.execute {
                            clearShareStagingFiles(paths)
                            synchronized(pendingShareLock) {
                                if (paths == null) {
                                    pendingSharedFiles = null
                                }
                            }
                            mainHandler.post {
                                result.success(true)
                            }
                        }
                    }

                    "wasLaunchedFromShare" -> {
                        result.success(launchedPurelyFromShare)
                    }

                    "closeShareHost" -> {
                        val shouldFinish = launchedPurelyFromShare
                        launchedPurelyFromShare = false
                        if (shouldFinish) {
                            moveTaskToBack(true)
                        }
                        result.success(shouldFinish)
                    }

                    "getWebAuthState" -> {
                        try {
                            val cm = CookieManager.getInstance()
                            val apiCookies = cm.getCookie("https://api.cloudguard.site").orEmpty()
                            val webCookies = cm.getCookie("https://cloudguard.site").orEmpty()
                            val combined = listOf(apiCookies, webCookies)
                                .filter { it.isNotBlank() }
                                .joinToString("; ")
                            var cgToken = ""
                            for (part in combined.split(';')) {
                                val kv = part.trim().split('=', limit = 2)
                                if (kv.size == 2 && kv[0].trim() == "cg_auth_token") {
                                    cgToken = kv[1].trim()
                                    break
                                }
                            }
                            result.success(
                                mapOf(
                                    "cookieHeader" to combined,
                                    "cgAuthToken" to cgToken
                                )
                            )
                        } catch (_: Throwable) {
                            result.success(mapOf("cookieHeader" to "", "cgAuthToken" to ""))
                        }
                    }

                    "clearWebAuthCookies" -> {
                        try {
                            val cm = CookieManager.getInstance()
                            cm.removeAllCookies {
                                try {
                                    cm.flush()
                                } catch (_: Throwable) {
                                }
                                result.success(true)
                            }
                        } catch (_: Throwable) {
                            result.success(false)
                        }
                    }

                    else -> result.notImplemented()
                }
            }
        }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, GOOGLE_AUTH_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "signInWithGoogle" -> {
                        val serverClientId = call.argument<String>("serverClientId")?.trim().orEmpty()
                        val filterByAuthorizedAccounts =
                            call.argument<Boolean>("filterByAuthorizedAccounts") ?: false
                        if (serverClientId.isEmpty()) {
                            result.error("CONFIGURATION_ERROR", "Missing Google serverClientId", null)
                            return@setMethodCallHandler
                        }
                        launchGoogleCredentialPicker(
                            serverClientId = serverClientId,
                            filterByAuthorizedAccounts = filterByAuthorizedAccounts,
                            result = result
                        )
                    }

                    "signOutGoogle" -> {
                        clearStoredAuthPrefs()
                        try {
                            val cm = CredentialManager.create(this)
                            cm.clearCredentialStateAsync(
                                ClearCredentialStateRequest(),
                                null,
                                ContextCompat.getMainExecutor(this),
                                object : CredentialManagerCallback<Void?, ClearCredentialException> {
                                    override fun onResult(res: Void?) {
                                        result.success(true)
                                    }

                                    override fun onError(e: ClearCredentialException) {
                                        result.success(true)
                                    }
                                }
                            )
                        } catch (_: Throwable) {
                            result.success(true)
                        }
                    }

                    "saveAuthSession" -> {
                        val token = call.argument<String>("token").orEmpty()
                        val userJson = call.argument<String>("userJson").orEmpty()
                        try {
                            getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE).edit().apply {
                                if (token.isNotEmpty()) putString("token", token) else remove("token")
                                if (userJson.isNotEmpty()) putString("userJson", userJson) else remove("userJson")
                                apply()
                            }
                            result.success(true)
                        } catch (_: Throwable) {
                            result.success(false)
                        }
                    }

                    "getAuthSession" -> {
                        try {
                            val prefs = getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE)
                            result.success(
                                mapOf(
                                    "token" to prefs.getString("token", "").orEmpty(),
                                    "userJson" to prefs.getString("userJson", "").orEmpty()
                                )
                            )
                        } catch (_: Throwable) {
                            result.success(mapOf("token" to "", "userJson" to ""))
                        }
                    }

                    "clearAuthSession" -> {
                        clearStoredAuthPrefs()
                        result.success(true)
                    }

                    "setWebCookies" -> {
                        val rawCookies = call.argument<List<String>>("setCookies") ?: emptyList()
                        try {
                            val cm = CookieManager.getInstance()
                            cm.setAcceptCookie(true)
                            for (cookieLine in rawCookies) {
                                val trimmed = cookieLine.trim()
                                if (trimmed.isEmpty()) continue
                                cm.setCookie("https://api.cloudguard.site", trimmed)
                                cm.setCookie("https://cloudguard.site", trimmed)
                                if (trimmed.contains("cg_vault_session")) {
                                    cm.setCookie("https://files.cloudguard.site", trimmed)
                                }
                            }
                            cm.flush()
                            result.success(true)
                        } catch (_: Throwable) {
                            result.success(false)
                        }
                    }

                    else -> result.notImplemented()
                }
            }

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, TRANSFER_EVENTS_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    transferEventSink = events
                    CloudGuardTransferService.setProgressListener { eventMap ->
                        try {
                            transferEventSink?.success(eventMap)
                        } catch (_: Throwable) {
                        }
                    }
                }

                override fun onCancel(arguments: Any?) {
                    transferEventSink = null
                    CloudGuardTransferService.setProgressListener(null)
                }
            })

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, TRANSFERS_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "requestNotificationPermission" -> {
                        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                            result.success(true)
                            return@setMethodCallHandler
                        }
                        val granted = ContextCompat.checkSelfPermission(
                            this,
                            Manifest.permission.POST_NOTIFICATIONS
                        ) == PackageManager.PERMISSION_GRANTED
                        if (granted) {
                            result.success(true)
                            return@setMethodCallHandler
                        }
                        pendingNotifPermissionResult?.let { prev ->
                            pendingNotifPermissionResult = null
                            try { prev.success(false) } catch (_: Throwable) {}
                        }
                        pendingNotifPermissionResult = result
                        ActivityCompat.requestPermissions(
                            this,
                            arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                            RC_POST_NOTIFICATIONS
                        )
                    }

                    "enqueueBackgroundUpload" -> {
                        val rawJobs = call.argument<List<Map<String, Any?>>>("jobs") ?: emptyList()
                        val folderId = call.argument<String>("folderId")
                        val authCookie = call.argument<String>("authCookie").orEmpty()
                        val authToken = call.argument<String>("authToken").orEmpty()
                        val ids = CloudGuardTransferService.enqueueUploads(
                            context = applicationContext,
                            jobs = rawJobs,
                            folderId = folderId,
                            authCookie = authCookie,
                            authToken = authToken
                        )
                        result.success(ids)
                    }

                    "enqueueBackgroundDownload" -> {
                        val id = call.argument<String>("id")
                        val url = call.argument<String>("url").orEmpty()
                        val fileId = call.argument<String>("fileId")
                        val isShared = call.argument<Boolean>("isShared") ?: false
                        val name = call.argument<String>("name").orEmpty().ifBlank { "download" }
                        val mimeType = call.argument<String>("mimeType")
                        val totalSizeHint = call.argument<Number>("totalSizeHint")?.toLong() ?: 0L
                        val authCookie = call.argument<String>("authCookie").orEmpty()
                        val authToken = call.argument<String>("authToken").orEmpty()
                        val jobId = CloudGuardTransferService.enqueueDownload(
                            context = applicationContext,
                            id = id,
                            url = url,
                            fileId = fileId,
                            isShared = isShared,
                            name = name,
                            mimeType = mimeType,
                            totalSizeHint = totalSizeHint,
                            authCookie = authCookie,
                            authToken = authToken
                        )
                        result.success(jobId)
                    }

                    "cancelTransfer" -> {
                        val jobId = call.argument<String>("jobId").orEmpty()
                        if (jobId.isNotEmpty()) {
                            CloudGuardTransferService.cancelJob(applicationContext, jobId)
                        }
                        result.success(true)
                    }

                    "getActiveTransfers" -> {
                        result.success(CloudGuardTransferService.getActiveSnapshot())
                    }

                    else -> result.notImplemented()
                }
            }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        if (requestCode == RC_POST_NOTIFICATIONS) {
            val pending = pendingNotifPermissionResult
            pendingNotifPermissionResult = null
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED
            try {
                pending?.success(granted)
            } catch (_: Throwable) {
            }
            return
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }

    private fun clearStoredAuthPrefs() {
        try {
            getSharedPreferences(AUTH_PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .apply()
        } catch (_: Throwable) {
        }
    }

    private fun launchGoogleCredentialPicker(
        serverClientId: String,
        filterByAuthorizedAccounts: Boolean,
        result: MethodChannel.Result
    ) {
        val credentialManager = CredentialManager.create(this)
        val googleIdOption = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(filterByAuthorizedAccounts)
            .setServerClientId(serverClientId)
            .setAutoSelectEnabled(false)
            .build()

        val request = GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOption)
            .build()

        val executor = ContextCompat.getMainExecutor(this)
        credentialManager.getCredentialAsync(
            this,
            request,
            null,
            executor,
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(response: GetCredentialResponse) {
                    handleGoogleCredentialResponse(response, result)
                }

                override fun onError(e: GetCredentialException) {
                    if (e is NoCredentialException) {
                        launchExplicitGoogleSignInPicker(
                            credentialManager = credentialManager,
                            serverClientId = serverClientId,
                            result = result
                        )
                        return
                    }
                    reportGoogleCredentialError(e, result)
                }
            }
        )
    }

    private fun launchExplicitGoogleSignInPicker(
        credentialManager: CredentialManager,
        serverClientId: String,
        result: MethodChannel.Result
    ) {
        val signInOption = GetSignInWithGoogleOption.Builder(serverClientId).build()
        val fallbackRequest = GetCredentialRequest.Builder()
            .addCredentialOption(signInOption)
            .build()
        credentialManager.getCredentialAsync(
            this,
            fallbackRequest,
            null,
            ContextCompat.getMainExecutor(this),
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(response: GetCredentialResponse) {
                    handleGoogleCredentialResponse(response, result)
                }

                override fun onError(e: GetCredentialException) {
                    reportGoogleCredentialError(e, result)
                }
            }
        )
    }

    private fun handleGoogleCredentialResponse(
        response: GetCredentialResponse,
        result: MethodChannel.Result
    ) {
        val credential = response.credential
        if (credential is CustomCredential &&
            credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            try {
                val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                result.success(
                    mapOf(
                        "idToken" to googleCred.idToken,
                        "email" to googleCred.id,
                        "displayName" to (googleCred.displayName ?: ""),
                        "photoUrl" to (googleCred.profilePictureUri?.toString() ?: "")
                    )
                )
            } catch (parseErr: GoogleIdTokenParsingException) {
                result.error(
                    "CONFIGURATION_ERROR",
                    parseErr.message ?: "Failed to parse Google ID token",
                    null
                )
            }
        } else {
            result.error(
                "CONFIGURATION_ERROR",
                "Unexpected credential type: ${credential.type}",
                null
            )
        }
    }

    private fun reportGoogleCredentialError(
        e: GetCredentialException,
        result: MethodChannel.Result
    ) {
        val code = when (e) {
            is GetCredentialCancellationException -> "CANCELED"
            is NoCredentialException -> "NO_CREDENTIAL"
            is GetCredentialProviderConfigurationException -> "CONFIGURATION_ERROR"
            else -> "GOOGLE_SIGN_IN_FAILED"
        }
        result.error(code, e.message ?: code, null)
    }

    private fun handleShareIntentIfPresent(intent: Intent?, emitToFlutter: Boolean) {
        if (intent == null) return
        val action = intent.action ?: return
        if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return
        if (intent.getBooleanExtra(EXTRA_SHARE_HANDLED, false)) return
        intent.putExtra(EXTRA_SHARE_HANDLED, true)

        if (!emitToFlutter) {
            launchedPurelyFromShare = true
        }

        val streamUris = mutableListOf<Uri>()
        if (action == Intent.ACTION_SEND) {
            val singleUri: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (singleUri != null) {
                streamUris.add(singleUri)
            }
        } else if (action == Intent.ACTION_SEND_MULTIPLE) {
            val multiUris: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            }
            if (multiUris != null) {
                streamUris.addAll(multiUris)
            }
        }

        val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty()
        val sharedSubject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty()

        shareExecutor.execute {
            val staged = stageSharedPayload(streamUris, sharedText, sharedSubject)
            if (staged.isEmpty()) return@execute

            var emitted = false
            if (emitToFlutter && shareChannel != null) {
                mainHandler.post {
                    try {
                        val ch = shareChannel
                        if (ch != null) {
                            ch.invokeMethod("onSharedFilesReceived", staged)
                        } else {
                            synchronized(pendingShareLock) {
                                pendingSharedFiles = staged
                            }
                        }
                    } catch (_: Throwable) {
                        synchronized(pendingShareLock) {
                            pendingSharedFiles = staged
                        }
                    }
                }
                emitted = true
            }
            if (!emitted) {
                synchronized(pendingShareLock) {
                    pendingSharedFiles = staged
                }
            }
        }
    }

    private fun stageSharedPayload(
        uris: List<Uri>,
        sharedText: String,
        sharedSubject: String
    ): List<Map<String, Any>> {
        val stagingDir = File(applicationContext.cacheDir, SHARE_STAGING_DIR).apply {
            if (!exists()) mkdirs()
        }
        // Clean up abandoned staging files older than 12 hours
        val cutoff = System.currentTimeMillis() - 12L * 60L * 60L * 1000L
        try {
            stagingDir.listFiles()?.forEach { f ->
                if (f.lastModified() < cutoff) {
                    try { f.deleteRecursively() } catch (_: Throwable) {}
                }
            }
        } catch (_: Throwable) {}

        val out = mutableListOf<Map<String, Any>>()

        if (uris.isNotEmpty()) {
            for ((index, uri) in uris.withIndex()) {
                try {
                    val meta = queryUriMetadata(uri, "shared_file_${index + 1}")
                    var displayName = meta.first
                    val mime = meta.second
                    if (!displayName.contains('.') && mime.contains('/') && mime != "application/octet-stream") {
                        val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime)
                        if (!ext.isNullOrBlank()) {
                            displayName = "$displayName.$ext"
                        }
                    }
                    val safeName = displayName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                        .ifBlank { "shared_${index + 1}" }
                    val uid = UUID.randomUUID().toString()
                    val destFile = File(stagingDir, "${uid}_${safeName}")
                    var copied = false
                    contentResolver.openInputStream(uri)?.use { input ->
                        FileOutputStream(destFile).use { output ->
                            input.copyTo(output, 64 * 1024)
                            output.flush()
                        }
                        copied = destFile.exists() && destFile.length() > 0L
                    }
                    if (copied) {
                        out.add(
                            mapOf(
                                "id" to uid,
                                "path" to destFile.absolutePath,
                                "name" to displayName,
                                "mimeType" to mime,
                                "size" to destFile.length()
                            )
                        )
                    } else {
                        try { destFile.delete() } catch (_: Throwable) {}
                    }
                } catch (_: Throwable) {
                }
            }
        } else if (sharedText.isNotBlank()) {
            try {
                val base = sharedSubject.ifBlank { "Shared note ${System.currentTimeMillis()}" }
                val cleanBase = base.replace(Regex("[\\\\/:*?\"<>|]"), "_").take(50).trim()
                    .ifBlank { "Shared_note" }
                val fileName = if (cleanBase.lowercase().endsWith(".txt")) cleanBase else "$cleanBase.txt"
                val uid = UUID.randomUUID().toString()
                val destFile = File(stagingDir, "${uid}_${fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")}")
                destFile.writeText(sharedText, Charsets.UTF_8)
                if (destFile.exists() && destFile.length() > 0L) {
                    out.add(
                        mapOf(
                            "id" to uid,
                            "path" to destFile.absolutePath,
                            "name" to fileName,
                            "mimeType" to "text/plain",
                            "size" to destFile.length()
                        )
                    )
                }
            } catch (_: Throwable) {
            }
        }

        return out
    }

    private fun clearShareStagingFiles(paths: List<String>?) {
        val stagingDir = File(applicationContext.cacheDir, SHARE_STAGING_DIR)
        try {
            if (paths == null) {
                if (stagingDir.exists()) {
                    stagingDir.listFiles()?.forEach { f ->
                        try { f.deleteRecursively() } catch (_: Throwable) {}
                    }
                }
            } else {
                for (p in paths) {
                    val f = File(p)
                    if (f.absolutePath.startsWith(stagingDir.absolutePath) && f.exists()) {
                        try { f.delete() } catch (_: Throwable) {}
                    }
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun launchWebViewFileChooser(
        allowMultiple: Boolean,
        isDirectory: Boolean,
        isCaptureEnabled: Boolean,
        acceptTypes: List<String>,
        result: MethodChannel.Result
    ) {
        pendingFilePickerResult?.let { previous ->
            pendingFilePickerResult = null
            try {
                previous.success(emptyList<Map<String, Any>>())
            } catch (_: Throwable) {
            }
        }
        cleanupPendingCameraTempFiles(onlyDelete = false)

        pendingFilePickerResult = result

        if (isDirectory) {
            try {
                val treeIntent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                startActivityForResult(treeIntent, RC_PICK_WEBVIEW_DIRECTORY)
            } catch (_: Throwable) {
                pendingFilePickerResult = null
                result.success(emptyList<Map<String, Any>>())
            }
            return
        }

        val normalizedMimes = normalizeAcceptMimeTypes(acceptTypes)
        val hasWildcard = acceptTypes.any { it.trim() == "*/*" }

        val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            if (allowMultiple) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
            if (!hasWildcard && normalizedMimes.isNotEmpty()) {
                putExtra(Intent.EXTRA_MIME_TYPES, normalizedMimes.toTypedArray())
            }
        }

        val initialIntents = mutableListOf<Intent>()
        val cameraDir = File(applicationContext.cacheDir, "camera_tmp").apply {
            if (!exists()) mkdirs()
        }
        cleanupStaleCameraDirFiles(cameraDir)
        val authority = "${packageName}.fileprovider"

        val allowsImage = normalizedMimes.isEmpty() ||
            normalizedMimes.any { it.startsWith("image/") }
        val allowsVideo = normalizedMimes.isEmpty() ||
            normalizedMimes.any { it.startsWith("video/") }

        if (allowsImage) {
            try {
                val imgFile = File(cameraDir, "capture_${System.currentTimeMillis()}.jpg")
                val imgUri = FileProvider.getUriForFile(this, authority, imgFile)
                val imgIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, imgUri)
                    clipData = ClipData.newRawUri("", imgUri)
                    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                if (imgIntent.resolveActivity(packageManager) != null) {
                    pendingCameraImageFile = imgFile
                    pendingCameraImageUri = imgUri
                    initialIntents.add(imgIntent)
                }
            } catch (_: Throwable) {
            }
        }

        if (allowsVideo) {
            try {
                val vidFile = File(cameraDir, "capture_${System.currentTimeMillis()}.mp4")
                val vidUri = FileProvider.getUriForFile(this, authority, vidFile)
                val vidIntent = Intent(MediaStore.ACTION_VIDEO_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, vidUri)
                    clipData = ClipData.newRawUri("", vidUri)
                    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                if (vidIntent.resolveActivity(packageManager) != null) {
                    pendingCameraVideoFile = vidFile
                    pendingCameraVideoUri = vidUri
                    initialIntents.add(vidIntent)
                }
            } catch (_: Throwable) {
            }
        }

        try {
            if (isCaptureEnabled && initialIntents.size == 1) {
                startActivityForResult(initialIntents[0], RC_PICK_WEBVIEW_FILES)
                return
            }
            val chooserIntent = Intent.createChooser(contentIntent, "Select files")
            if (initialIntents.isNotEmpty()) {
                chooserIntent.putExtra(
                    Intent.EXTRA_INITIAL_INTENTS,
                    initialIntents.toTypedArray()
                )
            }
            startActivityForResult(chooserIntent, RC_PICK_WEBVIEW_FILES)
        } catch (_: Throwable) {
            cleanupPendingCameraTempFiles(onlyDelete = true)
            pendingFilePickerResult = null
            result.success(emptyList<Map<String, Any>>())
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == RC_PICK_WEBVIEW_FILES) {
            val pending = pendingFilePickerResult
            pendingFilePickerResult = null
            val camImgFile = pendingCameraImageFile
            val camImgUri = pendingCameraImageUri
            val camVidFile = pendingCameraVideoFile
            val camVidUri = pendingCameraVideoUri
            pendingCameraImageFile = null
            pendingCameraImageUri = null
            pendingCameraVideoFile = null
            pendingCameraVideoUri = null

            if (pending == null) {
                super.onActivityResult(requestCode, resultCode, data)
                return
            }

            if (resultCode != Activity.RESULT_OK) {
                try { camImgFile?.delete() } catch (_: Throwable) {}
                try { camVidFile?.delete() } catch (_: Throwable) {}
                pending.success(emptyList<Map<String, Any>>())
                return
            }

            val uris = LinkedHashSet<Uri>()
            val clipData = data?.clipData
            if (clipData != null && clipData.itemCount > 0) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i)?.uri?.let { uris.add(it) }
                }
            } else {
                data?.data?.let { uris.add(it) }
            }

            if (uris.isEmpty()) {
                if (camImgFile != null && camImgFile.exists() && camImgFile.length() > 0L && camImgUri != null) {
                    uris.add(camImgUri)
                } else if (camVidFile != null && camVidFile.exists() && camVidFile.length() > 0L && camVidUri != null) {
                    uris.add(camVidUri)
                }
            }

            if (camImgUri == null || !uris.contains(camImgUri)) {
                try { camImgFile?.delete() } catch (_: Throwable) {}
            }
            if (camVidUri == null || !uris.contains(camVidUri)) {
                try { camVidFile?.delete() } catch (_: Throwable) {}
            }

            if (uris.isEmpty()) {
                pending.success(emptyList<Map<String, Any>>())
                return
            }

            val grantFlags = data?.flags ?: 0
            bgExecutor.execute {
                val items = uris.mapIndexed { idx, uri ->
                    if ((grantFlags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) {
                        try {
                            contentResolver.takePersistableUriPermission(
                                uri,
                                Intent.FLAG_GRANT_READ_URI_PERMISSION
                            )
                        } catch (_: Throwable) {
                        }
                    }
                    val meta = queryUriMetadata(uri, "file_$idx")
                    mapOf(
                        "uri" to uri.toString(),
                        "name" to meta.first,
                        "mimeType" to meta.second,
                        "size" to meta.third,
                        "relativePath" to ""
                    )
                }
                mainHandler.post {
                    pending.success(items)
                }
            }
            return
        }

        if (requestCode == RC_PICK_WEBVIEW_DIRECTORY) {
            val pending = pendingFilePickerResult
            pendingFilePickerResult = null
            if (pending == null) {
                super.onActivityResult(requestCode, resultCode, data)
                return
            }
            val treeUri = if (resultCode == Activity.RESULT_OK) data?.data else null
            if (treeUri == null) {
                pending.success(emptyList<Map<String, Any>>())
                return
            }
            bgExecutor.execute {
                try {
                    contentResolver.takePersistableUriPermission(
                        treeUri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (_: Throwable) {
                }
                val collected = collectTreeDocuments(treeUri)
                mainHandler.post {
                    pending.success(collected)
                }
            }
            return
        }

        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun normalizeAcceptMimeTypes(acceptTypes: List<String>): List<String> {
        if (acceptTypes.isEmpty()) return emptyList()
        val out = LinkedHashSet<String>()
        val mimeMap = MimeTypeMap.getSingleton()
        for (raw in acceptTypes) {
            for (part in raw.split(',')) {
                val trimmed = part.trim().lowercase()
                if (trimmed.isEmpty() || trimmed == "*/*" || trimmed == "*") continue
                if (trimmed.startsWith('.')) {
                    val ext = trimmed.substring(1)
                    val resolved = when (ext) {
                        "heic" -> "image/heic"
                        "heif" -> "image/heif"
                        "webp" -> "image/webp"
                        "mkv" -> "video/x-matroska"
                        else -> mimeMap.getMimeTypeFromExtension(ext)
                    }
                    if (!resolved.isNullOrBlank()) out.add(resolved)
                } else if (trimmed.contains('/')) {
                    out.add(trimmed)
                }
            }
        }
        return out.toList()
    }

    private fun queryUriMetadata(uri: Uri, fallbackName: String): Triple<String, String, Long> {
        var displayName = ""
        var fileSize = 0L
        try {
            contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0) {
                        displayName = cursor.getString(nameIdx)?.trim().orEmpty()
                    }
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        fileSize = cursor.getLong(sizeIdx)
                    }
                }
            }
        } catch (_: Throwable) {
        }
        if (displayName.isEmpty()) {
            displayName = uri.lastPathSegment?.substringAfterLast('/')?.trim().orEmpty()
        }
        if (displayName.isEmpty()) {
            displayName = fallbackName
        }
        val resolverMime = try {
            contentResolver.getType(uri)?.trim().orEmpty()
        } catch (_: Throwable) {
            ""
        }
        val resolvedMime = if (resolverMime.isNotEmpty() && resolverMime != "application/octet-stream") {
            resolverMime
        } else {
            resolveMimeType(displayName, resolverMime.ifEmpty { null })
        }
        return Triple(displayName, resolvedMime, fileSize)
    }

    private fun collectTreeDocuments(treeUri: Uri): List<Map<String, Any>> {
        val results = mutableListOf<Map<String, Any>>()
        val rootDocId = try {
            DocumentsContract.getTreeDocumentId(treeUri)
        } catch (_: Throwable) {
            return results
        }
        val rootDocUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootDocId)
        val rootName = queryUriMetadata(rootDocUri, "Folder").first.ifEmpty { "Folder" }

        val queue = ArrayDeque<Pair<String, String>>()
        queue.add(rootDocId to rootName)

        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        )

        while (queue.isNotEmpty() && results.size < 5000) {
            val (parentDocId, currentRelDir) = queue.removeFirst()
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
            try {
                contentResolver.query(childrenUri, projection, null, null, null)?.use { cursor ->
                    val idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID)
                    val nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME)
                    val mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE)
                    val sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE)
                    while (cursor.moveToNext() && results.size < 5000) {
                        val docId = if (idIdx >= 0) cursor.getString(idIdx) else null
                        val name = if (nameIdx >= 0) cursor.getString(nameIdx) else null
                        if (docId.isNullOrBlank() || name.isNullOrBlank()) continue
                        val mime = if (mimeIdx >= 0) cursor.getString(mimeIdx).orEmpty() else ""
                        val size = if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) cursor.getLong(sizeIdx) else 0L
                        val relPath = "$currentRelDir/$name"
                        if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                            queue.add(docId to relPath)
                        } else {
                            val fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId)
                            val effectiveMime = resolveMimeType(name, mime.ifEmpty { null })
                            results.add(
                                mapOf(
                                    "uri" to fileUri.toString(),
                                    "name" to name,
                                    "mimeType" to effectiveMime,
                                    "size" to size,
                                    "relativePath" to relPath
                                )
                            )
                        }
                    }
                }
            } catch (_: Throwable) {
            }
        }
        return results
    }

    private fun cleanupPendingCameraTempFiles(onlyDelete: Boolean) {
        if (onlyDelete) {
            try { pendingCameraImageFile?.delete() } catch (_: Throwable) {}
            try { pendingCameraVideoFile?.delete() } catch (_: Throwable) {}
        }
        pendingCameraImageFile = null
        pendingCameraImageUri = null
        pendingCameraVideoFile = null
        pendingCameraVideoUri = null
    }

    private fun cleanupStaleCameraDirFiles(cameraDir: File) {
        val cutoff = System.currentTimeMillis() - 2L * 60L * 60L * 1000L
        try {
            cameraDir.listFiles()?.forEach { file ->
                if (file.lastModified() < cutoff) {
                    try { file.delete() } catch (_: Throwable) {}
                }
            }
        } catch (_: Throwable) {
        }
    }

    private fun saveFileToCloudGuardDownloads(
        fileName: String,
        rawMimeType: String?,
        tempFilePath: String
    ): Map<String, String>? {
        val sourceFile = File(tempFilePath)
        if (!sourceFile.exists()) return null

        val resolvedMime = resolveMimeType(fileName, rawMimeType)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, resolvedMime)
                put(
                    MediaStore.MediaColumns.RELATIVE_PATH,
                    "${Environment.DIRECTORY_DOWNLOADS}/CloudGuard"
                )
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            val resolver = applicationContext.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: return null

            return try {
                resolver.openOutputStream(uri)?.use { outStream ->
                    FileInputStream(sourceFile).use { inStream ->
                        inStream.copyTo(outStream)
                    }
                    outStream.flush()
                } ?: run {
                    resolver.delete(uri, null, null)
                    return null
                }

                val publishValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                resolver.update(uri, publishValues, null, null)

                mapOf(
                    "uri" to uri.toString(),
                    "displayPath" to "Download/CloudGuard/$fileName",
                    "mimeType" to resolvedMime
                )
            } catch (err: Throwable) {
                try {
                    resolver.delete(uri, null, null)
                } catch (_: Throwable) {
                }
                throw err
            }
        } else {
            @Suppress("DEPRECATION")
            val downloadsRoot = Environment.getExternalStoragePublicDirectory(
                Environment.DIRECTORY_DOWNLOADS
            )
            val targetDir = File(downloadsRoot, "CloudGuard")
            if (!targetDir.exists()) {
                targetDir.mkdirs()
            }
            val destFile = resolveUniqueDestFile(targetDir, fileName)
            FileInputStream(sourceFile).use { inStream ->
                FileOutputStream(destFile).use { outStream ->
                    inStream.copyTo(outStream)
                    outStream.flush()
                }
            }
            MediaScannerConnection.scanFile(
                applicationContext,
                arrayOf(destFile.absolutePath),
                arrayOf(resolvedMime),
                null
            )
            return mapOf(
                "uri" to Uri.fromFile(destFile).toString(),
                "displayPath" to "Download/CloudGuard/${destFile.name}",
                "mimeType" to resolvedMime
            )
        }
    }

    private fun resolveUniqueDestFile(dir: File, fileName: String): File {
        var candidate = File(dir, fileName)
        if (!candidate.exists()) return candidate
        val dot = fileName.lastIndexOf('.')
        val base = if (dot > 0) fileName.substring(0, dot) else fileName
        val ext = if (dot > 0) fileName.substring(dot) else ""
        var index = 1
        while (candidate.exists() && index < 1000) {
            candidate = File(dir, "$base ($index)$ext")
            index++
        }
        return candidate
    }

    private fun resolveMimeType(fileName: String, rawMime: String?): String {
        val cleaned = rawMime?.substringBefore(';')?.trim()?.lowercase()
        if (!cleaned.isNullOrBlank() && cleaned != "application/octet-stream") {
            return cleaned
        }
        val ext = fileName.substringAfterLast('.', "").lowercase()
        if (ext.isNotEmpty()) {
            val fromMap = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
            if (!fromMap.isNullOrBlank()) return fromMap
            when (ext) {
                "heic" -> return "image/heic"
                "heif" -> return "image/heif"
                "webp" -> return "image/webp"
                "pdf" -> return "application/pdf"
            }
        }
        return "application/octet-stream"
    }

    private fun openSavedUri(uriString: String, mimeType: String?): Boolean {
        return try {
            val uri = Uri.parse(uriString)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, mimeType?.takeIf { it.isNotBlank() } ?: "*/*")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }

    /**
     * Launches external UPI PSP apps or `intent://` deep links from Cashfree checkout.
     */
    private fun launchUpiIntent(url: String): Boolean {
        val trimmed = url.trim()
        if (trimmed.isEmpty()) return false
        val lower = trimmed.lowercase()

        if (lower.startsWith("intent://")) {
            return try {
                val intent = Intent.parseUri(trimmed, Intent.URI_INTENT_SCHEME).apply {
                    component = null
                    addCategory(Intent.CATEGORY_BROWSABLE)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                try {
                    startActivity(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    val dataUri = intent.data
                    var handled = false
                    if (dataUri != null) {
                        handled = try {
                            val genericViewIntent = Intent(Intent.ACTION_VIEW, dataUri).apply {
                                addCategory(Intent.CATEGORY_BROWSABLE)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            startActivity(genericViewIntent)
                            true
                        } catch (_: Throwable) {
                            false
                        }
                    }
                    if (!handled) {
                        val fallbackUrl = intent.getStringExtra("browser_fallback_url")?.trim()
                        if (!fallbackUrl.isNullOrEmpty()) {
                            handled = try {
                                val fallbackIntent = Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl)).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                                startActivity(fallbackIntent)
                                true
                            } catch (_: Throwable) {
                                false
                            }
                        }
                    }
                    handled
                }
            } catch (_: Throwable) {
                false
            }
        }

        val isUpiScheme = lower.startsWith("upi://") ||
            lower.startsWith("tez://") ||
            lower.startsWith("gpay://") ||
            lower.startsWith("phonepe://") ||
            lower.startsWith("paytmmp://") ||
            lower.startsWith("paytm://") ||
            lower.startsWith("bhim://") ||
            lower.startsWith("credpay://") ||
            lower.startsWith("navi://")
        if (!isUpiScheme) return false

        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: Throwable) {
            false
        }
    }

    /**
     * Launches external URIs (`mailto:`, `tel:`, `sms:`, `intent://`, etc.) safely on Android.
     */
    private fun launchExternalUri(url: String): Boolean {
        val trimmed = url.trim()
        if (trimmed.isEmpty()) return false

        if (launchUpiIntent(trimmed)) return true

        val uri = try {
            Uri.parse(trimmed)
        } catch (_: Throwable) {
            return false
        }
        val scheme = (uri.scheme ?: "").lowercase()
        if (scheme.isEmpty()) return false

        return try {
            val primaryIntent = when (scheme) {
                "mailto" -> Intent(Intent.ACTION_SENDTO, uri)
                "tel" -> Intent(Intent.ACTION_DIAL, uri)
                else -> Intent(Intent.ACTION_VIEW, uri)
            }.apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                startActivity(primaryIntent)
                true
            } catch (_: ActivityNotFoundException) {
                if (scheme == "mailto") {
                    val viewFallback = Intent(Intent.ACTION_VIEW, uri).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(viewFallback)
                    true
                } else {
                    false
                }
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun handlePaymentReturnIntent(intent: Intent?, emitToFlutter: Boolean) {
        val data = intent?.data ?: return
        val scheme = (data.scheme ?: "").lowercase()
        val host = (data.host ?: "").lowercase()
        if (scheme != "cloudguard" || host != "payment-return") return
        val orderId = (data.getQueryParameter("order_id")
            ?: data.getQueryParameter("orderId")
            ?: "").trim()
        if (emitToFlutter && downloadsChannel != null) {
            mainHandler.post {
                downloadsChannel?.invokeMethod(
                    "onPaymentReturn",
                    mapOf("orderId" to orderId)
                )
            }
        } else {
            pendingPaymentReturnOrderId = orderId
        }
    }

    private fun registerCheckoutSessionUrl(
        paymentSessionId: String,
        environment: String,
        orderId: String
    ): String {
        val port = ensureVideoProxyServerStarted()
        val token = "cf_${System.currentTimeMillis()}_${UUID.randomUUID().toString().replace("-", "").take(12)}"
        val envNormalized = if (environment.equals("sandbox", ignoreCase = true)) "sandbox" else "production"
        checkoutSessionTargets[token] = CheckoutSessionTarget(
            paymentSessionId = paymentSessionId,
            environment = envNormalized,
            orderId = orderId
        )
        if (checkoutSessionTargets.size > 16) {
            val staleKey = checkoutSessionTargets.keys.firstOrNull { it != token }
            if (staleKey != null) {
                checkoutSessionTargets.remove(staleKey)
            }
        }
        return "http://127.0.0.1:$port/cf-checkout/$token"
    }

    private fun openCheckoutCustomTab(
        explicitUrl: String,
        paymentSessionId: String,
        environment: String,
        orderId: String
    ): Boolean {
        val targetUrl = when {
            explicitUrl.startsWith("https://", ignoreCase = true) ||
                explicitUrl.startsWith("http://", ignoreCase = true) -> explicitUrl
            paymentSessionId.isNotBlank() ->
                registerCheckoutSessionUrl(paymentSessionId, environment, orderId)
            else -> return false
        }

        return try {
            val darkParams = CustomTabColorSchemeParams.Builder()
                .setToolbarColor(Color.parseColor("#09090B"))
                .setNavigationBarColor(Color.parseColor("#09090B"))
                .setSecondaryToolbarColor(Color.parseColor("#141414"))
                .build()
            val customTabsIntent = CustomTabsIntent.Builder()
                .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
                .setDefaultColorSchemeParams(darkParams)
                .setUrlBarHidingEnabled(true)
                .setShowTitle(false)
                .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                .build()
            customTabsIntent.intent.addFlags(Intent.FLAG_ACTIVITY_NO_HISTORY)

            val uri = Uri.parse(targetUrl)
            val chromeProbe = Intent(Intent.ACTION_VIEW, uri).apply {
                setPackage("com.android.chrome")
            }
            if (chromeProbe.resolveActivity(packageManager) != null) {
                customTabsIntent.intent.setPackage("com.android.chrome")
            }
            customTabsIntent.launchUrl(this, uri)
            true
        } catch (_: Throwable) {
            try {
                val fallback = Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_HISTORY)
                }
                startActivity(fallback)
                true
            } catch (_: Throwable) {
                false
            }
        }
    }

    private fun printActiveWebView(jobName: String): Boolean {
        val webView = findWebView(window?.decorView) ?: return false
        val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return false
        val adapter = webView.createPrintDocumentAdapter(jobName)
        printManager.print(jobName, adapter, PrintAttributes.Builder().build())
        return true
    }

    private fun attachWebViewMixedContentWatcher() {
        val decorView = window?.decorView ?: return
        val listener = ViewTreeObserver.OnGlobalLayoutListener {
            configureAllWebViews(decorView)
        }
        webViewLayoutListener = listener
        decorView.viewTreeObserver.addOnGlobalLayoutListener(listener)
        configureAllWebViews(decorView)
    }

    private fun configureAllWebViews(view: View?) {
        if (view is WebView) {
            val id = System.identityHashCode(view)
            if (configuredWebViewIds.add(id)) {
                view.setLayerType(View.LAYER_TYPE_HARDWARE, null)
                view.isVerticalScrollBarEnabled = true
                view.isScrollbarFadingEnabled = true
                view.scrollBarStyle = View.SCROLLBARS_INSIDE_OVERLAY
                view.settings.domStorageEnabled = true
                view.settings.databaseEnabled = true
                view.settings.javaScriptEnabled = true
                view.settings.javaScriptCanOpenWindowsAutomatically = true
                view.settings.setSupportMultipleWindows(false)
                view.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                view.settings.setSupportZoom(false)
                view.settings.builtInZoomControls = false
                view.settings.displayZoomControls = false
                val ua = view.settings.userAgentString
                if (!ua.isNullOrEmpty()) {
                    var cleaned = ua
                        .replace(Regex(""";\s*wv(?=\)|\b|;)""", RegexOption.IGNORE_CASE), "")
                        .replace(Regex("""\bVersion/\d+(?:\.\d+)*\s*""", RegexOption.IGNORE_CASE), "")
                        .replace(Regex("""\s{2,}"""), " ")
                        .trim()
                    if (cleaned.isEmpty() || cleaned.contains("; wv", ignoreCase = true)) {
                        cleaned = MOBILE_BROWSER_UA
                    }
                    if (!cleaned.contains("CloudGuardApp/", ignoreCase = true)) {
                        cleaned = "$cleaned CloudGuardApp/1.0.0"
                    }
                    if (cleaned != ua) {
                        view.settings.userAgentString = cleaned
                    }
                }
                try {
                    val cm = CookieManager.getInstance()
                    cm.setAcceptCookie(true)
                    cm.setAcceptThirdPartyCookies(view, true)
                } catch (_: Throwable) {
                }
            }
            return
        }
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) {
                configureAllWebViews(view.getChildAt(i))
            }
        }
    }

    private fun loadLauncherIconPngBytes(): ByteArray? {
        return try {
            val drawable = try {
                packageManager.getApplicationIcon(applicationInfo)
            } catch (_: Throwable) {
                ContextCompat.getDrawable(this, R.mipmap.ic_launcher)
            } ?: return null
            val size = 256
            val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            drawable.setBounds(0, 0, size, size)
            drawable.draw(canvas)
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            bitmap.recycle()
            out.toByteArray()
        } catch (_: Throwable) {
            null
        }
    }

    private fun wakeEmbeddedWebViews(view: View? = window?.decorView) {
        if (view == null) return
        if (view is WebView) {
            try {
                val cookieManager = CookieManager.getInstance()
                cookieManager.setAcceptCookie(true)
                cookieManager.setAcceptThirdPartyCookies(view, true)
            } catch (_: Throwable) {
            }
            try {
                view.onResume()
            } catch (_: Throwable) {
            }
            try {
                view.resumeTimers()
            } catch (_: Throwable) {
            }
            try {
                view.postInvalidate()
                view.requestLayout()
            } catch (_: Throwable) {
            }
            try {
                (view.parent as? View)?.postInvalidate()
            } catch (_: Throwable) {
            }
            return
        }
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) {
                wakeEmbeddedWebViews(view.getChildAt(i))
            }
        }
    }

    private fun findWebView(view: View?): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) {
                val found = findWebView(view.getChildAt(i))
                if (found != null) return found
            }
        }
        return null
    }

    private fun isValidRasterImageFile(file: File): Boolean {
        if (!file.exists() || file.length() <= 64L) return false
        if (!hasSupportedImageMagicBytes(file)) return false
        return try {
            val bounds = BitmapFactory.Options().apply {
                inJustDecodeBounds = true
            }
            BitmapFactory.decodeFile(file.absolutePath, bounds)
            bounds.outWidth > 0 && bounds.outHeight > 0
        } catch (_: Throwable) {
            false
        }
    }

    private fun hasSupportedImageMagicBytes(file: File): Boolean {
        if (!file.exists() || file.length() < 12L) return false
        return try {
            val head = ByteArray(12)
            val n = FileInputStream(file).use { it.read(head) }
            if (n < 4) return false
            val b0 = head[0].toInt() and 0xFF
            val b1 = head[1].toInt() and 0xFF
            val b2 = head[2].toInt() and 0xFF
            val b3 = head[3].toInt() and 0xFF
            val isJpeg = b0 == 0xFF && b1 == 0xD8 && b2 == 0xFF
            val isPng = b0 == 0x89 && b1 == 0x50 && b2 == 0x4E && b3 == 0x47
            val isGif = b0 == 0x47 && b1 == 0x49 && b2 == 0x46 && b3 == 0x38
            val isWebp = n >= 12 &&
                b0 == 0x52 && b1 == 0x49 && b2 == 0x46 && b3 == 0x46 &&
                (head[8].toInt() and 0xFF) == 0x57 &&
                (head[9].toInt() and 0xFF) == 0x45 &&
                (head[10].toInt() and 0xFF) == 0x42 &&
                (head[11].toInt() and 0xFF) == 0x50
            isJpeg || isPng || isGif || isWebp
        } catch (_: Throwable) {
            false
        }
    }

    private fun applyExifOrientation(filePath: String, src: Bitmap): Bitmap {
        return try {
            val exif = ExifInterface(filePath)
            val orientation = exif.getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            )
            val matrix = Matrix()
            when (orientation) {
                ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
                ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
                ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.preScale(-1f, 1f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.preScale(1f, -1f)
                ExifInterface.ORIENTATION_TRANSPOSE -> {
                    matrix.postRotate(90f)
                    matrix.preScale(-1f, 1f)
                }
                ExifInterface.ORIENTATION_TRANSVERSE -> {
                    matrix.postRotate(270f)
                    matrix.preScale(-1f, 1f)
                }
                else -> return src
            }
            val rotated = Bitmap.createBitmap(src, 0, 0, src.width, src.height, matrix, true)
            if (rotated !== src) {
                src.recycle()
            }
            rotated
        } catch (_: Throwable) {
            src
        }
    }

    private fun prepareLightboxImageFile(inputPath: String, outputPath: String): String? {
        val inFile = File(inputPath)
        if (!inFile.exists() || inFile.length() <= 0L) return null

        var bitmap: Bitmap? = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            bitmap = try {
                val source = ImageDecoder.createSource(inFile)
                ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    val width = info.size.width
                    val height = info.size.height
                    val longest = max(width, height)
                    if (longest > MAX_LIGHTBOX_EDGE && longest > 0) {
                        val scale = MAX_LIGHTBOX_EDGE.toFloat() / longest.toFloat()
                        val targetW = max(1, (width * scale).roundToInt())
                        val targetH = max(1, (height * scale).roundToInt())
                        decoder.setTargetSize(targetW, targetH)
                    }
                }
            } catch (t: Throwable) {
                Log.w("CloudGuardImg", "ImageDecoder failed, falling back to BitmapFactory: ${t.message}")
                null
            }
        }

        if (bitmap == null) {
            bitmap = try {
                val boundsOpts = BitmapFactory.Options().apply {
                    inJustDecodeBounds = true
                }
                BitmapFactory.decodeFile(inFile.absolutePath, boundsOpts)
                if (boundsOpts.outWidth > 0 && boundsOpts.outHeight > 0) {
                    val sampleSize = calculateInSampleSize(
                        boundsOpts.outWidth,
                        boundsOpts.outHeight,
                        MAX_LIGHTBOX_EDGE
                    )
                    val decodeOpts = BitmapFactory.Options().apply {
                        inSampleSize = sampleSize
                        inPreferredConfig = Bitmap.Config.ARGB_8888
                    }
                    val decoded = BitmapFactory.decodeFile(inFile.absolutePath, decodeOpts)
                    if (decoded != null) {
                        val oriented = applyExifOrientation(inFile.absolutePath, decoded)
                        val scaled = scaleBitmapProportionally(oriented, MAX_LIGHTBOX_EDGE)
                        if (scaled !== oriented) {
                            oriented.recycle()
                        }
                        scaled
                    } else {
                        null
                    }
                } else {
                    null
                }
            } catch (t: Throwable) {
                Log.w("CloudGuardImg", "BitmapFactory decode failed: ${t.message}")
                null
            }
        }

        val outFile = File(outputPath)
        outFile.parentFile?.mkdirs()
        val outTmp = File(
            outFile.parentFile ?: cacheDir,
            "${outFile.name}.${System.nanoTime()}.out.tmp"
        )

        if (bitmap == null) {
            if (isValidRasterImageFile(inFile)) {
                return try {
                    inFile.copyTo(outTmp, overwrite = true)
                    if (!isValidRasterImageFile(outTmp)) {
                        if (outTmp.exists()) outTmp.delete()
                        return null
                    }
                    if (outFile.exists()) outFile.delete()
                    if (!outTmp.renameTo(outFile)) {
                        outTmp.copyTo(outFile, overwrite = true)
                    }
                    if (isValidRasterImageFile(outFile)) outFile.absolutePath else null
                } catch (_: Throwable) {
                    null
                } finally {
                    if (outTmp.exists()) outTmp.delete()
                }
            }
            return null
        }

        return try {
            val encodedOk = FileOutputStream(outTmp).use { fos ->
                val ok = bitmap.compress(Bitmap.CompressFormat.JPEG, LIGHTBOX_JPEG_QUALITY, fos)
                fos.flush()
                ok
            }
            if (!encodedOk || !isValidRasterImageFile(outTmp)) {
                return null
            }
            if (outFile.exists()) outFile.delete()
            if (!outTmp.renameTo(outFile)) {
                outTmp.copyTo(outFile, overwrite = true)
            }
            if (isValidRasterImageFile(outFile)) outFile.absolutePath else null
        } finally {
            if (outTmp.exists()) outTmp.delete()
            if (!bitmap.isRecycled) {
                bitmap.recycle()
            }
        }
    }

    private fun decodeHeicFileToJpeg(inputPath: String, outputPath: String): String? {
        val inFile = File(inputPath)
        if (!inFile.exists()) return null

        var bitmap: Bitmap? = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            bitmap = try {
                val source = ImageDecoder.createSource(inFile)
                ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    val width = info.size.width
                    val height = info.size.height
                    val longest = max(width, height)
                    if (longest > MAX_LIGHTBOX_EDGE && longest > 0) {
                        val scale = MAX_LIGHTBOX_EDGE.toFloat() / longest.toFloat()
                        val targetW = max(1, (width * scale).roundToInt())
                        val targetH = max(1, (height * scale).roundToInt())
                        decoder.setTargetSize(targetW, targetH)
                    }
                }
            } catch (t: Throwable) {
                Log.w("CloudGuardImg", "ImageDecoder HEIC fallback to BitmapFactory: ${t.message}")
                null
            }
        }

        if (bitmap == null) {
            val boundsOpts = BitmapFactory.Options().apply {
                inJustDecodeBounds = true
            }
            BitmapFactory.decodeFile(inFile.absolutePath, boundsOpts)
            if (boundsOpts.outWidth <= 0 || boundsOpts.outHeight <= 0) {
                return null
            }
            val sampleSize = calculateInSampleSize(
                boundsOpts.outWidth,
                boundsOpts.outHeight,
                MAX_LIGHTBOX_EDGE
            )
            val decodeOpts = BitmapFactory.Options().apply {
                inSampleSize = sampleSize
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            val decoded = BitmapFactory.decodeFile(inFile.absolutePath, decodeOpts)
                ?: return null
            val oriented = applyExifOrientation(inFile.absolutePath, decoded)
            val scaled = scaleBitmapProportionally(oriented, MAX_LIGHTBOX_EDGE)
            if (scaled !== oriented) {
                oriented.recycle()
            }
            bitmap = scaled
        }

        return try {
            val outFile = File(outputPath)
            outFile.parentFile?.mkdirs()
            FileOutputStream(outFile).use { fos ->
                val ok = bitmap.compress(Bitmap.CompressFormat.JPEG, HEIC_JPEG_QUALITY, fos)
                fos.flush()
                if (ok) outFile.absolutePath else null
            }
        } finally {
            if (!bitmap.isRecycled) {
                bitmap.recycle()
            }
        }
    }

    private fun normalizeImageCacheToken(raw: String): String {
        val cleaned = raw.trim()
            .removePrefix("heic_")
            .removePrefix("img_")
        return sanitizeCacheToken(cleaned)
    }

    private fun sanitizeCacheToken(raw: String): String {
        return raw.replace(Regex("[^a-zA-Z0-9._-]"), "_")
    }

    private fun appendHeicChunkToTemp(
        rawTransferId: String,
        base64Chunk: String,
        reset: Boolean
    ) {
        val safeId = sanitizeCacheToken(rawTransferId)
        if (safeId.isBlank()) throw IllegalArgumentException("Empty transferId")

        val tmpDir = File(cacheDir, "heic_tmp")
        if (!tmpDir.exists()) {
            tmpDir.mkdirs()
        }
        val tmpFile = File(tmpDir, "$safeId.heic")
        if (reset && tmpFile.exists()) {
            tmpFile.delete()
        }
        val chunkBytes = Base64.decode(base64Chunk, Base64.DEFAULT)
        FileOutputStream(tmpFile, !reset).use { fos ->
            if (chunkBytes.isNotEmpty()) {
                fos.write(chunkBytes)
            }
            fos.flush()
        }
    }

    private fun decodeHeicTempToCachedJpeg(
        rawTransferId: String,
        rawCacheKey: String
    ): Map<String, Any> {
        val safeId = sanitizeCacheToken(rawTransferId)
        val safeKey = sanitizeCacheToken(rawCacheKey)
        if (safeId.isBlank() || safeKey.isBlank()) {
            throw IllegalArgumentException("Invalid transferId or cacheKey")
        }

        val tmpDir = File(cacheDir, "heic_tmp")
        val tmpHeic = File(tmpDir, "$safeId.heic")
        val mediaDir = getMediaCacheDir()
        val destFileName = when {
            rawCacheKey.startsWith("heic_") -> {
                val rawFileId = sanitizeCacheToken(rawCacheKey.removePrefix("heic_"))
                if (rawFileId.isNotBlank()) "img_$rawFileId.jpg" else "img_$safeKey.jpg"
            }
            rawCacheKey.startsWith("img_") -> {
                val rawFileId = sanitizeCacheToken(rawCacheKey.removePrefix("img_"))
                if (rawFileId.isNotBlank()) "img_$rawFileId.jpg" else "img_$safeKey.jpg"
            }
            else -> "img_$safeKey.jpg"
        }

        val outJpg = File(mediaDir, destFileName)
        val decodeLock = heicDecodeLocks.getOrPut(destFileName) { Any() }

        synchronized(decodeLock) {
            var tempJpg: File? = null
            return try {
                if (!mediaDir.exists()) {
                    mediaDir.mkdirs()
                }
                if (outJpg.exists()) {
                    if (isValidRasterImageFile(outJpg)) {
                        outJpg.setLastModified(System.currentTimeMillis())
                        return mapOf(
                            "jpegPath" to outJpg.absolutePath,
                            "byteLength" to outJpg.length().toInt()
                        )
                    } else {
                        outJpg.delete()
                    }
                }

                if (!tmpHeic.exists() || tmpHeic.length() <= 0L) {
                    throw java.io.FileNotFoundException("Temp HEIC chunk file missing or empty")
                }

                tempJpg = File.createTempFile("heic_out_", ".jpg.tmp", mediaDir)
                val decodedPath = decodeHeicFileToJpeg(tmpHeic.absolutePath, tempJpg.absolutePath)
                    ?: throw IllegalStateException("ImageDecoder/BitmapFactory failed to decode HEIC")
                val decodedFile = File(decodedPath)
                if (!decodedFile.exists() || decodedFile.length() <= 0L) {
                    throw IllegalStateException("Decoded JPEG output is empty")
                }

                enforceUnifiedCacheBudget(extraBytes = decodedFile.length())
                if (!mediaDir.exists()) {
                    mediaDir.mkdirs()
                }
                if (!outJpg.exists() || !isValidRasterImageFile(outJpg)) {
                    if (!decodedFile.exists() || decodedFile.length() <= 0L) {
                        throw IllegalStateException("Decoded JPEG temp output missing before persist")
                    }
                    if (!decodedFile.renameTo(outJpg)) {
                        if (outJpg.exists() && isValidRasterImageFile(outJpg)) {
                            // Another thread persisted a valid copy cleanly
                        } else if (decodedFile.exists()) {
                            decodedFile.copyTo(outJpg, overwrite = true)
                        } else {
                            throw IllegalStateException("Decoded JPEG temp output vanished during persist")
                        }
                    }
                }

                if (!outJpg.exists() || outJpg.length() <= 0L) {
                    throw IllegalStateException("Failed to persist cached JPEG")
                }

                outJpg.setLastModified(System.currentTimeMillis())
                enforceUnifiedCacheBudget()

                mapOf(
                    "jpegPath" to outJpg.absolutePath,
                    "byteLength" to outJpg.length().toInt()
                )
            } finally {
                if (tmpHeic.exists()) tmpHeic.delete()
                if (tempJpg != null && tempJpg.exists()) tempJpg.delete()
                heicDecodeLocks.remove(destFileName, decodeLock)
            }
        }
    }

    private fun readJpegSliceBase64(
        jpegPath: String,
        offset: Int,
        length: Int
    ): String {
        val file = File(jpegPath)
        if (!file.exists() || !file.isFile) {
            throw java.io.FileNotFoundException("Cached JPEG file not found")
        }
        val fileLen = file.length()
        if (offset >= fileLen) {
            return ""
        }
        val toRead = min(length.toLong(), fileLen - offset.toLong()).toInt()
        if (toRead <= 0) {
            return ""
        }
        val buffer = ByteArray(toRead)
        RandomAccessFile(file, "r").use { raf ->
            raf.seek(offset.toLong())
            var totalRead = 0
            while (totalRead < toRead) {
                val r = raf.read(buffer, totalRead, toRead - totalRead)
                if (r < 0) break
                totalRead += r
            }
            return Base64.encodeToString(buffer, 0, totalRead, Base64.NO_WRAP)
        }
    }

    private fun getMediaCacheDir(): File {
        val dir = File(cacheDir, "cg_media_cache")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun computeDynamicCacheLimitBytes(): DynamicCacheBudget {
        val availableBytes = try {
            StatFs(cacheDir.absolutePath).availableBytes
        } catch (_: Throwable) {
            10L * 1024L * 1024L * 1024L
        }

        val gb = 1024L * 1024L * 1024L
        val mb = 1024L * 1024L
        var total = when {
            availableBytes >= 8L * gb -> UNIFIED_CACHE_MAX_BYTES // 300 MB hard ceiling
            else -> 180L * mb                                    // 180 MB on low free storage
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val sm = getSystemService(Context.STORAGE_SERVICE) as? StorageManager
                if (sm != null) {
                    val uuid = sm.getUuidForPath(cacheDir)
                    val quota = sm.getCacheQuotaBytes(uuid)
                    if (quota > 64L * mb && quota < total) {
                        total = quota
                    }
                }
            } catch (_: Throwable) {
            }
        }

        val mediaBytes: Long
        val videoBytes: Long
        when {
            total >= UNIFIED_CACHE_MAX_BYTES -> {
                mediaBytes = MEDIA_DISK_CACHE_MAX_BYTES
                videoBytes = EXO_CACHE_MAX_BYTES
            }
            total >= 180L * mb -> {
                mediaBytes = 115L * mb
                videoBytes = 65L * mb
            }
            else -> {
                mediaBytes = (total * 63L) / 100L
                videoBytes = (total * 37L) / 100L
            }
        }

        return DynamicCacheBudget(
            totalBytes = total,
            mediaBytes = mediaBytes,
            videoBytes = videoBytes,
            webViewBytes = WEBVIEW_CACHE_MAX_BYTES
        )
    }

    private fun pruneDirectoryToCap(dir: File, maxBytes: Long, targetBytes: Long) {
        if (!dir.exists() || !dir.isDirectory) return
        val files = dir.walkTopDown().filter { it.isFile }.toList()
        var total = files.sumOf { it.length() }
        if (total <= maxBytes) return
        val sorted = files.sortedBy { it.lastModified() }
        for (f in sorted) {
            if (total <= targetBytes) break
            val len = f.length()
            if (f.delete()) {
                total -= len
            }
        }
    }

    private fun cleanupLegacyAndDuplicateCaches() {
        try {
            val legacyHeic = File(cacheDir, "heic_cache")
            if (legacyHeic.exists()) legacyHeic.deleteRecursively()
        } catch (_: Throwable) {
        }
        try {
            val staleTmp = File(cacheDir, "heic_tmp")
            if (staleTmp.exists()) staleTmp.deleteRecursively()
        } catch (_: Throwable) {
        }
        try {
            val dir = getMediaCacheDir()
            val files = dir.listFiles() ?: emptyArray()
            val staleTmpThresholdMs = System.currentTimeMillis() - (10L * 60L * 1000L)
            for (f in files) {
                if (!f.isFile) continue
                val n = f.name
                if (n.endsWith(".tmp")) {
                    if (f.lastModified() in 1L until staleTmpThresholdMs) {
                        f.delete()
                    }
                } else if ((n.startsWith("img_") || n.startsWith("thumb_")) && n.endsWith(".jpg")) {
                    if (!isValidRasterImageFile(f)) {
                        Log.w("CloudGuardImg", "Purging corrupt cached image on startup: $n")
                        f.delete()
                    }
                }
            }
        } catch (_: Throwable) {
        }
        try {
            val dataRoot = applicationContext.cacheDir.parentFile
            if (dataRoot != null) {
                val webCache = File(dataRoot, "app_webview/Default/Cache")
                pruneDirectoryToCap(webCache, WEBVIEW_CACHE_MAX_BYTES, (WEBVIEW_CACHE_MAX_BYTES * 80L) / 100L)
                val codeCache = File(dataRoot, "app_webview/Default/Code Cache")
                pruneDirectoryToCap(codeCache, 25L * 1024L * 1024L, 20L * 1024L * 1024L)
            }
        } catch (_: Throwable) {
        }
    }

    private fun enforceUnifiedCacheBudget(extraBytes: Long = 0L, trimLevel: Int = 0) {
        val budget = computeDynamicCacheLimitBytes()
        val effectiveMediaLimit = if (trimLevel >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) {
            (budget.mediaBytes * 70L) / 100L
        } else {
            budget.mediaBytes
        }

        synchronized(mediaCacheLock) {
            val mediaDir = getMediaCacheDir()
            val imgProxyDir = File(cacheDir, "cg_img_cache")
            val dirs = listOf(mediaDir, imgProxyDir)
            val now = System.currentTimeMillis()
            val staleCutoff = now - MAX_CACHE_AGE_MS
            val stalePartCutoff = now - STALE_PART_AGE_MS
            val noActiveTransfer = !CloudGuardTransferService.hasActiveTransfers()
            val activeFiles = ArrayList<File>()
            var total = 0L

            for (dir in dirs) {
                if (!dir.exists() || !dir.isDirectory) continue
                val allFiles = dir.listFiles() ?: continue
                for (f in allFiles) {
                    if (!f.isFile) continue
                    val name = f.name
                    if (name.endsWith(".tmp")) {
                        if (now - f.lastModified() > 60L * 60L * 1000L) {
                            f.delete()
                        }
                        continue
                    }
                    if (noActiveTransfer &&
                        (name.endsWith(".part") || name.endsWith(".raw.ct")) &&
                        f.lastModified() in 1L until stalePartCutoff
                    ) {
                        f.delete()
                        continue
                    }
                    if (f.lastModified() in 1L until staleCutoff) {
                        f.delete()
                        continue
                    }
                    activeFiles.add(f)
                    total += f.length()
                }
            }

            if (total + extraBytes > effectiveMediaLimit) {
                val targetCap = (effectiveMediaLimit * 85L) / 100L
                val sorted = activeFiles.sortedBy { it.lastModified() }
                for (f in sorted) {
                    if (total + extraBytes <= targetCap) break
                    val len = f.length()
                    if (f.delete()) {
                        total -= len
                    }
                }
            }
        }

        // Remove stale .part / temp transfer files > 24h when no active transfer is running
        if (!CloudGuardTransferService.hasActiveTransfers()) {
            try {
                val stalePartCutoff = System.currentTimeMillis() - STALE_PART_AGE_MS
                val txTmpDir = File(cacheDir, "cg_tx_tmp")
                if (txTmpDir.exists() && txTmpDir.isDirectory) {
                    txTmpDir.listFiles()?.forEach { f ->
                        if (f.isFile && f.lastModified() in 1L until stalePartCutoff) {
                            f.delete()
                        }
                    }
                }
                cacheDir.listFiles()?.forEach { f ->
                    if (f.isFile &&
                        (f.name.endsWith(".part") || Regex("""^\d{13,}_.+""").matches(f.name)) &&
                        f.lastModified() in 1L until stalePartCutoff
                    ) {
                        f.delete()
                    }
                }
                val downloadsRoot = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val legacyDlDir = File(downloadsRoot, "CloudGuard")
                if (legacyDlDir.exists() && legacyDlDir.isDirectory) {
                    legacyDlDir.listFiles()?.forEach { f ->
                        if (f.isFile && f.name.endsWith(".part") && f.lastModified() in 1L until stalePartCutoff) {
                            f.delete()
                        }
                    }
                }
            } catch (_: Throwable) {
            }
        }

        try {
            val dir = getMediaCacheDir()
            val files = dir.listFiles() ?: emptyArray()
            val staleTmpThresholdMs = System.currentTimeMillis() - (10L * 60L * 1000L)
            for (f in files) {
                if (!f.isFile) continue
                val n = f.name
                if (n.endsWith(".tmp")) {
                    if (f.lastModified() in 1L until staleTmpThresholdMs) {
                        f.delete()
                    }
                } else if ((n.startsWith("img_") || n.startsWith("thumb_")) && n.endsWith(".jpg")) {
                    if (!isValidRasterImageFile(f)) {
                        Log.w("CloudGuardImg", "Purging corrupt cached image on startup: $n")
                        f.delete()
                    }
                }
            }
        } catch (_: Throwable) {
        }
        try {
            val dataRoot = applicationContext.cacheDir.parentFile
            if (dataRoot != null) {
                val webCache = File(dataRoot, "app_webview/Default/Cache")
                pruneDirectoryToCap(
                    webCache,
                    budget.webViewBytes,
                    (budget.webViewBytes * 80L) / 100L
                )
            }
        } catch (_: Throwable) {
        }
    }

    private fun getDiskCachedJpegEntry(fileId: String): Map<String, Any>? {
        val safeId = normalizeImageCacheToken(fileId)
        if (safeId.isBlank()) return null

        val dir = getMediaCacheDir()
        var target = File(dir, "img_$safeId.jpg")
        if (!target.exists()) {
            val dupImg = File(dir, "img_img_$safeId.jpg")
            if (dupImg.exists() && isValidRasterImageFile(dupImg)) {
                dupImg.renameTo(target)
            }
        }
        if ((!target.exists() || target.length() <= 0L) && fileId.trim().startsWith("thumb_")) {
            val thumbCandidate = File(dir, "${sanitizeCacheToken(fileId.trim())}.jpg")
            if (thumbCandidate.exists() && thumbCandidate.length() > 0L) {
                target = thumbCandidate
            }
        }
        if (!target.exists() || !isValidRasterImageFile(target)) {
            if (target.exists()) target.delete()
            return null
        }

        target.setLastModified(System.currentTimeMillis())
        val len = target.length()

        return if (len <= INLINE_JPEG_MAX_BYTES) {
            val bytes = target.readBytes()
            val b64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
            mapOf(
                "exists" to true,
                "jpegPath" to target.absolutePath,
                "byteLength" to bytes.size,
                "base64" to b64
            )
        } else {
            mapOf(
                "exists" to true,
                "jpegPath" to target.absolutePath,
                "byteLength" to len.toInt()
            )
        }
    }

    private fun saveDiskCachedJpegEntry(
        fileId: String,
        base64Data: String?,
        transferId: String?
    ): Boolean {
        val safeId = normalizeImageCacheToken(fileId)
        if (safeId.isBlank()) return false

        val dir = getMediaCacheDir()
        val destFile = File(dir, "img_$safeId.jpg")
        val rawTempFile = File(dir, "raw_${safeId}_${System.nanoTime()}.tmp")
        val normTempFile = File(dir, "norm_${safeId}_${System.nanoTime()}.tmp")
        var chunkSrc: File? = null

        return try {
            if (!transferId.isNullOrBlank()) {
                val safeTransfer = sanitizeCacheToken(transferId)
                val f = File(File(cacheDir, "heic_tmp"), "$safeTransfer.heic")
                if (!f.exists() || f.length() <= 0L) return false
                chunkSrc = f
                f.copyTo(rawTempFile, overwrite = true)
            } else if (!base64Data.isNullOrBlank()) {
                val decoded = Base64.decode(base64Data, Base64.DEFAULT)
                if (decoded.isEmpty()) return false
                FileOutputStream(rawTempFile).use { fos ->
                    fos.write(decoded)
                    fos.flush()
                }
            } else {
                return false
            }

            if (!rawTempFile.exists() || rawTempFile.length() <= 0L) return false

            val head = ByteArray(4)
            val readLen = FileInputStream(rawTempFile).use { it.read(head) }
            val isJpeg = readLen >= 3 &&
                (head[0].toInt() and 0xFF) == 0xFF &&
                (head[1].toInt() and 0xFF) == 0xD8 &&
                (head[2].toInt() and 0xFF) == 0xFF

            var withinBounds = false
            if (isJpeg && rawTempFile.length() <= INLINE_JPEG_MAX_BYTES) {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(rawTempFile.absolutePath, bounds)
                if (bounds.outWidth > 0 && bounds.outHeight > 0 &&
                    max(bounds.outWidth, bounds.outHeight) <= MAX_LIGHTBOX_EDGE) {
                    withinBounds = true
                }
            }

            val readyFile = if (withinBounds && isValidRasterImageFile(rawTempFile)) {
                rawTempFile
            } else {
                val converted = prepareLightboxImageFile(rawTempFile.absolutePath, normTempFile.absolutePath)
                if (!converted.isNullOrBlank() && isValidRasterImageFile(normTempFile)) {
                    normTempFile
                } else if (isValidRasterImageFile(rawTempFile)) {
                    rawTempFile
                } else {
                    return false
                }
            }

            enforceUnifiedCacheBudget(extraBytes = readyFile.length())
            if (destFile.exists()) destFile.delete()
            if (!readyFile.renameTo(destFile)) {
                readyFile.copyTo(destFile, overwrite = true)
            }
            destFile.setLastModified(System.currentTimeMillis())
            enforceUnifiedCacheBudget()
            destFile.exists() && destFile.length() > 0L
        } finally {
            try {
                chunkSrc?.delete()
            } catch (_: Throwable) {
            }
            if (rawTempFile.exists()) rawTempFile.delete()
            if (normTempFile.exists()) normTempFile.delete()
        }
    }

    private fun saveRawImageBytesToDiskCache(rawFileId: String, bytes: ByteArray): String? {
        if (bytes.isEmpty()) return null
        val safeId = normalizeImageCacheToken(rawFileId)
        if (safeId.isBlank()) return null

        val dir = getMediaCacheDir()
        val outFile = File(dir, "img_$safeId.jpg")
        val rawTempFile = File(dir, "buf_raw_${safeId}_${System.nanoTime()}.tmp")
        val normTempFile = File(dir, "buf_norm_${safeId}_${System.nanoTime()}.tmp")
        return try {
            FileOutputStream(rawTempFile).use { fos ->
                fos.write(bytes)
                fos.flush()
            }
            val decodedPath = prepareLightboxImageFile(
                rawTempFile.absolutePath,
                normTempFile.absolutePath
            )
            val readyFile = if (!decodedPath.isNullOrBlank() &&
                isValidRasterImageFile(normTempFile)
            ) {
                normTempFile
            } else if (isValidRasterImageFile(rawTempFile)) {
                rawTempFile
            } else {
                null
            } ?: return null

            enforceUnifiedCacheBudget(extraBytes = readyFile.length())
            val stageDest = File(dir, "img_${safeId}_${System.nanoTime()}.tmp")
            try {
                if (!readyFile.renameTo(stageDest)) {
                    readyFile.copyTo(stageDest, overwrite = true)
                }
                if (outFile.exists()) outFile.delete()
                if (!stageDest.renameTo(outFile)) {
                    stageDest.copyTo(outFile, overwrite = true)
                }
            } finally {
                if (stageDest.exists()) stageDest.delete()
            }
            if (!outFile.exists() || outFile.length() <= 0L) return null
            outFile.setLastModified(System.currentTimeMillis())
            enforceUnifiedCacheBudget()
            outFile.absolutePath
        } finally {
            if (rawTempFile.exists()) rawTempFile.delete()
            if (normTempFile.exists()) normTempFile.delete()
        }
    }

    private fun resolveCachedImageFilePath(
        rawFileId: String,
        rawSignedUrl: String,
        rawHeaders: Map<*, *>?
    ): String? {
        val normalizedId = normalizeImageCacheToken(rawFileId)
        val safeId = if (normalizedId.isNotBlank()) normalizedId else sanitizeCacheToken(rawSignedUrl.hashCode().toString())
        if (safeId.isBlank()) return null

        val dir = getMediaCacheDir()
        val outFile = File(dir, "img_$safeId.jpg")
        if (!outFile.exists()) {
            for (legacyName in listOf("img_img_$safeId.jpg", "img_heic_$safeId.jpg")) {
                val legacyFile = File(dir, legacyName)
                if (legacyFile.exists()) {
                    if (isValidRasterImageFile(legacyFile)) {
                        if (legacyFile.renameTo(outFile) && isValidRasterImageFile(outFile)) {
                            break
                        }
                    } else {
                        legacyFile.delete()
                    }
                }
            }
        }
        if (outFile.exists()) {
            if (isValidRasterImageFile(outFile)) {
                outFile.setLastModified(System.currentTimeMillis())
                return outFile.absolutePath
            } else {
                Log.w("CloudGuardImg", "Deleting corrupt cached file ${outFile.name} before refetch")
                outFile.delete()
            }
        }

        val jobLock = inFlightImageFileJobs.getOrPut(safeId) { Any() }
        synchronized(jobLock) {
            if (outFile.exists()) {
                if (isValidRasterImageFile(outFile)) {
                    outFile.setLastModified(System.currentTimeMillis())
                    return outFile.absolutePath
                } else {
                    outFile.delete()
                }
            }
            if (rawSignedUrl.isBlank()) return null

            val rawTempFile = File(dir, "img_${safeId}_${System.nanoTime()}.tmp")
            val normTempFile = File(dir, "dl_norm_${safeId}_${System.nanoTime()}.tmp")
            var conn: HttpURLConnection? = null
            try {
                var currentUrl = rawSignedUrl.trim()
                var redirects = 0
                var downloaded = false

                while (redirects < 5) {
                    val urlObj = URL(currentUrl)
                    val connection = (urlObj.openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 15_000
                        readTimeout = 30_000
                        requestMethod = "GET"
                        useCaches = false
                    }

                    val defaultHeaders = buildMediaHeadersMap(currentUrl)
                    val targetHost = urlObj.host?.lowercase().orEmpty()
                    for ((k, v) in defaultHeaders) {
                        connection.setRequestProperty(k, v)
                    }
                    if (rawHeaders != null) {
                        for ((rawK, rawV) in rawHeaders) {
                            val key = rawK?.toString()?.trim().orEmpty()
                            val value = rawV?.toString()?.trim().orEmpty()
                            if (key.isBlank() || value.isBlank()) continue
                            if (key.equals("Cookie", ignoreCase = true) ||
                                key.equals("Authorization", ignoreCase = true)
                            ) {
                                if (redirects == 0 || targetHost.endsWith("cloudguard.site")) {
                                    connection.setRequestProperty(key, value)
                                }
                            } else {
                                connection.setRequestProperty(key, value)
                            }
                        }
                    }

                    conn = connection
                    connection.connect()
                    val code = connection.responseCode
                    if (code in 300..399) {
                        val location = connection.getHeaderField("Location")?.trim().orEmpty()
                        connection.disconnect()
                        conn = null
                        if (location.isBlank()) {
                            Log.w("CloudGuardImg", "Empty redirect Location for $safeId ($targetHost)")
                            return null
                        }
                        currentUrl = URL(urlObj, location).toString()
                        redirects++
                        continue
                    }

                    if (code !in 200..299) {
                        Log.w("CloudGuardImg", "HTTP $code downloading $safeId from $targetHost")
                        connection.disconnect()
                        conn = null
                        return null
                    }

                    val contentType = connection.contentType?.lowercase().orEmpty()
                    if (contentType.contains("text/html") || contentType.contains("application/json")) {
                        Log.w("CloudGuardImg", "Unexpected Content-Type '$contentType' for $safeId")
                        connection.disconnect()
                        conn = null
                        return null
                    }

                    connection.inputStream.use { input ->
                        FileOutputStream(rawTempFile).use { fos ->
                            val buf = ByteArray(32_768)
                            while (true) {
                                val n = input.read(buf)
                                if (n <= 0) break
                                fos.write(buf, 0, n)
                            }
                            fos.flush()
                        }
                    }
                    connection.disconnect()
                    conn = null
                    downloaded = true
                    break
                }

                if (!downloaded || !rawTempFile.exists() || rawTempFile.length() <= 0L) {
                    return null
                }

                val decodedPath = prepareLightboxImageFile(
                    rawTempFile.absolutePath,
                    normTempFile.absolutePath
                )
                val readyFile = if (!decodedPath.isNullOrBlank() &&
                    isValidRasterImageFile(normTempFile)
                ) {
                    normTempFile
                } else if (isValidRasterImageFile(rawTempFile)) {
                    rawTempFile
                } else {
                    Log.w("CloudGuardImg", "Downloaded payload for $safeId is not a valid raster image (${rawTempFile.length()} bytes)")
                    null
                } ?: return null

                enforceUnifiedCacheBudget(extraBytes = readyFile.length())
                val stageDest = File(dir, "img_${safeId}_${System.nanoTime()}.tmp")
                try {
                    if (!readyFile.renameTo(stageDest)) {
                        readyFile.copyTo(stageDest, overwrite = true)
                    }
                    if (outFile.exists()) outFile.delete()
                    if (!stageDest.renameTo(outFile)) {
                        stageDest.copyTo(outFile, overwrite = true)
                    }
                } finally {
                    if (stageDest.exists()) stageDest.delete()
                }
                if (!outFile.exists() || outFile.length() <= 0L) return null
                outFile.setLastModified(System.currentTimeMillis())
                enforceUnifiedCacheBudget()
                return outFile.absolutePath
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Throwable) {
                }
                if (rawTempFile.exists()) rawTempFile.delete()
                if (normTempFile.exists()) normTempFile.delete()
                inFlightImageFileJobs.remove(safeId, jobLock)
            }
        }
    }

    private fun buildMediaHeadersMap(targetUrl: String): Map<String, String> {
        val props = HashMap<String, String>()
        props["User-Agent"] = MOBILE_BROWSER_UA
        props["Referer"] = "https://cloudguard.site/"
        props["Origin"] = "https://cloudguard.site"
        try {
            val host = Uri.parse(targetUrl).host?.lowercase().orEmpty()
            if (host.endsWith("cloudguard.site")) {
                val cookie = CookieManager.getInstance().getCookie(targetUrl)
                if (!cookie.isNullOrBlank()) {
                    props["Cookie"] = cookie
                }
            }
        } catch (_: Throwable) {
        }
        return props
    }

    private fun extractVideoThumbnailBase64(url: String, cacheKey: String): String? {
        val safeKey = sanitizeCacheToken(cacheKey)
        if (safeKey.isBlank()) return null

        val thumbFile = File(getMediaCacheDir(), "thumb_$safeKey.jpg")
        if (thumbFile.exists() && thumbFile.length() > 0L) {
            thumbFile.setLastModified(System.currentTimeMillis())
            val bytes = thumbFile.readBytes()
            return if (bytes.isNotEmpty()) Base64.encodeToString(bytes, Base64.NO_WRAP) else null
        }

        if (url.isBlank()) return null

        val retriever = MediaMetadataRetriever()
        var frame: Bitmap? = null
        var scaled: Bitmap? = null
        return try {
            val headers = buildMediaHeadersMap(url)
            retriever.setDataSource(url, headers)
            frame = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                retriever.getScaledFrameAtTime(
                    -1L,
                    MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
                    360,
                    360
                ) ?: retriever.getFrameAtTime(0L)
            } else {
                retriever.getFrameAtTime(-1L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                    ?: retriever.getFrameAtTime(0L)
            }
            val srcBmp = frame ?: return null
            scaled = scaleBitmapProportionally(srcBmp, 360)
            val outBmp = scaled
            val baos = ByteArrayOutputStream()
            if (!outBmp.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, baos)) {
                return null
            }
            val bytes = baos.toByteArray()
            if (bytes.isEmpty()) return null

            enforceUnifiedCacheBudget(extraBytes = bytes.size.toLong())
            val tmpFile = File(getMediaCacheDir(), "thumb_${safeKey}_${System.nanoTime()}.tmp")
            try {
                FileOutputStream(tmpFile).use { fos ->
                    fos.write(bytes)
                    fos.flush()
                }
                if (thumbFile.exists()) thumbFile.delete()
                if (!tmpFile.renameTo(thumbFile)) {
                    tmpFile.copyTo(thumbFile, overwrite = true)
                }
                thumbFile.setLastModified(System.currentTimeMillis())
                enforceUnifiedCacheBudget()
            } finally {
                if (tmpFile.exists()) tmpFile.delete()
            }
            Base64.encodeToString(bytes, Base64.NO_WRAP)
        } catch (_: Throwable) {
            null
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {
            }
            try {
                if (scaled != null && scaled !== frame && !scaled.isRecycled) scaled.recycle()
                if (frame != null && !frame.isRecycled) frame.recycle()
            } catch (_: Throwable) {
            }
        }
    }

    private fun decodePhotoThumb360Base64(
        cacheKey: String,
        base64Data: String?,
        transferId: String?
    ): String? {
        val safeKey = sanitizeCacheToken(cacheKey)
        if (safeKey.isBlank()) return null

        val thumbFile = File(getMediaCacheDir(), "thumb_$safeKey.jpg")
        if (thumbFile.exists() && thumbFile.length() > 0L) {
            thumbFile.setLastModified(System.currentTimeMillis())
            val bytes = thumbFile.readBytes()
            return if (bytes.isNotEmpty()) Base64.encodeToString(bytes, Base64.NO_WRAP) else null
        }

        if (base64Data.isNullOrBlank() && transferId.isNullOrBlank()) return null

        val dir = getMediaCacheDir()
        val rawTemp = File(dir, "pth_${safeKey}_${System.nanoTime()}.tmp")
        var chunkSrc: File? = null
        var decodedBmp: Bitmap? = null
        var scaledBmp: Bitmap? = null

        return try {
            if (!transferId.isNullOrBlank()) {
                val f = File(File(cacheDir, "heic_tmp"), "${sanitizeCacheToken(transferId)}.heic")
                if (!f.exists() || f.length() <= 0L) return null
                chunkSrc = f
                f.copyTo(rawTemp, overwrite = true)
            } else if (!base64Data.isNullOrBlank()) {
                val rawBytes = Base64.decode(base64Data, Base64.DEFAULT)
                if (rawBytes.isEmpty()) return null
                FileOutputStream(rawTemp).use { fos ->
                    fos.write(rawBytes)
                    fos.flush()
                }
            }

            if (!rawTemp.exists() || rawTemp.length() <= 0L) return null

            decodedBmp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val source = ImageDecoder.createSource(rawTemp)
                ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    val w = info.size.width
                    val h = info.size.height
                    val longest = max(w, h)
                    if (longest > 360 && longest > 0) {
                        val ratio = 360f / longest.toFloat()
                        decoder.setTargetSize(max(1, (w * ratio).roundToInt()), max(1, (h * ratio).roundToInt()))
                    }
                }
            } else {
                val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(rawTemp.absolutePath, opts)
                if (opts.outWidth <= 0 || opts.outHeight <= 0) return null
                val sample = calculateInSampleSize(opts.outWidth, opts.outHeight, 360)
                val decOpts = BitmapFactory.Options().apply {
                    inSampleSize = sample
                    inPreferredConfig = Bitmap.Config.ARGB_8888
                }
                BitmapFactory.decodeFile(rawTemp.absolutePath, decOpts) ?: return null
            }

            scaledBmp = scaleBitmapProportionally(decodedBmp, 360)
            val baos = ByteArrayOutputStream()
            if (!scaledBmp.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, baos)) {
                return null
            }
            val bytes = baos.toByteArray()
            if (bytes.isEmpty()) return null

            enforceUnifiedCacheBudget(extraBytes = bytes.size.toLong())
            val tmpOut = File(dir, "thumb_${safeKey}_${System.nanoTime()}.out.tmp")
            try {
                FileOutputStream(tmpOut).use { fos ->
                    fos.write(bytes)
                    fos.flush()
                }
                if (thumbFile.exists()) thumbFile.delete()
                if (!tmpOut.renameTo(thumbFile)) {
                    tmpOut.copyTo(thumbFile, overwrite = true)
                }
                thumbFile.setLastModified(System.currentTimeMillis())
                enforceUnifiedCacheBudget()
            } finally {
                if (tmpOut.exists()) tmpOut.delete()
            }
            Base64.encodeToString(bytes, Base64.NO_WRAP)
        } catch (_: Throwable) {
            null
        } finally {
            try {
                chunkSrc?.delete()
            } catch (_: Throwable) {
            }
            if (rawTemp.exists()) rawTemp.delete()
            try {
                if (scaledBmp != null && scaledBmp !== decodedBmp && !scaledBmp.isRecycled) scaledBmp.recycle()
                if (decodedBmp != null && !decodedBmp.isRecycled) decodedBmp.recycle()
            } catch (_: Throwable) {
            }
        }
    }

    @OptIn(UnstableApi::class)
    private fun getOrCreateExoSimpleCache(): SimpleCache {
        synchronized(exoCacheLock) {
            exoSimpleCache?.let { return it }
            val dir = File(cacheDir, "exo_video_cache")
            if (!dir.exists()) {
                dir.mkdirs()
            }
            val dynamicVideoCap = min(EXO_CACHE_MAX_BYTES, computeDynamicCacheLimitBytes().videoBytes)
            val evictor = LeastRecentlyUsedCacheEvictor(dynamicVideoCap.coerceAtLeast(64L * 1024L * 1024L))
            val db = exoDbProvider ?: StandaloneDatabaseProvider(applicationContext).also {
                exoDbProvider = it
            }
            return SimpleCache(dir, evictor, db).also {
                exoSimpleCache = it
            }
        }
    }

    @OptIn(UnstableApi::class)
    private fun buildExoHttpDataSourceFactory(
        targetUrl: String,
        extraHeaders: Map<String, String> = emptyMap()
    ): DefaultHttpDataSource.Factory {
        val props = HashMap<String, String>()
        props["Referer"] = "https://cloudguard.site/"
        props["Origin"] = "https://cloudguard.site"
        try {
            val host = Uri.parse(targetUrl).host?.lowercase().orEmpty()
            if (host.endsWith("cloudguard.site")) {
                val cookie = CookieManager.getInstance().getCookie(targetUrl)
                if (!cookie.isNullOrBlank()) {
                    props["Cookie"] = cookie
                }
            }
        } catch (_: Throwable) {
        }
        for ((k, v) in extraHeaders) {
            if (k.isNotBlank() && v.isNotBlank() && !k.equals("User-Agent", ignoreCase = true)) {
                props[k] = v
            }
        }
        val effectiveUa = extraHeaders.entries
            .firstOrNull { it.key.equals("User-Agent", ignoreCase = true) && it.value.isNotBlank() }
            ?.value ?: MOBILE_BROWSER_UA
        return DefaultHttpDataSource.Factory()
            .setUserAgent(effectiveUa)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(10_000)
            .setReadTimeoutMs(15_000)
            .setDefaultRequestProperties(props)
    }

    @OptIn(UnstableApi::class)
    private fun prefetchVideoHeadToCache(
        url: String,
        cacheKey: String,
        maxBytes: Int
    ): Boolean {
        val safeKey = sanitizeCacheToken(cacheKey)
        if (safeKey.isBlank()) return false

        // Ensure no custom partial .part files interfere with ExoPlayer SimpleCache range requests
        val stalePartFile = File(getMediaCacheDir(), "vid_$safeKey.part")
        if (stalePartFile.exists()) {
            stalePartFile.delete()
        }

        val exoKey = "vid_$safeKey"
        val cache = getOrCreateExoSimpleCache()
        if (cache.getCachedBytes(exoKey, 0L, maxBytes.toLong()) > 0L) {
            return true
        }

        val httpFactory = buildExoHttpDataSourceFactory(url)
        val cacheFactory = CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(httpFactory)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

        val spec = DataSpec.Builder()
            .setUri(Uri.parse(url))
            .setKey(exoKey)
            .setPosition(0L)
            .setLength(maxBytes.toLong())
            .build()

        val writeDs = cacheFactory.createDataSource()
        val writer = CacheWriter(writeDs, spec, null, null)
        writer.cache()
        return true
    }

    private fun ensureVideoProxyServerStarted(): Int {
        synchronized(videoProxyLock) {
            val existing = videoProxyServer
            if (existing != null && !existing.isClosed && videoProxyPort > 0) {
                return videoProxyPort
            }
            val server = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
            val port = server.localPort
            videoProxyServer = server
            videoProxyPort = port
            videoProxyExecutor.execute {
                while (!server.isClosed) {
                    val client = try {
                        server.accept()
                    } catch (_: Throwable) {
                        break
                    }
                    videoProxyExecutor.execute {
                        handleVideoProxyClient(client)
                    }
                }
            }
            return port
        }
    }

    private fun registerCachedVideoProxyUrl(
        url: String,
        cacheKey: String,
        headers: Map<String, String>
    ): String? {
        val port = ensureVideoProxyServerStarted()
        val safeKey = sanitizeCacheToken(cacheKey)
        if (safeKey.isBlank()) return null
        val token = "t${videoTokenSeq.getAndIncrement()}_$safeKey"
        videoTargets[token] = CachedVideoTarget(url = url, cacheKey = safeKey, headers = headers)
        if (videoTargets.size > 48) {
            val firstKey = videoTargets.keys.firstOrNull()
            if (firstKey != null && firstKey != token) {
                videoTargets.remove(firstKey)
            }
        }
        return "http://127.0.0.1:$port/video/$token"
    }

    @OptIn(UnstableApi::class)
    private fun handleVideoProxyClient(socket: Socket) {
        try {
            socket.soTimeout = 20_000
            val reader = BufferedReader(InputStreamReader(socket.getInputStream()))
            val requestLine = reader.readLine() ?: return
            val parts = requestLine.split(" ")
            if (parts.size < 2) return
            val method = parts[0].uppercase()
            val rawPath = parts[1].substringBefore("?")
            if (rawPath.startsWith("/cf-checkout/")) {
                while (true) {
                    val line = reader.readLine() ?: break
                    if (line.isEmpty()) break
                }
                val cfToken = URLDecoder.decode(rawPath.removePrefix("/cf-checkout/"), "UTF-8")
                val target = checkoutSessionTargets[cfToken]
                val out = socket.getOutputStream()
                if (target == null) {
                    writeSimpleHttpError(out, 404, "Checkout session expired")
                    return
                }
                writeCheckoutLauncherHtml(out, target)
                return
            }
            val token = URLDecoder.decode(rawPath.removePrefix("/video/"), "UTF-8")

            var rangeHeader: String? = null
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                if (line.startsWith("Range:", ignoreCase = true)) {
                    rangeHeader = line.substringAfter(":").trim()
                }
            }

            val target = videoTargets[token]
            val out = socket.getOutputStream()
            if (target == null) {
                writeSimpleHttpError(out, 404, "Not Found")
                return
            }

            var reqStart = 0L
            var reqEnd: Long? = null
            var hasRange = false
            if (!rangeHeader.isNullOrBlank() && rangeHeader.startsWith("bytes=", ignoreCase = true)) {
                hasRange = true
                val spec = rangeHeader.substringAfter("bytes=").substringBefore(",").trim()
                val dashIdx = spec.indexOf('-')
                if (dashIdx >= 0) {
                    val left = spec.substring(0, dashIdx).trim()
                    val right = spec.substring(dashIdx + 1).trim()
                    if (left.isNotEmpty()) {
                        reqStart = left.toLongOrNull()?.coerceAtLeast(0L) ?: 0L
                        reqEnd = right.toLongOrNull()
                    }
                }
            }

            val exoKey = "vid_${target.cacheKey}"
            val cache = getOrCreateExoSimpleCache()
            val httpFactory = buildExoHttpDataSourceFactory(target.url, target.headers)
            val cacheFactory = CacheDataSource.Factory()
                .setCache(cache)
                .setUpstreamDataSourceFactory(httpFactory)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

            val dataSource = cacheFactory.createDataSource()
            try {
                val reqLength = if (reqEnd != null && reqEnd >= reqStart) {
                    (reqEnd - reqStart + 1L)
                } else {
                    C.LENGTH_UNSET.toLong()
                }
                val dataSpec = DataSpec.Builder()
                    .setUri(Uri.parse(target.url))
                    .setKey(exoKey)
                    .setPosition(reqStart)
                    .setLength(reqLength)
                    .build()

                val openedRemaining = dataSource.open(dataSpec)
                val cachedTotal = ContentMetadata.getContentLength(cache.getContentMetadata(exoKey))
                val totalLength = when {
                    cachedTotal != C.LENGTH_UNSET.toLong() && cachedTotal > 0L -> cachedTotal
                    openedRemaining != C.LENGTH_UNSET.toLong() && reqLength == C.LENGTH_UNSET.toLong() ->
                        reqStart + openedRemaining
                    else -> C.LENGTH_UNSET.toLong()
                }

                val streamLen = when {
                    openedRemaining != C.LENGTH_UNSET.toLong() -> openedRemaining
                    reqLength != C.LENGTH_UNSET.toLong() -> reqLength
                    totalLength > reqStart -> totalLength - reqStart
                    else -> C.LENGTH_UNSET.toLong()
                }

                val mime = resolveMimeType(
                    Uri.parse(target.url).lastPathSegment ?: "video.mp4",
                    "video/mp4"
                )
                val headerSb = StringBuilder()
                if (hasRange && totalLength > 0L && streamLen >= 0L) {
                    val actualEnd = (reqStart + streamLen - 1L).coerceAtMost(totalLength - 1L)
                    headerSb.append("HTTP/1.1 206 Partial Content\r\n")
                    headerSb.append("Content-Range: bytes $reqStart-$actualEnd/$totalLength\r\n")
                } else {
                    headerSb.append("HTTP/1.1 200 OK\r\n")
                }
                headerSb.append("Accept-Ranges: bytes\r\n")
                headerSb.append("Content-Type: $mime\r\n")
                if (streamLen >= 0L) {
                    headerSb.append("Content-Length: $streamLen\r\n")
                }
                headerSb.append("Connection: close\r\n\r\n")
                out.write(headerSb.toString().toByteArray(Charsets.US_ASCII))
                out.flush()

                if (method != "HEAD") {
                    val buf = ByteArray(65_536)
                    var left = if (streamLen >= 0L) streamLen else Long.MAX_VALUE
                    while (left > 0L) {
                        val toRead = min(buf.size.toLong(), left).toInt()
                        val read = dataSource.read(buf, 0, toRead)
                        if (read <= 0) break
                        out.write(buf, 0, read)
                        if (streamLen >= 0L) {
                            left -= read.toLong()
                        }
                    }
                    out.flush()
                }
            } finally {
                try {
                    dataSource.close()
                } catch (_: Throwable) {
                }
            }
        } catch (_: Throwable) {
        } finally {
            try {
                socket.close()
            } catch (_: Throwable) {
            }
        }
    }

    private fun escapeJsString(raw: String): String {
        return raw
            .replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("'", "\\'")
            .replace("<", "\\u003c")
            .replace(">", "\\u003e")
            .replace("\r", "")
            .replace("\n", "")
    }

    private fun writeCheckoutLauncherHtml(out: OutputStream, target: CheckoutSessionTarget) {
        val safeSession = escapeJsString(target.paymentSessionId)
        val safeMode = escapeJsString(target.environment)
        val html = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="referrer" content="no-referrer" />
  <title>CloudGuard Checkout</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #09090B;
      color: #FAFAFA;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .card {
      text-align: center;
      padding: 24px;
      max-width: 320px;
    }
    .spinner {
      width: 36px;
      height: 36px;
      margin: 0 auto 16px;
      border-radius: 50%;
      border: 3px solid rgba(255, 255, 255, 0.14);
      border-top-color: #10B981;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    p {
      margin: 0;
      font-size: 14px;
      color: #A1A1AA;
      line-height: 1.5;
    }
    .err {
      margin-top: 12px;
      color: #F87171;
      font-size: 13px;
      display: none;
    }
    .retry {
      margin-top: 16px;
      display: none;
      background: #10B981;
      color: #09090B;
      border: none;
      border-radius: 10px;
      padding: 10px 18px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
  <script src="https://sdk.cashfree.com/js/v3/cashfree.js"></script>
</head>
<body>
  <div class="card">
    <div class="spinner" id="sp"></div>
    <p id="msg">Opening secure checkout...</p>
    <p class="err" id="err"></p>
    <button class="retry" id="ret" onclick="window.location.href='cloudguard://payment-return'">Return to CloudGuard</button>
  </div>
  <script>
    (function() {
      var session = '$safeSession';
      var mode = '$safeMode';
      function fail(text) {
        var sp = document.getElementById('sp');
        var err = document.getElementById('err');
        var ret = document.getElementById('ret');
        if (sp) sp.style.display = 'none';
        if (err) { err.textContent = text; err.style.display = 'block'; }
        if (ret) ret.style.display = 'inline-block';
      }
      function start() {
        try {
          if (typeof window.Cashfree !== 'function') {
            fail('Unable to load Cashfree checkout SDK.');
            return;
          }
          var cf = window.Cashfree({ mode: mode });
          cf.checkout({
            paymentSessionId: session,
            redirectTarget: '_self'
          }).then(function(res) {
            if (res && res.error) {
              fail(res.error.message || 'Checkout could not be opened.');
            }
          }).catch(function(e) {
            fail((e && e.message) || 'Checkout initialization failed.');
          });
        } catch (e) {
          fail((e && e.message) || 'Unexpected checkout error.');
        }
      }
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
      } else {
        start();
      }
    })();
  </script>
</body>
</html>"""
        val bytes = html.toByteArray(Charsets.UTF_8)
        val header = StringBuilder()
            .append("HTTP/1.1 200 OK\r\n")
            .append("Content-Type: text/html; charset=utf-8\r\n")
            .append("Cache-Control: no-store, no-cache, must-revalidate\r\n")
            .append("Pragma: no-cache\r\n")
            .append("Content-Length: ").append(bytes.size).append("\r\n")
            .append("Connection: close\r\n\r\n")
            .toString()
        out.write(header.toByteArray(Charsets.US_ASCII))
        out.write(bytes)
        out.flush()
    }

    private fun writeSimpleHttpError(out: OutputStream, status: Int, text: String) {
        try {
            val resp = "HTTP/1.1 $status $text\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            out.write(resp.toByteArray(Charsets.US_ASCII))
            out.flush()
        } catch (_: Throwable) {
        }
    }

    private fun generateThumbnailDataUrl(rawPath: String, rawMime: String?): String? {
        val cleanPath = if (rawPath.startsWith("file://")) {
            Uri.parse(rawPath).path ?: rawPath.removePrefix("file://")
        } else {
            rawPath
        }
        val mime = rawMime?.lowercase()?.trim()
        val ext = cleanPath.substringAfterLast('.', "").lowercase()

        val isVideo = mime?.startsWith("video/") == true || VIDEO_EXTENSIONS.contains(ext)
        val isImage = mime?.startsWith("image/") == true || IMAGE_EXTENSIONS.contains(ext)

        if (!isVideo && !isImage) {
            return null
        }

        val sourceBitmap: Bitmap? = if (isVideo) {
            decodeVideoFrame(cleanPath)
        } else {
            decodeSampledImage(cleanPath)
        }

        if (sourceBitmap == null) return null

        val scaledBitmap = scaleBitmapProportionally(sourceBitmap, MAX_THUMB_EDGE)
        if (scaledBitmap !== sourceBitmap) {
            sourceBitmap.recycle()
        }

        return try {
            val out = ByteArrayOutputStream()
            val ok = scaledBitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)
            if (!ok) return null
            val base64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            "data:image/jpeg;base64,$base64"
        } finally {
            if (!scaledBitmap.isRecycled) {
                scaledBitmap.recycle()
            }
        }
    }

    private fun decodeVideoFrame(pathOrUri: String): Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            if (pathOrUri.startsWith("content://")) {
                retriever.setDataSource(applicationContext, Uri.parse(pathOrUri))
            } else {
                retriever.setDataSource(pathOrUri)
            }
            retriever.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                ?: retriever.getFrameAtTime(0L)
        } catch (_: Throwable) {
            null
        } finally {
            try {
                retriever.release()
            } catch (_: Throwable) {
            }
        }
    }

    private fun decodeSampledImage(pathOrUri: String): Bitmap? {
        val boundsOpts = BitmapFactory.Options().apply {
            inJustDecodeBounds = true
        }
        decodeBitmapWithOptions(pathOrUri, boundsOpts)
        if (boundsOpts.outWidth <= 0 || boundsOpts.outHeight <= 0) {
            return null
        }

        val sampleSize = calculateInSampleSize(boundsOpts.outWidth, boundsOpts.outHeight, MAX_THUMB_EDGE * 2)
        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        return decodeBitmapWithOptions(pathOrUri, decodeOpts)
    }

    private fun decodeBitmapWithOptions(pathOrUri: String, options: BitmapFactory.Options): Bitmap? {
        return if (pathOrUri.startsWith("content://")) {
            contentResolver.openInputStream(Uri.parse(pathOrUri))?.use { stream ->
                BitmapFactory.decodeStream(stream, null, options)
            }
        } else {
            val file = File(pathOrUri)
            if (!file.exists()) return null
            BitmapFactory.decodeFile(file.absolutePath, options)
        }
    }

    private fun calculateInSampleSize(width: Int, height: Int, targetMaxEdge: Int): Int {
        var inSampleSize = 1
        val maxDim = max(width, height)
        if (maxDim > targetMaxEdge) {
            while ((maxDim / (inSampleSize * 2)) >= targetMaxEdge) {
                inSampleSize *= 2
            }
        }
        return inSampleSize
    }

    private fun scaleBitmapProportionally(bitmap: Bitmap, maxEdge: Int): Bitmap {
        val width = bitmap.width
        val height = bitmap.height
        val longest = max(width, height)
        if (longest <= maxEdge || longest <= 0) {
            return bitmap
        }
        val ratio = maxEdge.toFloat() / longest.toFloat()
        val targetWidth = max(1, (width * ratio).roundToInt())
        val targetHeight = max(1, (height * ratio).roundToInt())
        return Bitmap.createScaledBitmap(bitmap, targetWidth, targetHeight, true)
    }

    private fun enableHighestRefreshRate() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return

        val activeDisplay: Display? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display
        } else {
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay
        }

        if (activeDisplay == null) return

        val currentMode = activeDisplay.mode
        val supportedModes = activeDisplay.supportedModes
        val bestMode = supportedModes
            .filter {
                it.physicalWidth == currentMode.physicalWidth &&
                    it.physicalHeight == currentMode.physicalHeight
            }
            .maxByOrNull { it.refreshRate }
            ?: supportedModes.maxByOrNull { it.refreshRate }

        if (bestMode != null) {
            window.attributes = window.attributes.apply {
                preferredDisplayModeId = bestMode.modeId
            }
        }
    }
}
