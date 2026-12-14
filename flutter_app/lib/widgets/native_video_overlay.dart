import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

class NativeVideoSource {
  const NativeVideoSource({
    required this.videoUrl,
    required this.title,
    this.httpHeaders = const <String, String>{},
    this.fileId = '',
  });

  final String videoUrl;
  final String title;
  final Map<String, String> httpHeaders;
  final String fileId;
}

class NativeVideoOverlay extends StatefulWidget {
  const NativeVideoOverlay({
    super.key,
    required this.videoUrl,
    required this.title,
    required this.onClose,
    this.httpHeaders = const <String, String>{},
    this.fileId = '',
    this.sourceListenable,
    this.onVideoSwipe,
    this.onRetryFreshSource,
  });

  final String videoUrl;
  final String title;
  final Map<String, String> httpHeaders;
  final String fileId;
  final VoidCallback onClose;
  final ValueListenable<NativeVideoSource?>? sourceListenable;
  final ValueChanged<String>? onVideoSwipe;
  final Future<NativeVideoSource?> Function(NativeVideoSource current)?
      onRetryFreshSource;

  @override
  State<NativeVideoOverlay> createState() => _NativeVideoOverlayState();
}

class _NativeVideoOverlayState extends State<NativeVideoOverlay> {
  static const Color _bgDark = Color(0xFF0A0A0A);
  static const Color _emerald = Color(0xFF10B981);
  static const int _maxRetryAttempts = 3;
  static const Map<String, String> _browserHeaders = <String, String>{
    'User-Agent':
        'Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Referer': 'https://cloudguard.site/',
    'Origin': 'https://cloudguard.site',
  };

  VideoPlayerController? _controller;
  Timer? _hideControlsTimer;

  late String _activeVideoUrl = widget.videoUrl;
  late String _activeTitle = widget.title;
  late Map<String, String> _activeHttpHeaders = widget.httpHeaders;
  late String _activeFileId = widget.fileId;
  double _swipeDx = 0.0;
  bool _dragStartedInScrubber = false;

  bool _isInitialized = false;
  bool _hasError = false;
  bool _isRetrying = false;
  bool _disposed = false;
  int _attempt = 0;
  String? _errorText;
  bool _showControls = true;
  bool _isMuted = false;
  bool _isLandscape = false;
  bool _isFillMode = false;

  @override
  void initState() {
    super.initState();
    widget.sourceListenable?.addListener(_onExternalSourceChanged);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    unawaited(_initPlayer(attempt: 1));
  }

  void _onExternalSourceChanged() {
    if (_disposed || !mounted) return;
    final next = widget.sourceListenable?.value;
    if (next == null) return;
    if (next.videoUrl == _activeVideoUrl && next.title == _activeTitle) return;
    setState(() {
      _activeVideoUrl = next.videoUrl;
      _activeTitle = next.title;
      _activeHttpHeaders = next.httpHeaders;
      _activeFileId = next.fileId;
      _swipeDx = 0.0;
      _isInitialized = false;
      _hasError = false;
      _isRetrying = false;
      _errorText = null;
      _showControls = true;
    });
    unawaited(_initPlayer(attempt: 1));
  }

  String _unwrapDirectVideoUrl(String rawUrl) {
    try {
      final parsed = Uri.parse(rawUrl);
      final isLoopback =
          parsed.host == '127.0.0.1' || parsed.host == 'localhost';
      if (isLoopback) {
        final originalUrl = parsed.queryParameters['url'];
        if (originalUrl != null && originalUrl.isNotEmpty) {
          return originalUrl;
        }
      }
    } catch (_) {}
    return rawUrl;
  }

  Map<String, String> _buildEffectiveHeaders() {
    return <String, String>{
      ..._browserHeaders,
      ..._activeHttpHeaders,
    };
  }

  Future<void> _disposeCurrentController() async {
    final prev = _controller;
    _controller = null;
    if (prev != null) {
      prev.removeListener(_onPlayerTick);
      try {
        await prev.dispose();
      } catch (_) {}
    }
  }

  Future<void> _initPlayer({required int attempt}) async {
    if (_disposed || !mounted) return;
    _attempt = attempt;
    _isRetrying = false;
    await _disposeCurrentController();
    if (_disposed || !mounted) return;

    final directUrl = _unwrapDirectVideoUrl(_activeVideoUrl);
    final controller = VideoPlayerController.networkUrl(
      Uri.parse(directUrl),
      httpHeaders: _buildEffectiveHeaders(),
    );
    _controller = controller;
    controller.addListener(_onPlayerTick);

    setState(() {
      _isInitialized = false;
      _hasError = false;
      _errorText = null;
    });

    try {
      await controller.initialize();
      if (_disposed || !mounted || _controller != controller) return;
      if (controller.value.hasError) {
        throw PlatformException(
          code: 'VIDEO_ERROR',
          message: controller.value.errorDescription ?? 'Playback error.',
        );
      }
      if (_isMuted) {
        await controller.setVolume(0.0);
      }
      setState(() {
        _isInitialized = true;
        _hasError = false;
        _errorText = null;
      });
      await controller.play();
      _scheduleHideControls();
    } catch (err) {
      if (_disposed || !mounted || _controller != controller) return;
      unawaited(_handlePlaybackError(err.toString()));
    }
  }

  Future<void> _handlePlaybackError(String message) async {
    if (_disposed || !mounted || _isRetrying) return;
    if (_attempt < _maxRetryAttempts) {
      _isRetrying = true;
      final delayMs = _attempt == 1 ? 350 : 800;
      await _disposeCurrentController();
      if (_disposed || !mounted) return;
      setState(() {
        _isInitialized = false;
        _hasError = false;
      });
      if (_attempt == 1 && widget.onRetryFreshSource != null) {
        try {
          final fresh = await widget.onRetryFreshSource!(
            NativeVideoSource(
              videoUrl: _activeVideoUrl,
              title: _activeTitle,
              httpHeaders: _activeHttpHeaders,
              fileId: _activeFileId,
            ),
          );
          if (_disposed || !mounted) return;
          if (fresh != null && fresh.videoUrl.isNotEmpty) {
            _activeVideoUrl = fresh.videoUrl;
            _activeTitle = fresh.title;
            _activeHttpHeaders = fresh.httpHeaders;
            if (fresh.fileId.isNotEmpty) {
              _activeFileId = fresh.fileId;
            }
          }
        } catch (_) {}
      }
      await Future<void>.delayed(Duration(milliseconds: delayMs));
      if (_disposed || !mounted) return;
      await _initPlayer(attempt: _attempt + 1);
      return;
    }

    if (!mounted) return;
    setState(() {
      _hasError = true;
      _errorText = message;
    });
  }

  void _onPlayerTick() {
    if (_disposed || !mounted) return;
    final controller = _controller;
    if (controller == null) return;
    if (controller.value.hasError && !_hasError && !_isRetrying) {
      unawaited(
        _handlePlaybackError(
          controller.value.errorDescription ?? 'Playback error.',
        ),
      );
      return;
    }
    setState(() {});
  }

  @override
  void dispose() {
    _disposed = true;
    widget.sourceListenable?.removeListener(_onExternalSourceChanged);
    _hideControlsTimer?.cancel();
    final prev = _controller;
    _controller = null;
    if (prev != null) {
      prev.removeListener(_onPlayerTick);
      prev.dispose();
    }
    _restoreSystemUi();
    super.dispose();
  }

  Future<void> _restoreSystemUi() async {
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    await SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
      DeviceOrientation.portraitUp,
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
  }

  void _scheduleHideControls() {
    _hideControlsTimer?.cancel();
    final controller = _controller;
    if (controller == null || !controller.value.isPlaying) return;
    _hideControlsTimer = Timer(const Duration(seconds: 3), () {
      final cur = _controller;
      if (mounted && cur != null && cur.value.isPlaying) {
        setState(() => _showControls = false);
      }
    });
  }

  void _toggleControls() {
    setState(() => _showControls = !_showControls);
    if (_showControls) {
      _scheduleHideControls();
    } else {
      _hideControlsTimer?.cancel();
    }
  }

  Future<void> _togglePlayPause() async {
    final controller = _controller;
    if (!_isInitialized || controller == null) return;
    if (controller.value.isPlaying) {
      await controller.pause();
      _hideControlsTimer?.cancel();
      if (mounted) setState(() => _showControls = true);
    } else {
      await controller.play();
      _scheduleHideControls();
      if (mounted) setState(() {});
    }
  }

