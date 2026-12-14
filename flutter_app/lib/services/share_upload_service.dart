import 'dart:async';
import 'dart:io';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
import 'package:flutter/services.dart';

import 'background_transfer_service.dart';

class SharedUploadItem {
  SharedUploadItem({
    required this.id,
    required this.path,
    required this.name,
    required this.mimeType,
    required this.size,
  });

  final String id;
  final String path;
  String name;
  final String mimeType;
  final int size;

  String get originalExtension {
    final dotIdx = name.lastIndexOf('.');
    if (dotIdx <= 0 || dotIdx == name.length - 1) return '';
    return name.substring(dotIdx);
  }

  bool get isImage => mimeType.toLowerCase().startsWith('image/');
  bool get isVideo => mimeType.toLowerCase().startsWith('video/');

  factory SharedUploadItem.fromMap(Map<dynamic, dynamic> map) {
    return SharedUploadItem(
      id: (map['id'] ?? '').toString(),
      path: (map['path'] ?? '').toString(),
      name: (map['name'] ?? 'shared_file').toString(),
      mimeType: (map['mimeType'] ?? 'application/octet-stream').toString(),
      size: map['size'] is num ? (map['size'] as num).toInt() : 0,
    );
  }
}

class VaultUserProfile {
  const VaultUserProfile({
    required this.id,
    required this.name,
    required this.email,
    required this.avatar,
    required this.storageUsed,
    required this.storageLimit,
  });

  final String id;
  final String name;
  final String email;
  final String avatar;
  final int storageUsed;
  final int storageLimit;

  factory VaultUserProfile.fromJson(Map<String, dynamic> json) {
    final u = (json['user'] is Map)
        ? Map<String, dynamic>.from(json['user'] as Map)
        : json;
    return VaultUserProfile(
      id: (u['_id'] ?? u['id'] ?? '').toString(),
      name: (u['name'] ?? '').toString(),
      email: (u['email'] ?? '').toString(),
      avatar: (u['avatar'] ?? '').toString(),
      storageUsed:
          u['storageUsed'] is num ? (u['storageUsed'] as num).toInt() : 0,
      storageLimit: u['storageLimit'] is num
          ? (u['storageLimit'] as num).toInt()
          : 5368709120,
    );
  }
}

class VaultFolder {
  const VaultFolder({
    required this.id,
    required this.name,
    required this.parentId,
  });

  final String id;
  final String name;
  final String? parentId;

  factory VaultFolder.fromJson(Map<String, dynamic> json) {
    final rawParent = json['parentId'] ?? json['parentFolder'];
    return VaultFolder(
      id: (json['_id'] ?? json['id'] ?? '').toString(),
      name: (json['name'] ?? 'Folder').toString(),
      parentId: rawParent == null || rawParent.toString().isEmpty
          ? null
          : rawParent.toString(),
    );
  }
}

class ShareUploadBatchResult {
  const ShareUploadBatchResult({
    required this.uploadedCount,
    required this.malwareBlocked,
    required this.errors,
  });

  final int uploadedCount;
  final List<String> malwareBlocked;
  final List<String> errors;

  bool get hasErrors => malwareBlocked.isNotEmpty || errors.isNotEmpty;
}

class _DigestSink implements Sink<Digest> {
  Digest? value;

  @override
  void add(Digest data) {
    value = data;
  }

  @override
  void close() {}
}

class ShareUploadService {
  ShareUploadService({
    required this.shareChannel,
    required this.thumbChannel,
    required this.googleChannel,
    required this.readLocalToken,
    required this.clearLocalSession,
    this.backgroundTransferService,
    this.resolveUserAgent,
  }) : _dio = Dio(
          BaseOptions(
            baseUrl: apiBaseUrl,
            connectTimeout: const Duration(seconds: 25),
            receiveTimeout: const Duration(minutes: 5),
            sendTimeout: const Duration(minutes: 15),
            headers: const <String, String>{
              'User-Agent': fallbackMobileUserAgent,
            },
          ),
        );

