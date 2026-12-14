import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

class GoogleAuthResult {
  const GoogleAuthResult._({
    required this.succeeded,
    required this.cancelled,
    this.token,
    this.userJson,
    this.errorMessage,
  });

  final bool succeeded;
  final bool cancelled;
  final String? token;
  final Map<String, dynamic>? userJson;
  final String? errorMessage;

  factory GoogleAuthResult.success({
    required String? token,
    required Map<String, dynamic> userJson,
  }) =>
      GoogleAuthResult._(
        succeeded: true,
        cancelled: false,
        token: token,
        userJson: userJson,
      );

  factory GoogleAuthResult.cancelled() => const GoogleAuthResult._(
        succeeded: false,
        cancelled: true,
      );

  factory GoogleAuthResult.failure(String message) => GoogleAuthResult._(
        succeeded: false,
        cancelled: false,
        errorMessage: message,
      );
}

class GoogleAuthService {
  GoogleAuthService({
    required this.googleChannel,
    required this.shareChannel,
    required this.persistWebSession,
    required this.clearWebSession,
    this.resolveUserAgent,
    this.logoBytes,
  }) : _dio = Dio(
          BaseOptions(
            baseUrl: apiBaseUrl,
            connectTimeout: const Duration(seconds: 25),
            receiveTimeout: const Duration(seconds: 30),
            headers: const <String, String>{
              'User-Agent': fallbackMobileUserAgent,
              'X-CloudGuard-Platform': 'android',
            },
          ),
        );

  static const String apiBaseUrl = 'https://api.cloudguard.site/api';
  static const String webOrigin = 'https://cloudguard.site';
  static const String webClientId =
      '770905227241-nlvuer2e1idcrblng4d0so3ucj06hv4t.apps.googleusercontent.com';
  static const String fallbackMobileUserAgent =
      'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 CloudGuardApp/1.0.0';

  final MethodChannel googleChannel;
  final MethodChannel shareChannel;
  final Future<void> Function(String? token, Map<String, dynamic> user)
      persistWebSession;
  final Future<void> Function() clearWebSession;
  final Future<String> Function()? resolveUserAgent;
  final Uint8List? logoBytes;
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

  Future<void> signOutGoogleOnly() async {
    try {
      await googleChannel.invokeMethod<bool>('signOutGoogle');
    } catch (_) {}
  }

  Future<void> signOutCompletely() async {
    try {
      final rawState = await shareChannel
          .invokeMethod<Map<dynamic, dynamic>>('getWebAuthState');
      final cookieHeader = (rawState?['cookieHeader'] ?? '').toString().trim();
      final cgToken = (rawState?['cgAuthToken'] ?? '').toString().trim();
      final ua = await _getMobileUserAgent();
      final headers = <String, String>{
        'Origin': webOrigin,
        'Referer': '$webOrigin/',
        'User-Agent': ua,
        'X-CloudGuard-Platform': 'android',
      };
      if (cookieHeader.isNotEmpty) headers['Cookie'] = cookieHeader;
      if (cgToken.isNotEmpty) headers['Authorization'] = 'Bearer $cgToken';
      if (headers.containsKey('Cookie') || headers.containsKey('Authorization')) {
        await _dio.post<dynamic>(
          '/auth/logout',
          options: Options(headers: headers, validateStatus: (_) => true),
        );
      }
    } catch (_) {}

    await signOutGoogleOnly();
    try {
      await shareChannel.invokeMethod<bool>('clearWebAuthCookies');
    } catch (_) {}
    try {
      await clearWebSession();
    } catch (_) {}
  }