  Future<void> _toggleMute() async {
    final controller = _controller;
    if (!_isInitialized || controller == null) return;
    final nextMuted = !_isMuted;
    await controller.setVolume(nextMuted ? 0.0 : 1.0);
    if (mounted) {
      setState(() => _isMuted = nextMuted);
      _scheduleHideControls();
    }
  }

  void _toggleFitMode() {
    setState(() => _isFillMode = !_isFillMode);
    _scheduleHideControls();
  }

  Future<void> _toggleOrientation() async {
    final nextLandscape = !_isLandscape;
    if (nextLandscape) {
      await SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
        DeviceOrientation.landscapeLeft,
        DeviceOrientation.landscapeRight,
      ]);
    } else {
      await SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
        DeviceOrientation.portraitUp,
      ]);
    }
    if (mounted) {
      setState(() => _isLandscape = nextLandscape);
      _scheduleHideControls();
    }
  }

  Future<void> _handleClose() async {
    await _restoreSystemUi();
    widget.onClose();
  }

  String _formatDuration(Duration d) {
    final totalSeconds = d.inSeconds;
    final hours = totalSeconds ~/ 3600;
    final minutes = (totalSeconds % 3600) ~/ 60;
    final seconds = totalSeconds % 60;
    final mm = minutes.toString().padLeft(2, '0');
    final ss = seconds.toString().padLeft(2, '0');
    if (hours > 0) {
      return '$hours:$mm:$ss';
    }
    return '$mm:$ss';
  }

  @override
  Widget build(BuildContext context) {
    final controller = _controller;
    final value = controller?.value ?? const VideoPlayerValue.uninitialized();
    final isBuffering = !_isInitialized || value.isBuffering;
    final videoSize = value.size;
    final safePadding = MediaQuery.paddingOf(context);
    final screenSize = MediaQuery.sizeOf(context);

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          _handleClose();
        }
      },
      child: Material(
        color: _bgDark,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: _toggleControls,
          onHorizontalDragStart: widget.onVideoSwipe == null
              ? null
              : (details) {
                  final bottomZone =
                      screenSize.height - (116.0 + safePadding.bottom);
                  _dragStartedInScrubber =
                      details.localPosition.dy > bottomZone;
                },
          onHorizontalDragUpdate: widget.onVideoSwipe == null
              ? null
              : (details) {
                  if (_dragStartedInScrubber) return;
                  final maxShift = screenSize.width * 0.45;
                  setState(() {
                    _swipeDx = (_swipeDx + details.delta.dx).clamp(
                      -maxShift,
                      maxShift,
                    );
                  });
                },
          onHorizontalDragEnd: widget.onVideoSwipe == null
              ? null
              : (details) {
                  if (_dragStartedInScrubber) {
                    _dragStartedInScrubber = false;
                    return;
                  }
                  final dx = _swipeDx;
                  final vx = details.primaryVelocity ?? 0.0;
                  setState(() {
                    _swipeDx = 0.0;
                  });
                  if (dx < -55.0 || vx < -350.0) {
                    widget.onVideoSwipe?.call('next');
                  } else if (dx > 55.0 || vx > 350.0) {
                    widget.onVideoSwipe?.call('prev');
                  }
                },
          onHorizontalDragCancel: () {
            _dragStartedInScrubber = false;
            if (_swipeDx != 0.0 && mounted) {
              setState(() => _swipeDx = 0.0);
            }
          },
          child: Stack(
            fit: StackFit.expand,
            children: [
              Transform.translate(
                offset: Offset(_swipeDx, 0.0),
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    if (_hasError)
                      Center(child: _buildErrorState())
                    else if (_isInitialized && controller != null)
                      SizedBox.expand(
                        child: FittedBox(
                          fit: _isFillMode ? BoxFit.cover : BoxFit.contain,
                          clipBehavior: Clip.hardEdge,
                          child: SizedBox(
                            width: videoSize.width > 0 ? videoSize.width : 1920,
                            height: videoSize.height > 0
                                ? videoSize.height
                                : 1080,
                            child: VideoPlayer(controller),
                          ),
                        ),
                      ),
                    if (isBuffering && !_hasError)
                      const Center(
                        child: CircularProgressIndicator(color: _emerald),
                      ),
                  ],
                ),
              ),
              IgnorePointer(
                ignoring: !_showControls,
                child: AnimatedOpacity(
                  opacity: _showControls ? 1.0 : 0.0,
                  duration: const Duration(milliseconds: 200),
                  child: _buildHudOverlay(value, safePadding),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildHudOverlay(VideoPlayerValue value, EdgeInsets safePadding) {
    return Column(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Container(
          padding: EdgeInsets.fromLTRB(
            12 + safePadding.left,
            10 + safePadding.top,
            12 + safePadding.right,
            10,
          ),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: <Color>[
                Colors.black.withValues(alpha: 0.78),
                Colors.transparent,
              ],
            ),
          ),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  _activeTitle.isNotEmpty ? _activeTitle : 'CloudGuard Video',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 15.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              IconButton(
                onPressed: _handleClose,
                tooltip: 'Close',
                icon: const Icon(
                  Icons.close_rounded,
                  color: Colors.white,
                  size: 24,
                ),
              ),
            ],
          ),
        ),
        if (_isInitialized && !_hasError)
          IconButton(
            onPressed: _togglePlayPause,
            iconSize: 60,
            style: IconButton.styleFrom(
              backgroundColor: Colors.black.withValues(alpha: 0.55),
              padding: const EdgeInsets.all(14),
            ),
            icon: Icon(
              value.isPlaying ? Icons.pause_rounded : Icons.play_arrow_rounded,
              color: Colors.white,
            ),
          ),
        Container(
          padding: EdgeInsets.fromLTRB(
            14 + safePadding.left,
            16,
            14 + safePadding.right,
            12 + safePadding.bottom,
          ),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.bottomCenter,
              end: Alignment.topCenter,
              colors: <Color>[
                Colors.black.withValues(alpha: 0.82),
                Colors.transparent,
              ],
            ),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (_isInitialized && _controller != null)
                VideoProgressIndicator(
                  _controller!,
                  allowScrubbing: true,
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  colors: VideoProgressColors(
                    playedColor: _emerald,
                    bufferedColor: Colors.white.withValues(alpha: 0.3),
                    backgroundColor: Colors.white.withValues(alpha: 0.14),
                  ),
                ),
              Row(
                children: [
                  IconButton(
                    onPressed: _isInitialized ? _togglePlayPause : null,
                    visualDensity: VisualDensity.compact,
                    icon: Icon(
                      value.isPlaying
                          ? Icons.pause_rounded
                          : Icons.play_arrow_rounded,
                      color: Colors.white,
                    ),
                  ),
                  Text(
                    '${_formatDuration(value.position)} / ${_formatDuration(value.duration)}',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12.5,
                      fontFeatures: <FontFeature>[FontFeature.tabularFigures()],
                    ),
                  ),
                  const Spacer(),
                  IconButton(
                    onPressed: _isInitialized ? _toggleMute : null,
                    tooltip: _isMuted ? 'Unmute' : 'Mute',
                    visualDensity: VisualDensity.compact,
                    icon: Icon(
                      _isMuted
                          ? Icons.volume_off_rounded
                          : Icons.volume_up_rounded,
                      color: Colors.white,
                    ),
                  ),
                  IconButton(
                    onPressed: _isInitialized ? _toggleFitMode : null,
                    tooltip: _isFillMode ? 'Fit' : 'Fill',
                    visualDensity: VisualDensity.compact,
                    icon: Icon(
                      _isFillMode
                          ? Icons.fit_screen_rounded
                          : Icons.crop_free_rounded,
                      color: Colors.white,
                    ),
                  ),
                  IconButton(
                    onPressed: _toggleOrientation,
                    tooltip: _isLandscape ? 'Portrait' : 'Landscape',
                    visualDensity: VisualDensity.compact,
                    icon: Icon(
                      _isLandscape
                          ? Icons.screen_lock_portrait_rounded
                          : Icons.screen_rotation_rounded,
                      color: Colors.white,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildErrorState() {
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(
            Icons.error_outline_rounded,
            color: Color(0xFFEF4444),
            size: 46,
          ),
          const SizedBox(height: 12),
          const Text(
            'Unable to play video',
            style: TextStyle(
              color: Colors.white,
              fontSize: 16.5,
              fontWeight: FontWeight.w600,
            ),
          ),
          if (_errorText != null) ...[
            const SizedBox(height: 8),
            Text(
              _errorText!,
              textAlign: TextAlign.center,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(color: Colors.grey.shade400, fontSize: 12.5),
            ),
          ],
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              ElevatedButton.icon(
                onPressed: () {
                  unawaited(_initPlayer(attempt: 1));
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: _emerald,
                  foregroundColor: Colors.black,
                ),
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text(
                  'Retry',
                  style: TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              const SizedBox(width: 12),
              OutlinedButton(
                onPressed: _handleClose,
                style: OutlinedButton.styleFrom(
                  foregroundColor: Colors.white,
                  side: BorderSide(color: Colors.grey.shade700),
                ),
                child: const Text(
                  'Close',
                  style: TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class NativeMediaItem {
  const NativeMediaItem({
    required this.id,
    required this.name,
    required this.isVideo,
    this.mimeType = '',
    this.size = 0,
    this.thumbnailUrl = '',
    this.thumbnailExpiresAtMs = 0,
    this.accessUrl = '',
    this.isShared = false,
  });

  final String id;
  final String name;
  final bool isVideo;
  final String mimeType;
  final int size;
  final String thumbnailUrl;
  final int thumbnailExpiresAtMs;
  final String accessUrl;
  final bool isShared;

  bool get hasFreshThumbnailUrl =>
      thumbnailUrl.isNotEmpty &&
      (thumbnailExpiresAtMs == 0 ||
          DateTime.now().millisecondsSinceEpoch < thumbnailExpiresAtMs);

  factory NativeMediaItem.fromJson(Map<String, dynamic> map) {
    final rawSize = map['size'];
    final parsedSize = rawSize is num
        ? rawSize.toInt()
        : int.tryParse(rawSize?.toString() ?? '') ?? 0;
    final rawThumbExp = map['thumbnailExpiresAt'];
    final thumbUrl = (map['thumbnailUrl'] ?? '').toString();
    final int thumbExpMs = rawThumbExp is num
        ? rawThumbExp.toInt()
        : (thumbUrl.isNotEmpty
            ? DateTime.now().millisecondsSinceEpoch + 240 * 1000
            : 0);
    return NativeMediaItem(
      id: (map['id'] ?? map['_id'] ?? '').toString(),
      name: (map['name'] ?? map['originalName'] ?? 'Media').toString(),
      isVideo: map['isVideo'] == true,
      mimeType: (map['mimeType'] ?? '').toString(),
      size: parsedSize,
      thumbnailUrl: thumbUrl,
      thumbnailExpiresAtMs: thumbExpMs,
      accessUrl: (map['accessUrl'] ?? '').toString(),
      isShared: map['isShared'] == true,
    );
  }
}

String _sanitizeMediaCacheToken(String raw) {
  return raw.replaceAll(RegExp(r'[^a-zA-Z0-9._-]'), '_');
}

String _formatMediaSize(int bytes) {
  if (bytes <= 0) return '';
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  if (bytes < 1024 * 1024 * 1024) {
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
  return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
}

class NativeResolvedPhoto {
  const NativeResolvedPhoto({
    this.localFilePath,
    this.memoryBytes,
    this.networkUrl,
    this.networkHeaders = const <String, String>{},
    this.errorDetail,
  });

  final String? localFilePath;
  final Uint8List? memoryBytes;
  final String? networkUrl;
  final Map<String, String> networkHeaders;
  final String? errorDetail;
}

class NativeMediaGalleryOverlay extends StatefulWidget {
  const NativeMediaGalleryOverlay({
    super.key,
    required this.items,
    required this.initialIndex,
    required this.resolveImageFile,
    required this.resolveVideoSource,
    required this.resolveHeaders,
    required this.onDownload,
    required this.onDelete,
    required this.onClose,
    this.resolvePhotoFallback,
    this.appCacheDirPath,
  });

  final List<NativeMediaItem> items;
  final int initialIndex;
  final String? appCacheDirPath;
  final Future<String?> Function(NativeMediaItem item) resolveImageFile;
  final Future<NativeResolvedPhoto> Function(NativeMediaItem item)?
      resolvePhotoFallback;
  final Future<NativeVideoSource?> Function(
    NativeMediaItem item, {
    bool forceFresh,
  }) resolveVideoSource;
  final Future<Map<String, String>> Function(String url) resolveHeaders;
  final Future<void> Function(NativeMediaItem item) onDownload;
  final Future<bool> Function(NativeMediaItem item) onDelete;
  final VoidCallback onClose;

  @override
  State<NativeMediaGalleryOverlay> createState() =>
      _NativeMediaGalleryOverlayState();
}

class _NativeMediaGalleryOverlayState extends State<NativeMediaGalleryOverlay>
    with SingleTickerProviderStateMixin {
  static const Color _bgDark = Color(0xFF06070A);
  static const Color _emerald = Color(0xFF10B981);
  static const double _dismissDragThresholdPx = 110.0;
  static const double _dismissVelocityThresholdPxPerSec = 700.0;

  late List<NativeMediaItem> _items;
  late int _currentIndex;
  late PageController _pageController;
  late final AnimationController _dismissAnimCtrl;
  bool _isCurrentPageZoomed = false;
  bool _chromeHidden = false;
  bool _isDownloading = false;
  bool _isDeleting = false;
  bool _isDraggingVertical = false;
  bool _isDismissing = false;
  bool _animatingDismissOut = false;
  double _dragOffsetY = 0.0;
  double _animStartOffsetY = 0.0;
  double _animEndOffsetY = 0.0;
  final Set<String> _prewarmedIds = <String>{};

  @override
  void initState() {
    super.initState();
    _items = List<NativeMediaItem>.from(widget.items);
    final maxIdx = _items.isEmpty ? 0 : _items.length - 1;
    _currentIndex = widget.initialIndex.clamp(0, maxIdx);
    _pageController = PageController(initialPage: _currentIndex);
    _dismissAnimCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 200),
    )..addListener(_onDismissAnimTick)
     ..addStatusListener(_onDismissAnimStatus);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    _prewarmAdjacentImages(_currentIndex);
  }

  @override
  void dispose() {
    _dismissAnimCtrl.removeListener(_onDismissAnimTick);
    _dismissAnimCtrl.removeStatusListener(_onDismissAnimStatus);
    _dismissAnimCtrl.dispose();
    _pageController.dispose();
    _restoreGallerySystemUi();
    super.dispose();
  }

  void _onDismissAnimTick() {
    if (!mounted) return;
    final t = Curves.easeOutCubic.transform(_dismissAnimCtrl.value);
    setState(() {
      _dragOffsetY =
          _animStartOffsetY + ((_animEndOffsetY - _animStartOffsetY) * t);
    });
  }

  void _onDismissAnimStatus(AnimationStatus status) {
    if (status != AnimationStatus.completed || !mounted) return;
    if (_animatingDismissOut) {
      unawaited(_handleClose());
    } else {
      setState(() {
        _isDraggingVertical = false;
        _dragOffsetY = 0.0;
      });
    }
  }

  Future<void> _restoreGallerySystemUi() async {
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    await SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
      DeviceOrientation.portraitUp,
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
  }

  void _prewarmAdjacentImages(int centerIndex) {
    const offsets = <int>[-1, 1, 2, 3];
    for (final offset in offsets) {
      final idx = centerIndex + offset;
      if (idx < 0 || idx >= _items.length) continue;
      final candidate = _items[idx];
      if (candidate.isVideo || candidate.id.isEmpty) continue;
      if (!_prewarmedIds.add(candidate.id)) continue;
      unawaited(_prewarmAndPrecachePhoto(candidate, highPriority: offset.abs() == 1));
    }
  }

  Future<void> _prewarmAndPrecachePhoto(
    NativeMediaItem candidate, {
    required bool highPriority,
  }) async {
    try {
      final resolvedPath = await widget.resolveImageFile(candidate);
      if (!mounted || !highPriority || resolvedPath == null || resolvedPath.isEmpty) {
        return;
      }
      final file = File(resolvedPath);
      if (!await file.exists() || await file.length() <= 64) return;
      if (!mounted) return;
      final mq = MediaQuery.maybeOf(context);
      final targetWidth = mq != null
          ? (mq.size.width * mq.devicePixelRatio).round().clamp(1080, 2048)
          : 1440;
      await precacheImage(
        ResizeImage.resizeIfNeeded(targetWidth, null, FileImage(file)),
        context,
      );
    } catch (_) {}
  }

  void _onPageChanged(int nextIndex) {
    if (!mounted) return;
    setState(() {
      _currentIndex = nextIndex;
      _isCurrentPageZoomed = false;
    });
    SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
      DeviceOrientation.portraitUp,
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
    _prewarmAdjacentImages(nextIndex);
  }

  Future<void> _handleClose() async {
    await _restoreGallerySystemUi();
    widget.onClose();
  }

  Future<void> _handleDownloadCurrent() async {
    if (_isDownloading || _items.isEmpty) return;
    final current = _items[_currentIndex];
    setState(() => _isDownloading = true);
    try {
      await widget.onDownload(current);
    } finally {
      if (mounted) {
        setState(() => _isDownloading = false);
      }
    }
  }

  Future<void> _handleDeleteCurrent() async {
    if (_isDeleting || _items.isEmpty) return;
    final current = _items[_currentIndex];
    if (current.isShared) return;

    final confirmed = await showDialog<bool>(
      context: context,
      barrierColor: Colors.black87,
      builder: (dialogCtx) {
        return AlertDialog(
          backgroundColor: const Color(0xFF171717),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(18),
            side: const BorderSide(color: Color(0xFF262626)),
          ),
          title: const Text(
            'Move to Bin?',
            style: TextStyle(color: Colors.white, fontSize: 17),
          ),
          content: Text(
            'Move "${current.name}" to the Bin?',
            style: const TextStyle(color: Color(0xFFD4D4D8), fontSize: 14),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogCtx).pop(false),
              child: const Text(
                'Cancel',
                style: TextStyle(color: Color(0xFFA1A1AA)),
              ),
            ),
            TextButton(
              onPressed: () => Navigator.of(dialogCtx).pop(true),
              child: const Text(
                'Move to Bin',
                style: TextStyle(
                  color: Color(0xFFEF4444),
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
        );
      },
    );

    if (confirmed != true || !mounted) return;
    setState(() => _isDeleting = true);
    try {
      final deleted = await widget.onDelete(current);
      if (!mounted) return;
      if (deleted) {
        final nextItems = List<NativeMediaItem>.from(_items)
          ..removeAt(_currentIndex);
        if (nextItems.isEmpty) {
          await _handleClose();
          return;
        }
        final nextIndex = _currentIndex.clamp(0, nextItems.length - 1);
        setState(() {
          _items = nextItems;
          _currentIndex = nextIndex;
          _isCurrentPageZoomed = false;
        });
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted && _pageController.hasClients) {
            _pageController.jumpToPage(nextIndex);
            _prewarmAdjacentImages(nextIndex);
          }
        });
      }
    } finally {
      if (mounted) {
        setState(() => _isDeleting = false);
      }
    }
  }

  void _toggleChrome() {
    if (!mounted || _isDraggingVertical || _isDismissing) return;
    setState(() => _chromeHidden = !_chromeHidden);
  }

  void _handleVerticalDragStart(DragStartDetails details) {
    if (_isCurrentPageZoomed || _isDismissing || _isDeleting) return;
    if (_dismissAnimCtrl.isAnimating) {
      _dismissAnimCtrl.stop();
    }
    setState(() {
      _isDraggingVertical = true;
      _animatingDismissOut = false;
    });
  }

  void _handleVerticalDragUpdate(DragUpdateDetails details) {
    if (!_isDraggingVertical || _isCurrentPageZoomed || _isDismissing) return;
    setState(() {
      _dragOffsetY += details.delta.dy;
    });
  }

  void _handleVerticalDragEnd(DragEndDetails details) {
    if (!_isDraggingVertical || _isDismissing) return;
    final vy = details.velocity.pixelsPerSecond.dy;
    final absDrag = _dragOffsetY.abs();
    final shouldDismiss = absDrag >= _dismissDragThresholdPx ||
        vy > _dismissVelocityThresholdPxPerSec ||
        (_dragOffsetY < -18.0 && vy < -_dismissVelocityThresholdPxPerSec);

    if (shouldDismiss) {
      final sign = _dragOffsetY != 0.0
          ? (_dragOffsetY >= 0.0 ? 1.0 : -1.0)
          : (vy >= 0.0 ? 1.0 : -1.0);
      setState(() {
        _isDismissing = true;
        _animatingDismissOut = true;
      });
      _animStartOffsetY = _dragOffsetY;
      _animEndOffsetY = _dragOffsetY + (sign * 160.0);
      _dismissAnimCtrl.duration = const Duration(milliseconds: 140);
      _dismissAnimCtrl.forward(from: 0.0);
    } else {
      _animatingDismissOut = false;
      _animStartOffsetY = _dragOffsetY;
      _animEndOffsetY = 0.0;
      _dismissAnimCtrl.duration = const Duration(milliseconds: 200);
      _dismissAnimCtrl.forward(from: 0.0);
    }
  }

  void _handleVerticalDragCancel() {
    if (!_isDraggingVertical || _isDismissing) return;
    _animatingDismissOut = false;
    _animStartOffsetY = _dragOffsetY;
    _animEndOffsetY = 0.0;
    _dismissAnimCtrl.duration = const Duration(milliseconds: 200);
    _dismissAnimCtrl.forward(from: 0.0);
  }

  @override
  Widget build(BuildContext context) {
    if (_items.isEmpty) {
      return const SizedBox.shrink();
    }
    final safePadding = MediaQuery.paddingOf(context);
    final currentItem = _items[_currentIndex];
    final sizeText = _formatMediaSize(currentItem.size);
    final dragFraction = (_dragOffsetY.abs() / 240.0).clamp(0.0, 1.0);
    final mediaScale = (1.0 - (0.22 * dragFraction)).clamp(0.78, 1.0);
    final dismissFade = _animatingDismissOut
        ? (1.0 - Curves.easeOut.transform(_dismissAnimCtrl.value)).clamp(0.0, 1.0)
        : 1.0;
    final bgAlpha = ((1.0 - dragFraction) * dismissFade).clamp(0.0, 1.0);
    final hideOverlayChrome =
        _chromeHidden || _isDraggingVertical || _isDismissing;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) {
          _handleClose();
        }
      },
      child: Material(
        type: MaterialType.transparency,
        child: Stack(
          fit: StackFit.expand,
          children: [
            // Dynamic black backdrop that reveals underlying grid as user pulls to dismiss
            Positioned.fill(
              child: IgnorePointer(
                child: ColoredBox(
                  color: _bgDark.withValues(alpha: bgAlpha),
                ),
              ),
            ),

            // Draggable/scalable media stage
            GestureDetector(
              behavior: HitTestBehavior.translucent,
              onVerticalDragStart:
                  _isCurrentPageZoomed ? null : _handleVerticalDragStart,
              onVerticalDragUpdate:
                  _isCurrentPageZoomed ? null : _handleVerticalDragUpdate,
              onVerticalDragEnd:
                  _isCurrentPageZoomed ? null : _handleVerticalDragEnd,
              onVerticalDragCancel:
                  _isCurrentPageZoomed ? null : _handleVerticalDragCancel,
              child: Opacity(
                opacity: dismissFade,
                child: Transform.translate(
                  offset: Offset(0.0, _dragOffsetY),
                  child: Transform.scale(
                    scale: mediaScale,
                    alignment: Alignment.center,
                    child: PageView.builder(
                      controller: _pageController,
                      itemCount: _items.length,
                      onPageChanged: _onPageChanged,
                      physics: (_isCurrentPageZoomed ||
                              _isDraggingVertical ||
                              _isDismissing)
                          ? const NeverScrollableScrollPhysics()
                          : const BouncingScrollPhysics(),
                      itemBuilder: (context, index) {
                        final item = _items[index];
                        if (item.isVideo) {
                          return _GalleryVideoPage(
                            key: ValueKey<String>('vid_${item.id}_$index'),
                            item: item,
                            isActive: index == _currentIndex,
                            showControls: !hideOverlayChrome,
                            appCacheDirPath: widget.appCacheDirPath,
                            resolveVideoSource: widget.resolveVideoSource,
                            resolveHeaders: widget.resolveHeaders,
                            onToggleControls: _toggleChrome,
                          );
                        }
                        return _GalleryPhotoPage(
                          key: ValueKey<String>('img_${item.id}_$index'),
                          item: item,
                          appCacheDirPath: widget.appCacheDirPath,
                          resolveImageFile: widget.resolveImageFile,
                          resolvePhotoFallback: widget.resolvePhotoFallback,
                          resolveHeaders: widget.resolveHeaders,
                          onTapStage: _toggleChrome,
                          onZoomChanged: (zoomed) {
                            if (index == _currentIndex &&
                                _isCurrentPageZoomed != zoomed &&
                                mounted) {
                              setState(() => _isCurrentPageZoomed = zoomed);
                            }
                          },
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),

            // Top Gallery App Bar
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              child: IgnorePointer(
                ignoring: hideOverlayChrome,
                child: AnimatedOpacity(
                  opacity: hideOverlayChrome ? 0.0 : 1.0,
                  duration: const Duration(milliseconds: 140),
                  child: Container(
                    padding: EdgeInsets.fromLTRB(
                      8,
                      safePadding.top + 8,
                      8,
                      18,
                    ),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          Color(0xDD000000),
                          Color(0x88000000),
                          Color(0x00000000),
                        ],
                      ),
                    ),
                    child: Row(
                      children: [
                        IconButton(
                          onPressed: _handleClose,
                          tooltip: 'Close',
                          icon: const Icon(
                            Icons.arrow_back_rounded,
                            color: Colors.white,
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                currentItem.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 15,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                sizeText.isEmpty
                                    ? '${_currentIndex + 1} / ${_items.length}'
                                    : '${_currentIndex + 1} / ${_items.length} • $sizeText',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: Color(0xFFA1A1AA),
                                  fontSize: 12,
                                ),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          onPressed:
                              _isDownloading ? null : _handleDownloadCurrent,
                          tooltip: 'Download',
                          icon: _isDownloading
                              ? const SizedBox(
                                  width: 20,
                                  height: 20,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.2,
                                    color: _emerald,
                                  ),
                                )
                              : const Icon(
                                  Icons.download_rounded,
                                  color: Colors.white,
                                ),
                        ),
                        if (!currentItem.isShared)
                          IconButton(
                            onPressed: _isDeleting ? null : _handleDeleteCurrent,
                            tooltip: 'Delete',
                            icon: _isDeleting
                                ? const SizedBox(
                                    width: 20,
                                    height: 20,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2.2,
                                      color: Color(0xFFEF4444),
                                    ),
                                  )
                                : const Icon(
                                    Icons.delete_outline_rounded,
                                    color: Color(0xFFF87171),
                                  ),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ),

            // Bottom Subtle Caption Bar (Photos only; Videos render docked player controls)
            if (!currentItem.isVideo)
              Positioned(
                bottom: 0,
                left: 0,
                right: 0,
                child: IgnorePointer(
                  ignoring: hideOverlayChrome,
                  child: AnimatedOpacity(
                    opacity: hideOverlayChrome ? 0.0 : 1.0,
                    duration: const Duration(milliseconds: 140),
                    child: Container(
                      padding: EdgeInsets.fromLTRB(
                        16,
                        20,
                        16,
                        safePadding.bottom + 14,
                      ),
                      decoration: const BoxDecoration(
                        gradient: LinearGradient(
                          begin: Alignment.bottomCenter,
                          end: Alignment.topCenter,
                          colors: [
                            Color(0xCC000000),
                            Color(0x55000000),
                            Color(0x00000000),
                          ],
                        ),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              currentItem.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Color(0xFFE4E4E7),
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                          if (sizeText.isNotEmpty) ...[
                            const SizedBox(width: 10),
                            Text(
                              sizeText,
                              style: const TextStyle(
                                color: Color(0xFFA1A1AA),
                                fontSize: 12,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _GalleryPhotoPage extends StatefulWidget {
  const _GalleryPhotoPage({
    super.key,
    required this.item,
    required this.appCacheDirPath,
    required this.resolveImageFile,
    required this.resolveHeaders,
    required this.onTapStage,
    required this.onZoomChanged,
    this.resolvePhotoFallback,
  });

  final NativeMediaItem item;
  final String? appCacheDirPath;
  final Future<String?> Function(NativeMediaItem item) resolveImageFile;
  final Future<NativeResolvedPhoto> Function(NativeMediaItem item)?
      resolvePhotoFallback;
  final Future<Map<String, String>> Function(String url) resolveHeaders;
  final VoidCallback onTapStage;
  final ValueChanged<bool> onZoomChanged;

  @override
  State<_GalleryPhotoPage> createState() => _GalleryPhotoPageState();
}

class _GalleryPhotoPageState extends State<_GalleryPhotoPage>
    with SingleTickerProviderStateMixin {
  static const Color _emerald = Color(0xFF10B981);
  static const int _thumbCacheWidth = 640;
  static const Map<String, String> _publicThumbHeaders = <String, String>{
    'User-Agent':
        'Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Referer': 'https://cloudguard.site/',
  };

  final TransformationController _transformCtrl = TransformationController();
  late final AnimationController _zoomAnimCtrl;
  Animation<Matrix4>? _zoomAnimation;

  File? _fullImageFile;
  Uint8List? _memoryBytes;
  String? _networkUrl;
  Map<String, String>? _networkHeaders;
  File? _thumbFile;
  Map<String, String>? _thumbHeaders;
  bool _isLoadingFull = true;
  bool _hasError = false;
  bool _didAutoRecoverCorruptFile = false;
  bool _isZoomed = false;
  TapDownDetails? _doubleTapDetails;

  @override
  void initState() {
    super.initState();
    _zoomAnimCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 210),
    )..addListener(() {
        final anim = _zoomAnimation;
        if (anim != null) {
          _transformCtrl.value = anim.value;
        }
      });
    _transformCtrl.addListener(_onTransformChanged);
    _checkLocalCachesSync();
    unawaited(_loadFullImage());
    if (_fullImageFile == null &&
        _thumbFile == null &&
        widget.item.hasFreshThumbnailUrl) {
      final thumbUri = Uri.tryParse(widget.item.thumbnailUrl);
      if (thumbUri != null && !thumbUri.host.toLowerCase().endsWith('cloudguard.site')) {
        _thumbHeaders = _publicThumbHeaders;
      } else {
        unawaited(_loadThumbHeaders());
      }
    }
  }

  @override
  void dispose() {
    _zoomAnimCtrl.dispose();
    _transformCtrl.removeListener(_onTransformChanged);
    _transformCtrl.dispose();
    super.dispose();
  }

  void _onTransformChanged() {
    final scale = _transformCtrl.value.getMaxScaleOnAxis();
    final zoomed = scale > 1.02;
    if (_isZoomed != zoomed && mounted) {
      setState(() => _isZoomed = zoomed);
    }
    widget.onZoomChanged(zoomed);
  }

  bool _hasValidRasterHeaderSync(File file) {
    try {
      if (!file.existsSync() || file.lengthSync() <= 64) return false;
      final raf = file.openSync(mode: FileMode.read);
      try {
        final head = raf.readSync(12);
        if (head.length < 4) return false;
        final isJpeg = head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF;
        final isPng = head[0] == 0x89 &&
            head[1] == 0x50 &&
            head[2] == 0x4E &&
            head[3] == 0x47;
        final isGif = head[0] == 0x47 &&
            head[1] == 0x49 &&
            head[2] == 0x46 &&
            head[3] == 0x38;
        final isWebp = head.length >= 12 &&
            head[0] == 0x52 &&
            head[1] == 0x49 &&
            head[2] == 0x46 &&
            head[3] == 0x46 &&
            head[8] == 0x57 &&
            head[9] == 0x45 &&
            head[10] == 0x42 &&
            head[11] == 0x50;
        return isJpeg || isPng || isGif || isWebp;
      } finally {
        raf.closeSync();
      }
    } catch (_) {
      return false;
    }
  }

  void _evictAndDeleteBadFile(File? badFile) {
    if (badFile == null) return;
    try {
      unawaited(FileImage(badFile).evict());
      if (badFile.existsSync()) {
        badFile.deleteSync();
      }
    } catch (_) {}
  }

  void _checkLocalCachesSync() {
    final baseDir = widget.appCacheDirPath;
    if (baseDir == null || baseDir.isEmpty || widget.item.id.isEmpty) return;

    final cleanId = widget.item.id.replaceFirst(RegExp(r'^heic_'), '');
    final safeId = _sanitizeMediaCacheToken(cleanId);
    if (safeId.isEmpty) return;

    final imgCandidate = File('$baseDir/cg_media_cache/img_$safeId.jpg');
    if (imgCandidate.existsSync()) {
      if (_hasValidRasterHeaderSync(imgCandidate)) {
        _fullImageFile = imgCandidate;
        _isLoadingFull = false;
        return;
      } else {
        _evictAndDeleteBadFile(imgCandidate);
      }
    }

    final legacyHeicCandidate = File(
      '$baseDir/cg_media_cache/img_heic_$safeId.jpg',
    );
    if (legacyHeicCandidate.existsSync()) {
      if (_hasValidRasterHeaderSync(legacyHeicCandidate)) {
        _fullImageFile = legacyHeicCandidate;
        _isLoadingFull = false;
        return;
      } else {
        _evictAndDeleteBadFile(legacyHeicCandidate);
      }
    }

    final thumbCandidate = File('$baseDir/cg_media_cache/thumb_$safeId.jpg');
    if (thumbCandidate.existsSync()) {
      if (_hasValidRasterHeaderSync(thumbCandidate)) {
        _thumbFile = thumbCandidate;
      } else {
        _evictAndDeleteBadFile(thumbCandidate);
      }
    }
  }

  Future<void> _loadThumbHeaders() async {
    try {
      final headers = await widget.resolveHeaders(widget.item.thumbnailUrl);
      if (mounted) {
        setState(() => _thumbHeaders = headers);
      }
    } catch (_) {}
  }

  Future<void> _loadFullImage({bool forceFallbackOnly = false}) async {
    if (_fullImageFile != null && !forceFallbackOnly) return;
    if (mounted) {
      setState(() {
        _isLoadingFull = true;
        _hasError = false;
        _memoryBytes = null;
        _networkUrl = null;
      });
    }
    try {
      if (!forceFallbackOnly) {
        final resolvedPath = await widget.resolveImageFile(widget.item);
        if (!mounted) return;
        if (resolvedPath != null && resolvedPath.isNotEmpty) {
          final file = File(resolvedPath);
          if (await file.exists() && await file.length() > 64) {
            setState(() {
              _fullImageFile = file;
              _isLoadingFull = false;
              _hasError = false;
            });
            return;
          }
          _evictAndDeleteBadFile(file);
        }
      }

      if (widget.resolvePhotoFallback != null) {
        final fb = await widget.resolvePhotoFallback!(widget.item);
        if (!mounted) return;

        if (!forceFallbackOnly &&
            fb.localFilePath != null &&
            fb.localFilePath!.isNotEmpty) {
          final file = File(fb.localFilePath!);
          if (await file.exists() && await file.length() > 64) {
            setState(() {
              _fullImageFile = file;
              _isLoadingFull = false;
              _hasError = false;
            });
            return;
          }
        }

        if (fb.memoryBytes != null && fb.memoryBytes!.isNotEmpty) {
          setState(() {
            _memoryBytes = fb.memoryBytes;
            _isLoadingFull = false;
            _hasError = false;
          });
          return;
        }

        if (fb.networkUrl != null &&
            fb.networkUrl!.isNotEmpty &&
            (fb.networkUrl!.startsWith('http://') ||
                fb.networkUrl!.startsWith('https://'))) {
          debugPrint(
            '[CloudGuardGallery] Falling back to Image.network for ${widget.item.id} (${widget.item.name}): ${fb.errorDetail ?? "disk cache miss"}',
          );
          setState(() {
            _networkUrl = fb.networkUrl;
            _networkHeaders = fb.networkHeaders;
            _isLoadingFull = false;
            _hasError = false;
          });
          return;
        }

        debugPrint(
          '[CloudGuardGallery] Photo load failed for ${widget.item.id} (${widget.item.name}): ${fb.errorDetail ?? "no URL or bytes available"}',
        );
      } else {
        debugPrint(
          '[CloudGuardGallery] Photo load failed for ${widget.item.id} (${widget.item.name}): resolveImageFile returned null',
        );
      }

      setState(() {
        _isLoadingFull = false;
        _hasError = true;
      });
    } catch (err) {
      debugPrint(
        '[CloudGuardGallery] Photo load exception for ${widget.item.id} (${widget.item.name}): $err',
      );
      if (mounted) {
        setState(() {
          _isLoadingFull = false;
          _hasError = true;
        });
      }
    }
  }

  void _handleDoubleTap() {
    final currentScale = _transformCtrl.value.getMaxScaleOnAxis();
    final Matrix4 targetMatrix;
    if (currentScale > 1.08) {
      targetMatrix = Matrix4.identity();
    } else {
      final tapPos = _doubleTapDetails?.localPosition;
      const double targetScale = 2.75;
      if (tapPos != null) {
        targetMatrix = Matrix4.translationValues(
          -tapPos.dx * (targetScale - 1),
          -tapPos.dy * (targetScale - 1),
          0.0,
        )..multiply(Matrix4.diagonal3Values(targetScale, targetScale, 1.0));
      } else {
        targetMatrix = Matrix4.diagonal3Values(targetScale, targetScale, 1.0);
      }
    }

    _zoomAnimation = Matrix4Tween(
      begin: _transformCtrl.value,
      end: targetMatrix,
    ).animate(
      CurvedAnimation(parent: _zoomAnimCtrl, curve: Curves.easeOutCubic),
    );
    _zoomAnimCtrl.forward(from: 0);
  }

  @override
  Widget build(BuildContext context) {
    Widget content;
    final hasLoadedAnyFull =
        _fullImageFile != null || _memoryBytes != null || _networkUrl != null;
    final mq = MediaQuery.of(context);
    final fullCacheWidth = (mq.size.width * mq.devicePixelRatio).round().clamp(1080, 2048);

    if (_fullImageFile != null) {
      final activeFile = _fullImageFile!;
      content = Image.file(
        activeFile,
        cacheWidth: fullCacheWidth,
        fit: BoxFit.contain,
        gaplessPlayback: true,
        width: double.infinity,
        height: double.infinity,
        errorBuilder: (_, error, _) {
          debugPrint(
            '[CloudGuardGallery] Image.file decode error for ${widget.item.id} (${widget.item.name}): $error',
          );
          _evictAndDeleteBadFile(activeFile);
          if (!_didAutoRecoverCorruptFile) {
            _didAutoRecoverCorruptFile = true;
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (!mounted) return;
              setState(() {
                _fullImageFile = null;
                _isLoadingFull = true;
                _hasError = false;
              });
              unawaited(_loadFullImage(forceFallbackOnly: true));
            });
            return const Center(
              child: CircularProgressIndicator(
                color: _emerald,
                strokeWidth: 3,
              ),
            );
          }
          if (_networkUrl != null && _networkUrl!.isNotEmpty) {
            return Image.network(
              _networkUrl!,
              headers: _networkHeaders,
              cacheWidth: fullCacheWidth,
              fit: BoxFit.contain,
              gaplessPlayback: true,
              width: double.infinity,
              height: double.infinity,
              errorBuilder: (_, netErr, _) {
                debugPrint(
                  '[CloudGuardGallery] Image.network error for ${widget.item.id}: $netErr',
                );
                return _buildRetryState();
              },
            );
          }
          return _buildRetryState();
        },
      );
    } else if (_memoryBytes != null) {
      content = Image.memory(
        _memoryBytes!,
        cacheWidth: fullCacheWidth,
        fit: BoxFit.contain,
        gaplessPlayback: true,
        width: double.infinity,
        height: double.infinity,
        errorBuilder: (_, error, _) {
          debugPrint(
            '[CloudGuardGallery] Image.memory decode error for ${widget.item.id}: $error',
          );
          return _buildRetryState();
        },
      );
    } else if (_networkUrl != null) {
      content = Image.network(
        _networkUrl!,
        headers: _networkHeaders,
        cacheWidth: fullCacheWidth,
        fit: BoxFit.contain,
        gaplessPlayback: true,
        width: double.infinity,
        height: double.infinity,
        loadingBuilder: (_, child, progress) {
          if (progress == null) return child;
          return const Center(
            child: CircularProgressIndicator(
              color: _emerald,
              strokeWidth: 3,
            ),
          );
        },
        errorBuilder: (_, error, _) {
          debugPrint(
            '[CloudGuardGallery] Image.network failed for ${widget.item.id} (${widget.item.name}): $error',
          );
          return _buildRetryState();
        },
      );
    } else {
      final Widget placeholder;
      if (_thumbFile != null) {
        final badThumb = _thumbFile!;
        placeholder = Image.file(
          badThumb,
          cacheWidth: _thumbCacheWidth,
          fit: BoxFit.contain,
          gaplessPlayback: true,
          width: double.infinity,
          height: double.infinity,
          errorBuilder: (_, _, _) {
            _evictAndDeleteBadFile(badThumb);
            return const SizedBox.shrink();
          },
        );
      } else if (widget.item.hasFreshThumbnailUrl && _thumbHeaders != null) {
        placeholder = Image.network(
          widget.item.thumbnailUrl,
          headers: _thumbHeaders,
          cacheWidth: _thumbCacheWidth,
          fit: BoxFit.contain,
          gaplessPlayback: true,
          width: double.infinity,
          height: double.infinity,
          errorBuilder: (_, _, _) => const SizedBox.shrink(),
        );
      } else {
        placeholder = const SizedBox.shrink();
      }

      content = Stack(
        fit: StackFit.expand,
        children: [
          Opacity(opacity: 0.72, child: placeholder),
          if (_hasError)
            Center(child: _buildRetryState())
          else if (_isLoadingFull)
            const Center(
              child: CircularProgressIndicator(
                color: _emerald,
                strokeWidth: 3,
              ),
            ),
        ],
      );
    }

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: widget.onTapStage,
      onDoubleTapDown: (details) => _doubleTapDetails = details,
      onDoubleTap: hasLoadedAnyFull ? _handleDoubleTap : null,
      child: SizedBox.expand(
        child: InteractiveViewer(
          transformationController: _transformCtrl,
          minScale: 1.0,
          maxScale: 5.0,
          panEnabled: _isZoomed,
          scaleEnabled: true,
          child: SizedBox.expand(
            child: Center(child: content),
          ),
        ),
      ),
    );
  }

  Widget _buildRetryState() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
      decoration: BoxDecoration(
        color: const Color(0xCC111827),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.white12),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(
            Icons.broken_image_outlined,
            color: Color(0xFFA1A1AA),
            size: 40,
          ),
          const SizedBox(height: 10),
          const Text(
            'Unable to load image',
            style: TextStyle(
              color: Colors.white,
              fontSize: 14.5,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 12),
          ElevatedButton.icon(
            onPressed: _loadFullImage,
            style: ElevatedButton.styleFrom(
              backgroundColor: _emerald,
              foregroundColor: Colors.black,
            ),
            icon: const Icon(Icons.refresh_rounded, size: 18),
            label: const Text(
              'Retry',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}

class _GalleryVideoPage extends StatefulWidget {
  const _GalleryVideoPage({
    super.key,
    required this.item,
    required this.isActive,
    required this.showControls,
    required this.appCacheDirPath,
    required this.resolveVideoSource,
    required this.resolveHeaders,
    required this.onToggleControls,
  });

  final NativeMediaItem item;
  final bool isActive;
  final bool showControls;
  final String? appCacheDirPath;
  final Future<NativeVideoSource?> Function(
    NativeMediaItem item, {
    bool forceFresh,
  }) resolveVideoSource;
  final Future<Map<String, String>> Function(String url) resolveHeaders;
  final VoidCallback onToggleControls;

  @override
  State<_GalleryVideoPage> createState() => _GalleryVideoPageState();
}

class _GalleryVideoPageState extends State<_GalleryVideoPage> {
  static const Color _emerald = Color(0xFF10B981);
  static const List<double> _speedOptions = <double>[1.0, 1.25, 1.5, 2.0];
  static const Map<String, String> _browserHeaders = <String, String>{
    'User-Agent':
        'Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Referer': 'https://cloudguard.site/',
    'Origin': 'https://cloudguard.site',
  };

  VideoPlayerController? _controller;
  NativeVideoSource? _resolvedSource;
  File? _posterThumbFile;
  Map<String, String>? _posterHeaders;
  bool _isInitializing = true;
  bool _isInitialized = false;
  bool _hasError = false;
  bool _isRetrying = false;
  bool _disposed = false;
  int _attempt = 0;
  String? _errorText;
  bool _isMuted = false;
  bool _isFillMode = false;
  bool _isLandscape = false;
  double _playbackSpeed = 1.0;

  @override
  void initState() {
    super.initState();
    _checkPosterSync();
    if (widget.isActive) {
      unawaited(_initVideo(attempt: 1, forceFresh: false));
    } else {
      _isInitializing = false;
    }
  }

  @override
  void didUpdateWidget(covariant _GalleryVideoPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!oldWidget.isActive && widget.isActive) {
      if (_controller == null) {
        unawaited(_initVideo(attempt: 1, forceFresh: false));
      } else if (_isInitialized) {
        unawaited(_controller?.play());
      }
    } else if (oldWidget.isActive && !widget.isActive) {
      final cur = _controller;
      if (cur != null && cur.value.isPlaying) {
        unawaited(cur.pause());
      }
    }
  }

  @override
  void dispose() {
    _disposed = true;
    final prev = _controller;
    _controller = null;
    if (prev != null) {
      prev.removeListener(_onPlayerTick);
      prev.dispose();
    }
    super.dispose();
  }

  void _checkPosterSync() {
    final baseDir = widget.appCacheDirPath;
    if (baseDir != null && baseDir.isNotEmpty && widget.item.id.isNotEmpty) {
      final safeId = _sanitizeMediaCacheToken(widget.item.id);
      final thumb = File('$baseDir/cg_media_cache/thumb_$safeId.jpg');
      if (thumb.existsSync() && thumb.lengthSync() > 0) {
        _posterThumbFile = thumb;
        return;
      }
    }
    if (widget.item.thumbnailUrl.isNotEmpty) {
      unawaited(_loadPosterHeaders());
    }
  }

  Future<void> _loadPosterHeaders() async {
    try {
      final headers = await widget.resolveHeaders(widget.item.thumbnailUrl);
      if (mounted) {
        setState(() => _posterHeaders = headers);
      }
    } catch (_) {}
  }

  String _unwrapDirectVideoUrl(String rawUrl) {
    try {
      final parsed = Uri.parse(rawUrl);
      if (parsed.host == '127.0.0.1' || parsed.host == 'localhost') {
        final orig = parsed.queryParameters['url'];
        if (orig != null && orig.isNotEmpty) return orig;
      }
    } catch (_) {}
    return rawUrl;
  }

  Future<void> _disposeController() async {
    final prev = _controller;
    _controller = null;
    if (prev != null) {
      prev.removeListener(_onPlayerTick);
      try {
        await prev.dispose();
      } catch (_) {}
    }
  }

  Future<void> _initVideo({required int attempt, required bool forceFresh}) async {
    if (_disposed || !mounted) return;
    _attempt = attempt;
    _isRetrying = false;
    await _disposeController();
    if (_disposed || !mounted) return;

    setState(() {
      _isInitializing = true;
      _isInitialized = false;
      _hasError = false;
      _errorText = null;
    });

    try {
      if (_resolvedSource == null || forceFresh) {
        _resolvedSource = await widget.resolveVideoSource(
          widget.item,
          forceFresh: forceFresh,
        );
      }
      final src = _resolvedSource;
      if (_disposed || !mounted) return;
      if (src == null || src.videoUrl.isEmpty) {
        setState(() {
          _isInitializing = false;
          _hasError = true;
          _errorText = 'Could not resolve video stream URL.';
        });
        return;
      }

      final directUrl = _unwrapDirectVideoUrl(src.videoUrl);
      final headers = <String, String>{
        ..._browserHeaders,
        ...src.httpHeaders,
      };
      final controller = VideoPlayerController.networkUrl(
        Uri.parse(directUrl),
        httpHeaders: headers,
      );
      _controller = controller;
      controller.addListener(_onPlayerTick);

      await controller.initialize();
      if (_disposed || !mounted || _controller != controller) return;

      await controller.setLooping(true);
      await controller.setVolume(_isMuted ? 0.0 : 1.0);
      await controller.setPlaybackSpeed(_playbackSpeed);
      if (widget.isActive) {
        await controller.play();
      }

      setState(() {
        _isInitializing = false;
        _isInitialized = true;
        _hasError = false;
      });
    } catch (err) {
      if (_disposed || !mounted) return;
      await _handlePlaybackError(err.toString());
    }
  }

  Future<void> _handlePlaybackError(String message) async {
    if (_disposed || !mounted || _isRetrying) return;
    if (_attempt < 2) {
      _isRetrying = true;
      setState(() => _isInitializing = true);
      await Future<void>.delayed(const Duration(milliseconds: 350));
      if (!_disposed && mounted) {
        await _initVideo(attempt: _attempt + 1, forceFresh: true);
      }
      return;
    }
    setState(() {
      _isInitializing = false;
      _hasError = true;
      _errorText = message;
    });
  }

  void _onPlayerTick() {
    if (_disposed || !mounted) return;
    final ctrl = _controller;
    if (ctrl == null) return;
    if (ctrl.value.hasError && !_hasError && !_isRetrying) {
      unawaited(
        _handlePlaybackError(
          ctrl.value.errorDescription ?? 'Playback error.',
        ),
      );
      return;
    }
    setState(() {});
  }

  Future<void> _togglePlayPause() async {
    final ctrl = _controller;
    if (!_isInitialized || ctrl == null) return;
    if (ctrl.value.isPlaying) {
      await ctrl.pause();
    } else {
      await ctrl.play();
    }
    if (mounted) setState(() {});
  }

  Future<void> _toggleMute() async {
    final ctrl = _controller;
    if (!_isInitialized || ctrl == null) return;
    final next = !_isMuted;
    await ctrl.setVolume(next ? 0.0 : 1.0);
    if (mounted) setState(() => _isMuted = next);
  }

  Future<void> _cycleSpeed() async {
    final ctrl = _controller;
    if (!_isInitialized || ctrl == null) return;
    final idx = _speedOptions.indexOf(_playbackSpeed);
    final nextSpeed = _speedOptions[(idx + 1) % _speedOptions.length];
    await ctrl.setPlaybackSpeed(nextSpeed);
    if (mounted) setState(() => _playbackSpeed = nextSpeed);
  }

  Future<void> _toggleOrientation() async {
    final nextLandscape = !_isLandscape;
    if (nextLandscape) {
      await SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
        DeviceOrientation.landscapeLeft,
        DeviceOrientation.landscapeRight,
      ]);
    } else {
      await SystemChrome.setPreferredOrientations(const <DeviceOrientation>[
        DeviceOrientation.portraitUp,
      ]);
    }
    if (mounted) setState(() => _isLandscape = nextLandscape);
  }

  String _formatDuration(Duration d) {
    final total = d.inSeconds;
    final hours = total ~/ 3600;
    final mins = (total % 3600) ~/ 60;
    final secs = total % 60;
    final mm = mins.toString().padLeft(2, '0');
    final ss = secs.toString().padLeft(2, '0');
    return hours > 0 ? '$hours:$mm:$ss' : '$mm:$ss';
  }

  @override
  Widget build(BuildContext context) {
    final ctrl = _controller;
    final val = ctrl?.value ?? const VideoPlayerValue.uninitialized();
    final isBuffering = _isInitializing || !_isInitialized || val.isBuffering;
    final safePadding = MediaQuery.paddingOf(context);
    final videoSize = val.size;

    final double durMs = val.duration.inMilliseconds.toDouble();
    final double posMs =
        val.position.inMilliseconds.clamp(0, val.duration.inMilliseconds).toDouble();

    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: widget.onToggleControls,
      child: Stack(
        fit: StackFit.expand,
        children: [
          // Poster / First Frame
          if (_hasError)
            Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.error_outline_rounded,
                      color: Color(0xFFEF4444),
                      size: 46,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Unable to play video',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (_errorText != null) ...[
                      const SizedBox(height: 8),
                      Text(
                        _errorText!,
                        textAlign: TextAlign.center,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Color(0xFFA1A1AA),
                          fontSize: 12.5,
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    ElevatedButton.icon(
                      onPressed: () {
                        unawaited(_initVideo(attempt: 1, forceFresh: true));
                      },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: _emerald,
                        foregroundColor: Colors.black,
                      ),
                      icon: const Icon(Icons.refresh_rounded, size: 18),
                      label: const Text(
                        'Retry',
                        style: TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
            )
          else if (_isInitialized &&
              ctrl != null &&
              videoSize.width > 0 &&
              videoSize.height > 0)
            SizedBox.expand(
              child: FittedBox(
                fit: _isFillMode ? BoxFit.cover : BoxFit.contain,
                clipBehavior: Clip.hardEdge,
                child: SizedBox(
                  width: videoSize.width,
                  height: videoSize.height,
                  child: VideoPlayer(ctrl),
                ),
              ),
            )
          else ...[
            if (_posterThumbFile != null)
              Opacity(
                opacity: 0.58,
                child: Image.file(
                  _posterThumbFile!,
                  fit: BoxFit.contain,
                  width: double.infinity,
                  height: double.infinity,
                ),
              )
            else if (widget.item.thumbnailUrl.isNotEmpty &&
                _posterHeaders != null)
              Opacity(
                opacity: 0.58,
                child: Image.network(
                  widget.item.thumbnailUrl,
                  headers: _posterHeaders,
                  fit: BoxFit.contain,
                  width: double.infinity,
                  height: double.infinity,
                  errorBuilder: (_, _, _) => const SizedBox.shrink(),
                ),
              ),
          ],

          // Single Centered Spinner or Center Play Overlay
          if (!_hasError && isBuffering)
            const Center(
              child: CircularProgressIndicator(
                color: _emerald,
                strokeWidth: 3,
              ),
            )
          else if (!_hasError &&
              _isInitialized &&
              (widget.showControls || !val.isPlaying))
            Center(
              child: IgnorePointer(
                ignoring: !widget.showControls && val.isPlaying,
                child: GestureDetector(
                  onTap: _togglePlayPause,
                  child: Container(
                    width: 68,
                    height: 68,
                    decoration: BoxDecoration(
                      color: const Color(0x99000000),
                      shape: BoxShape.circle,
                      border: Border.all(color: Colors.white24),
                    ),
                    child: Icon(
                      val.isPlaying
                          ? Icons.pause_rounded
                          : Icons.play_arrow_rounded,
                      color: Colors.white,
                      size: 40,
                    ),
                  ),
                ),
              ),
            ),

          // Docked Bottom Video Controls
          if (!_hasError)
            Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              child: IgnorePointer(
                ignoring: !widget.showControls,
                child: AnimatedOpacity(
                  opacity: widget.showControls ? 1.0 : 0.0,
                  duration: const Duration(milliseconds: 180),
                  child: Container(
                    padding: EdgeInsets.fromLTRB(
                      12,
                      16,
                      12,
                      safePadding.bottom + 10,
                    ),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.bottomCenter,
                        end: Alignment.topCenter,
                        colors: [
                          Color(0xDD000000),
                          Color(0x77000000),
                          Color(0x00000000),
                        ],
                      ),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (_isInitialized && durMs > 0)
                          SliderTheme(
                            data: SliderTheme.of(context).copyWith(
                              activeTrackColor: _emerald,
                              inactiveTrackColor: Colors.white24,
                              thumbColor: _emerald,
                              trackHeight: 3,
                              thumbShape: const RoundSliderThumbShape(
                                enabledThumbRadius: 6,
                              ),
                              overlayShape: const RoundSliderOverlayShape(
                                overlayRadius: 12,
                              ),
                            ),
                            child: Slider(
                              min: 0,
                              max: durMs,
                              value: posMs.clamp(0, durMs),
                              onChanged: (v) {
                                unawaited(
                                  ctrl?.seekTo(
                                    Duration(milliseconds: v.round()),
                                  ),
                                );
                              },
                            ),
                          ),
                        Row(
                          children: [
                            IconButton(
                              onPressed: _isInitialized ? _togglePlayPause : null,
                              visualDensity: VisualDensity.compact,
                              icon: Icon(
                                val.isPlaying
                                    ? Icons.pause_rounded
                                    : Icons.play_arrow_rounded,
                                color: Colors.white,
                              ),
                            ),
                            Text(
                              '${_formatDuration(val.position)} / ${_formatDuration(val.duration)}',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 12.5,
                                fontFeatures: <FontFeature>[
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                            const Spacer(),
                            TextButton(
                              onPressed: _isInitialized ? _cycleSpeed : null,
                              style: TextButton.styleFrom(
                                minimumSize: const Size(40, 32),
                                padding:
                                    const EdgeInsets.symmetric(horizontal: 8),
                                foregroundColor: Colors.white,
                              ),
                              child: Text(
                                '${_playbackSpeed == _playbackSpeed.roundToDouble() ? _playbackSpeed.toInt() : _playbackSpeed}x',
                                style: const TextStyle(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                            IconButton(
                              onPressed: _isInitialized ? _toggleMute : null,
                              tooltip: _isMuted ? 'Unmute' : 'Mute',
                              visualDensity: VisualDensity.compact,
                              icon: Icon(
                                _isMuted
                                    ? Icons.volume_off_rounded
                                    : Icons.volume_up_rounded,
                                color: Colors.white,
                              ),
                            ),
                            IconButton(
                              onPressed: _isInitialized
                                  ? () =>
                                      setState(() => _isFillMode = !_isFillMode)
                                  : null,
                              tooltip: _isFillMode ? 'Fit' : 'Fill',
                              visualDensity: VisualDensity.compact,
                              icon: Icon(
                                _isFillMode
                                    ? Icons.fit_screen_rounded
                                    : Icons.crop_free_rounded,
                                color: Colors.white,
                              ),
                            ),
                            IconButton(
                              onPressed: _toggleOrientation,
                              tooltip: _isLandscape ? 'Portrait' : 'Landscape',
                              visualDensity: VisualDensity.compact,
                              icon: Icon(
                                _isLandscape
                                    ? Icons.screen_lock_portrait_rounded
                                    : Icons.screen_rotation_rounded,
                                color: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
