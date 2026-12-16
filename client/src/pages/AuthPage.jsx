import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { Capacitor } from '@capacitor/core';
import axios from 'axios';
import { Eye, EyeOff, ArrowRight, Loader2 } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import SharkLogo from '../components/SharkLogo';
import { PublicThemeToggle, useCloudGuardTheme } from '../components/Footer';
import { API_BASE_URL } from '../config';

const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
const checkIsNativeApp = () =>
  Boolean(
    (typeof window !== 'undefined' && window.__CG_NATIVE_APP__ === true) ||
    (typeof navigator !== 'undefined' && /CloudGuardApp/i.test(navigator.userAgent || ''))
  );
const getNativeAuthConfig = (extra = {}) =>
  checkIsNativeApp()
    ? {
        ...extra,
        headers: {
          ...(extra.headers || {}),
          'X-CloudGuard-Platform': 'android',
        },
      }
    : Object.keys(extra).length > 0
      ? extra
      : undefined;

export default function AuthPage() {
  const { isDark } = useCloudGuardTheme();
  const [searchParams] = useSearchParams();
  const urlRedirect = searchParams.get('redirect') || '';
  const urlPlan = searchParams.get('plan') || '';
  const urlCycle = searchParams.get('cycle') || '';
  const urlMode = searchParams.get('mode') || '';

  const getPendingCheckout = () => {
    try {
      const raw = sessionStorage.getItem('cloudguard_pending_checkout');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.timestamp && (Date.now() - parsed.timestamp < 15 * 60 * 1000)) {
        return parsed;
      }
    } catch (e) {
      // ignore
    }
    return null;
  };

  const getPostAuthDestination = useCallback(() => {
    const pendingCheckout = getPendingCheckout();
    const effectivePlan = urlPlan || pendingCheckout?.planId || '';
    const effectiveCycle = urlCycle || pendingCheckout?.billingCycle || 'annual';
    const effectiveRedirect = urlRedirect || (pendingCheckout ? '/pricing' : '');

    if (effectiveRedirect === '/pricing' && effectivePlan) {
      return `/pricing?plan=${encodeURIComponent(effectivePlan)}&cycle=${encodeURIComponent(effectiveCycle)}`;
    }
    return '/dashboard';
  }, [urlRedirect, urlPlan, urlCycle]);

  const persistAuthSession = useCallback((authToken, authUser) => {
    localStorage.setItem('cg_session_active', '1');
    if (
      Capacitor.isNativePlatform() &&
      authToken &&
      authToken !== 'cookie-session' &&
      authToken !== 'null' &&
      authToken !== 'undefined'
    ) {
      localStorage.setItem('token', authToken);
    } else {
      localStorage.removeItem('token');
    }
    sessionStorage.removeItem('token');
    localStorage.setItem('user', JSON.stringify(authUser));

    window.dispatchEvent(new Event('cloudguard:auth-changed'));
    window.dispatchEvent(new Event('auth-change'));
    window.dispatchEvent(new Event('storage'));
  }, []);

  const [isSignUp, setIsSignUp] = useState(() => urlMode === 'signup' || window.location.pathname === '/register' || window.location.pathname === '/signup');

  useEffect(() => {
    if (urlMode === 'signup' || window.location.pathname === '/register' || window.location.pathname === '/signup') {
      setIsSignUp(true);
      setIsForgotPassword(false);
      setIsOtpMode(false);
    }
  }, [urlMode]);

  // Immediate safeguard on mount for expired sessions: clear all session flags and prevent auto-redirect
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('expired=true')) {
      localStorage.removeItem('cg_session_active');
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      sessionStorage.removeItem('token');
      sessionStorage.removeItem('user');
    }
  }, []);

  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [isOtpMode, setIsOtpMode] = useState(false);
  const [isNewPasswordMode, setIsNewPasswordMode] = useState(false);
  const [is2FAMode, setIs2FAMode] = useState(false);
  const [twoFactorTempToken, setTwoFactorTempToken] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [twoFactorError, setTwoFactorError] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpValues, setOtpValues] = useState(['', '', '', '', '', '']);
  const [timer, setTimer] = useState(60);
  const [otpAttempts, setOtpAttempts] = useState(0);
  const [pendingEmail, setPendingEmail] = useState('');
  const [consentAgreed, setConsentAgreed] = useState(false);
  const [pendingGoogleAuth, setPendingGoogleAuth] = useState(null);
  const [googleConsentChecked, setGoogleConsentChecked] = useState(false);
  const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  const navigate = useNavigate();
  const toast = useToast();
  const inputRefs = useRef([]);

  // Turnstile Bot Protection State & Refs
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileError, setTurnstileError] = useState('');
  const turnstileContainerRef = useRef(null);
  const turnstileWidgetIdRef = useRef(null);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken('');
    if (window.turnstile && turnstileWidgetIdRef.current !== null) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      } catch (e) {
        // ignore
      }
    }
  }, []);

  // Dynamic Cloudflare Turnstile loader & renderer
  useEffect(() => {
    if (checkIsNativeApp() || !TURNSTILE_SITE_KEY) return;
    if (isOtpMode || isNewPasswordMode || is2FAMode) return;

    let isMounted = true;

    const renderWidget = () => {
      if (!isMounted || checkIsNativeApp() || !turnstileContainerRef.current || !window.turnstile) return;
      try {
        if (turnstileWidgetIdRef.current !== null) {
          try {
            window.turnstile.remove(turnstileWidgetIdRef.current);
          } catch (e) {}
          turnstileWidgetIdRef.current = null;
        }
        turnstileContainerRef.current.innerHTML = '';
        const widgetId = window.turnstile.render(turnstileContainerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'dark',
          size: 'normal',
          callback: (token) => {
            if (isMounted) {
              setTurnstileToken(token);
              setTurnstileError('');
            }
          },
          'expired-callback': () => {
            if (isMounted) {
              setTurnstileToken('');
            }
          },
          'error-callback': () => {
            if (isMounted) {
              setTurnstileToken('');
              setTurnstileError('Security verification failed. Please refresh or retry.');
            }
          },
        });
        turnstileWidgetIdRef.current = widgetId;
      } catch (err) {
        console.warn('[Turnstile] Render error:', err);
      }
    };

    const scriptId = 'cf-turnstile-script';
    let script = document.getElementById(scriptId);

    if (!script) {
      script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () => {
        renderWidget();
      };
      script.onerror = () => {
        if (isMounted) {
          setTurnstileError('Failed to load security verification challenge.');
        }
      };
      document.head.appendChild(script);
    } else if (window.turnstile) {
      renderWidget();
    } else {
      script.addEventListener('load', renderWidget);
    }

    return () => {
      isMounted = false;
      if (script) {
        script.removeEventListener('load', renderWidget);
      }
      if (window.turnstile && turnstileWidgetIdRef.current !== null) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch (e) {}
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [isSignUp, isForgotPassword, isOtpMode, isNewPasswordMode, is2FAMode]);

  // Timer Effect for OTP
  useEffect(() => {
    let interval;
    if (isOtpMode && timer > 0) {
      interval = setInterval(() => setTimer((prev) => prev - 1), 1000);
    }
    return () => clearInterval(interval);
  }, [isOtpMode, timer]);

  const handleInputChange = (e) => {
    let { name, value } = e.target;
    if (name === 'name') {
      value = value.replace(/[<>{}[\];]/g, '');
    }
    setFormData({ ...formData, [name]: value });
    if (formError) setFormError('');
  };

  // Google OAuth Handlers (Memoized to prevent GSI re-initialization warnings)
  const handleGoogleSuccess = useCallback(async (credentialResponse) => {
    try {
      setIsLoading(true);
      const res = await axios.post(
        `${API_BASE_URL}/api/auth/google`,
        {
          credential: credentialResponse.credential,
        },
        getNativeAuthConfig()
      );

      if (res.data?.requiresConsent) {
        setPendingGoogleAuth({
          credential: credentialResponse.credential,
          email: res.data.email,
          name: res.data.name,
        });
        setGoogleConsentChecked(false);
        setIsLoading(false);
        return;
      }

      if (res.data?.requires2FA) {
        setTwoFactorTempToken(res.data.tempToken);
        setPendingEmail(res.data.email);
        setIs2FAMode(true);
        setTwoFactorCode('');
        setTwoFactorError('');
        setUseBackupCode(false);
        setIsLoading(false);
        return;
      }

      persistAuthSession(res.data?.token, res.data?.user);

      toast.success(`Welcome back, ${res.data.user?.name || 'User'}!`);
      const dest = getPostAuthDestination();
      window.location.href = dest;
    } catch (err) {
      console.error('Google Auth Error:', err);
      const errorMsg = err.response?.data?.error || 'Google authentication failed';
      toast.error(errorMsg);
      setFormError(errorMsg);
    } finally {
      setIsLoading(false);
    }
  }, [toast, getPostAuthDestination]);

  const handleConfirmGoogleConsent = async () => {
    if (!pendingGoogleAuth || !googleConsentChecked || isGoogleSubmitting) return;
    try {
      setIsGoogleSubmitting(true);
      const res = await axios.post(
        `${API_BASE_URL}/api/auth/google`,
        {
          credential: pendingGoogleAuth.credential,
          consentGiven: true,
          isAdultConfirmed: true,
        },
        getNativeAuthConfig()
      );

      if (res.data?.requires2FA) {
        setTwoFactorTempToken(res.data.tempToken);
        setPendingEmail(res.data.email);
        setIs2FAMode(true);
        setTwoFactorCode('');
        setTwoFactorError('');
        setUseBackupCode(false);
        setPendingGoogleAuth(null);
        setGoogleConsentChecked(false);
        return;
      }

      persistAuthSession(res.data?.token, res.data?.user);

      setPendingGoogleAuth(null);
      setGoogleConsentChecked(false);

      toast.success(`Welcome to CloudGuard, ${res.data.user?.name || 'User'}!`);
      const dest = getPostAuthDestination();
      window.location.href = dest;
    } catch (err) {
      console.error('Google Consent Confirmation Error:', err);
      const errorMsg = err.response?.data?.error || 'Account creation failed. Please try again.';
      toast.error(errorMsg);
    } finally {
      setIsGoogleSubmitting(false);
    }
  };

  const handleCancelGoogleConsent = () => {
    setPendingGoogleAuth(null);
    setGoogleConsentChecked(false);
  };

  const handleGoogleError = useCallback(() => {
    toast.error('Google Sign-In failed');
  }, [toast]);

  // OTP handlers
  const handleOtpChange = (index, value) => {
    const numValue = value.replace(/[^0-9]/g, '');
    if (numValue.length > 1) return;

    const newOtp = [...otpValues];
    newOtp[index] = numValue;
    setOtpValues(newOtp);
    if (otpError) setOtpError('');

    if (numValue !== '' && index < 5 && inputRefs.current[index + 1]) {
      inputRefs.current[index + 1].focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && otpValues[index] === '' && index > 0 && inputRefs.current[index - 1]) {
      inputRefs.current[index - 1].focus();
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();
    const pasteData = e.clipboardData.getData('text').replace(/[^0-9]/g, '').slice(0, 6);
    if (!pasteData) return;
    const newOtp = [...otpValues];
    for (let i = 0; i < pasteData.length; i++) {
      newOtp[i] = pasteData[i];
    }
    setOtpValues(newOtp);
    if (otpError) setOtpError('');
    const nextFocus = Math.min(pasteData.length, 5);
    if (inputRefs.current[nextFocus]) {
      inputRefs.current[nextFocus].focus();
    }
  };

  const handleResendOtp = async () => {
    setIsLoading(true);
    setFormError('');
    setOtpError('');
    const targetEmail = pendingEmail || formData.email;
    try {
      await axios.post(
        `${API_BASE_URL}/api/auth/resend-otp`,
        {
          email: targetEmail,
          type: isForgotPassword ? 'reset' : 'activation',
        },
        getNativeAuthConfig({ withCredentials: true })
      );
      setTimer(60);
      setOtpValues(['', '', '', '', '', '']);
      setOtpAttempts(0);
      toast.success('A new code has been sent.');
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.error || 'Failed to resend code.';
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  // Dedicated Activation OTP Verification Handler with Direct-to-Dashboard Navigation
  const handleVerifyActivationOtp = async (e) => {
    if (e) e.preventDefault();
    const enteredOtp = (otpValues.join('') || '').trim();

    if (!enteredOtp || enteredOtp.length !== 6) {
      setOtpError('Please enter the 6-digit verification code.');
      toast.error('Please enter the 6-digit verification code.');
      return;
    }

    try {
      setIsLoading(true);
      setOtpError('');
      const targetEmail = pendingEmail || formData.email;
      const res = await axios.post(
        `${API_BASE_URL}/api/auth/verify-activation-otp`,
        {
          email: targetEmail,
          otp: enteredOtp,
        },
        getNativeAuthConfig()
      );

      // 1. Immediately persist authentication session
      if (res.data?.token || res.data?.user) {
        persistAuthSession(res.data?.token, res.data?.user);
      }

      toast.success(`Welcome to CloudGuard, ${res.data?.user?.name || ''}!`);

      // 2. Transition to destination via hard reload (initializes App.jsx cleanly with HttpOnly cookies)
      const dest = getPostAuthDestination();
      window.location.href = dest;
    } catch (err) {
      console.error('Activation OTP Error:', err);
      const newAttempts = otpAttempts + 1;
      setOtpAttempts(newAttempts);
      const msg = newAttempts >= 3 
        ? 'Too many failed attempts. Request a new code.' 
        : (err.response?.data?.error || err.response?.data?.message || 'Invalid or expired verification code');
      setOtpError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  // 2FA Challenge Handlers
  const handleVerify2FA = async (e) => {
    if (e) e.preventDefault();
    const enteredCode = twoFactorCode.trim();
    if (!enteredCode) {
      setTwoFactorError('Please enter your verification code.');
      return;
    }
    try {
      setIsLoading(true);
      setTwoFactorError('');
      const res = await axios.post(
        `${API_BASE_URL}/api/auth/2fa/verify-login`,
        {
          tempToken: twoFactorTempToken,
          code: enteredCode,
        },
        getNativeAuthConfig()
      );

      if (res.data?.token || res.data?.user) {
        persistAuthSession(res.data?.token, res.data?.user);

        toast.success(`Welcome back, ${res.data.user?.name || 'User'}!`);
        const dest = getPostAuthDestination();
        window.location.href = dest;
      }
    } catch (err) {
      console.error('2FA verification error:', err);
      const msg = err.response?.data?.error || 'Invalid code. Please try again.';
      setTwoFactorError(msg);
      toast.error(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancel2FA = () => {
    setIs2FAMode(false);
    setTwoFactorTempToken('');
    setTwoFactorCode('');
    setTwoFactorError('');
    setUseBackupCode(false);
  };

  // Standard Email/Password Submit Handler
  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    setFormError('');

    try {
      // 1. Handling New Password Mode
      if (isNewPasswordMode) {
        if (formData.password.length < 8 || !/[a-zA-Z]/.test(formData.password) || !/\d/.test(formData.password)) {
          setFormError('Min. 8 characters, 1 letter, and 1 number.');
          setIsLoading(false);
          return;
        }
        if (formData.password !== formData.confirmPassword) {
          setFormError('Passwords do not match.');
          setIsLoading(false);
          return;
        }

        const targetEmail = pendingEmail || formData.email;
        const enteredOtp = otpValues.join('');

        await axios.post(
          `${API_BASE_URL}/api/auth/reset-password`,
          {
            email: targetEmail,
            otp: enteredOtp,
            newPassword: formData.password,
          },
          getNativeAuthConfig()
        );
        toast.success('Password reset successfully. Please log in.');
        setIsNewPasswordMode(false);
        setIsForgotPassword(false);
        setIsSignUp(false);
        setFormData({ ...formData, password: '', confirmPassword: '' });
        return;
      }

      // 2. Handling OTP Verification Mode
      if (isOtpMode) {
        const enteredOtp = otpValues.join('');
        if (enteredOtp.length < 6) {
          setOtpError('Please enter the full 6-digit code.');
          setIsLoading(false);
          return;
        }
        if (otpAttempts >= 3) {
          setOtpError('Too many failed attempts. Request a new code.');
          setIsLoading(false);
          return;
        }

        const targetEmail = pendingEmail || formData.email;

        if (isForgotPassword) {
          try {
            await axios.post(
              `${API_BASE_URL}/api/auth/verify-otp`,
              {
                email: targetEmail,
                otp: enteredOtp,
                type: 'reset',
              },
              getNativeAuthConfig()
            );
            setIsOtpMode(false);
            setIsNewPasswordMode(true);
          } catch (err) {
            const newAttempts = otpAttempts + 1;
            setOtpAttempts(newAttempts);
            const msg = newAttempts >= 3 ? 'Too many failed attempts.' : (err.response?.data?.message || err.response?.data?.error || 'Invalid verification code.');
            setOtpError(msg);
          }
          return;
        }

        // Account Activation Verification
        await handleVerifyActivationOtp(e);
        return;
      }

      const nativeApp = checkIsNativeApp();

      // 3. Handling Forgot Password Request
      if (isForgotPassword) {
        if (!formData.email) {
          setFormError('Please enter your email.');
          setIsLoading(false);
          return;
        }
        setPendingEmail(formData.email);
        await axios.post(
          `${API_BASE_URL}/api/auth/forgot-password`,
          {
            email: formData.email,
            turnstileToken: nativeApp ? undefined : turnstileToken,
          },
          getNativeAuthConfig()
        );
        setIsOtpMode(true);
        setTimer(60);
        setOtpValues(['', '', '', '', '', '']);
        setOtpAttempts(0);
        toast.success('Password reset code sent to your email.');
        return;
      }

      // 4. Handling Sign Up
      if (isSignUp) {
        if (!consentAgreed) {
          setFormError('Please confirm you are 18+ and accept the privacy notice to create an account.');
          toast.error('Please confirm you are 18+ and accept the privacy notice to create an account.');
          setIsLoading(false);
          return;
        }

        if (formData.password.length < 8 || !/[a-zA-Z]/.test(formData.password) || !/\d/.test(formData.password)) {
          setFormError('Min. 8 characters, 1 letter, and 1 number.');
          setIsLoading(false);
          return;
        }

        const res = await axios.post(
          `${API_BASE_URL}/api/auth/register`,
          {
            name: formData.name.trim(),
            email: formData.email.trim(),
            password: formData.password,
            consentGiven: true,
            isAdultConfirmed: true,
            turnstileToken: nativeApp ? undefined : turnstileToken,
          },
          getNativeAuthConfig()
        );

        if (res.data?.requireOtp) {
          setPendingEmail(res.data.email || formData.email);
          setIsOtpMode(true);
          setTimer(60);
          setOtpValues(['', '', '', '', '', '']);
          setOtpAttempts(0);
          toast.success(res.data.message || 'Verification code sent to your email.');
        }
        return;
      }

      // 5. Handling Login
      const endpoint = `${API_BASE_URL}/api/auth/login`;
      console.log(`[Auth] Submitting login to ${endpoint}:`, { email: formData.email });

      const res = await axios.post(
        endpoint,
        {
          email: formData.email.toLowerCase().trim(),
          password: formData.password,
          turnstileToken: nativeApp ? undefined : turnstileToken,
        },
        getNativeAuthConfig()
      );

      console.log('[Auth] Server response:', res.data);

      if (res.data?.requires2FA) {
        setTwoFactorTempToken(res.data.tempToken);
        setPendingEmail(res.data.email || formData.email);
        setIs2FAMode(true);
        setTwoFactorCode('');
        setTwoFactorError('');
        setUseBackupCode(false);
        setIsLoading(false);
        return;
      }

      if (res.data?.requireOtp) {
        setPendingEmail(formData.email);
        setIsOtpMode(true);
        setTimer(60);
        setOtpValues(['', '', '', '', '', '']);
        setOtpAttempts(0);
        toast.info(res.data.message || 'Verification code sent to your inbox.');
        return;
      }

      if (!res.data.token) {
        throw new Error('No authentication token received from server.');
      }

      // 1. Store authentication tokens
      persistAuthSession(res.data.token, res.data.user || { email: formData.email });

      toast.success(`Welcome back, ${res.data.user?.name || 'User'}!`);

      // 3. HARD NAVIGATION: Forces App.jsx to remount and read fresh token from localStorage
      const dest = getPostAuthDestination();
      window.location.href = dest;
    } catch (err) {
      console.error('[Auth] Login error details:', err.response?.data || err.message);

      if (err.response?.data?.requireOtp) {
        setPendingEmail(err.response.data.email || formData.email);
        setIsOtpMode(true);
        setTimer(60);
        setOtpValues(['', '', '', '', '', '']);
        setOtpAttempts(0);
        toast.error(err.response.data.error || 'Please verify your account OTP');
        return;
      }

      const errorMessage =
        err.response?.data?.error ||
        err.response?.data?.message ||
        err.message ||
        'Invalid email or password';

      setFormError(errorMessage);
      toast.error(errorMessage, { duration: 5000 });
      resetTurnstile();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-[100svh] py-8 w-full flex items-center justify-center px-4 bg-neutral-50 dark:bg-[#0a0a0c] overflow-x-clip select-none">
      {/* Subtle Top-Right Theme Toggle */}
      <div className="fixed top-4 right-4 z-30">
        <PublicThemeToggle className="bg-white/90 dark:bg-neutral-900/90 border border-neutral-200 dark:border-neutral-800 shadow-sm backdrop-blur-md" />
      </div>

      {/* Subtle Background Grid Pattern & Radial Glow */}
      <div 
        className="absolute inset-0 bg-[linear-gradient(to_right,#0000000a_1px,transparent_1px),linear-gradient(to_bottom,#0000000a_1px,transparent_1px)] dark:bg-[linear-gradient(to_right,#ffffff08_1px,transparent_1px),linear-gradient(to_bottom,#ffffff08_1px,transparent_1px)] bg-[size:40px_40px] pointer-events-none transform-gpu" 
      />
      <div
        className="absolute inset-0 pointer-events-none transform-gpu hidden dark:block"
        style={{ background: 'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.045) 0%, rgba(10,10,12,0) 68%)' }}
      />

      <div className="relative w-full max-w-sm rounded-2xl bg-white/90 dark:bg-neutral-900/80 border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 shadow-xl dark:shadow-2xl backdrop-blur-xl flex flex-col my-auto transform-gpu">
        
        {/* Brand Header (Clickable Back to Landing Page) */}
        <Link 
          to="/" 
          className="flex items-center justify-center gap-2.5 mb-5 group select-none transition-transform active:scale-95 cursor-pointer" 
          title="Back to CloudGuard Home"
        >
          {/* Shark Logo */}
          <SharkLogo className="w-14 h-14 sm:w-16 sm:h-16 shrink-0 transition-transform group-hover:scale-105" />

          {/* Restored Brand Title */}
          <h1 className="text-2xl font-bold tracking-tight text-neutral-900 dark:text-white group-hover:text-neutral-700 dark:group-hover:text-neutral-200 transition-colors">
            CloudGuard
          </h1>
        </Link>

        {/* View Mode Router */}
        {is2FAMode ? (
          /* 2FA CHALLENGE VIEW */
          <div className="flex flex-col">
            <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 mb-3.5 pb-2">
              <span className="text-xs font-semibold text-neutral-900 dark:text-white">Two-Factor Authentication</span>
              <button
                type="button"
                onClick={handleCancel2FA}
                className="text-[11px] text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                ← Back
              </button>
            </div>

            <p className="text-[11px] text-neutral-600 dark:text-neutral-400 text-center mb-3 leading-relaxed">
              {useBackupCode
                ? 'Enter one of your 8-character single-use recovery backup codes.'
                : 'Enter the 6-digit verification code from your authenticator app.'}
            </p>

            <form onSubmit={handleVerify2FA} className="space-y-3">
              <div>
                <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-1">
                  {useBackupCode ? 'Recovery Backup Code' : 'Authenticator Code'}
                </label>
                {useBackupCode ? (
                  <input
                    type="text"
                    required
                    maxLength={9}
                    autoFocus
                    autoComplete="off"
                    disabled={isLoading}
                    value={twoFactorCode}
                    onChange={(e) => {
                      setTwoFactorCode(e.target.value.toUpperCase());
                      if (twoFactorError) setTwoFactorError('');
                    }}
                    placeholder="XXXX-XXXX"
                    className="w-full px-3 py-2 text-center text-sm font-mono tracking-widest rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                ) : (
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    maxLength={6}
                    autoFocus
                    autoComplete="one-time-code"
                    disabled={isLoading}
                    value={twoFactorCode}
                    onChange={(e) => {
                      setTwoFactorCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                      if (twoFactorError) setTwoFactorError('');
                    }}
                    placeholder="000000"
                    className="w-full px-3 py-2 text-center text-lg font-mono tracking-[0.3em] rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                )}
              </div>

              {twoFactorError && (
                <p className="text-[11px] text-red-500 dark:text-red-400 text-center">{twoFactorError}</p>
              )}

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setUseBackupCode(!useBackupCode);
                    setTwoFactorCode('');
                    setTwoFactorError('');
                  }}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:text-blue-500 dark:hover:text-blue-300 transition-colors cursor-pointer"
                >
                  {useBackupCode
                    ? 'Use Authenticator App (6-digit code)'
                    : "Don't have your device? Use a backup code"}
                </button>
              </div>

              <button
                type="submit"
                disabled={isLoading || !twoFactorCode.trim()}
                className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 active:scale-[0.985] transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Verify and Continue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>
          </div>
        ) : isOtpMode ? (
          /* OTP VERIFICATION VIEW */
          <div className="flex flex-col">
            <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 mb-3.5 pb-2">
              <span className="text-xs font-semibold text-neutral-900 dark:text-white">Verify Email</span>
              <button
                type="button"
                onClick={() => {
                  setIsOtpMode(false);
                  setOtpValues(['', '', '', '', '', '']);
                  setFormError('');
                  setOtpError('');
                }}
                className="text-[11px] text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                ← Back
              </button>
            </div>

            <p className="text-[11px] text-neutral-600 dark:text-neutral-400 text-center mb-3">
              Check your email for the 6-digit verification code sent to <span className="text-neutral-900 dark:text-white font-medium">{pendingEmail || formData.email}</span>.
            </p>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="flex justify-center gap-1.5 sm:gap-2">
                {otpValues.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => (inputRefs.current[idx] = el)}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    onPaste={handleOtpPaste}
                    className="w-8 h-10 sm:w-9 sm:h-11 text-center text-base font-semibold rounded-lg bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                ))}
              </div>

              {otpError && (
                <p className="text-[11px] text-red-500 dark:text-red-400 text-center">{otpError}</p>
              )}

              <div className="text-[11px] text-center text-neutral-600 dark:text-neutral-400">
                {timer > 0 ? (
                  <span>Resend code in {timer}s</span>
                ) : (
                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={isLoading}
                    className="text-neutral-900 dark:text-white underline hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    Resend Code
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 active:scale-[0.985] transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Verify Code</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>
          </div>
        ) : isNewPasswordMode ? (
          /* NEW PASSWORD VIEW */
          <div className="flex flex-col">
            <div className="border-b border-neutral-200 dark:border-neutral-800 mb-3.5 pb-2 text-center">
              <h3 className="text-xs font-semibold text-neutral-900 dark:text-white">Secure Your Vault</h3>
              <p className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-0.5">Enter your new password below.</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-1">
                  New Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    required
                    maxLength={72}
                    disabled={isLoading}
                    value={formData.password}
                    onChange={handleInputChange}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 pr-9 text-xs rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-1">
                  Confirm Password
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    name="confirmPassword"
                    required
                    maxLength={72}
                    disabled={isLoading}
                    value={formData.confirmPassword}
                    onChange={handleInputChange}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 pr-9 text-xs rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {formError && (
                <p className="text-[11px] text-red-500 dark:text-red-400 text-center">{formError}</p>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 active:scale-[0.985] transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Save New Password</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>
          </div>
        ) : isForgotPassword ? (
          /* FORGOT PASSWORD VIEW */
          <div className="flex flex-col">
            <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 mb-3.5 pb-2">
              <span className="text-xs font-semibold text-neutral-900 dark:text-white">Reset Password</span>
              <button
                type="button"
                onClick={() => {
                  setIsForgotPassword(false);
                  setFormError('');
                  resetTurnstile();
                }}
                className="text-[11px] text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                ← Back to Login
              </button>
            </div>

            <p className="text-[11px] text-neutral-600 dark:text-neutral-400 mb-3">
              Enter your email and we'll send a 6-digit verification code to reset your password.
            </p>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  name="email"
                  required
                  maxLength={120}
                  disabled={isLoading}
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="name@domain.com"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              {formError && (
                <p className="text-[11px] text-red-500 dark:text-red-400 text-center">{formError}</p>
              )}

              {/* Turnstile Bot Protection Widget */}
              {TURNSTILE_SITE_KEY && !checkIsNativeApp() && (
                <div className="flex flex-col items-center justify-center my-2">
                  <div ref={turnstileContainerRef} className="min-h-[65px] flex items-center justify-center" />
                  {turnstileError && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 text-center">{turnstileError}</p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 active:scale-[0.985] transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-50"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>Send Reset Code</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>
          </div>
        ) : (
          /* STANDARD LOGIN / SIGN UP VIEW */
          <>
            {/* Tab Switcher */}
            <div className="flex items-center border-b border-neutral-200 dark:border-neutral-800 mb-3.5 pb-1">
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(false);
                  setFormError('');
                  setConsentAgreed(false);
                  resetTurnstile();
                }}
                className={`pb-1.5 text-sm font-semibold transition-colors cursor-pointer mr-5 ${
                  !isSignUp ? 'text-neutral-900 border-b-2 border-neutral-900 dark:text-white dark:border-white' : 'text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300'
                }`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(true);
                  setFormError('');
                  setConsentAgreed(false);
                  resetTurnstile();
                }}
                className={`pb-1.5 text-sm font-semibold transition-colors cursor-pointer ${
                  isSignUp ? 'text-neutral-900 border-b-2 border-neutral-900 dark:text-white dark:border-white' : 'text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300'
                }`}
              >
                Create Vault
              </button>
            </div>

            {/* Google Authentication */}
            <div className="w-full flex justify-center mb-5">
              <GoogleLogin
                onSuccess={handleGoogleSuccess}
                onError={handleGoogleError}
                text={isSignUp ? 'signup_with' : 'signin_with'}
                shape="pill"
                theme={isDark ? 'filled_black' : 'outline'}
                size="large"
              />
            </div>

            {/* 2. Compact "OR" Divider */}
            <div className="relative my-3.5 select-none">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-neutral-200 dark:border-neutral-800" />
              </div>
              <div className="relative flex justify-center text-[10px] uppercase font-semibold tracking-wider">
                <span className="bg-white dark:bg-neutral-900 px-2.5 text-neutral-500">
                  Or with email
                </span>
              </div>
            </div>

            {/* 3. Manual Form */}
            <form onSubmit={handleSubmit} className="space-y-3">
              {isSignUp && (
                <div>
                  <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    name="name"
                    required
                    maxLength={60}
                    disabled={isLoading}
                    value={formData.name}
                    onChange={handleInputChange}
                    placeholder="John Doe"
                    className="w-full px-3 py-2 text-xs rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>
              )}

              <div>
                <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  name="email"
                  required
                  maxLength={120}
                  disabled={isLoading}
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="name@domain.com"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                    Password
                  </label>
                  {!isSignUp && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsForgotPassword(true);
                        setFormError('');
                        resetTurnstile();
                      }}
                      className="text-[10px] text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="password"
                    required
                    maxLength={72}
                    disabled={isLoading}
                    value={formData.password}
                    onChange={handleInputChange}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 pr-9 text-xs rounded-xl bg-neutral-100 dark:bg-neutral-800/90 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {formError && (
                <p className="text-[11px] text-red-500 dark:text-red-400 text-center">{formError}</p>
              )}

              {/* DPDP Act 2023 Statutory Consent & Age Gating Checkbox */}
              {isSignUp && (
                <div className="flex items-start gap-2.5 my-3 text-left">
                  <input
                    type="checkbox"
                    id="dpdp-consent"
                    checked={consentAgreed}
                    onChange={(e) => {
                      setConsentAgreed(e.target.checked);
                      if (formError) setFormError('');
                    }}
                    className="mt-0.5 h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-emerald-500 focus:ring-emerald-500/20 cursor-pointer"
                  />
                  <label htmlFor="dpdp-consent" className="text-xs text-neutral-600 dark:text-neutral-400 leading-snug cursor-pointer select-none">
                    I confirm I am 18 years of age or older, and I consent to the collection and processing of my personal data as described in the{' '}
                    <a href="/privacy" target="_blank" rel="noreferrer" className="text-emerald-600 dark:text-emerald-400 hover:underline">
                      Privacy Policy
                    </a>{' '}
                    and{' '}
                    <a href="/terms" target="_blank" rel="noreferrer" className="text-emerald-600 dark:text-emerald-400 hover:underline">
                      Terms of Service
                    </a>.
                  </label>
                </div>
              )}

              {/* Turnstile Bot Protection Widget */}
              {TURNSTILE_SITE_KEY && !checkIsNativeApp() && (
                <div className="flex flex-col items-center justify-center my-2">
                  <div ref={turnstileContainerRef} className="min-h-[65px] flex items-center justify-center" />
                  {turnstileError && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 text-center">{turnstileError}</p>
                  )}
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isLoading || (isSignUp && !consentAgreed)}
                className="w-full mt-2 flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 active:scale-[0.985] transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    <span>{isSignUp ? 'Create Vault' : 'Sign In'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </form>
          </>
        )}

        {/* 4. Terms Disclaimer */}
        {!isSignUp && (
          <p className="mt-3.5 text-[10px] text-center text-neutral-500 leading-relaxed">
            By continuing, you agree to CloudGuard's{' '}
            <Link className="underline hover:text-neutral-800 dark:hover:text-neutral-300" to="/terms">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link className="underline hover:text-neutral-800 dark:hover:text-neutral-300" to="/privacy">
              Privacy Policy
            </Link>.
          </p>
        )}

      </div>

      {/* Google OAuth 18+ & DPDP Consent Modal */}
      {pendingGoogleAuth && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200 transform-gpu">
          <div className="bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 text-neutral-900 dark:text-zinc-100 rounded-2xl p-5 sm:p-6 max-w-md w-full mx-4 shadow-2xl space-y-4">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white">
                Complete Your Account Setup
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                Creating a CloudGuard Vault for{' '}
                <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                  {pendingGoogleAuth.email}
                </span>
              </p>
            </div>

            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-neutral-50 dark:bg-zinc-900/60 border border-neutral-200 dark:border-zinc-800/80 text-left">
              <input
                type="checkbox"
                id="google-dpdp-consent"
                checked={googleConsentChecked}
                onChange={(e) => setGoogleConsentChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-emerald-500 focus:ring-emerald-500/20 cursor-pointer shrink-0"
              />
              <label
                htmlFor="google-dpdp-consent"
                className="text-xs text-neutral-600 dark:text-neutral-300 leading-snug cursor-pointer select-none"
              >
                I confirm I am 18 years of age or older, and I consent to the collection and processing of my personal data as described in the{' '}
                <a
                  href="/privacy"
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline"
                >
                  Privacy Policy
                </a>{' '}
                and{' '}
                <a
                  href="/terms"
                  target="_blank"
                  rel="noreferrer"
                  className="text-emerald-600 dark:text-emerald-400 font-medium hover:underline"
                >
                  Terms of Service
                </a>.
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleCancelGoogleConsent}
                disabled={isGoogleSubmitting}
                className="px-4 py-2 text-xs font-semibold rounded-xl text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmGoogleConsent}
                disabled={!googleConsentChecked || isGoogleSubmitting}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm active:scale-[0.985] transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {isGoogleSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Creating Vault...</span>
                  </>
                ) : (
                  <span>Create Vault</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