  static const String apiBaseUrl = 'https://api.cloudguard.site/api';
  static const String webOrigin = 'https://cloudguard.site';
  static const String fallbackMobileUserAgent =
      'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 CloudGuardApp/1.0.0';

  final MethodChannel shareChannel;
  final MethodChannel thumbChannel;
  final MethodChannel googleChannel;
  final Future<String?> Function() readLocalToken;
  final Future<void> Function() clearLocalSession;
  final BackgroundTransferService? backgroundTransferService;
  final Future<String> Function()? resolveUserAgent;
  final Dio _dio;

  Future<String> _getMobileUserAgent() async {
    try {
      final ua = (await resolveUserAgent?.call())?.trim() ?? '';
      if (ua.isNotEmpty && ua.contains('Android')) {
        return ua;
      }
    } catch (_) {}
    return fallbackMobileUserAgent;
  }

  Future<Map<String, String>> _buildAuthHeaders() async {
    String cookieHeader = '';
    String cgToken = '';
    try {
      final rawState =
          await shareChannel.invokeMethod<Map<dynamic, dynamic>>('getWebAuthState');
      if (rawState != null) {
        cookieHeader = (rawState['cookieHeader'] ?? '').toString().trim();
        cgToken = (rawState['cgAuthToken'] ?? '').toString().trim();
      }
    } catch (_) {}

    String localToken = '';
    try {
      localToken = (await readLocalToken())?.trim() ?? '';
    } catch (_) {}

    String nativePrefsToken = '';
    try {
      final rawPrefs = await googleChannel
          .invokeMethod<Map<dynamic, dynamic>>('getAuthSession');
      nativePrefsToken = (rawPrefs?['token'] ?? '').toString().trim();
    } catch (_) {}

    final bearer = localToken.isNotEmpty &&
            localToken != 'null' &&
            localToken != 'undefined' &&
            localToken != 'cookie-session'
        ? localToken
        : (nativePrefsToken.isNotEmpty ? nativePrefsToken : cgToken);

    final ua = await _getMobileUserAgent();
    final headers = <String, String>{
      'Origin': webOrigin,
      'Referer': '$webOrigin/',
      'User-Agent': ua,
      'Accept': 'application/json',
    };
    if (cookieHeader.isNotEmpty) {
      headers['Cookie'] = cookieHeader;
    }
    if (bearer.isNotEmpty) {
      headers['Authorization'] = 'Bearer $bearer';
    }
    return headers;
  }

  Future<VaultUserProfile?> fetchCurrentUser() async {
    try {
      final headers = await _buildAuthHeaders();
      if (!headers.containsKey('Cookie') && !headers.containsKey('Authorization')) {
        return null;
      }
      final res = await _dio.get<dynamic>(
        '/auth/me',
        options: Options(headers: headers),
      );
      if (res.statusCode == 200 && res.data is Map) {
        return VaultUserProfile.fromJson(
          Map<String, dynamic>.from(res.data as Map),
        );
      }
      return null;
    } on DioException catch (e) {
      if (e.response?.statusCode == 401) {
        return null;
      }
      rethrow;
    }
  }

  Future<void> logoutSession() async {
    try {
      final headers = await _buildAuthHeaders();
      if (headers.containsKey('Cookie') || headers.containsKey('Authorization')) {
        await _dio.post<dynamic>(
          '/auth/logout',
          options: Options(
            headers: headers,
            validateStatus: (_) => true,
          ),
        );
      }
    } catch (_) {}

    try {
      await googleChannel.invokeMethod<bool>('signOutGoogle');
    } catch (_) {}

    try {
      await shareChannel.invokeMethod<bool>('clearWebAuthCookies');
    } catch (_) {}

    try {
      await clearLocalSession();
    } catch (_) {}
  }

