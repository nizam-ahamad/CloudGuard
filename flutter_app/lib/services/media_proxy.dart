import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// Localhost HTTP proxy that pools TLS connections to `files.cloudguard.site`,
/// caches lightbox images on disk (`cg_img_cache/<urlHash>.jpg`), and natively
/// converts/optimizes `.heic`/`.heif`/`.jpg`/`.png`/`.webp` via `prepareLightboxImage`.
class MediaProxy {
  MediaProxy._internal();

  static final MediaProxy instance = MediaProxy._internal();

  static const MethodChannel _nativeThumbChannel =
      MethodChannel('site.cloudguard/native_thumb');

  static const Set<String> _heicExtensions = <String>{'heic', 'heif'};
  static const Set<String> _imageExtensions = <String>{
    'heic',
    'heif',
    'jpg',
    'jpeg',
    'png',
    'webp',
    'gif',
    'bmp',
    'avif',
    'svg',
    'ico',
    'tif',
    'tiff',
  };

  final HttpClient _httpClient = HttpClient()
    ..maxConnectionsPerHost = 6
    ..idleTimeout = const Duration(seconds: 60)
    ..connectionTimeout = const Duration(seconds: 15);

  HttpServer? _server;
  Directory? _imgCacheDir;

  final Map<String, Future<String?>> _inFlightImages =
      <String, Future<String?>>{};
  final Map<String, Future<void>> _inFlightPrefetches =
      <String, Future<void>>{};
  final Map<String, String> _prefetchedAccessUrls = <String, String>{};

  int? get port => _server?.port;
  bool get isRunning => _server != null;

  static const int _maxProxyDiskCacheBytes = 120 * 1024 * 1024;
  static const Duration _staleTempAge = Duration(hours: 24);

  Future<void> _evictImgCacheIfNeeded() async {
    final cacheDir = _imgCacheDir;
    if (cacheDir == null) return;
    try {
      final now = DateTime.now();
      final entries = <FileSystemEntity>[];
      await for (final entity in cacheDir.list(followLinks: false)) {
        entries.add(entity);
      }
      final files = <({File file, int size, DateTime modified})>[];
      var totalBytes = 0;
      for (final entity in entries) {
        if (entity is! File) continue;
        try {
          final stat = await entity.stat();
          final name = entity.path.split(Platform.pathSeparator).last;
          if ((name.endsWith('.tmp') || name.endsWith('.part')) &&
              now.difference(stat.modified) > _staleTempAge) {
            await entity.delete();
            continue;
          }
          files.add((file: entity, size: stat.size, modified: stat.modified));
          totalBytes += stat.size;
        } catch (_) {}
      }
      if (totalBytes <= _maxProxyDiskCacheBytes) return;
      final targetCap = (_maxProxyDiskCacheBytes * 85) ~/ 100;
      files.sort((a, b) => a.modified.compareTo(b.modified));
      for (final item in files) {
        if (totalBytes <= targetCap) break;
        try {
          await item.file.delete();
          totalBytes -= item.size;
        } catch (_) {}
      }
    } catch (_) {}
  }

  Future<void> start() async {
    if (_server != null) return;

    final tempDir = await getTemporaryDirectory();
    final cacheDir =
        Directory('${tempDir.path}${Platform.pathSeparator}cg_img_cache');
    if (!await cacheDir.exists()) {
      await cacheDir.create(recursive: true);
    }
    _imgCacheDir = cacheDir;
    unawaited(_evictImgCacheIfNeeded());

    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    _server = server;
    server.listen(_handleRequest, onError: (_) {});

    unawaited(_prewarmTlsConnections());
  }

  Future<void> _prewarmTlsConnections() async {
    for (final endpoint in const <String>[
      'https://api.cloudguard.site',
      'https://files.cloudguard.site',
    ]) {
      try {
        final req = await _httpClient.headUrl(Uri.parse(endpoint));
        final res = await req.close();
        await res.drain<void>();
      } catch (_) {
        // Ignore DNS/TLS prewarm failures when offline.
      }
    }
  }

  String proxyUrl(String remoteUrl, {String? fileName}) {
    final server = _server;
    if (server == null || remoteUrl.isEmpty) return remoteUrl;
    if (remoteUrl.startsWith('http://127.0.0.1:')) return remoteUrl;

    return Uri(
      scheme: 'http',
      host: '127.0.0.1',
      port: server.port,
      path: '/media',
      queryParameters: <String, String>{
        'url': remoteUrl,
        'name': fileName ?? '',
      },
    ).toString();
  }

