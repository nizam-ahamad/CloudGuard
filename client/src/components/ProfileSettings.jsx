import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Loader2, AlertTriangle, X, Smartphone, Monitor, Tablet, Tv, Check, Download, Shield, ShieldCheck, ShieldAlert, KeyRound, Copy, Eye, EyeOff } from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import PasswordInput from '../PasswordInput';
import { useToast } from '../context/ToastContext';
import { usePWAInstall } from '../hooks/usePWAInstall';

const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  ((window.location.hostname.endsWith('cloudguard.site') || import.meta.env.PROD) ? 'https://api.cloudguard.site' : 'http://localhost:5000')
).replace(/\/$/, '');

const api = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  if (token && token !== 'null' && token !== 'undefined' && token !== 'cookie-session') {
    config.headers.Authorization = `Bearer ${token}`;
  } else if (config.headers?.Authorization) {
    delete config.headers.Authorization;
  }
  config.withCredentials = true;
  return config;
});

const getPlanDisplayName = (planId) => {
  if (planId === 'tier_50gb') return 'Essential Vault (50 GB)';
  if (planId === 'tier_100gb') return 'Pro Vault (100 GB)';
  if (planId === 'tier_200gb') return 'Ultra Vault (200 GB)';
  if (planId === 'trial') return 'Free Trial (5 GB)';
  if (planId && planId !== 'free') return planId.replace('_', ' ');
  return 'Free Trial (5 GB)';
};

function PWAInstallCard() {
  const { isInstalled, isIOS, triggerInstall, isInstallable } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showDesktopGuide, setShowDesktopGuide] = useState(false);

  const handleInstallClick = async () => {
    const res = await triggerInstall();
    if (res?.method === 'already_installed') {
      toast.success('CloudGuard is already installed on this device.');
    } else if (res?.method === 'native') {
      if (res.success) {
        toast.success('CloudGuard app installed successfully!');
      }
    } else if (res?.method === 'ios') {
      setShowIOSGuide(true);
      setShowDesktopGuide(false);
      toast('Tap the Share button in Safari, then select "Add to Home Screen".', {
        icon: '📱',
      });
    } else if (res?.method === 'unsupported' || res?.method === 'dismissed') {
      setShowDesktopGuide(true);
      setShowIOSGuide(false);
      toast('To install CloudGuard, click the install icon in your browser address bar or menu.', {
        icon: 'ℹ️',
        duration: 5000,
      });
    }
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl border transition-colors bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] mt-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Left: Icon & Text Cluster */}
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 border border-blue-100 dark:border-blue-500/20">
            <Smartphone className="w-5 h-5 stroke-[2]"/>
          </div>
          <div className="min-w-0 flex-1">
            <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 tracking-tight">
              Install CloudGuard App
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
              Add CloudGuard to your home screen or desktop for 1-tap full-screen access.
            </p>
          </div>
        </div>

        {/* Right / Bottom Action: Full-width on mobile, auto-width on desktop */}
        <div className="w-full sm:w-auto shrink-0 pt-1 sm:pt-0">
          {isInstalled ? (
            <div className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-semibold select-none">
              <Check className="w-4 h-4 stroke-[2.5]"/>
              <span>Installed</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 active:bg-blue-700 shadow-sm shadow-blue-600/20 transition-all cursor-pointer whitespace-nowrap active:scale-[0.99]"
            >
              <Download className="w-4 h-4"/>
              <span>Install on Device</span>
            </button>
          )}
        </div>
      </div>

      {/* iOS Safari Instructions Helper */}
      {showIOSGuide && (
        <div className="mt-3.5 p-3 rounded-xl bg-neutral-50 dark:bg-[#1a1a1a] border border-neutral-200 dark:border-[#262626] text-xs text-neutral-600 dark:text-neutral-400 flex items-start gap-2 animate-in fade-in">
          <span className="text-blue-600 dark:text-blue-400 font-bold shrink-0">iOS:</span>
          <span>
            Tap the <span className="font-semibold underline text-neutral-900 dark:text-neutral-200">Share</span> button in Safari, then scroll down and tap <span className="font-semibold underline text-neutral-900 dark:text-neutral-200">"Add to Home Screen"</span>.
          </span>
        </div>
      )}

      {/* Desktop / Browser Instructions Helper */}
      {showDesktopGuide && (
        <div className="mt-3.5 p-3 rounded-xl bg-neutral-50 dark:bg-[#1a1a1a] border border-neutral-200 dark:border-[#262626] text-xs text-neutral-600 dark:text-neutral-400 flex items-start gap-2 animate-in fade-in">
          <span className="text-blue-600 dark:text-blue-400 font-bold shrink-0">Browser:</span>
          <span>
            Click the <span className="font-semibold underline text-neutral-900 dark:text-neutral-200">Install App</span> icon (<span className="text-neutral-900 dark:text-neutral-200 font-mono">⊕</span> or computer icon) in your browser's address bar, or open your browser menu and choose <span className="font-semibold text-neutral-900 dark:text-neutral-200">"Install CloudGuard"</span>.
          </span>
        </div>
      )}
    </div>
  );
}