  Future<List<VaultFolder>> fetchFolders({String? parentId}) async {
    final headers = await _buildAuthHeaders();
    final query = <String, dynamic>{};
    if (parentId != null && parentId.isNotEmpty) {
      query['parentId'] = parentId;
    }
    final res = await _dio.get<dynamic>(
      '/folders',
      queryParameters: query.isEmpty ? null : query,
      options: Options(headers: headers),
    );
    final data = res.data;
    if (data is List) {
      return data
          .whereType<Map>()
          .map((m) => VaultFolder.fromJson(Map<String, dynamic>.from(m)))
          .toList();
    }
    return const <VaultFolder>[];
  }

  Future<VaultFolder> createFolder({
    required String name,
    String? parentId,
  }) async {
    final headers = await _buildAuthHeaders();
    try {
      final res = await _dio.post<dynamic>(
        '/folders',
        data: <String, dynamic>{
          'name': name.trim(),
          'parentId': parentId,
        },
        options: Options(
          headers: <String, String>{
            ...headers,
            'Content-Type': 'application/json',
          },
        ),
      );
      if (res.data is Map) {
        return VaultFolder.fromJson(Map<String, dynamic>.from(res.data as Map));
      }
      throw Exception('Unexpected server response');
    } on DioException catch (e) {
      throw Exception(_extractDioError(e, 'Failed to create folder'));
    }
  }

  Future<void> clearStaging({List<String>? paths}) async {
    try {
      await shareChannel.invokeMethod<bool>(
        'clearSharedStaging',
        paths == null ? null : <String, dynamic>{'paths': paths},
      );
    } catch (_) {}
  }

  Future<String> _computeSha256(String path) async {
    final output = _DigestSink();
    final input = sha256.startChunkedConversion(output);
    await for (final chunk in File(path).openRead()) {
      input.add(chunk);
    }
    input.close();
    return output.value.toString();
  }

  Future<String?> _generateThumbnailIfMedia(SharedUploadItem item) async {
    if (!item.isImage && !item.isVideo) return null;
    try {
      final dataUrl = await thumbChannel.invokeMethod<String>(
        'generateThumbnail',
        <String, dynamic>{
          'filePath': item.path,
          'mimeType': item.mimeType,
        },
      );
      if (dataUrl != null && dataUrl.startsWith('data:image/')) {
        return dataUrl;
      }
    } catch (_) {}
    return null;
  }

