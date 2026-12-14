import 'dart:async';

import 'package:flutter/services.dart';

class BackgroundTransferEvent {
  const BackgroundTransferEvent({
    required this.jobId,
    required this.kind,
    required this.name,
    required this.mimeType,
    required this.fileId,
    required this.folderId,
    required this.status,
    this.stage = '',
    required this.bytesTransferred,
    required this.totalBytes,
    required this.progress,
    required this.speedBps,
    this.error,
    this.isMalicious = false,
    this.savedUri,
    this.displayPath,
  });

  final String jobId;
  final String kind;
  final String name;
  final String mimeType;
  final String? fileId;
  final String? folderId;
  final String status;
  final String stage;
  final int bytesTransferred;
  final int totalBytes;
  final double progress;
  final double speedBps;
  final String? error;
  final bool isMalicious;
  final String? savedUri;
  final String? displayPath;

  bool get isTerminal =>
      status == 'completed' || status == 'error' || status == 'cancelled';

  factory BackgroundTransferEvent.fromMap(Map<dynamic, dynamic> map) {
    return BackgroundTransferEvent(
      jobId: (map['jobId'] ?? '').toString(),
      kind: (map['kind'] ?? '').toString(),
      name: (map['name'] ?? 'file').toString(),
      mimeType: (map['mimeType'] ?? 'application/octet-stream').toString(),
      fileId: map['fileId']?.toString(),
      folderId: map['folderId']?.toString(),
      status: (map['status'] ?? 'queued').toString(),
      stage: (map['stage'] ?? '').toString(),
      bytesTransferred: map['bytesTransferred'] is num
          ? (map['bytesTransferred'] as num).toInt()
          : 0,
      totalBytes:
          map['totalBytes'] is num ? (map['totalBytes'] as num).toInt() : 0,
      progress:
          map['progress'] is num ? (map['progress'] as num).toDouble() : 0.0,
      speedBps:
          map['speedBps'] is num ? (map['speedBps'] as num).toDouble() : 0.0,
      error: map['error']?.toString(),
      isMalicious: map['isMalicious'] == true,
      savedUri: map['savedUri']?.toString(),
      displayPath: map['displayPath']?.toString(),
    );
  }
}

class BackgroundTransferService {
  BackgroundTransferService({
    required this.transfersChannel,
    required this.transferEventsChannel,
    required this.shareChannel,
    required this.googleChannel,
    required this.readLocalToken,
  });

  final MethodChannel transfersChannel;
  final EventChannel transferEventsChannel;
  final MethodChannel shareChannel;
  final MethodChannel googleChannel;
  final Future<String?> Function() readLocalToken;

  Stream<BackgroundTransferEvent>? _broadcastStream;
  bool _notifRequested = false;

  Stream<BackgroundTransferEvent> get events {
    _broadcastStream ??= transferEventsChannel
        .receiveBroadcastStream()
        .where((event) => event is Map)
        .map((event) => BackgroundTransferEvent.fromMap(event as Map))
        .asBroadcastStream();
    return _broadcastStream!;
  }

  Future<void> ensureNotificationPermission() async {
    if (_notifRequested) return;
    _notifRequested = true;
    try {
      await transfersChannel.invokeMethod<bool>('requestNotificationPermission');
    } catch (_) {}
  }

  Future<Map<String, String>> resolveAuthCredentials() async {
    String cookieHeader = '';
    String cgToken = '';
    try {
      final rawState = await shareChannel
          .invokeMethod<Map<dynamic, dynamic>>('getWebAuthState');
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

    return <String, String>{
      'authCookie': cookieHeader,
      'authToken': bearer,
    };
  }

  Future<List<String>> enqueueBackgroundUpload({
    required List<Map<String, dynamic>> jobs,
    String? folderId,
  }) async {
    if (jobs.isEmpty) return const <String>[];
    await ensureNotificationPermission();
    final creds = await resolveAuthCredentials();
    final raw = await transfersChannel.invokeMethod<List<dynamic>>(
      'enqueueBackgroundUpload',
      <String, dynamic>{
        'jobs': jobs,
        'folderId': folderId,
        'authCookie': creds['authCookie'] ?? '',
        'authToken': creds['authToken'] ?? '',
      },
    );
    if (raw == null) return const <String>[];
    return raw.map((e) => e.toString()).toList();
  }

  Future<String> enqueueBackgroundDownload({
    String? id,
    required String url,
    String? fileId,
    bool isShared = false,
    required String name,
    String? mimeType,
    int totalSizeHint = 0,
    String? authHeaderOverride,
  }) async {
    await ensureNotificationPermission();
    final creds = await resolveAuthCredentials();
    var token = creds['authToken'] ?? '';
    if (authHeaderOverride != null && authHeaderOverride.isNotEmpty) {
      final cleaned = authHeaderOverride.startsWith('Bearer ')
          ? authHeaderOverride.substring(7).trim()
          : authHeaderOverride.trim();
      if (cleaned.isNotEmpty) token = cleaned;
    }
    final result = await transfersChannel.invokeMethod<String>(
      'enqueueBackgroundDownload',
      <String, dynamic>{
        'id': id,
        'url': url,
        'fileId': fileId,
        'isShared': isShared,
        'name': name,
        'mimeType': mimeType,
        'totalSizeHint': totalSizeHint,
        'authCookie': creds['authCookie'] ?? '',
        'authToken': token,
      },
    );
    return result ?? (id ?? '');
  }

  Future<void> cancelTransfer(String jobId) async {
    try {
      await transfersChannel.invokeMethod<bool>(
        'cancelTransfer',
        <String, dynamic>{'jobId': jobId},
      );
    } catch (_) {}
  }

  Future<List<BackgroundTransferEvent>> getActiveTransfers() async {
    try {
      final raw =
          await transfersChannel.invokeMethod<List<dynamic>>('getActiveTransfers');
      if (raw == null) return const <BackgroundTransferEvent>[];
      return raw
          .whereType<Map>()
          .map(BackgroundTransferEvent.fromMap)
          .toList();
    } catch (_) {
      return const <BackgroundTransferEvent>[];
    }
  }
}
