import 'dart:io';

import 'package:dio/dio.dart';
import 'package:material_ui/material_ui.dart';

import '../services/google_auth_service.dart';
import '../services/share_upload_service.dart';

class ShareUploadSheet extends StatefulWidget {
  const ShareUploadSheet({
    super.key,
    required this.items,
    required this.service,
    required this.onNativeGoogleSignIn,
    required this.onRequestSignIn,
    required this.onDismissed,
    required this.onUploadCompleted,
  });

  final List<SharedUploadItem> items;
  final ShareUploadService service;
  final Future<GoogleAuthResult> Function(
    BuildContext context, {
    bool switchAccount,
  }) onNativeGoogleSignIn;
  final Future<void> Function() onRequestSignIn;
  final Future<void> Function() onDismissed;
  final Future<void> Function(ShareUploadBatchResult result) onUploadCompleted;

  @override
  State<ShareUploadSheet> createState() => _ShareUploadSheetState();
}

class _ShareUploadSheetState extends State<ShareUploadSheet> {
  static const Color _bgSurface = Color(0xFF111318);
  static const Color _cardBg = Color(0xFF191C24);
  static const Color _emerald = Color(0xFF10B981);

  final Map<String, TextEditingController> _nameControllers =
      <String, TextEditingController>{};
  final Map<String, String> _originalExtensions = <String, String>{};

  late List<SharedUploadItem> _items;
  VaultUserProfile? _user;
  bool _checkingAuth = true;
  String? _authLoadError;

  String? _selectedFolderId;
  String _selectedFolderPathLabel = 'Home (Root)';

  bool _isUploading = false;
  int _uploadFileIndex = 0;
  double _uploadFraction = 0.0;
  String _uploadStatusText = '';
  CancelToken? _uploadCancelToken;
  String? _inlineError;

  @override
  void initState() {
    super.initState();
    _items = List<SharedUploadItem>.from(widget.items);
    for (final item in _items) {
      _originalExtensions[item.id] = item.originalExtension;
      _nameControllers[item.id] = TextEditingController(text: item.name);
    }
    _loadUserProfile();
  }