  Future<ShareUploadBatchResult> uploadBatch({
    required List<SharedUploadItem> items,
    required String? folderId,
    required VaultUserProfile? user,
    required void Function(int fileIndex, int totalFiles, double fraction, String stage)
        onProgress,
    CancelToken? cancelToken,
  }) async {
    final totalBytes = items.fold<int>(0, (sum, item) => sum + item.size);
    if (user != null &&
        user.storageLimit > 0 &&
        user.storageUsed + totalBytes > user.storageLimit) {
      throw Exception(
        'Not enough storage in your vault (${formatBytes(totalBytes)} needed, '
        '${formatBytes((user.storageLimit - user.storageUsed).clamp(0, user.storageLimit))} available).',
      );
    }

    final bgService = backgroundTransferService;
    if (Platform.isAndroid && bgService != null) {
      return _uploadBatchNativeBackground(
        bgService: bgService,
        items: items,
        folderId: folderId,
        onProgress: onProgress,
        cancelToken: cancelToken,
      );
    }

    int uploadedCount = 0;
    final malwareBlocked = <String>[];
    final errors = <String>[];
    final headers = await _buildAuthHeaders();
    final b2Dio = Dio(
      BaseOptions(
        connectTimeout: const Duration(seconds: 30),
        sendTimeout: const Duration(minutes: 20),
        receiveTimeout: const Duration(minutes: 5),
      ),
    );

    try {
      for (int i = 0; i < items.length; i++) {
        if (cancelToken?.isCancelled == true) {
          throw DioException.requestCancelled(
            requestOptions: RequestOptions(path: '/files/presigned-url'),
            reason: 'Cancelled by user',
          );
        }
        final item = items[i];
        final file = File(item.path);
        if (!await file.exists()) {
          errors.add('${item.name}: staged file missing');
          continue;
        }
        final actualSize = await file.length();
        if (actualSize <= 0) {
          errors.add('${item.name}: file is empty (0 bytes)');
          continue;
        }

        onProgress(i, items.length, 0.02, 'Preparing ${item.name}...');

        final shaHex = await _computeSha256(item.path);
        final thumbDataUrl = await _generateThumbnailIfMedia(item);

        onProgress(i, items.length, 0.08, 'Requesting upload slot...');

        final ticketRes = await _dio.post<dynamic>(
          '/files/presigned-url',
          data: <String, dynamic>{
            'fileName': item.name,
            'fileSize': actualSize,
            'mimeType': item.mimeType,
            'folderId': folderId,
          },
          options: Options(
            headers: <String, String>{
              ...headers,
              'Content-Type': 'application/json',
            },
          ),
          cancelToken: cancelToken,
        );

        final ticketData = ticketRes.data is Map
            ? Map<String, dynamic>.from(ticketRes.data as Map)
            : <String, dynamic>{};
        final presignedUrl =
            (ticketData['presignedUrl'] ?? ticketData['signedUrl'] ?? '')
                .toString();
        final fileId = (ticketData['fileId'] ?? '').toString();
        final s3Key =
            (ticketData['s3Key'] ?? ticketData['fileKey'] ?? '').toString();
        if (presignedUrl.isEmpty || fileId.isEmpty || s3Key.isEmpty) {
          throw Exception('Invalid upload ticket returned for ${item.name}');
        }

        onProgress(i, items.length, 0.1, 'Uploading ${item.name}...');

        await b2Dio.put<dynamic>(
          presignedUrl,
          data: file.openRead(),
          options: Options(
            headers: <String, dynamic>{
              Headers.contentLengthHeader: actualSize,
              Headers.contentTypeHeader: item.mimeType.isNotEmpty
                  ? item.mimeType
                  : 'application/octet-stream',
            },
          ),
          cancelToken: cancelToken,
          onSendProgress: (sent, total) {
            final denom = total > 0 ? total : actualSize;
            final ratio = denom > 0 ? (sent / denom).clamp(0.0, 1.0) : 0.0;
            final overallItem = 0.1 + ratio * 0.82;
            final pct = (ratio * 100).round().clamp(0, 100);
            onProgress(
              i,
              items.length,
              overallItem,
              'File ${i + 1} of ${items.length} • $pct%',
            );
          },
        );

        onProgress(i, items.length, 0.94, 'Verifying & scanning ${item.name}...');

        try {
          final finalizeRes = await _dio.post<dynamic>(
            '/files/finalize-upload',
            data: <String, dynamic>{
              'fileId': fileId,
              's3Key': s3Key,
              'sha256': shaHex,
              'thumbnail': thumbDataUrl,
            },
            options: Options(
              headers: <String, String>{
                ...headers,
                'Content-Type': 'application/json',
              },
              validateStatus: (status) => status != null && status < 500,
            ),
            cancelToken: cancelToken,
          );

          final finMap = finalizeRes.data is Map
              ? Map<String, dynamic>.from(finalizeRes.data as Map)
              : <String, dynamic>{};

          if (finMap['isMalicious'] == true) {
            final msg =
                (finMap['message'] ?? '${item.name} blocked as threat')
                    .toString();
            malwareBlocked.add(msg);
          } else if (finalizeRes.statusCode != null &&
              finalizeRes.statusCode! >= 200 &&
              finalizeRes.statusCode! < 300 &&
              finMap['success'] == true) {
            uploadedCount++;
          } else {
            errors.add(
              '${item.name}: ${(finMap['error'] ?? finMap['message'] ?? 'Finalization failed').toString()}',
            );
          }
        } on DioException catch (e) {
          final d = e.response?.data;
          if (d is Map && d['isMalicious'] == true) {
            malwareBlocked.add(
              (d['message'] ?? '${item.name} blocked as threat').toString(),
            );
          } else {
            errors.add('${item.name}: ${_extractDioError(e, 'Finalize failed')}');
          }
        }

        onProgress(i, items.length, 1.0, 'Done');
      }
    } on DioException catch (e) {
      if (CancelToken.isCancel(e)) {
        errors.add('Upload cancelled');
      } else {
        errors.add(_extractDioError(e, 'Upload failed'));
      }
    } finally {
      b2Dio.close();
    }

    return ShareUploadBatchResult(
      uploadedCount: uploadedCount,
      malwareBlocked: malwareBlocked,
      errors: errors,
    );
  }

