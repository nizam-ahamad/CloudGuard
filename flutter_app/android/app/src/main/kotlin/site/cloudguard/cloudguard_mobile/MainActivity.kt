package site.cloudguard.cloudguard_mobile

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.media.MediaMetadataRetriever
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.Display
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.webkit.MimeTypeMap
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.core.view.WindowCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class MainActivity : FlutterActivity() {
    companion object {
        private const val THUMB_CHANNEL = "site.cloudguard/native_thumb"
        private const val DOWNLOADS_CHANNEL = "site.cloudguard/downloads"
        private const val MAX_THUMB_EDGE = 512
        private const val MAX_LIGHTBOX_EDGE = 2560
        private const val JPEG_QUALITY = 80
        private const val HEIC_JPEG_QUALITY = 92
        private const val LIGHTBOX_JPEG_QUALITY = 90
        private val VIDEO_EXTENSIONS = setOf("mp4", "mov", "webm", "mkv", "avi", "m4v", "3gp")
        private val IMAGE_EXTENSIONS = setOf(
            "jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "heif", "avif", "tif", "tiff"
        )
    }

    private val bgExecutor = Executors.newFixedThreadPool(2)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val configuredWebViewIds = HashSet<Int>()
    private var webViewLayoutListener: ViewTreeObserver.OnGlobalLayoutListener? = null

    override fun onCreate(savedInstanceState: Bundle?) {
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
    }

    override fun onResume() {
        super.onResume()
        enableHighestRefreshRate()
        configureAllWebViews(window?.decorView)
    }

    override fun onDestroy() {
        webViewLayoutListener?.let { listener ->
            window?.decorView?.viewTreeObserver?.removeOnGlobalLayoutListener(listener)
        }
        webViewLayoutListener = null
        bgExecutor.shutdown()
        super.onDestroy()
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

                    "decodeHeicChunksToJpeg" -> {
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
                                        t.message ?: "Failed to decode HEIC chunks",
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

                    else -> result.notImplemented()
                }
            }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, DOWNLOADS_CHANNEL)
            .setMethodCallHandler { call, result ->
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

                    else -> result.notImplemented()
                }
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
                view.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
            }
            return
        }
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) {
                configureAllWebViews(view.getChildAt(i))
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

    private fun prepareLightboxImageFile(inputPath: String, outputPath: String): String? {
        val inFile = File(inputPath)
        if (!inFile.exists()) return null

        val bitmap: Bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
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
        } else {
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
            val scaled = scaleBitmapProportionally(decoded, MAX_LIGHTBOX_EDGE)
            if (scaled !== decoded) {
                decoded.recycle()
            }
            scaled
        }

        return try {
            val outFile = File(outputPath)
            outFile.parentFile?.mkdirs()
            FileOutputStream(outFile).use { fos ->
                val ok = bitmap.compress(Bitmap.CompressFormat.JPEG, LIGHTBOX_JPEG_QUALITY, fos)
                fos.flush()
                if (ok) outFile.absolutePath else null
            }
        } finally {
            if (!bitmap.isRecycled) {
                bitmap.recycle()
            }
        }
    }

    private fun decodeHeicFileToJpeg(inputPath: String, outputPath: String): String? {
        val inFile = File(inputPath)
        if (!inFile.exists()) return null

        val bitmap: Bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val source = ImageDecoder.createSource(inFile)
            ImageDecoder.decodeBitmap(source) { decoder, _, _ ->
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            }
        } else {
            BitmapFactory.decodeFile(inFile.absolutePath) ?: return null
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
        val heicCacheDir = File(cacheDir, "heic_cache")
        if (!heicCacheDir.exists()) {
            heicCacheDir.mkdirs()
        }

        val outJpg = File(heicCacheDir, "$safeKey.jpg")
        val tempJpg = File.createTempFile("heic_out_", ".jpg", heicCacheDir)

        return try {
            if (outJpg.exists() && outJpg.length() > 0L) {
                return mapOf(
                    "jpegPath" to outJpg.absolutePath,
                    "byteLength" to outJpg.length().toInt()
                )
            }

            if (!tmpHeic.exists() || tmpHeic.length() <= 0L) {
                throw java.io.FileNotFoundException("Temp HEIC chunk file missing or empty")
            }

            val decodedPath = decodeHeicFileToJpeg(tmpHeic.absolutePath, tempJpg.absolutePath)
                ?: throw IllegalStateException("ImageDecoder/BitmapFactory failed to decode HEIC")
            val decodedFile = File(decodedPath)
            if (!decodedFile.exists() || decodedFile.length() <= 0L) {
                throw IllegalStateException("Decoded JPEG output is empty")
            }

            if (!outJpg.exists() || outJpg.length() <= 0L) {
                if (!decodedFile.renameTo(outJpg)) {
                    decodedFile.copyTo(outJpg, overwrite = true)
                }
            }

            if (!outJpg.exists() || outJpg.length() <= 0L) {
                throw IllegalStateException("Failed to persist cached JPEG")
            }

            mapOf(
                "jpegPath" to outJpg.absolutePath,
                "byteLength" to outJpg.length().toInt()
            )
        } finally {
            if (tmpHeic.exists()) tmpHeic.delete()
            if (tempJpg.exists()) tempJpg.delete()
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