  @override
  void didUpdateWidget(covariant ShareUploadSheet oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.items != widget.items) {
      for (final c in _nameControllers.values) {
        c.dispose();
      }
      _nameControllers.clear();
      _originalExtensions.clear();
      _items = List<SharedUploadItem>.from(widget.items);
      for (final item in _items) {
        _originalExtensions[item.id] = item.originalExtension;
        _nameControllers[item.id] = TextEditingController(text: item.name);
      }
      _loadUserProfile();
    }
  }

  @override
  void dispose() {
    _uploadCancelToken?.cancel('Disposed');
    for (final c in _nameControllers.values) {
      c.dispose();
    }
    _nameControllers.clear();
    super.dispose();
  }

  Future<void> _loadUserProfile() async {
    setState(() {
      _checkingAuth = true;
      _authLoadError = null;
    });
    try {
      final profile = await widget.service.fetchCurrentUser();
      if (!mounted) return;
      setState(() {
        _user = profile;
        _checkingAuth = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _user = null;
        _checkingAuth = false;
        _authLoadError = 'Unable to verify account status. Check connection.';
      });
    }
  }

  String _resolvedFinalName(SharedUploadItem item) {
    final raw = (_nameControllers[item.id]?.text ?? item.name).trim();
    if (raw.isEmpty) return item.name;
    final origExt = _originalExtensions[item.id] ?? '';
    if (origExt.isNotEmpty && !raw.contains('.')) {
      return '$raw$origExt';
    }
    return raw;
  }

  Future<void> _handleRemoveItem(SharedUploadItem item) async {
    if (_isUploading) return;
    setState(() {
      _items.removeWhere((x) => x.id == item.id);
      _nameControllers.remove(item.id)?.dispose();
    });
    await widget.service.clearStaging(paths: <String>[item.path]);
    if (_items.isEmpty && mounted) {
      await widget.onDismissed();
    }
  }

  Future<void> _handleClosePressed() async {
    if (_isUploading) {
      _uploadCancelToken?.cancel('Cancelled by user');
      return;
    }
    await widget.service.clearStaging();
    await widget.onDismissed();
  }

  Future<void> _handleSignInPressed({bool switchAccount = false}) async {
    if (_isUploading) return;
    setState(() {
      _checkingAuth = true;
      _authLoadError = null;
      _inlineError = null;
    });
    if (switchAccount) {
      setState(() {
        _user = null;
        _selectedFolderId = null;
        _selectedFolderPathLabel = 'Home (Root)';
      });
    }
    final res = await widget.onNativeGoogleSignIn(
      context,
      switchAccount: switchAccount,
    );
    if (!mounted) return;
    if (res.succeeded) {
      await _loadUserProfile();
    } else if (res.cancelled) {
      await _loadUserProfile();
    } else {
      setState(() {
        _checkingAuth = false;
        _authLoadError = res.errorMessage ?? 'Google Sign-In failed.';
      });
    }
  }

  Future<void> _handleSwitchAccount() async {
    await _handleSignInPressed(switchAccount: true);
  }

  Future<void> _openLocationPicker() async {
    if (_isUploading || _user == null) return;
    final chosen = await showModalBottomSheet<_SelectedDestination>(
      context: context,
      isScrollControlled: true,
      backgroundColor: _bgSurface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => _DestinationPickerSheet(
        service: widget.service,
        initialFolderId: _selectedFolderId,
      ),
    );
    if (chosen != null && mounted) {
      setState(() {
        _selectedFolderId = chosen.folderId;
        _selectedFolderPathLabel = chosen.pathLabel;
      });
    }
  }

  Future<void> _startUpload() async {
    if (_isUploading || _user == null || _items.isEmpty) return;
    FocusScope.of(context).unfocus();

    for (final item in _items) {
      final finalName = _resolvedFinalName(item);
      if (finalName.trim().isEmpty) {
        setState(() {
          _inlineError = 'Please enter a valid file name for every file.';
        });
        return;
      }
      item.name = finalName;
    }

    final cancelToken = CancelToken();
    setState(() {
      _isUploading = true;
      _uploadFileIndex = 0;
      _uploadFraction = 0.0;
      _uploadStatusText = 'Starting upload...';
      _uploadCancelToken = cancelToken;
      _inlineError = null;
    });

    try {
      final result = await widget.service.uploadBatch(
        items: _items,
        folderId: _selectedFolderId,
        user: _user,
        cancelToken: cancelToken,
        onProgress: (fileIndex, total, fraction, stage) {
          if (!mounted) return;
          setState(() {
            _uploadFileIndex = fileIndex;
            _uploadFraction = fraction;
            _uploadStatusText = stage;
          });
        },
      );
      if (!mounted) return;

      if (!result.hasErrors || result.uploadedCount > 0) {
        await widget.service.clearStaging();
        await widget.onUploadCompleted(result);
      } else {
        setState(() {
          _isUploading = false;
          _uploadCancelToken = null;
          _inlineError = result.malwareBlocked.isNotEmpty
              ? result.malwareBlocked.first
              : (result.errors.isNotEmpty
                  ? result.errors.first
                  : 'Upload failed');
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isUploading = false;
        _uploadCancelToken = null;
        _inlineError = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final totalSize = _items.fold<int>(0, (sum, item) => sum + item.size);
    final bool canUpload =
        !_checkingAuth && _user != null && _items.isNotEmpty && !_isUploading;

    return SafeArea(
      child: Material(
        color: _bgSurface,
        child: Column(
          children: [
            // Header Bar
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: _bgSurface,
                border: Border(
                  bottom: BorderSide(color: Colors.white.withValues(alpha: 0.08)),
                ),
              ),
              child: Row(
                children: [
                  IconButton(
                    onPressed: _handleClosePressed,
                    tooltip: _isUploading ? 'Cancel upload' : 'Close',
                    icon: const Icon(Icons.close_rounded, color: Colors.white),
                  ),
                  const SizedBox(width: 4),
                  const Expanded(
                    child: Text(
                      'Upload to CloudGuard',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 18,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: canUpload ? _startUpload : null,
                    style: FilledButton.styleFrom(
                      backgroundColor: _emerald,
                      foregroundColor: Colors.black,
                      disabledBackgroundColor:
                          Colors.white.withValues(alpha: 0.10),
                      disabledForegroundColor:
                          Colors.white.withValues(alpha: 0.35),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 18,
                        vertical: 10,
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(20),
                      ),
                    ),
                    child: _isUploading
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Text(
                            'Upload',
                            style: TextStyle(fontWeight: FontWeight.w700),
                          ),
                  ),
                ],
              ),
            ),

            // Body Content
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
                children: [
                  if (_isUploading) ...[
                    _buildProgressBanner(),
                    const SizedBox(height: 16),
                  ],
                  if (_inlineError != null) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: const Color(0x2AEF4444),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: const Color(0xFFEF4444).withValues(alpha: 0.45),
                        ),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.error_outline_rounded,
                            color: Color(0xFFFCA5A5),
                            size: 20,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              _inlineError!,
                              style: const TextStyle(
                                color: Color(0xFFFECACA),
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                  ],

                  // File Preview & Editable Name(s)
                  if (_items.length == 1)
                    _buildSingleFileCard(_items.first)
                  else
                    _buildMultiFileSection(totalSize),

                  const SizedBox(height: 16),

                  // Destination Location Picker
                  _buildSectionLabel('Location'),
                  const SizedBox(height: 8),
                  InkWell(
                    onTap: (_user != null && !_isUploading)
                        ? _openLocationPicker
                        : null,
                    borderRadius: BorderRadius.circular(14),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 14,
                      ),
                      decoration: BoxDecoration(
                        color: _cardBg,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: Colors.white.withValues(alpha: 0.08),
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            _selectedFolderId == null
                                ? Icons.home_outlined
                                : Icons.folder_rounded,
                            color: _emerald,
                            size: 22,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              _selectedFolderPathLabel,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 15,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                          Icon(
                            Icons.chevron_right_rounded,
                            color: _user != null
                                ? Colors.grey.shade400
                                : Colors.grey.shade700,
                          ),
                        ],
                      ),
                    ),
                  ),

                  const SizedBox(height: 18),

                  // Account Section
                  _buildSectionLabel('Account'),
                  const SizedBox(height: 8),
                  _buildAccountCard(totalSize),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSectionLabel(String label) {
    return Text(
      label,
      style: TextStyle(
        color: Colors.grey.shade400,
        fontSize: 12.5,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.4,
      ),
    );
  }

  Widget _buildProgressBanner() {
    final overall = _items.isEmpty
        ? 0.0
        : ((_uploadFileIndex + _uploadFraction) / _items.length).clamp(0.0, 1.0);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: _cardBg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: _emerald.withValues(alpha: 0.4)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: _emerald,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  _uploadStatusText,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              TextButton(
                onPressed: () => _uploadCancelToken?.cancel('Cancelled by user'),
                style: TextButton.styleFrom(
                  foregroundColor: const Color(0xFFFCA5A5),
                  visualDensity: VisualDensity.compact,
                ),
                child: const Text('Cancel'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: overall > 0 ? overall : null,
              minHeight: 5,
              backgroundColor: Colors.white.withValues(alpha: 0.1),
              valueColor: const AlwaysStoppedAnimation<Color>(_emerald),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSingleFileCard(SharedUploadItem item) {
    final controller = _nameControllers[item.id]!;
    final origExt = _originalExtensions[item.id] ?? '';
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: _cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _buildFileThumbnail(item, size: 72),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.mimeType,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: Colors.grey.shade400,
                        fontSize: 12.5,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      ShareUploadService.formatBytes(item.size),
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          TextField(
            controller: controller,
            enabled: !_isUploading,
            style: const TextStyle(color: Colors.white, fontSize: 15),
            decoration: InputDecoration(
              labelText: 'File name',
              labelStyle: TextStyle(color: Colors.grey.shade400),
              filled: true,
              fillColor: const Color(0xFF101217),
              suffixIcon: _isUploading
                  ? null
                  : IconButton(
                      onPressed: () {
                        controller.clear();
                        setState(() {});
                      },
                      icon: Icon(
                        Icons.cancel_rounded,
                        size: 18,
                        color: Colors.grey.shade500,
                      ),
                    ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide:
                    BorderSide(color: Colors.white.withValues(alpha: 0.14)),
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide:
                    BorderSide(color: Colors.white.withValues(alpha: 0.14)),
              ),
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: const BorderSide(color: _emerald, width: 1.5),
              ),
            ),
            onChanged: (_) => setState(() {}),
          ),
          if (origExt.isNotEmpty && !controller.text.contains('.')) ...[
            const SizedBox(height: 6),
            Text(
              'Extension "$origExt" will be preserved automatically on upload.',
              style: TextStyle(
                color: Colors.grey.shade400,
                fontSize: 11.5,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildMultiFileSection(int totalSize) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: _cardBg,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.layers_rounded, color: _emerald, size: 20),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '${_items.length} files • ${ShareUploadService.formatBytes(totalSize)}',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 280),
            child: ListView.separated(
              shrinkWrap: true,
              itemCount: _items.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (_, idx) {
                final item = _items[idx];
                final controller = _nameControllers[item.id]!;
                return Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFF101217),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.08),
                    ),
                  ),
                  child: Row(
                    children: [
                      _buildFileThumbnail(item, size: 46),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            TextField(
                              controller: controller,
                              enabled: !_isUploading,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 13.5,
                              ),
                              decoration: InputDecoration(
                                isDense: true,
                                contentPadding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 8,
                                ),
                                border: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(8),
                                  borderSide: BorderSide(
                                    color: Colors.white.withValues(alpha: 0.14),
                                  ),
                                ),
                                enabledBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(8),
                                  borderSide: BorderSide(
                                    color: Colors.white.withValues(alpha: 0.14),
                                  ),
                                ),
                                focusedBorder: OutlineInputBorder(
                                  borderRadius: BorderRadius.circular(8),
                                  borderSide: const BorderSide(color: _emerald),
                                ),
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              ShareUploadService.formatBytes(item.size),
                              style: TextStyle(
                                color: Colors.grey.shade500,
                                fontSize: 11.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (!_isUploading)
                        IconButton(
                          onPressed: () => _handleRemoveItem(item),
                          tooltip: 'Remove',
                          icon: Icon(
                            Icons.close_rounded,
                            size: 18,
                            color: Colors.grey.shade400,
                          ),
                        ),
                    ],
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFileThumbnail(SharedUploadItem item, {required double size}) {
    if (item.isImage) {
      return ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Image.file(
          File(item.path),
          width: size,
          height: size,
          fit: BoxFit.cover,
          cacheWidth: (size * 2.5).round(),
          errorBuilder: (_, _, _) => _buildFallbackTypeIcon(item, size: size),
        ),
      );
    }
    return _buildFallbackTypeIcon(item, size: size);
  }

  Widget _buildFallbackTypeIcon(SharedUploadItem item, {required double size}) {
    IconData iconData = Icons.insert_drive_file_rounded;
    Color iconColor = const Color(0xFF94A3B8);
    if (item.isVideo) {
      iconData = Icons.videocam_rounded;
      iconColor = const Color(0xFF38BDF8);
    } else if (item.mimeType.contains('pdf')) {
      iconData = Icons.picture_as_pdf_rounded;
      iconColor = const Color(0xFFF87171);
    } else if (item.mimeType.contains('audio')) {
      iconData = Icons.audiotrack_rounded;
      iconColor = const Color(0xFFA78BFA);
    } else if (item.mimeType.contains('zip') ||
        item.mimeType.contains('archive') ||
        item.name.toLowerCase().endsWith('.zip')) {
      iconData = Icons.folder_zip_rounded;
      iconColor = const Color(0xFFFBBF24);
    } else if (item.mimeType.startsWith('text/')) {
      iconData = Icons.description_rounded;
      iconColor = _emerald;
    }

    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: iconColor.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: iconColor.withValues(alpha: 0.3)),
      ),
      child: Icon(iconData, color: iconColor, size: size * 0.48),
    );
  }

  Widget _buildAccountCard(int batchSize) {
    if (_checkingAuth) {
      return Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: _cardBg,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
        ),
        child: const Row(
          children: [
            SizedBox(
              width: 18,
              height: 18,
              child: CircularProgressIndicator(strokeWidth: 2, color: _emerald),
            ),
            SizedBox(width: 12),
            Text(
              'Checking CloudGuard session...',
              style: TextStyle(color: Colors.white70, fontSize: 14),
            ),
          ],
        ),
      );
    }

    if (_user == null) {
      return Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: _cardBg,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: _emerald.withValues(alpha: 0.35)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Row(
              children: [
                Icon(Icons.lock_outline_rounded, color: _emerald, size: 20),
                SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Sign in to CloudGuard to upload',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              _authLoadError ??
                  'Your shared files stay staged while you complete sign-in.',
              style: TextStyle(color: Colors.grey.shade400, fontSize: 13),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () => _handleSignInPressed(switchAccount: false),
                    style: FilledButton.styleFrom(
                      backgroundColor: _emerald,
                      foregroundColor: Colors.black,
                      padding: const EdgeInsets.symmetric(vertical: 11),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    icon: const Icon(Icons.login_rounded, size: 18),
                    label: const Text(
                      'Sign in with Google',
                      style: TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
                ),
                if (_authLoadError != null) ...[
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: _loadUserProfile,
                    child: const Text('Retry'),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 6),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: () => widget.onRequestSignIn(),
                style: TextButton.styleFrom(
                  foregroundColor: Colors.grey.shade400,
                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                  visualDensity: VisualDensity.compact,
                ),
                child: const Text(
                  'Use email & password instead',
                  style: TextStyle(fontSize: 12.5),
                ),
              ),
            ),
          ],
        ),
      );
    }

    final user = _user!;
    final String initial = user.name.isNotEmpty
        ? user.name[0].toUpperCase()
        : (user.email.isNotEmpty ? user.email[0].toUpperCase() : 'C');
    final bool overQuota =
        user.storageLimit > 0 && (user.storageUsed + batchSize > user.storageLimit);
    final double usedFrac = user.storageLimit > 0
        ? (user.storageUsed / user.storageLimit).clamp(0.0, 1.0)
        : 0.0;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: _cardBg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: overQuota
              ? const Color(0xFFEF4444).withValues(alpha: 0.5)
              : Colors.white.withValues(alpha: 0.08),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              CircleAvatar(
                radius: 19,
                backgroundColor: _emerald.withValues(alpha: 0.2),
                child: Text(
                  initial,
                  style: const TextStyle(
                    color: _emerald,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (user.name.isNotEmpty)
                      Text(
                        user.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 14.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    Text(
                      user.email,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: Colors.grey.shade400,
                        fontSize: 12.5,
                      ),
                    ),
                  ],
                ),
              ),
              TextButton(
                onPressed: _isUploading ? null : _handleSwitchAccount,
                style: TextButton.styleFrom(
                  foregroundColor: _emerald,
                  visualDensity: VisualDensity.compact,
                ),
                child: const Text('Switch account'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: usedFrac,
              minHeight: 4,
              backgroundColor: Colors.white.withValues(alpha: 0.08),
              valueColor: AlwaysStoppedAnimation<Color>(
                overQuota ? const Color(0xFFEF4444) : _emerald,
              ),
            ),
          ),
          const SizedBox(height: 6),
          Text(
            '${ShareUploadService.formatBytes(user.storageUsed)} of '
            '${ShareUploadService.formatBytes(user.storageLimit)} used',
            style: TextStyle(
              color: overQuota ? const Color(0xFFFCA5A5) : Colors.grey.shade400,
              fontSize: 12,
            ),
          ),
        ],
      ),
    );
  }
}