  Future<ShareUploadBatchResult> _uploadBatchNativeBackground({
    required BackgroundTransferService bgService,
    required List<SharedUploadItem> items,
    required String? folderId,
    required void Function(int fileIndex, int totalFiles, double fraction, String stage)
        onProgress,
    CancelToken? cancelToken,
  }) async {
    final jobPayload = <Map<String, dynamic>>[];
    final indexById = <String, int>{};
    final pathById = <String, String>{};
    for (int i = 0; i < items.length; i++) {
      final item = items[i];
      final jobId = 'share_${DateTime.now().microsecondsSinceEpoch}_$i';
      indexById[jobId] = i;
      pathById[jobId] = item.path;
      jobPayload.add(<String, dynamic>{
        'id': jobId,
        'uriOrPath': item.path,
        'name': item.name,
        'mimeType': item.mimeType,
        'size': item.size,
      });
    }

    final expectedIds = indexById.keys.toSet();
    final terminalIds = <String>{};
    int uploadedCount = 0;
    final malwareBlocked = <String>[];
    final errors = <String>[];

    final completer = Completer<ShareUploadBatchResult>();
    late final StreamSubscription<BackgroundTransferEvent> sub;

    sub = bgService.events.listen((ev) {
      if (!expectedIds.contains(ev.jobId)) return;
      final fileIdx = indexById[ev.jobId] ?? 0;
      if (ev.isTerminal) {
        if (terminalIds.add(ev.jobId)) {
          final p = pathById[ev.jobId];
          if (p != null) {
            unawaited(clearStaging(paths: <String>[p]));
          }
          if (ev.status == 'completed') {
            uploadedCount++;
          } else if (ev.isMalicious) {
            malwareBlocked.add(ev.error ?? '${ev.name} blocked as threat');
          } else if (ev.status == 'cancelled') {
            errors.add('Upload cancelled');
          } else {
            errors.add('${ev.name}: ${ev.error ?? 'Upload failed'}');
          }
        }
        if (terminalIds.length >= expectedIds.length && !completer.isCompleted) {
          completer.complete(
            ShareUploadBatchResult(
              uploadedCount: uploadedCount,
              malwareBlocked: malwareBlocked,
              errors: errors,
            ),
          );
        }
      } else {
        final pct = ev.progress.round().clamp(0, 100);
        final speedLabel = ev.speedBps > 1024
            ? ' • ${formatBytes(ev.speedBps.toInt())}/s'
            : '';
        onProgress(
          fileIdx,
          items.length,
          (ev.progress / 100.0).clamp(0.0, 1.0),
          'File ${fileIdx + 1} of ${items.length} • $pct%$speedLabel',
        );
      }
    });

    cancelToken?.whenCancel.then((_) async {
      for (final jId in expectedIds) {
        if (!terminalIds.contains(jId)) {
          await bgService.cancelTransfer(jId);
        }
      }
    });

    try {
      await bgService.enqueueBackgroundUpload(
        jobs: jobPayload,
        folderId: folderId,
      );
      return await completer.future;
    } finally {
      await sub.cancel();
    }
  }

  static String _extractDioError(DioException e, String fallback) {
    final data = e.response?.data;
    if (data is Map) {
      final err = data['error'] ?? data['message'];
      if (err != null && err.toString().trim().isNotEmpty) {
        return err.toString().trim();
      }
    }
    if (e.message != null && e.message!.trim().isNotEmpty) {
      return e.message!.trim();
    }
    return fallback;
  }

  static String formatBytes(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(1)} KB';
    }
    if (bytes < 1024 * 1024 * 1024) {
      return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    }
    return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
  }
}
