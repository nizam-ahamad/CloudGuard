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
  }) : _dio = Dio(
          BaseOptions(
            baseUrl: apiBaseUrl,
            connectTimeout: const Duration(seconds: 25),
            receiveTimeout: const Duration(seconds: 30),
            headers: const <String, String>{
              'User-Agent': fallbackMobileUserAgent,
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
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              backgroundColor: const Color(0xFF191C24),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: BorderSide(color: Colors.white.withValues(alpha: 0.1)),
              ),
              title: const Text(
                'Complete Your Account Setup',
                style: TextStyle(
                  color: Colors.white,
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                ),
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Creating a CloudGuard Vault for $email',
                    style: TextStyle(color: Colors.grey.shade300, fontSize: 13),
                  ),
                  const SizedBox(height: 14),
                  InkWell(
                    onTap: () => setDialogState(() => checked = !checked),
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFF101217),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: Colors.white.withValues(alpha: 0.1),
                        ),
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Checkbox(
                            value: checked,
                            activeColor: const Color(0xFF10B981),
                            onChanged: (v) =>
                                setDialogState(() => checked = v ?? false),
                          ),
                          const Expanded(
                            child: Padding(
                              padding: EdgeInsets.only(top: 6),
                              child: Text(
                                'I confirm I am 18 years of age or older, and I consent to CloudGuard processing my account data per the Privacy Policy and Terms.',
                                style: TextStyle(
                                  color: Color(0xFFD1D5DB),
                                  fontSize: 12.5,
                                  height: 1.35,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(false),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.black,
                  ),
                  onPressed:
                      checked ? () => Navigator.of(ctx).pop(true) : null,
                  child: const Text('Create Vault'),
                ),
              ],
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
    final codeController = TextEditingController();
    String? errText;
    bool submitting = false;

    final verified = await showDialog<Response<dynamic>?>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setDialogState) {
            return AlertDialog(
              backgroundColor: const Color(0xFF191C24),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: BorderSide(color: Colors.white.withValues(alpha: 0.1)),
              ),
              title: const Text(
                'Two-Factor Verification',
                style: TextStyle(
                  color: Colors.white,
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                ),
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Enter the 6-digit authenticator or recovery code for $email',
                    style: TextStyle(color: Colors.grey.shade300, fontSize: 13),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: codeController,
                    autofocus: true,
                    style: const TextStyle(color: Colors.white),
                    decoration: const InputDecoration(
                      hintText: '6-digit code',
                      hintStyle: TextStyle(color: Colors.white38),
                    ),
                  ),
                  if (errText != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        errText!,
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
                  onPressed:
                      submitting ? null : () => Navigator.of(ctx).pop(null),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.black,
                  ),
                  onPressed: submitting
                      ? null
                      : () async {
                          final entered = codeController.text.trim();
                          if (entered.isEmpty) {
                            setDialogState(() => errText = 'Enter your code');
                            return;
                          }
                          setDialogState(() {
                            submitting = true;
                            errText = null;
                          });
                          try {
                            final ua = await _getMobileUserAgent();
                            final r = await _dio.post<dynamic>(
                              '/auth/2fa/verify-login',
                              data: <String, dynamic>{
                                'tempToken': tempToken,
                                'code': entered,
                              },
                              options: Options(
                                headers: <String, String>{
                                  'Origin': webOrigin,
                                  'Referer': '$webOrigin/',
                                  'User-Agent': ua,
                                  'Content-Type': 'application/json',
                                },
                              ),
                            );
                            if (ctx.mounted) Navigator.of(ctx).pop(r);
                          } on DioException catch (e) {
                            final d = e.response?.data;
                            setDialogState(() {
                              submitting = false;
                              errText = (d is Map && d['error'] != null)
                                  ? d['error'].toString()
                                  : 'Invalid code';
                            });
                          }
                        },
                  child: submitting
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Verify'),
                ),
              ],
            );
          },
        );
      },
    );
    codeController.dispose();
    return verified;
  }
}
