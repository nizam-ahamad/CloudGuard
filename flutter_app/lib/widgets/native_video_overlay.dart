import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

class NativeVideoOverlay extends StatefulWidget {
  const NativeVideoOverlay({
    super.key,
    required this.videoUrl,
    required this.title,
    required this.onClose,
    this.httpHeaders = const <String, String>{},
  });

  final String videoUrl;
  final String title;
  final Map<String, String> httpHeaders;
  final VoidCallback onClose;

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
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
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
      ...widget.httpHeaders,
      ..._browserHeaders,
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

    final directUrl = _unwrapDirectVideoUrl(widget.videoUrl);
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
      final delayMs = _attempt == 1 ? 450 : 900;
      await _disposeCurrentController();
      if (_disposed || !mounted) return;
      setState(() {
        _isInitialized = false;
        _hasError = false;
      });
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
                      height: videoSize.height > 0 ? videoSize.height : 1080,
                      child: VideoPlayer(controller),
                    ),
                  ),
                ),
              if (isBuffering && !_hasError)
                const Center(
                  child: CircularProgressIndicator(color: _emerald),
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
                  widget.title.isNotEmpty ? widget.title : 'CloudGuard Video',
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