class _SelectedDestination {
  const _SelectedDestination({
    required this.folderId,
    required this.pathLabel,
  });

  final String? folderId;
  final String pathLabel;
}

class _BreadcrumbEntry {
  const _BreadcrumbEntry({
    required this.id,
    required this.name,
  });

  final String? id;
  final String name;
}

class _DestinationPickerSheet extends StatefulWidget {
  const _DestinationPickerSheet({
    required this.service,
    required this.initialFolderId,
  });

  final ShareUploadService service;
  final String? initialFolderId;

  @override
  State<_DestinationPickerSheet> createState() => _DestinationPickerSheetState();
}

class _DestinationPickerSheetState extends State<_DestinationPickerSheet> {
  static const Color _emerald = Color(0xFF10B981);

  final List<_BreadcrumbEntry> _trail = <_BreadcrumbEntry>[
    const _BreadcrumbEntry(id: null, name: 'Home'),
  ];

  List<VaultFolder> _folders = const <VaultFolder>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadCurrentLevel();
  }

  String? get _currentParentId => _trail.last.id;

  String get _currentPathLabel {
    if (_trail.length == 1) return 'Home (Root)';
    return _trail.map((e) => e.name).join(' / ');
  }

  Future<void> _loadCurrentLevel() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list =
          await widget.service.fetchFolders(parentId: _currentParentId);
      if (!mounted) return;
      setState(() {
        _folders = list;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Failed to load folders';
      });
    }
  }

  Future<void> _promptCreateFolder() async {
    final controller = TextEditingController();
    String? dialogErr;
    final created = await showDialog<VaultFolder>(
      context: context,
      builder: (ctx) {
        bool saving = false;
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              backgroundColor: const Color(0xFF191C24),
              title: const Text(
                'New folder',
                style: TextStyle(color: Colors.white, fontSize: 17),
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: controller,
                    autofocus: true,
                    maxLength: 60,
                    style: const TextStyle(color: Colors.white),
                    decoration: const InputDecoration(
                      hintText: 'Folder name',
                      hintStyle: TextStyle(color: Colors.white38),
                    ),
                  ),
                  if (dialogErr != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        dialogErr!,
                        style: const TextStyle(
                          color: Color(0xFFFCA5A5),
                          fontSize: 12,
                        ),
                      ),
                    ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: saving ? null : () => Navigator.of(ctx).pop(),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: _emerald,
                    foregroundColor: Colors.black,
                  ),
                  onPressed: saving
                      ? null
                      : () async {
                          final name = controller.text.trim();
                          if (name.isEmpty) {
                            setDialogState(() {
                              dialogErr = 'Enter a folder name';
                            });
                            return;
                          }
                          setDialogState(() {
                            saving = true;
                            dialogErr = null;
                          });
                          try {
                            final folder = await widget.service.createFolder(
                              name: name,
                              parentId: _currentParentId,
                            );
                            if (ctx.mounted) {
                              Navigator.of(ctx).pop(folder);
                            }
                          } catch (e) {
                            setDialogState(() {
                              saving = false;
                              dialogErr =
                                  e.toString().replaceFirst('Exception: ', '');
                            });
                          }
                        },
                  child: saving
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Create'),
                ),
              ],
            );
          },
        );
      },
    );
    controller.dispose();
    if (created != null && mounted) {
      await _loadCurrentLevel();
    }
  }

  @override
  Widget build(BuildContext context) {
    final currentName = _trail.last.name;
    return SizedBox(
      height: MediaQuery.of(context).size.height * 0.68,
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(8, 12, 12, 8),
            child: Row(
              children: [
                if (_trail.length > 1)
                  IconButton(
                    onPressed: () {
                      setState(() {
                        _trail.removeLast();
                      });
                      _loadCurrentLevel();
                    },
                    icon: const Icon(
                      Icons.arrow_back_rounded,
                      color: Colors.white,
                    ),
                  )
                else
                  IconButton(
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close_rounded, color: Colors.white),
                  ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Select destination',
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Text(
                        _currentPathLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: Colors.grey.shade400,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: _promptCreateFolder,
                  tooltip: 'New folder',
                  icon: const Icon(
                    Icons.create_new_folder_outlined,
                    color: _emerald,
                  ),
                ),
              ],
            ),
          ),
          Divider(height: 1, color: Colors.white.withValues(alpha: 0.08)),
          Expanded(
            child: _loading
                ? const Center(
                    child: CircularProgressIndicator(color: _emerald),
                  )
                : _error != null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              _error!,
                              style: const TextStyle(color: Colors.white70),
                            ),
                            const SizedBox(height: 8),
                            OutlinedButton(
                              onPressed: _loadCurrentLevel,
                              child: const Text('Retry'),
                            ),
                          ],
                        ),
                      )
                    : _folders.isEmpty
                        ? Center(
                            child: Text(
                              'No subfolders in $currentName',
                              style: TextStyle(color: Colors.grey.shade500),
                            ),
                          )
                        : ListView.builder(
                            itemCount: _folders.length,
                            itemBuilder: (_, idx) {
                              final f = _folders[idx];
                              return ListTile(
                                leading: const Icon(
                                  Icons.folder_rounded,
                                  color: _emerald,
                                ),
                                title: Text(
                                  f.name,
                                  style: const TextStyle(color: Colors.white),
                                ),
                                trailing: Icon(
                                  Icons.chevron_right_rounded,
                                  color: Colors.grey.shade500,
                                ),
                                onTap: () {
                                  setState(() {
                                    _trail.add(
                                      _BreadcrumbEntry(id: f.id, name: f.name),
                                    );
                                  });
                                  _loadCurrentLevel();
                                },
                              );
                            },
                          ),
          ),
          Divider(height: 1, color: Colors.white.withValues(alpha: 0.08)),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 16),
            child: SizedBox(
              width: double.infinity,
              child: FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: _emerald,
                  foregroundColor: Colors.black,
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
                onPressed: () {
                  Navigator.of(context).pop(
                    _SelectedDestination(
                      folderId: _currentParentId,
                      pathLabel: _currentPathLabel,
                    ),
                  );
                },
                child: Text(
                  'Select "$currentName"',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