  Future<void> prefetchItem({
    required String fileId,
    required String authHeader,
    String? fileName,
    String? mimeType,
  }) async {
    if (fileId.isEmpty || _server == null) return;
    if (_inFlightPrefetches.containsKey(fileId)) {
      return _inFlightPrefetches[fileId];
    }

    final future = () async {
      try {
        var accessUrl = _prefetchedAccessUrls[fileId];
        var resolvedName = fileName ?? '';
        var resolvedMime = mimeType ?? '';

        if (accessUrl == null || accessUrl.isEmpty) {
          final apiUri = Uri.parse(
            'https://api.cloudguard.site/api/files/$fileId/access',
          );
          final req = await _httpClient.getUrl(apiUri);
          await _applyUpstreamHeaders(
            req,
            apiUri,
            authHeader: authHeader,
          );
          final res = await req.close();
          if (res.statusCode < 200 || res.statusCode >= 300) {
            await res.drain<void>();
            return;
          }
          final bodyText = await utf8.decodeStream(res);
          final decoded = jsonDecode(bodyText);
          if (decoded is! Map) return;

          accessUrl = (decoded['accessUrl'] ??
                  decoded['url'] ??
                  decoded['downloadUrl'])
              ?.toString();
          if (accessUrl == null || accessUrl.isEmpty) return;

          final fileObj = decoded['file'];
          if (fileObj is Map) {
            resolvedName = (fileObj['originalName'] ??
                    fileObj['name'] ??
                    resolvedName)
                .toString();
            resolvedMime = (fileObj['mimeType'] ??
                    fileObj['mimetype'] ??
                    resolvedMime)
                .toString();
          }
          _prefetchedAccessUrls[fileId] = accessUrl;
          if (_prefetchedAccessUrls.length > 200) {
            _prefetchedAccessUrls.remove(_prefetchedAccessUrls.keys.first);
          }
        }

        if (_isImageAsset(resolvedName, resolvedMime, accessUrl)) {
          final key = _hashUrl(accessUrl);
          await _ensureCachedLightboxImage(
            accessUrl,
            key,
            fileName: resolvedName,
            mimeType: resolvedMime,
          );
        }
      } catch (_) {
        // Prefetch errors are strictly non-fatal.
      } finally {
        _inFlightPrefetches.remove(fileId);
      }
    }();

    _inFlightPrefetches[fileId] = future;
    return future;
  }

  Future<void> _handleRequest(HttpRequest request) async {
    _applyCorsHeaders(request);

    if (request.method == 'OPTIONS') {
      request.response.statusCode = HttpStatus.noContent;
      await request.response.close();
      return;
    }

    if (request.uri.path != '/media') {
      request.response.statusCode = HttpStatus.notFound;
      await request.response.close();
      return;
    }

    final remoteUrl = request.uri.queryParameters['url'] ?? '';
    final fileName = request.uri.queryParameters['name'] ?? '';
    if (remoteUrl.isEmpty) {
      request.response.statusCode = HttpStatus.badRequest;
      await request.response.close();
      return;
    }

    try {
      final key = _hashUrl(remoteUrl);
      await _serveLightboxImage(request, remoteUrl, key, fileName: fileName);
    } catch (_) {
      try {
        request.response.statusCode = HttpStatus.badGateway;
        await request.response.close();
      } catch (_) {}
    }
  }

  Future<void> _serveLightboxImage(
    HttpRequest request,
    String remoteUrl,
    String key, {
    required String fileName,
  }) async {
    final isKnownHeic = _isHeicAsset(fileName, null, remoteUrl);
    final servedPath = await _ensureCachedLightboxImage(
      remoteUrl,
      key,
      fileName: fileName,
    );

    if (servedPath != null) {
      final file = File(servedPath);
      if (await file.exists()) {
        final contentType = servedPath.endsWith('.jpg')
            ? 'image/jpeg'
            : await _readCachedContentType(key, fallback: 'image/jpeg');
        final bytes = await file.readAsBytes();
        try {
          request.response.statusCode = HttpStatus.ok;
          request.response.headers
            ..set(HttpHeaders.contentTypeHeader, contentType)
            ..set(HttpHeaders.contentLengthHeader, bytes.length.toString())
            ..set(HttpHeaders.cacheControlHeader, 'max-age=86400');
          if (request.method != 'HEAD') {
            request.response.add(bytes);
          }
          await request.response.close();
        } catch (_) {
          // Ignore client disconnect during fast gallery swipes.
        }
        return;
      }
    }

    if (isKnownHeic) {
      try {
        request.response.statusCode = HttpStatus.badGateway;
        await request.response.close();
      } catch (_) {}
      return;
    }

    await _proxyDirect(request, remoteUrl);
  }