  Future<GoogleAuthResult> pickAccountAndSignIn({
    required BuildContext context,
    bool switchAccount = false,
  }) async {
    if (switchAccount) {
      await signOutCompletely();
    }

    Map<dynamic, dynamic>? nativeCred;
    try {
      nativeCred = await googleChannel.invokeMethod<Map<dynamic, dynamic>>(
        'signInWithGoogle',
        <String, dynamic>{
          'serverClientId': webClientId,
          'filterByAuthorizedAccounts': false,
        },
      );
    } on PlatformException catch (e) {
      if (e.code == 'CANCELED') {
        return GoogleAuthResult.cancelled();
      }
      if (e.code == 'NO_CREDENTIAL') {
        return GoogleAuthResult.failure(
          'No Google account found on this device. Add one in Android Settings or sign in with email.',
        );
      }
      if (e.code == 'CONFIGURATION_ERROR') {
        return GoogleAuthResult.failure(
          'Google Sign-In configuration error. Try email login or update Google Play services.',
        );
      }
      return GoogleAuthResult.failure(
        e.message?.isNotEmpty == true ? e.message! : 'Google Sign-In failed.',
      );
    } catch (e) {
      return GoogleAuthResult.failure('Google Sign-In failed: $e');
    }

    final idToken = (nativeCred?['idToken'] ?? '').toString().trim();
    if (idToken.isEmpty) {
      return GoogleAuthResult.failure('Google did not return an ID token.');
    }

    try {
      Response<dynamic> res = await _postGoogleAuth(idToken: idToken);
      Map<String, dynamic> data = res.data is Map
          ? Map<String, dynamic>.from(res.data as Map)
          : <String, dynamic>{};

      if (data['requiresConsent'] == true) {
        if (!context.mounted) return GoogleAuthResult.cancelled();
        final email = (data['email'] ?? nativeCred?['email'] ?? '').toString();
        final accepted = await _promptNewUserConsent(context, email);
        if (!accepted) {
          return GoogleAuthResult.cancelled();
        }
        res = await _postGoogleAuth(
          idToken: idToken,
          consentGiven: true,
          isAdultConfirmed: true,
        );
        data = res.data is Map
            ? Map<String, dynamic>.from(res.data as Map)
            : <String, dynamic>{};
      }

      if (data['requires2FA'] == true) {
        if (!context.mounted) return GoogleAuthResult.cancelled();
        final tempToken = (data['tempToken'] ?? '').toString();
        final email = (data['email'] ?? '').toString();
        final verifiedRes = await _promptTwoFactorCode(
          context: context,
          tempToken: tempToken,
          email: email,
        );
        if (verifiedRes == null) {
          return GoogleAuthResult.cancelled();
        }
        res = verifiedRes;
        data = res.data is Map
            ? Map<String, dynamic>.from(res.data as Map)
            : <String, dynamic>{};
      }

      final rawUser = data['user'];
      if (rawUser is! Map) {
        return GoogleAuthResult.failure(
          (data['error'] ?? 'Unexpected server response from Google login.')
              .toString(),
        );
      }

      final userMap = Map<String, dynamic>.from(rawUser);
      final token = (data['token'] ?? '').toString().trim();
      final effectiveToken = token.isNotEmpty ? token : null;

      await _syncCookiesAndStorage(
        setCookies: res.headers.map['set-cookie'],
        token: effectiveToken,
        userMap: userMap,
      );

      return GoogleAuthResult.success(
        token: effectiveToken,
        userJson: userMap,
      );
    } on DioException catch (e) {
      final d = e.response?.data;
      final msg = d is Map && (d['error'] ?? d['message']) != null
          ? (d['error'] ?? d['message']).toString()
          : (e.message ?? 'Unable to complete Google sign-in.');
      return GoogleAuthResult.failure(msg);
    } catch (e) {
      return GoogleAuthResult.failure(e.toString());
    }
  }

  Future<Response<dynamic>> _postGoogleAuth({
    required String idToken,
    bool? consentGiven,
    bool? isAdultConfirmed,
  }) async {
    final ua = await _getMobileUserAgent();
    final payload = <String, dynamic>{'credential': idToken};
    if (consentGiven == true && isAdultConfirmed == true) {
      payload['consentGiven'] = true;
      payload['isAdultConfirmed'] = true;
    }
    return _dio.post<dynamic>(
      '/auth/google',
      data: payload,
      options: Options(
        headers: <String, String>{
          'Origin': webOrigin,
          'Referer': '$webOrigin/',
          'User-Agent': ua,
          'X-CloudGuard-Platform': 'android',
          'Content-Type': 'application/json',
        },
      ),
    );
  }

  Future<void> _syncCookiesAndStorage({
    required List<String>? setCookies,
    required String? token,
    required Map<String, dynamic> userMap,
  }) async {
    if (setCookies != null && setCookies.isNotEmpty) {
      try {
        await googleChannel.invokeMethod<bool>(
          'setWebCookies',
          <String, dynamic>{'setCookies': setCookies},
        );
      } catch (_) {}
    }

    try {
      await googleChannel.invokeMethod<bool>(
        'saveAuthSession',
        <String, dynamic>{
          'token': token ?? '',
          'userJson': jsonEncode(userMap),
        },
      );
    } catch (_) {}

    try {
      await persistWebSession(token, userMap);
    } catch (_) {}
  }