export default function ProfileSettings({ user, setUser, addToast, onClose }) {
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [isCancellingSub, setIsCancellingSub] = useState(false);
  const [isResumingSub, setIsResumingSub] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Active Device Sessions state hooks
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState('');
  const [revokingId, setRevokingId] = useState(null);
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);
  const isFetchingSessionsRef = useRef(false);
  const lastSessionsFetchAtRef = useRef(0);
  const revokingOthersLockRef = useRef(false);

  // 1. Add state hooks at the top of ProfileSettings component:
  const [deletePassword, setDeletePassword] = useState('');
  const [showDeletePassword, setShowDeletePassword] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [isFinalModalOpen, setIsFinalModalOpen] = useState(false);

  // Display Name state hooks
  const [displayName, setDisplayName] = useState(user?.name || '');
  const [isUpdatingName, setIsUpdatingName] = useState(false);
  const [nameSaved, setNameSaved] = useState(false);

  useEffect(() => {
    if (user?.name !== undefined) {
      setDisplayName(user.name || '');
    }
  }, [user?.name]);

  const handleUpdateDisplayName = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed || trimmed.length < 2 || trimmed.length > 60) {
      toast.error('Display name must be between 2 and 60 characters');
      return;
    }
    if (/[<>{}[\];]/.test(trimmed)) {
      toast.error('Display name cannot contain special characters (<, >, {, }, [, ], ;)');
      return;
    }
    setIsUpdatingName(true);
    try {
      const res = await api.put('/auth/profile', { name: trimmed });
      if (res.data?.success || res.status === 200) {
        toast.success('Display name updated successfully');
        setNameSaved(true);
        if (typeof setUser === 'function') {
          setUser((prev) => ({ ...prev, name: trimmed }));
        }
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update display name');
    } finally {
      setIsUpdatingName(false);
    }
  };

  // 2FA state hooks
  const [is2FAEnabled, setIs2FAEnabled] = useState(Boolean(user?.twoFactorEnabled));
  const [isSettingUp2FA, setIsSettingUp2FA] = useState(false);
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupQrUrl, setSetupQrUrl] = useState('');
  const [setupManualKey, setSetupManualKey] = useState('');
  const [setupVerifyCode, setSetupVerifyCode] = useState('');
  const [setupSubmitting, setSetupSubmitting] = useState(false);
  const [setupError, setSetupError] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);

  // Backup codes modal state
  const [generatedBackupCodes, setGeneratedBackupCodes] = useState([]);
  const [showBackupCodesModal, setShowBackupCodesModal] = useState(false);
  const [copiedAllBackupCodes, setCopiedAllBackupCodes] = useState(false);

  // Disable 2FA modal state
  const [showDisable2FAModal, setShowDisable2FAModal] = useState(false);
  const [showDisable2faSecret, setShowDisable2faSecret] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableLoading, setDisableLoading] = useState(false);
  const [disableError, setDisableError] = useState('');

  // Subscription state hooks
  const [subData, setSubData] = useState(null);
  const [billingHistory, setBillingHistory] = useState([]);

  const activePaidPlanId = subData?.subscription?.planId || subData?.plan || user?.plan;
  const isPaidPlan = ['tier_50gb', 'tier_100gb', 'tier_200gb'].includes(activePaidPlanId);
  const subStatus = subData?.subscription?.status || (isPaidPlan ? 'active' : 'free');
  const isPaidActiveSub = subStatus === 'active' && isPaidPlan;
  const formattedPaidExpiry = subData?.subscription?.expiresAt
    ? new Date(subData.subscription.expiresAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : null;

  const fetchSubscriptionData = useCallback(() => {
    api.get('/payments/subscription-status')
      .then((res) => {
        if (res.data?.success) {
          setSubData(res.data);
        }
      })
      .catch((err) => console.error('Failed to load subscription status:', err));

    api.get('/payments/history')
      .then((res) => {
        if (res.data?.success) {
          setBillingHistory(res.data.history || []);
        }
      })
      .catch((err) => console.error('Failed to load billing history:', err));
  }, []);

  useEffect(() => {
    fetchSubscriptionData();

    const handleSubUpdated = () => {
      fetchSubscriptionData();
    };

    window.addEventListener('cloudguard:subscription-updated', handleSubUpdated);
    return () => {
      window.removeEventListener('cloudguard:subscription-updated', handleSubUpdated);
    };
  }, [fetchSubscriptionData]);

  const apiBaseUrl = (api?.defaults?.baseURL || import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');
  const getInvoiceDownloadUrl = (orderId) =>
    apiBaseUrl.endsWith('/api')
      ? `${apiBaseUrl}/payments/invoice/${encodeURIComponent(orderId)}`
      : `${apiBaseUrl}/api/payments/invoice/${encodeURIComponent(orderId)}`;

  // Sync 2FA state from props or fresh fetch
  useEffect(() => {
    if (user?.twoFactorEnabled !== undefined) {
      setIs2FAEnabled(Boolean(user.twoFactorEnabled));
    }
  }, [user?.twoFactorEnabled]);

  const syncRefreshedSessionToken = useCallback((newToken) => {
    if (!newToken || typeof newToken !== 'string') return;
    const lsToken = localStorage.getItem('token');
    if (lsToken && lsToken !== 'cookie-session') {
      localStorage.setItem('token', newToken);
    }
    const ssToken = sessionStorage.getItem('token');
    if (ssToken && ssToken !== 'cookie-session') {
      sessionStorage.setItem('token', newToken);
    }
  }, []);

  const notifySessionFeedback = useCallback((type, msg) => {
    if (typeof addToast === 'function') {
      addToast(type, msg);
    } else if (type === 'success') {
      toast.success(msg);
    } else {
      toast.error(msg);
    }
  }, [addToast]);

  const fetchSessions = useCallback(async ({ silent = false } = {}) => {
    if (isFetchingSessionsRef.current) return;
    const now = Date.now();
    if (silent && now - lastSessionsFetchAtRef.current < 2000) return;

    isFetchingSessionsRef.current = true;
    lastSessionsFetchAtRef.current = now;

    if (!silent) {
      setSessionsLoading(true);
      setSessionsError('');
    }

    try {
      const res = await api.get('/auth/sessions');
      setSessions(Array.isArray(res.data?.sessions) ? res.data.sessions : []);
      setSessionsError('');
    } catch (err) {
      if (err.response?.status === 401) {
        localStorage.removeItem('cg_session_active');
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        sessionStorage.removeItem('token');
        sessionStorage.removeItem('user');
        if (!window.location.pathname.startsWith('/login')) {
          window.location.href = '/login?expired=true';
        }
        return;
      }
      if (!silent) {
        setSessionsError(err.response?.data?.error || 'Failed to load active sessions.');
      }
    } finally {
      isFetchingSessionsRef.current = false;
      if (!silent) {
        setSessionsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  useEffect(() => {
    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchSessions({ silent: true });
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchSessions({ silent: true });
      }
    }, 15000);

    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      window.clearInterval(intervalId);
    };
  }, [fetchSessions]);

  const handleRevokeSession = async (sessionId) => {
    if (!sessionId || revokingId) return;
    setRevokingId(sessionId);
    try {
      await api.delete(`/auth/sessions/${encodeURIComponent(sessionId)}`);
      setSessions((prev) => prev.filter((s) => s.sessionId !== sessionId));
      notifySessionFeedback('success', 'Device logged out.');
    } catch (err) {
      notifySessionFeedback('error', err.response?.data?.error || 'Failed to log out device.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    if (revokingOthersLockRef.current || isRevokingOthers) return;
    revokingOthersLockRef.current = true;
    setIsRevokingOthers(true);
    try {
      const res = await api.post('/auth/sessions/revoke-others');
      syncRefreshedSessionToken(res.data?.token);
      if (Array.isArray(res.data?.sessions)) {
        setSessions(res.data.sessions);
      } else {
        await fetchSessions({ silent: true });
      }
      notifySessionFeedback('success', res.data?.message || 'Logged out of all other devices.');
    } catch (err) {
      notifySessionFeedback('error', err.response?.data?.error || 'Failed to log out of other devices.');
    } finally {
      revokingOthersLockRef.current = false;
      setIsRevokingOthers(false);
    }
  };

  const formatSessionActivity = (isoDate) => {
    if (!isoDate) return 'Active now';
    const ts = new Date(isoDate).getTime();
    if (Number.isNaN(ts)) return 'Active now';
    const diffMs = Math.max(0, Date.now() - ts);
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 2) return 'Active now';
    if (diffMins < 60) return `${diffMins} mins ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
  };

  const renderSessionDeviceIcon = (deviceType) => {
    if (deviceType === 'mobile') return <Smartphone className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0" />;
    if (deviceType === 'tablet') return <Tablet className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0" />;
    if (deviceType === 'tv') return <Tv className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0" />;
    return <Monitor className="w-4 h-4 text-neutral-600 dark:text-neutral-300 shrink-0" />;
  };

  useEffect(() => {
    api.get('/auth/me')
      .then((res) => {
        if (res.data?.user) {
          if (typeof setUser === 'function') {
            setUser((prev) => ({ ...prev, ...res.data.user }));
          }
          setIs2FAEnabled(Boolean(res.data.user.twoFactorEnabled));
        }
      })
      .catch((err) => console.warn('Failed to refresh user profile:', err));
  }, []);

  // Lock background scrolling while 2FA modals are open
  useEffect(() => {
    if (showBackupCodesModal || showDisable2FAModal) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [showBackupCodesModal, showDisable2FAModal]);

  useEffect(() => {
    if (!showDisable2FAModal) {
      setShowDisable2faSecret(false);
    }
  }, [showDisable2FAModal]);

  const handleStart2FASetup = async () => {
    setSetupLoading(true);
    setSetupError('');
    try {
      const res = await api.post('/auth/2fa/setup');
      if (res.data?.success) {
        setSetupQrUrl(res.data.qrCodeUrl);
        setSetupManualKey(res.data.manualKey);
        setIsSettingUp2FA(true);
        setSetupVerifyCode('');
      }
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to initialize 2FA setup.';
      toast.error(msg);
      setSetupError(msg);
    } finally {
      setSetupLoading(false);
    }
  };

  const handleCancel2FASetup = () => {
    setIsSettingUp2FA(false);
    setSetupQrUrl('');
    setSetupManualKey('');
    setSetupVerifyCode('');
    setSetupError('');
    setCopiedKey(false);
  };

  const handleCopyKey = () => {
    if (!setupManualKey) return;
    navigator.clipboard.writeText(setupManualKey);
    setCopiedKey(true);
    toast.success('Manual key copied to clipboard.');
    setTimeout(() => setCopiedKey(false), 2500);
  };

  const handleVerify2FASetup = async (e) => {
    if (e) e.preventDefault();
    if (!setupVerifyCode || setupVerifyCode.trim().length !== 6) {
      setSetupError('Please enter the 6-digit code from your authenticator app.');
      return;
    }
    setSetupSubmitting(true);
    setSetupError('');
    try {
      const res = await api.post('/auth/2fa/verify-setup', {
        secret: setupManualKey,
        code: setupVerifyCode.trim(),
      });
      if (res.data?.success) {
        setIs2FAEnabled(true);
        setIsSettingUp2FA(false);
        setSetupQrUrl('');
        setSetupManualKey('');
        setSetupVerifyCode('');
        if (res.data.user && typeof setUser === 'function') {
          setUser((prev) => ({ ...prev, ...res.data.user }));
        }
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
          try {
            const parsed = JSON.parse(storedUser);
            parsed.twoFactorEnabled = true;
            localStorage.setItem('user', JSON.stringify(parsed));
          } catch (err) {}
        }
        setGeneratedBackupCodes(res.data.backupCodes || []);
        setShowBackupCodesModal(true);
        toast.success('Two-factor authentication enabled!');
      }
    } catch (err) {
      const msg = err.response?.data?.error || 'Invalid verification code. Please try again.';
      setSetupError(msg);
      toast.error(msg);
    } finally {
      setSetupSubmitting(false);
    }
  };

  const handleCopyAllBackupCodes = () => {
    if (!generatedBackupCodes.length) return;
    const text = generatedBackupCodes.join('\n');
    navigator.clipboard.writeText(text);
    setCopiedAllBackupCodes(true);
    toast.success('Backup codes copied to clipboard.');
    setTimeout(() => setCopiedAllBackupCodes(false), 2500);
  };

  const handleDownloadBackupCodes = () => {
    if (!generatedBackupCodes.length) return;
    const content = `CloudGuard Two-Factor Authentication Recovery Backup Codes\nAccount: ${user?.email || ''}\nGenerated: ${new Date().toISOString()}\n\nKeep these 8 single-use codes secure. Each code can only be used once.\n\n${generatedBackupCodes.join('\n')}\n`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cloudguard-backup-codes-${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success('Backup codes downloaded.');
  };

  const handleDisable2FA = async (e) => {
    if (e) e.preventDefault();
    setDisableLoading(true);
    setDisableError('');
    try {
      const payload = {};
      if (user?.hasPassword || !isOAuthUser) {
        if (!disablePassword) {
          setDisableError('Please enter your password.');
          setDisableLoading(false);
          return;
        }
        payload.password = disablePassword;
      } else {
        if (!disableCode) {
          setDisableError('Please enter an authenticator or backup code.');
          setDisableLoading(false);
          return;
        }
        payload.code = disableCode.trim();
      }

      const res = await api.post('/auth/2fa/disable', payload);
      if (res.data?.success) {
        setIs2FAEnabled(false);
        setShowDisable2FAModal(false);
        setDisablePassword('');
        setDisableCode('');
        if (res.data.user && typeof setUser === 'function') {
          setUser((prev) => ({ ...prev, ...res.data.user }));
        }
        const storedUser = localStorage.getItem('user');
        if (storedUser) {
          try {
            const parsed = JSON.parse(storedUser);
            parsed.twoFactorEnabled = false;
            localStorage.setItem('user', JSON.stringify(parsed));
          } catch (err) {}
        }
        toast.success('Two-factor authentication disabled.');
      }
    } catch (err) {
      const msg = err.response?.data?.error || 'Failed to disable 2FA.';
      setDisableError(msg);
      toast.error(msg);
    } finally {
      setDisableLoading(false);
    }
  };

  const handleResumeSub = async () => {
    setIsResumingSub(true);
    try {
      const res = await api.post('/payments/reactivate-subscription');
      if (res.data.success) {
        setSubData((prev) => ({
          ...prev,
          subscription: {
            ...prev.subscription,
            status: 'active',
          },
        }));
        toast.success('Subscription reactivated! Your vault will continue uninterrupted.', {
          duration: 5000,
          style: {
            background: '#18181b',
            color: '#fff',
            border: '1px solid #27272a',
            fontSize: '13px'
          }
        });
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to reactivate subscription');
    } finally {
      setIsResumingSub(false);
    }
  };

  const handleConfirmCancel = async () => {
    setIsCancellingSub(true);
    try {
      const res = await api.post('/payments/cancel-subscription');
      if (res.data.success) {
        setSubData((prev) => ({
          ...prev,
          subscription: {
            ...prev.subscription,
            status: 'cancelled',
          },
        }));
        setShowCancelModal(false);
        toast.success('Subscription cancelled. Full access remains active until the end of your billing cycle.', {
          duration: 5000,
          style: {
            background: '#18181b',
            color: '#fff',
            border: '1px solid #27272a',
            fontSize: '13px'
          }
        });
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to cancel subscription');
    } finally {
      setIsCancellingSub(false);
    }
  };

  const [isCancellingDowngrade, setIsCancellingDowngrade] = useState(false);

  const handleCancelScheduledDowngrade = async () => {
    setIsCancellingDowngrade(true);
    try {
      const res = await api.post('/payments/cancel-scheduled-downgrade');
      if (res.data.success) {
        toast.success(res.data.message, {
          style: { background: '#18181b', color: '#fff', border: '1px solid #27272a' }
        });
        setSubData((prev) => ({
          ...prev,
          subscription: {
            ...prev.subscription,
            scheduledDowngrade: { targetPlanId: null, targetBillingCycle: null, scheduledAt: null }
          }
        }));
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to cancel scheduled downgrade');
    } finally {
      setIsCancellingDowngrade(false);
    }
  };

  // Ensure state clears on mount
  useEffect(() => {
    setDeletePassword('');
    setDeleteConfirmText('');
    setIsFinalModalOpen(false);
    if (typeof setCurrentPassword === 'function') setCurrentPassword('');
    if (typeof setNewPassword === 'function') setNewPassword('');
  }, []);

  const isOAuthUser = user?.authProvider === 'google' || (!user?.password && !user?.hasPassword);
  const isDeleteReady = isOAuthUser
    ? deleteConfirmText === 'DELETE'
    : deleteConfirmText === 'DELETE' && deletePassword.length > 0;

  // 2. Open confirmation modal trigger:
  const handleOpenFinalConfirmation = () => {
    if (!isDeleteReady || isDeletingAccount) return;
    setIsFinalModalOpen(true);
  };

  // 3. Execution handler called when user clicks confirm inside the custom modal:
  const handleConfirmAccountDeletion = async () => {
    const completeDeletionSessionReset = () => {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      localStorage.removeItem('cg_session_active');
      sessionStorage.clear();
      window.dispatchEvent(new Event('cloudguard:auth-changed'));
      window.dispatchEvent(new Event('auth-change'));
      setIsFinalModalOpen(false);
      setIsDeletingAccount(false);
      window.location.replace('/login');
    };

    setIsDeletingAccount(true);
    try {
      await api.delete('/auth/account', {
        withCredentials: true,
        timeout: 15000,
        data: {
          password: isOAuthUser ? undefined : deletePassword,
          confirmText: deleteConfirmText,
        },
      });

      toast.success('Account and all personal data permanently erased.');
      completeDeletionSessionReset();
    } catch (err) {
      if (err.response?.status === 401) {
        completeDeletionSessionReset();
        return;
      }
      setIsDeletingAccount(false);
      const errMsg = err.response?.data?.error || 'Failed to delete account. Please try again.';
      toast.error(errMsg);
    }
  };

  // Determine if the user signed up via Google and has no existing password
  const isGoogleUserWithoutPassword = 
    user?.authProvider === 'google' && !user?.hasPassword;

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    const passwordRegex = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
    if (!passwordRegex.test(newPassword)) {
      if (typeof addToast === 'function') {
        addToast('error', 'Password must be at least 8 characters with 1 letter and 1 number.');
      }
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const payload = isGoogleUserWithoutPassword ? { newPassword } : { currentPassword, newPassword };
      const res = await api.put('/auth/password', payload);
      syncRefreshedSessionToken(res.data?.token);
      fetchSessions({ silent: true });

      const updatedUser = { ...user, hasPassword: true };
      if (typeof setUser === 'function') setUser(updatedUser);
      localStorage.setItem('user', JSON.stringify(updatedUser));
      sessionStorage.setItem('user', JSON.stringify(updatedUser));

      if (typeof addToast === 'function') {
        addToast('success', isGoogleUserWithoutPassword ? 'Account password set successfully.' : 'Password updated successfully.');
      }
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      const extracted = err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to update password.';
      if (typeof addToast === 'function') {
        addToast('error', typeof extracted === 'string' ? extracted : JSON.stringify(extracted));
      }
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Profile Details */}
      <div className="border border-gray-200 dark:border-[#333] bg-gray-50 dark:bg-transparent px-6 py-4 shadow-sm dark:shadow-none">
        <h3 className="font-title-md text-on-surface dark:text-[#e3e3e3] mb-4">Profile Details</h3>
        <div className="space-y-4">
          <div>
            <label className="text-xs font-mono text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">Display Name</label>
            <form onSubmit={handleUpdateDisplayName} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <input 
                type="text" 
                value={displayName} 
                maxLength={60}
                onChange={(e) => {
                  const filtered = e.target.value.replace(/[<>{}[\];]/g, '');
                  setDisplayName(filtered);
                  setNameSaved(false);
                }}
                placeholder="Enter your display name"
                className="w-full sm:flex-1 min-h-[42px] px-3.5 py-2.5 text-sm rounded-xl bg-transparent border border-slate-300 dark:border-[#333] focus:border-black dark:focus:border-white outline-none text-black dark:text-white transition-colors" 
              />
              <button
                type="submit"
                disabled={isUpdatingName || !displayName.trim() || displayName.trim() === (user?.name || '')}
                className="w-full sm:w-auto min-h-[42px] px-5 py-2.5 text-xs sm:text-sm font-semibold uppercase tracking-wider rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-black dark:hover:bg-neutral-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0 cursor-pointer flex items-center justify-center"
              >
                {isUpdatingName ? 'Saving...' : nameSaved ? 'Saved' : 'Save Name'}
              </button>
            </form>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1.5">
              Between 2 and 60 characters. Special characters (&lt;, &gt;, &#123;, &#125;, [, ], ;) are prohibited.
            </p>
          </div>
          <div>
            <label className="text-xs font-mono text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">Email</label>
            <input 
              type="text" 
              value={user?.email || ''} 
              readOnly 
              className="w-full h-12 bg-transparent border border-slate-300 dark:border-[#333] focus:border-black dark:focus:border-white outline-none text-black dark:text-white px-4 transition-colors opacity-70 cursor-not-allowed" 
            />
          </div>
        </div>
      </div>

      {/* Security Section */}
      <div className="border border-gray-200 dark:border-[#333] bg-gray-50 dark:bg-transparent px-6 py-4 shadow-sm dark:shadow-none">
        <h3 className="font-title-md text-on-surface dark:text-[#e3e3e3] mb-1">
          {isGoogleUserWithoutPassword ? 'Set Account Password' : 'Change Password'}
        </h3>
        
        {isGoogleUserWithoutPassword && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-4">
            You signed in using Google. Adding a password allows you to log in with either Google or your email and password.
          </p>
        )}

        <form onSubmit={handlePasswordSubmit} className="space-y-4 max-w-md">
          {/* Only show Current Password if the user already has a password */}
          {!isGoogleUserWithoutPassword && (
            <div>
              <label className="text-xs font-mono text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">
                Current Password
              </label>
              <div className="relative">
                <input
                  type="text"
                  name="vault-current-secret-entry"
                  id="vault-current-secret-entry"
                  style={{ WebkitTextSecurity: showCurrentPassword ? 'none' : 'disc', textSecurity: showCurrentPassword ? 'none' : 'disc' }}
                  maxLength={72}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  readOnly
                  onFocus={(e) => e.currentTarget.removeAttribute('readOnly')}
                  onMouseDown={(e) => e.currentTarget.removeAttribute('readOnly')}
                  placeholder="Enter current password"
                  className="w-full h-12 bg-transparent border border-slate-300 dark:border-[#333] focus:border-black dark:focus:border-white outline-none text-black dark:text-white px-4 pr-10 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300 transition-colors cursor-pointer"
                >
                  {showCurrentPassword ? (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-mono text-slate-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">
              New Password
            </label>
            <div className="relative">
              <input
                type="text"
                name="vault-new-secret-entry"
                id="vault-new-secret-entry"
                style={{ WebkitTextSecurity: showNewPassword ? 'none' : 'disc', textSecurity: showNewPassword ? 'none' : 'disc' }}
                maxLength={72}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
                readOnly
                onFocus={(e) => e.currentTarget.removeAttribute('readOnly')}
                onMouseDown={(e) => e.currentTarget.removeAttribute('readOnly')}
                placeholder="Must be at least 8 characters"
                className="w-full h-12 bg-transparent border border-slate-300 dark:border-[#333] focus:border-black dark:focus:border-white outline-none text-black dark:text-white px-4 pr-10 transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword(!showNewPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300 transition-colors cursor-pointer"
              >
                {showNewPassword ? (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                  </svg>
                ) : (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                )}
              </button>
            </div>
            <p className="text-xs font-mono text-slate-500 dark:text-[#777] mt-2">
              Must be at least 8 characters with 1 letter and 1 number
            </p>
          </div>

          <button
            type="submit"
            disabled={isUpdatingPassword}
            className={`px-6 py-2 bg-primary dark:bg-zinc-800 text-on-primary dark:text-[#e3e3e3] rounded-lg font-medium transition-colors shadow-sm ${
              isUpdatingPassword ? 'opacity-70 cursor-not-allowed' : 'hover:bg-primary/90 dark:hover:bg-zinc-700 cursor-pointer'
            }`}
          >
            {isUpdatingPassword ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Updating...
              </span>
            ) : (
              isGoogleUserWithoutPassword ? 'Set Password' : 'Update Password'
            )}
          </button>
        </form>
      </div>

      {/* Active Sessions & Devices Card */}
      <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6 transition-colors shadow-sm dark:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold text-neutral-900 dark:text-white">
              Active Sessions & Devices
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Review devices currently signed in to your CloudGuard vault and sign out unfamiliar sessions.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRevokeOtherSessions}
            disabled={isRevokingOthers || sessionsLoading}
            className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 transition-colors ${
              isRevokingOthers || sessionsLoading
                ? 'opacity-60 cursor-not-allowed'
                : 'hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer'
            }`}
          >
            {isRevokingOthers && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span>Log out of all other devices</span>
          </button>
        </div>

        {sessionsLoading ? (
          <div className="space-y-2.5">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-3 p-3 rounded-lg border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-[#0d0d0d] animate-pulse"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-8 h-8 rounded-lg bg-neutral-200 dark:bg-neutral-800 shrink-0" />
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="h-3.5 w-40 max-w-full rounded bg-neutral-200 dark:bg-neutral-800" />
                    <div className="h-3 w-28 max-w-full rounded bg-neutral-200 dark:bg-neutral-800" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : sessionsError ? (
          <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-red-200 dark:border-red-900/40 bg-red-50/50 dark:bg-red-950/20 text-xs text-red-600 dark:text-red-400">
            <span className="min-w-0 flex-1">{sessionsError}</span>
            <button
              type="button"
              onClick={() => fetchSessions()}
              className="shrink-0 underline font-medium cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : sessions.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-neutral-400 py-2">
            No active device sessions recorded.
          </p>
        ) : (
          <div className="divide-y divide-neutral-200/80 dark:divide-neutral-800 border border-neutral-200/80 dark:border-neutral-800 rounded-lg overflow-hidden">
            {sessions.map((session) => {
              const isRowRevoking = revokingId === session.sessionId;
              const activityText = formatSessionActivity(session.lastActiveAt);
              return (
                <div
                  key={session.sessionId}
                  className="flex items-center justify-between gap-3 p-3 sm:px-4 bg-neutral-50/40 dark:bg-[#0d0d0d]"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] flex items-center justify-center shrink-0">
                      {renderSessionDeviceIcon(session.deviceType)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-medium text-neutral-900 dark:text-white truncate">
                          {session.deviceLabel || 'Unknown Device'}
                        </span>
                        {session.isCurrent && (
                          <span className="shrink-0 text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-semibold">
                            This device
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                        {session.ipAddress ? `${session.ipAddress} • ${activityText}` : activityText}
                      </p>
                    </div>
                  </div>
                  {!session.isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(session.sessionId)}
                      disabled={isRowRevoking || isRevokingOthers}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#141414] text-neutral-700 dark:text-neutral-200 transition-colors ${
                        isRowRevoking || isRevokingOthers
                          ? 'opacity-60 cursor-not-allowed'
                          : 'hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer'
                      }`}
                    >
                      {isRowRevoking && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
                      <span>Log out</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Two-Factor Authentication (2FA) Card */}
      <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-xl p-6 transition-colors shadow-sm dark:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex-1 min-w-0 pr-0 sm:pr-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Shield className="w-5 h-5 text-emerald-500 shrink-0" />
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  Two-Factor Authentication (2FA)
                </h3>
              </div>
              {is2FAEnabled ? (
                <span className="shrink-0 mt-0.5 text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-semibold flex items-center gap-1">
                  <Check className="w-3 h-3 stroke-[3]" />
                  Enabled
                </span>
              ) : (
                <span className="shrink-0 mt-0.5 text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-700 font-semibold">
                  Off
                </span>
              )}
            </div>
            <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
              Protect your vault with time-based one-time passwords (TOTP). Compatible with Google Authenticator, Apple Passwords, Authy, and 1Password.
            </p>
          </div>

          <div className="w-full sm:w-auto shrink-0 pt-1 sm:pt-0">
            {is2FAEnabled ? (
              <button
                type="button"
                onClick={() => {
                  setDisableError('');
                  setDisablePassword('');
                  setDisableCode('');
                  setShowDisable2faSecret(false);
                  setShowDisable2FAModal(true);
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/20 transition-colors cursor-pointer"
              >
                Disable 2FA
              </button>
            ) : !isSettingUp2FA ? (
              <button
                type="button"
                onClick={handleStart2FASetup}
                disabled={setupLoading}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-primary dark:bg-zinc-800 text-on-primary dark:text-[#e3e3e3] hover:bg-primary/90 dark:hover:bg-zinc-700 shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {setupLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Setting up...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Enable 2FA</span>
                  </>
                )}
              </button>
            ) : null}
          </div>
        </div>

        {/* 2FA Setup Flow Panel */}
        {isSettingUp2FA && (
          <div className="mt-6 pt-6 border-t border-neutral-200 dark:border-[#262626] space-y-6">
            <div className="flex flex-col md:flex-row gap-6 items-start">
              <div className="p-3 bg-white rounded-xl border border-neutral-200 dark:border-neutral-700 shadow-sm shrink-0">
                {setupQrUrl ? (
                  <img src={setupQrUrl} alt="2FA QR Code" className="w-44 h-44 rounded-lg block" />
                ) : (
                  <div className="w-44 h-44 flex items-center justify-center">
                    <Loader2 className="w-8 h-8 animate-spin text-neutral-400" />
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-3">
                <div className="space-y-1">
                  <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-bold flex items-center justify-center">1</span>
                    Scan QR Code
                  </h4>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Open your authenticator app (Google Authenticator, Apple Passwords, Authy) and scan this QR code.
                  </p>
                </div>

                <div className="pt-2">
                  <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider block mb-1">
                    Or Enter Key Manually
                  </span>
                  <div className="flex items-center gap-2 max-w-md">
                    <code className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 select-all break-all">
                      {setupManualKey}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyKey}
                      className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 transition-colors shrink-0 cursor-pointer"
                      title="Copy manual key"
                    >
                      {copiedKey ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <form onSubmit={handleVerify2FASetup} className="pt-4 border-t border-neutral-200 dark:border-[#262626] space-y-3">
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-bold flex items-center justify-center">2</span>
                  Verify 6-Digit Code
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Enter the 6-digit code currently shown in your authenticator app to confirm setup.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={setupVerifyCode}
                  onChange={(e) => {
                    setSetupVerifyCode(e.target.value.replace(/[^0-9]/g, ''));
                    if (setupError) setSetupError('');
                  }}
                  className="w-40 px-3 py-2 text-center text-sm font-mono tracking-widest rounded-lg bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                <button
                  type="submit"
                  disabled={setupVerifyCode.length !== 6 || setupSubmitting}
                  className="px-5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {setupSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Verify & Activate</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCancel2FASetup}
                  className="px-4 py-2 text-xs font-semibold rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              {setupError && (
                <p className="text-xs text-red-500 dark:text-red-400">{setupError}</p>
              )}
            </form>
          </div>
        )}
      </div>

      {/* Recovery Backup Codes Modal */}
      {showBackupCodesModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 w-screen h-[100dvh] z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in">
          <div className="bg-white dark:bg-[#18181b] border border-neutral-200 dark:border-[#27272a] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-500" />
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  Recovery Backup Codes
                </h3>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-600 dark:text-amber-400 leading-relaxed">
              <strong>Important:</strong> Save these 8 single-use recovery codes in a safe place. If you ever lose access to your authenticator app, each code can be used once to access your vault. They will not be displayed again.
            </div>

            <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              {generatedBackupCodes.map((code, idx) => (
                <code key={idx} className="font-mono text-xs font-semibold text-neutral-800 dark:text-neutral-200 py-1.5 px-2 text-center bg-white dark:bg-neutral-800 rounded border border-neutral-200 dark:border-neutral-700 select-all">
                  {code}
                </code>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyAllBackupCodes}
                className="flex-1 py-2 px-3 text-xs font-semibold rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copiedAllBackupCodes ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedAllBackupCodes ? 'Copied' : 'Copy Codes'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadBackupCodes}
                className="flex-1 py-2 px-3 text-xs font-semibold rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .txt</span>
              </button>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowBackupCodesModal(false)}
                className="w-full py-2.5 px-4 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
              >
                I Have Saved My Recovery Codes
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Disable 2FA Modal */}
      {showDisable2FAModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 w-screen h-[100dvh] z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in">
          <div className="bg-white dark:bg-[#18181b] border border-neutral-200 dark:border-[#27272a] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-red-500" />
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  Disable Two-Factor Authentication
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowDisable2FAModal(false);
                  setShowDisable2faSecret(false);
                }}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Disabling 2FA reduces your account security. To proceed, please confirm your identity.
            </p>

            <form onSubmit={handleDisable2FA} className="space-y-4">
              {user?.hasPassword || !isOAuthUser ? (
                <div>
                  <label htmlFor="disable-2fa-verify-entry" className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    Account Password
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      style={{ WebkitTextSecurity: showDisable2faSecret ? 'none' : 'disc', textSecurity: showDisable2faSecret ? 'none' : 'disc' }}
                      id="disable-2fa-verify-entry"
                      name="disable-2fa-verify-entry"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-bwignore="true"
                      data-form-type="other"
                      readOnly
                      onFocus={(e) => e.currentTarget.removeAttribute('readOnly')}
                      onMouseDown={(e) => e.currentTarget.removeAttribute('readOnly')}
                      onPaste={(e) => e.preventDefault()}
                      onDrop={(e) => e.preventDefault()}
                      value={disablePassword}
                      onChange={(e) => setDisablePassword(e.target.value)}
                      placeholder="Enter your account password"
                      className="w-full px-3 py-2 pr-10 text-xs rounded-lg bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500 focus:outline-none focus:ring-2 focus:ring-red-500/40"
                      autoFocus
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      aria-label={showDisable2faSecret ? 'Hide password' : 'Show password'}
                      onClick={() => setShowDisable2faSecret((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300 transition-colors cursor-pointer p-1"
                    >
                      {showDisable2faSecret ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    Authenticator Code or Recovery Backup Code
                  </label>
                  <input
                    type="text"
                    value={disableCode}
                    onChange={(e) => setDisableCode(e.target.value)}
                    placeholder="6-digit code or XXXX-XXXX"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/40"
                    autoFocus
                  />
                </div>
              )}

              {disableError && (
                <p className="text-xs text-red-500 dark:text-red-400">{disableError}</p>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDisable2FAModal(false);
                    setShowDisable2faSecret(false);
                  }}
                  className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 text-xs font-semibold rounded-lg border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={disableLoading}
                  className="w-full sm:w-auto inline-flex items-center justify-center px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-500 text-white gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {disableLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Disabling...</span>
                    </>
                  ) : (
                    <span>Confirm Disable</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Subscription & Vault Plan Card */}
      <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-xl p-6 transition-colors shadow-sm dark:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex-1 min-w-0 pr-4">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Subscription & Vault Plan
              </h3>
              {subStatus === 'expired' && (
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 font-semibold">
                  EXPIRED
                </span>
              )}
              {subStatus === 'past_due' && (
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 font-semibold">
                  GRACE PERIOD • WRITE-LOCKED
                </span>
              )}
              {subStatus === 'active' && isPaidPlan && (
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-semibold">
                  Active
                </span>
              )}
              {subStatus === 'cancelled' && (
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 font-semibold">
                  Cancelled
                </span>
              )}
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              Current Tier:{' '}
              <strong className="text-neutral-800 dark:text-neutral-200">
                {getPlanDisplayName(activePaidPlanId)}
              </strong>
              {isPaidPlan ? (
                <>
                  {' '}• Billing Cycle:{' '}
                  <span className="capitalize font-semibold text-neutral-800 dark:text-neutral-200">
                    {subData?.subscription?.billingCycle || 'Monthly'}
                  </span>
                  <br />
                  {subStatus === 'cancelled'
                    ? `Access remains active until: ${formattedPaidExpiry || 'End of billing cycle'} (No further billing)`
                    : subStatus === 'past_due'
                    ? `Uploads temporarily locked. Grace period ends: ${formattedPaidExpiry || 'Soon'}. Renew to restore access.`
                    : subStatus === 'expired'
                    ? `Subscription expired on: ${formattedPaidExpiry || 'Cycle end'}. Choose a plan to restore access.`
                    : `Next renewal: ${formattedPaidExpiry || 'Cycle end'}`}
                </>
              ) : subData?.subscription?.expiresAt && (subData.subscription.planId === 'trial' || subData.trialExpiresAt) ? (
                <>
                  {' '}• 14-Day Free Trial
                  <br />
                  {`Trial ends: ${new Date(subData.subscription.expiresAt || subData.trialExpiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
                </>
              ) : (
                ' • Standard 5 GB secure zero-trust storage. Upgrade to increase capacity.'
              )}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {subStatus === 'expired' ? (
              <a
                href="/pricing"
                className="text-xs font-semibold px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition-colors shrink-0 whitespace-nowrap"
              >
                Choose a Plan
              </a>
            ) : !isPaidPlan ? (
              <a
                href="/pricing"
                className="text-xs font-semibold px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition-colors shrink-0 whitespace-nowrap"
              >
                Upgrade Storage
              </a>
            ) : subStatus === 'cancelled' ? (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleResumeSub}
                  disabled={isResumingSub}
                  className="text-xs font-semibold px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  {isResumingSub ? 'Resuming...' : 'Resume Subscription'}
                </button>
                <a
                  href="/pricing"
                  className="text-xs font-medium px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shrink-0 whitespace-nowrap"
                >
                  Change Plan
                </a>
              </div>
            ) : (
              /* active or past_due paid plan */
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href="/pricing"
                  className="text-xs font-medium px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors shrink-0 whitespace-nowrap"
                >
                  Change Plan
                </a>
                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:text-red-700 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/40 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  Cancel Subscription
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Scheduled Downgrade Notice Card */}
        {subData?.subscription?.scheduledDowngrade?.targetPlanId && (
          <div className="mt-4 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 animate-in fade-in">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-4 h-4"/>
              </div>
              <div>
                <h4 className="text-xs font-semibold text-amber-500 dark:text-amber-400">
                  Downgrade Scheduled
                </h4>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-0.5">
                  Your vault is set to transition to the{' '}
                  <strong>
                    {subData.subscription.scheduledDowngrade.targetPlanId === 'tier_50gb' ? '50 GB' : '100 GB'}
                  </strong>{' '}
                  plan on{' '}
                  <strong>
                    {subData.subscription.expiresAt
                      ? new Date(subData.subscription.expiresAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric'
                        })
                      : 'cycle end'}
                  </strong>
                  . You retain your current capacity until then.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isCancellingDowngrade}
              onClick={handleCancelScheduledDowngrade}
              className="self-start sm:self-auto px-3 py-1.5 text-xs font-semibold rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-100 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              {isCancellingDowngrade ? 'Cancelling...' : 'Cancel Downgrade'}
            </button>
          </div>
        )}
      </div>

      {/* Billing History & Official Invoices */}
      <div className="p-6 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] shadow-sm mb-6">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-neutral-900 dark:text-white mb-1">
          Billing History & Invoices
        </h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-4">
          Download official Bills of Supply and receipts for your subscription payments.
        </p>

        {billingHistory.length === 0 ? (
          <div className="py-6 text-center text-xs text-neutral-400 dark:text-neutral-500 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl">
            No past billing records found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-400">
                  <th className="py-2.5 font-medium">Invoice #</th>
                  <th className="py-2.5 font-medium">Plan</th>
                  <th className="py-2.5 font-medium">Date</th>
                  <th className="py-2.5 font-medium">Amount</th>
                  <th className="py-2.5 font-medium text-right">Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/60 text-neutral-700 dark:text-neutral-300">
                {billingHistory.map((item) => (
                  <tr key={item._id}>
                    <td className="py-3 font-mono font-medium text-neutral-900 dark:text-white">
                      {item.invoiceNumber}
                    </td>
                    <td className="py-3">
                      {item.planName} ({item.billingCycle})
                    </td>
                    <td className="py-3 text-neutral-500">
                      {new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </td>
                    <td className="py-3 font-semibold text-neutral-900 dark:text-white">
                      ₹{item.amount}
                    </td>
                    <td className="py-3 text-right">
                      <a
                        href={getInvoiceDownloadUrl(item.orderId)}
                        download={`${item.invoiceNumber || item.orderId}.pdf`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Install App Card */}
      <PWAInstallCard />

      {/* Legal & Policies Card */}
      <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-xl p-6 transition-colors shadow-sm dark:shadow-none">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            Legal & Policies
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            Review our terms of service, privacy disclosures, and subscription policies.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Link className="flex items-center justify-between p-3 rounded-lg border border-neutral-200/80 dark:border-[#222222] bg-neutral-50/50 dark:bg-[#0d0d0d] hover:bg-neutral-100 dark:hover:bg-[#181818] transition-colors group" to="/pricing">
            <div>
              <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                Subscription & Pricing
              </div>
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500">
                Storage quotas & upgrade tiers
              </div>
            </div>
            <span className="text-neutral-400 dark:text-neutral-500 group-hover:translate-x-0.5 transition-transform text-xs">
              →
            </span>
          </Link>

          <Link className="flex items-center justify-between p-3 rounded-lg border border-neutral-200/80 dark:border-[#222222] bg-neutral-50/50 dark:bg-[#0d0d0d] hover:bg-neutral-100 dark:hover:bg-[#181818] transition-colors group" to="/terms">
            <div>
              <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                Terms of Service
              </div>
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500">
                Usage terms & Zero-Parking policy
              </div>
            </div>
            <span className="text-neutral-400 dark:text-neutral-500 group-hover:translate-x-0.5 transition-transform text-xs">
              →
            </span>
          </Link>

          <Link className="flex items-center justify-between p-3 rounded-lg border border-neutral-200/80 dark:border-[#222222] bg-neutral-50/50 dark:bg-[#0d0d0d] hover:bg-neutral-100 dark:hover:bg-[#181818] transition-colors group" to="/privacy">
            <div>
              <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                Privacy Policy
              </div>
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500">
                DPDP Act compliance & data erasure
              </div>
            </div>
            <span className="text-neutral-400 dark:text-neutral-500 group-hover:translate-x-0.5 transition-transform text-xs">
              →
            </span>
          </Link>

          <Link className="flex items-center justify-between p-3 rounded-lg border border-neutral-200/80 dark:border-[#222222] bg-neutral-50/50 dark:bg-[#0d0d0d] hover:bg-neutral-100 dark:hover:bg-[#181818] transition-colors group" to="/refund-policy">
            <div>
              <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                Refund Policy
              </div>
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500">
                5–7 day settlement & cancellations
              </div>
            </div>
            <span className="text-neutral-400 dark:text-neutral-500 group-hover:translate-x-0.5 transition-transform text-xs">
              →
            </span>
          </Link>

          <Link className="sm:col-span-2 flex items-center justify-between p-3 rounded-lg border border-neutral-200/80 dark:border-[#222222] bg-neutral-50/50 dark:bg-[#0d0d0d] hover:bg-neutral-100 dark:hover:bg-[#181818] transition-colors group" to="/contact">
            <div>
              <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200 group-hover:text-cyan-600 dark:group-hover:text-cyan-400 transition-colors">
                Contact Support & Grievances
              </div>
              <div className="text-[11px] text-neutral-400 dark:text-neutral-500">
                support@cloudguard.site • Shaktifarm, Uttarakhand
              </div>
            </div>
            <span className="text-neutral-400 dark:text-neutral-500 group-hover:translate-x-0.5 transition-transform text-xs">
              →
            </span>
          </Link>
        </div>
      </div>

      {/* Single Danger Zone: Placed at the very bottom of Settings */}
      <div className="mt-10 rounded-2xl border border-red-200 dark:border-red-500/30 bg-red-50/40 dark:bg-red-950/10 p-6 sm:p-7 shadow-sm dark:shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-red-500/10">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
              </svg>
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-neutral-900 dark:text-white">Danger Zone: Permanent Account Erasure</h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Section 12 DPDP Act (Right to Erasure)</p>
            </div>
          </div>
          <span className="text-[11px] font-semibold text-red-400/90 bg-red-500/10 border border-red-500/20 px-2.5 py-1 rounded-full uppercase tracking-wider">
            Irreversible
          </span>
        </div>

        <p className="text-xs sm:text-sm text-neutral-600 dark:text-zinc-300 leading-relaxed mt-4">
          Permanently erases your account, files, thumbnails, and all encrypted cloud vault data. This action cannot be undone.
        </p>

        {isPaidActiveSub && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
            <span className="font-semibold">Active Paid Subscription Warning:</span> You currently have an active{' '}
            <span className="font-semibold">
              {activePaidPlanId === 'tier_200gb'
                ? 'Ultra Vault (200 GB)'
                : activePaidPlanId === 'tier_100gb'
                  ? 'Pro Vault (100 GB)'
                  : 'Essential Vault (50 GB)'}
            </span>{' '}
            plan{formattedPaidExpiry ? ` valid until ${formattedPaidExpiry}` : ''}. Permanently deleting your account will immediately forfeit your remaining prepaid subscription period without an automatic refund.
          </div>
        )}

        <div className="mt-5 space-y-4 max-w-lg">
          {/* Password Field: Required for password accounts; protected against browser autofill */}
          {!isOAuthUser && (
            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-200 mb-1.5">
                Account Password
              </label>
              <div className="relative">
                <input
                  type="text"
                  style={{ WebkitTextSecurity: showDeletePassword ? 'none' : 'disc', textSecurity: showDeletePassword ? 'none' : 'disc' }}
                  name="danger-zone-confirm-secret"
                  id="danger-zone-verify-pass"
                  maxLength={72}
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter your password to verify ownership"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  readOnly
                  onFocus={(e) => e.currentTarget.removeAttribute('readOnly')}
                  onMouseDown={(e) => e.currentTarget.removeAttribute('readOnly')}
                  onPaste={(e) => e.preventDefault()}
                  onDrop={(e) => e.preventDefault()}
                  className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-white dark:bg-[#121212] border border-neutral-300 dark:border-neutral-700 text-sm text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-zinc-500 focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500/30 transition-colors shadow-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowDeletePassword(!showDeletePassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                >
                  {showDeletePassword ? (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                    </svg>
                  ) : (
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Confirmation Phrase Field */}
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-zinc-200 mb-1.5">
              To confirm, type <span className="font-bold text-red-600 dark:text-red-400 select-all tracking-wider">DELETE</span> below:
            </label>
            <input
              type="text"
              maxLength={20}
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              placeholder="Type DELETE to confirm"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onPaste={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#121212] border border-neutral-300 dark:border-neutral-700 text-sm text-neutral-900 dark:text-white placeholder-neutral-400 dark:placeholder-zinc-500 focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500/30 transition-colors shadow-sm"
            />
          </div>

          {/* Delete Action Button */}
          <button
            type="button"
            disabled={!isDeleteReady || isDeletingAccount}
            onClick={handleOpenFinalConfirmation}
            className={`w-full py-2.5 px-4 rounded-xl text-sm font-semibold transition-all ${
              isDeleteReady && !isDeletingAccount
                ? 'bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/20 cursor-pointer active:scale-[0.99]'
                : 'bg-neutral-100 dark:bg-neutral-800/50 text-neutral-400 dark:text-neutral-500 cursor-not-allowed border border-neutral-200 dark:border-neutral-800/80'
            }`}
          >
            Permanently Delete Account
          </button>
        </div>
      </div>

      {/* Custom Confirmation Modal */}
      {isFinalModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm select-none animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-6 shadow-2xl space-y-4">
            
            {/* Header */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500 shrink-0">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-white">Final Confirmation</h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">Irreversible Action</p>
              </div>
            </div>

            {/* Message Body */}
            <div className="space-y-2 text-xs sm:text-sm text-neutral-600 dark:text-neutral-300">
              <p>Are you absolutely sure you want to permanently delete your account?</p>
              <div className="p-3 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 text-neutral-700 dark:text-neutral-300 text-xs space-y-1">
                <p className="font-semibold text-neutral-900 dark:text-neutral-200 mb-1">This will permanently erase:</p>
                <p>• Your profile, credentials, and settings</p>
                <p>• All uploaded vault files and encrypted cloud storage</p>
                <p>• All generated preview thumbnails & folders</p>
              </div>

              {isPaidActiveSub && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                  <span className="font-semibold">Active Paid Subscription Warning:</span> You currently have an active{' '}
                  <span className="font-semibold">
                    {activePaidPlanId === 'tier_200gb'
                      ? 'Ultra Vault (200 GB)'
                      : activePaidPlanId === 'tier_100gb'
                        ? 'Pro Vault (100 GB)'
                        : 'Essential Vault (50 GB)'}
                  </span>{' '}
                  plan{formattedPaidExpiry ? ` valid until ${formattedPaidExpiry}` : ''}. Permanently deleting your account will immediately forfeit your remaining prepaid subscription period without an automatic refund.
                </div>
              )}
              <p className="text-red-500 font-medium text-xs pt-1">
                This action CANNOT be undone.
              </p>
            </div>

            {/* Actions */}
            <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={() => setIsFinalModalOpen(false)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs sm:text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingAccount}
                onClick={handleConfirmAccountDeletion}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs sm:text-sm font-semibold shadow-lg shadow-red-600/25 transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
              >
                {isDeletingAccount ? (
                  <>
                    <svg className="w-4 h-4 animate-spin text-white" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                    </svg>
                    <span>Permanently Deleting...</span>
                  </>
                ) : (
                  'Permanently Delete Account'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Subscription Confirmation Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150 transform-gpu">
          <div 
            className="relative w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] p-6 shadow-2xl transition-[transform,opacity,background-color,border-color] duration-150 ease-out"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => !isCancellingSub && setShowCancelModal(false)}
              className="absolute top-4 right-4 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors"
            >
              <X className="w-4 h-4"/>
            </button>

            <div className="flex items-center gap-3 mb-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500 shrink-0">
                <AlertTriangle className="w-5 h-5"/>
              </div>
              <div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-white">
                  Cancel Subscription?
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Confirm your plan cancellation
                </p>
              </div>
            </div>

            <div className="my-4 p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200/60 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-300 space-y-2">
              <p>
                • You will <strong>not</strong> be charged again.
              </p>
              <p>
                • You retain full access to your <strong>{Math.round((subData?.storageLimit || 0) / (1024 * 1024 * 1024))} GB</strong> vault until <strong>{subData?.subscription?.expiresAt ? new Date(subData.subscription.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'the end of your cycle'}</strong>.
              </p>
              <p>
                • None of your existing files will be deleted.
              </p>
              {subData?.subscription?.billingCycle === 'annual' && (
                <p>
                  • <strong>Refund Policy:</strong> {((subData?.subscription?.peakStorageBytes || subData?.peakStorageBytes || 0) <= 2 * 1024 * 1024 * 1024 && subData?.refundEligible) ? (
                    'Your annual subscription is within the 7-day evaluation window (peak storage under 2 GB). Contact support@cloudguard.site to request a refund review.'
                  ) : (
                    'Annual subscriptions are eligible for refund review only within the first 7 days if peak storage has never exceeded 2 GB.'
                  )}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isCancellingSub}
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                Keep Subscription
              </button>
              <button
                type="button"
                disabled={isCancellingSub}
                onClick={handleConfirmCancel}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-500 text-white shadow-md shadow-red-600/20 transition-[transform,opacity,background-color,border-color] duration-150 ease-out transform-gpu cursor-pointer disabled:opacity-50"
              >
                {isCancellingSub ? 'Cancelling...' : 'Yes, Cancel Plan'}
              </button>
            </div>
          </div>
        </div>
      )}
      <Toaster 
        position="bottom-right" 
        reverseOrder={false} 
        toastOptions={{
          className: '!bg-white/95 !text-slate-900 !border !border-slate-200 !shadow-xl dark:!bg-slate-900/95 dark:!text-slate-100 dark:!border-slate-700/80 dark:!shadow-2xl !backdrop-blur-md !rounded-xl !text-xs sm:!text-sm',
          success: {
            iconTheme: {
              primary: '#10b981',
              secondary: '#fff',
            },
          },
          error: {
            iconTheme: {
              primary: '#f43f5e',
              secondary: '#fff',
            },
          },
        }}
      />
    </div>
  );
}