  Future<String?> _ensureCachedLightboxImage(
    String remoteUrl,
    String key, {
    String fileName = '',
    String mimeType = '',
  }) async {
    final cacheDir = _imgCacheDir;
    if (cacheDir == null) return null;

    final jpgFile = File('${cacheDir.path}${Platform.pathSeparator}$key.jpg');
    if (await jpgFile.exists() && await jpgFile.length() > 0) {
      return jpgFile.path;
    }

    final fallbackRawFile =
        File('${cacheDir.path}${Platform.pathSeparator}$key.raw');
    if (!_isHeicAsset(fileName, mimeType, remoteUrl) &&
        await fallbackRawFile.exists() &&
        await fallbackRawFile.length() > 0) {
      return fallbackRawFile.path;
    }

    final existing = _inFlightImages[key];
    if (existing != null) return existing;

    final future = () async {
      final tempFile =
          File('${cacheDir.path}${Platform.pathSeparator}$key.tmp');
      try {
        final uri = Uri.parse(remoteUrl);
        final req = await _httpClient.getUrl(uri);
        await _applyUpstreamHeaders(req, uri);
        final res = await req.close();
        if (res.statusCode < 200 || res.statusCode >= 300) {
          await res.drain<void>();
          return null;
        }

        final upstreamCt =
            res.headers.contentType?.mimeType.toLowerCase() ?? '';
        final isHeic = _isHeicAsset(fileName, upstreamCt, remoteUrl) ||
            _isHeicAsset(fileName, mimeType, remoteUrl);
        final isImage = isHeic ||
            _isImageAsset(fileName, upstreamCt, remoteUrl) ||
            _isImageAsset(fileName, mimeType, remoteUrl);

        final sink = tempFile.openWrite();
        await res.pipe(sink);
        await sink.close();

        if (!await tempFile.exists() || await tempFile.length() == 0) {
          return null;
        }

        if (isImage && Platform.isAndroid) {
          final preparedPath = await _nativeThumbChannel.invokeMethod<String>(
            'prepareLightboxImage',
            <String, dynamic>{
              'inputPath': tempFile.path,
              'outputPath': jpgFile.path,
            },
          );
          if (preparedPath != null &&
              preparedPath.isNotEmpty &&
              await jpgFile.exists() &&
              await jpgFile.length() > 0) {
            unawaited(tempFile.delete().catchError((_) => tempFile));
            unawaited(_evictImgCacheIfNeeded());
            return jpgFile.path;
          }
        }

        if (isHeic) {
          // Never pass raw .heic/.heif bytes to Chromium.
          unawaited(tempFile.delete().catchError((_) => tempFile));
          return null;
        }

        await tempFile.rename(fallbackRawFile.path);
        if (upstreamCt.isNotEmpty) {
          await File('${cacheDir.path}${Platform.pathSeparator}$key.raw.ct')
              .writeAsString(upstreamCt, flush: true);
        }
        unawaited(_evictImgCacheIfNeeded());
        return fallbackRawFile.path;
      } catch (_) {
        unawaited(tempFile.delete().catchError((_) => tempFile));
        return null;
      } finally {
        _inFlightImages.remove(key);
      }
    }();

    _inFlightImages[key] = future;
    return future;
  }

  Future<void> _proxyDirect(
    HttpRequest request,
    String remoteUrl,
  ) async {
    final uri = Uri.parse(remoteUrl);
    final req = await _httpClient.openUrl(request.method, uri);
    await _applyUpstreamHeaders(req, uri);
    final res = await req.close();

    request.response.statusCode = res.statusCode;

    final ct = res.headers.value(HttpHeaders.contentTypeHeader);
    if (ct != null) {
      request.response.headers.set(HttpHeaders.contentTypeHeader, ct);
    }
    final cl = res.headers.value(HttpHeaders.contentLengthHeader);
    if (cl != null) {
      request.response.headers.set(HttpHeaders.contentLengthHeader, cl);
    }

    try {
      await for (final chunk in res) {
        request.response.add(chunk);
      }
    } catch (_) {
      // Ignore client disconnect during fast swipes.
    } finally {
      try {
        await request.response.close();
      } catch (_) {}
    }
  }