  Future<bool> _promptNewUserConsent(BuildContext context, String email) async {
    bool checked = false;
    final confirmed = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      barrierColor: Colors.black.withValues(alpha: 0.72),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return Dialog(
              backgroundColor: Colors.transparent,
              insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Container(
                  padding: const EdgeInsets.all(22),
                  decoration: BoxDecoration(
                    color: const Color(0xFF1E1F20),
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: const Color(0xFF27272A)),
                    boxShadow: <BoxShadow>[
                      BoxShadow(
                        color: Colors.black.withValues(alpha: 0.65),
                        blurRadius: 32,
                        offset: const Offset(0, 14),
                      ),
                    ],
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Row(
                        children: <Widget>[
                          Container(
                            width: 38,
                            height: 38,
                            decoration: BoxDecoration(
                              color: const Color(0xFF10B981).withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(
                                color: const Color(0xFF10B981).withValues(alpha: 0.25),
                              ),
                            ),
                            child: const Icon(
                              Icons.verified_user_outlined,
                              color: Color(0xFF34D399),
                              size: 20,
                            ),
                          ),
                          const SizedBox(width: 12),
                          const Expanded(
                            child: Text(
                              'Complete Your Account Setup',
                              style: TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                letterSpacing: -0.2,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'Creating a CloudGuard Vault for $email',
                        style: const TextStyle(
                          color: Color(0xFFA1A1AA),
                          fontSize: 12.5,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: 14),
                      InkWell(
                        onTap: () => setDialogState(() => checked = !checked),
                        borderRadius: BorderRadius.circular(12),
                        child: Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: const Color(0xFF141416),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: checked
                                  ? const Color(0xFF52525B)
                                  : const Color(0xFF27272A),
                            ),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              SizedBox(
                                width: 22,
                                height: 22,
                                child: Checkbox(
                                  value: checked,
                                  activeColor: const Color(0xFF10B981),
                                  checkColor: const Color(0xFF052E16),
                                  side: const BorderSide(
                                    color: Color(0xFF52525B),
                                    width: 1.5,
                                  ),
                                  onChanged: (v) =>
                                      setDialogState(() => checked = v ?? false),
                                ),
                              ),
                              const SizedBox(width: 10),
                              const Expanded(
                                child: Text(
                                  'I confirm I am 18 years of age or older, and I consent to CloudGuard processing my account data per the Privacy Policy and Terms.',
                                  style: TextStyle(
                                    color: Color(0xFFD4D4D8),
                                    fontSize: 12,
                                    height: 1.4,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 18),
                      Row(
                        children: <Widget>[
                          Expanded(
                            child: OutlinedButton(
                              style: OutlinedButton.styleFrom(
                                foregroundColor: const Color(0xFFD4D4D8),
                                side: const BorderSide(color: Color(0xFF27272A)),
                                padding: const EdgeInsets.symmetric(vertical: 12),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              onPressed: () => Navigator.of(ctx).pop(false),
                              child: const Text(
                                'Cancel',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: FilledButton(
                              style: FilledButton.styleFrom(
                                backgroundColor: checked
                                    ? const Color(0xFFFFFFFF)
                                    : const Color(0xFF27272A),
                                foregroundColor: checked
                                    ? const Color(0xFF171717)
                                    : const Color(0xFF71717A),
                                disabledBackgroundColor: const Color(0xFF27272A),
                                disabledForegroundColor: const Color(0xFF71717A),
                                padding: const EdgeInsets.symmetric(vertical: 12),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              onPressed: checked
                                  ? () => Navigator.of(ctx).pop(true)
                                  : null,
                              child: const Text(
                                'Create Vault',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            );
          },
        );
      },
    );
    return confirmed == true;
  }

  Future<Response<dynamic>?> _promptTwoFactorCode({
    required BuildContext context,
    required String tempToken,
    required String email,
  }) async {
    return showGeneralDialog<Response<dynamic>?>(
      context: context,
      barrierDismissible: false,
      barrierLabel: 'Two-Factor Authentication',
      barrierColor: const Color(0xFF0A0A0C),
      transitionDuration: const Duration(milliseconds: 180),
      pageBuilder: (ctx, anim, secondaryAnim) {
        return _CloudGuardTwoFactorModal(
          tempToken: tempToken,
          email: email,
          logoBytes: logoBytes,
          onVerifyCode: (enteredCode) async {
            final ua = await _getMobileUserAgent();
            return _dio.post<dynamic>(
              '/auth/2fa/verify-login',
              data: <String, dynamic>{
                'tempToken': tempToken,
                'code': enteredCode,
              },
              options: Options(
                headers: <String, String>{
                  'Origin': webOrigin,
                  'Referer': '$webOrigin/',
                  'User-Agent': ua,
                  'X-CloudGuard-Platform': 'android',
                  'Content-Type': 'application/json',
                },
              ),
            );
          },
        );
      },
      transitionBuilder: (ctx, anim, secondaryAnim, child) {
        return FadeTransition(
          opacity: CurvedAnimation(parent: anim, curve: Curves.easeOut),
          child: child,
        );
      },
    );
  }
}

class _CloudGuardTwoFactorModal extends StatefulWidget {
  const _CloudGuardTwoFactorModal({
    required this.tempToken,
    required this.email,
    required this.onVerifyCode,
    this.logoBytes,
  });

  final String tempToken;
  final String email;
  final Uint8List? logoBytes;
  final Future<Response<dynamic>> Function(String enteredCode) onVerifyCode;

  @override
  State<_CloudGuardTwoFactorModal> createState() =>
      _CloudGuardTwoFactorModalState();
}

class _CloudGuardTwoFactorModalState extends State<_CloudGuardTwoFactorModal> {
  final TextEditingController _codeController = TextEditingController();
  bool _useBackupCode = false;
  bool _submitting = false;
  String? _errText;

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting) return;
    final entered = _codeController.text.trim();
    if (entered.isEmpty) {
      setState(() {
        _errText = _useBackupCode
            ? 'Please enter a recovery backup code.'
            : 'Please enter your 6-digit verification code.';
      });
      return;
    }

    setState(() {
      _submitting = true;
      _errText = null;
    });

    try {
      final r = await widget.onVerifyCode(entered);
      if (mounted) {
        Navigator.of(context).pop(r);
      }
    } on DioException catch (e) {
      final d = e.response?.data;
      if (mounted) {
        setState(() {
          _submitting = false;
          _errText = (d is Map && (d['error'] ?? d['message']) != null)
              ? (d['error'] ?? d['message']).toString()
              : 'Invalid verification code.';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _errText = 'Unable to verify code. Please try again.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final logoBytes = widget.logoBytes;
    return PopScope(
      canPop: !_submitting,
      child: Scaffold(
        backgroundColor: const Color(0xFF0A0A0C),
        resizeToAvoidBottomInset: true,
        body: Stack(
          children: <Widget>[
            const Positioned.fill(
              child: CustomPaint(painter: _AuthGridBackgroundPainter()),
            ),
            SafeArea(
              child: Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(16),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 384),
                    child: Container(
                      padding: const EdgeInsets.fromLTRB(22, 22, 22, 24),
                      decoration: BoxDecoration(
                        color: const Color(0xCC171717),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: const Color(0xFF262626)),
                        boxShadow: <BoxShadow>[
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.7),
                            blurRadius: 36,
                            offset: const Offset(0, 18),
                          ),
                        ],
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          // Brand Header matching AuthPage.jsx
                          Column(
                            children: <Widget>[
                              if (logoBytes != null && logoBytes.isNotEmpty)
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(14),
                                  child: Image.memory(
                                    logoBytes,
                                    width: 56,
                                    height: 56,
                                    fit: BoxFit.contain,
                                    gaplessPlayback: true,
                                  ),
                                )
                              else
                                const Icon(
                                  Icons.shield_outlined,
                                  color: Colors.white,
                                  size: 48,
                                ),
                              const SizedBox(height: 6),
                              const Text(
                                'CloudGuard',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 24,
                                  fontWeight: FontWeight.w700,
                                  color: Colors.white,
                                  letterSpacing: -0.5,
                                ),
                              ),
                              const SizedBox(height: 2),
                              const Text(
                                'Quantum-Resistant Encrypted Vault',
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFFA3A3A3),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 22),

                          // Header row: "Two-Factor Authentication" + "← Back"
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            crossAxisAlignment: CrossAxisAlignment.center,
                            children: <Widget>[
                              const Expanded(
                                child: Text(
                                  'Two-Factor Authentication',
                                  style: TextStyle(
                                    fontSize: 15.5,
                                    fontWeight: FontWeight.w600,
                                    color: Colors.white,
                                  ),
                                ),
                              ),
                              TextButton(
                                style: TextButton.styleFrom(
                                  foregroundColor: const Color(0xFFA3A3A3),
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 4,
                                  ),
                                  minimumSize: Size.zero,
                                  tapTargetSize:
                                      MaterialTapTargetSize.shrinkWrap,
                                ),
                                onPressed: _submitting
                                    ? null
                                    : () => Navigator.of(context).pop(null),
                                child: const Text(
                                  '← Back',
                                  style: TextStyle(fontSize: 12),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                            _useBackupCode
                                ? 'Enter one of your 8-character single-use recovery backup codes.'
                                : 'Enter the 6-digit verification code from your authenticator app.',
                            style: const TextStyle(
                              fontSize: 12,
                              color: Color(0xFFA3A3A3),
                              height: 1.45,
                            ),
                          ),
                          if (widget.email.isNotEmpty) ...<Widget>[
                            const SizedBox(height: 4),
                            Text(
                              widget.email,
                              style: const TextStyle(
                                fontSize: 11.5,
                                color: Color(0xFF737373),
                              ),
                            ),
                          ],
                          const SizedBox(height: 16),

                          Text(
                            _useBackupCode
                                ? 'Recovery Backup Code'
                                : 'Authenticator Code',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                              color: Color(0xFFD4D4D4),
                            ),
                          ),
                          const SizedBox(height: 6),
                          TextField(
                            controller: _codeController,
                            autofocus: true,
                            enabled: !_submitting,
                            textAlign: TextAlign.center,
                            keyboardType: _useBackupCode
                                ? TextInputType.text
                                : TextInputType.number,
                            textInputAction: TextInputAction.done,
                            maxLength: _useBackupCode ? 9 : 6,
                            inputFormatters: <TextInputFormatter>[
                              if (!_useBackupCode)
                                FilteringTextInputFormatter.digitsOnly,
                            ],
                            onChanged: (_) {
                              if (_errText != null) {
                                setState(() => _errText = null);
                              }
                            },
                            onSubmitted: (_) => unawaited(_submit()),
                            style: TextStyle(
                              fontFamily: 'monospace',
                              fontSize: _useBackupCode ? 15 : 18,
                              letterSpacing: _useBackupCode ? 2.4 : 4.8,
                              color: Colors.white,
                            ),
                            decoration: InputDecoration(
                              counterText: '',
                              filled: true,
                              fillColor: const Color(0xE6262626),
                              hintText: _useBackupCode ? 'XXXX-XXXX' : '000000',
                              hintStyle: TextStyle(
                                fontFamily: 'monospace',
                                fontSize: _useBackupCode ? 15 : 18,
                                letterSpacing: _useBackupCode ? 2.4 : 4.8,
                                color: const Color(0xFF737373),
                              ),
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 12,
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(12),
                                borderSide: const BorderSide(
                                  color: Color(0xFF404040),
                                ),
                              ),
                              focusedBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(12),
                                borderSide: const BorderSide(
                                  color: Color(0xFFA3A3A3),
                                ),
                              ),
                              disabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(12),
                                borderSide: const BorderSide(
                                  color: Color(0xFF262626),
                                ),
                              ),
                            ),
                          ),

                          if (_errText != null) ...<Widget>[
                            const SizedBox(height: 10),
                            Text(
                              _errText!,
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                fontSize: 12,
                                color: Color(0xFFF87171),
                              ),
                            ),
                          ],

                          const SizedBox(height: 10),
                          Center(
                            child: TextButton(
                              style: TextButton.styleFrom(
                                foregroundColor: const Color(0xFF60A5FA),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 4,
                                ),
                                minimumSize: Size.zero,
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              ),
                              onPressed: _submitting
                                  ? null
                                  : () {
                                      setState(() {
                                        _useBackupCode = !_useBackupCode;
                                        _codeController.clear();
                                        _errText = null;
                                      });
                                    },
                              child: Text(
                                _useBackupCode
                                    ? 'Use authenticator app code instead'
                                    : "Don't have your device? Use a backup code",
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(height: 14),

                          SizedBox(
                            height: 42,
                            child: FilledButton(
                              style: FilledButton.styleFrom(
                                backgroundColor: const Color(0xFFFFFFFF),
                                foregroundColor: const Color(0xFF171717),
                                disabledBackgroundColor: const Color(0x80FFFFFF),
                                disabledForegroundColor: const Color(0xFF171717),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                              onPressed: _submitting
                                  ? null
                                  : () => unawaited(_submit()),
                              child: _submitting
                                  ? const SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: Color(0xFF171717),
                                      ),
                                    )
                                  : const Row(
                                      mainAxisAlignment: MainAxisAlignment.center,
                                      children: <Widget>[
                                        Text(
                                          'Verify and Continue',
                                          style: TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                        SizedBox(width: 6),
                                        Icon(Icons.arrow_forward_rounded, size: 15),
                                      ],
                                    ),
                            ),
                          ),
                        ],
                      ),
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

class _AuthGridBackgroundPainter extends CustomPainter {
  const _AuthGridBackgroundPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = const Color(0x08FFFFFF)
      ..strokeWidth = 1.0;
    const step = 40.0;
    for (double x = 0; x <= size.width; x += step) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), paint);
    }
    for (double y = 0; y <= size.height; y += step) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), paint);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