  Future<void> _applyUpstreamHeaders(
    HttpClientRequest req,
    Uri uri, {
    String? authHeader,
  }) async {
    if (authHeader != null && authHeader.isNotEmpty) {
      req.headers.set(HttpHeaders.authorizationHeader, authHeader);
    }
    if (uri.host.toLowerCase().endsWith('cloudguard.site')) {
      req.headers.set(HttpHeaders.refererHeader, 'https://cloudguard.site/');
      try {
        final cookies = await WebViewCookieManager().getCookies(domain: uri);
        if (cookies.isNotEmpty) {
          req.headers.set(
            HttpHeaders.cookieHeader,
            cookies.map((c) => '${c.name}=${c.value}').join('; '),
          );
        }
      } catch (_) {}
    }
  }

  void _applyCorsHeaders(HttpRequest request) {
    request.response.headers
      ..set('Access-Control-Allow-Origin', '*')
      ..set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
      ..set(
        'Access-Control-Allow-Headers',
        'Range, Content-Type, Authorization',
      )
      ..set(
        'Access-Control-Expose-Headers',
        'Content-Length, Content-Range, Accept-Ranges',
      );
  }

  Future<String> _readCachedContentType(
    String key, {
    required String fallback,
  }) async {
    final cacheDir = _imgCacheDir;
    if (cacheDir == null) return fallback;
    try {
      final ctFile =
          File('${cacheDir.path}${Platform.pathSeparator}$key.raw.ct');
      if (await ctFile.exists()) {
        final ct = (await ctFile.readAsString()).trim();
        if (ct.isNotEmpty) return ct;
      }
    } catch (_) {}
    return fallback;
  }

  String _hashUrl(String url) => sha256.convert(utf8.encode(url)).toString();

  String? _extractDispositionFileName(String remoteUrl) {
    try {
      final uri = Uri.tryParse(remoteUrl);
      if (uri == null) return null;
      final disp = uri.queryParameters['response-content-disposition'] ??
          uri.queryParameters['content-disposition'] ??
          '';
      if (disp.isEmpty) return null;
      final utfMatch =
          RegExp(r"filename\*=UTF-8''([^;]+)", caseSensitive: false)
              .firstMatch(disp);
      if (utfMatch != null && utfMatch.group(1) != null) {
        return Uri.decodeComponent(utfMatch.group(1)!).trim();
      }
      final asciiMatch =
          RegExp(r'filename="?([^";]+)"?', caseSensitive: false)
              .firstMatch(disp);
      if (asciiMatch != null && asciiMatch.group(1) != null) {
        return asciiMatch.group(1)!.trim();
      }
    } catch (_) {}
    return null;
  }

  bool _isHeicAsset(String name, String? mimeType, String url) {
    final mime = (mimeType ?? '').toLowerCase().trim();
    if (mime == 'image/heic' ||
        mime == 'image/heif' ||
        mime == 'image/heic-sequence' ||
        mime == 'image/heif-sequence' ||
        mime.contains('heic') ||
        mime.contains('heif')) {
      return true;
    }
    final lowerName = name.trim().toLowerCase();
    if (lowerName.contains('.')) {
      final nameExt = lowerName.split('.').last;
      if (_heicExtensions.contains(nameExt)) return true;
    }
    final dispName = _extractDispositionFileName(url)?.toLowerCase() ?? '';
    if (dispName.contains('.')) {
      final dispExt = dispName.split('.').last;
      if (_heicExtensions.contains(dispExt)) return true;
    }
    final urlPath = Uri.tryParse(url)?.path.toLowerCase() ?? '';
    if (urlPath.contains('.')) {
      final pathExt = urlPath.split('.').last;
      if (_heicExtensions.contains(pathExt)) return true;
    }
    return false;
  }

  bool _isImageAsset(String name, String? mimeType, String url) {
    final mime = (mimeType ?? '').toLowerCase().trim();
    if (mime.startsWith('image/')) return true;
    if (_isHeicAsset(name, mimeType, url)) return true;
    final lowerName = name.trim().toLowerCase();
    if (lowerName.contains('.') &&
        _imageExtensions.contains(lowerName.split('.').last)) {
      return true;
    }
    final dispName = _extractDispositionFileName(url)?.toLowerCase() ?? '';
    if (dispName.contains('.') &&
        _imageExtensions.contains(dispName.split('.').last)) {
      return true;
    }
    final urlPath = Uri.tryParse(url)?.path.toLowerCase() ?? '';
    if (urlPath.contains('.') &&
        _imageExtensions.contains(urlPath.split('.').last)) {
      return true;
    }
    return false;
  }
}
