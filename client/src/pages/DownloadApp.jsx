import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Moon,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import CloudGuardLogo from '../CloudGuardLogo';
import Footer from '../components/Footer';
import { API_BASE_URL } from '../config';

const DEFAULT_ANDROID_INFO = {
  latestVersion: '1.0.0',
  minSupportedVersion: '1.0.0',
  forceUpdate: false,
  installUrl: `${API_BASE_URL}/api/app/download/android`,
  fileSize: '54.9 MB',
  sha256: '',
  releasedAt: '2026-12-16',
};

const DEFAULT_RELEASE_NOTES = [
  '120Hz smooth scrolling & Google Photos-style media scrubber',
  'Encrypted AES-256 vault with 3-gate AI malware scanning',
  'Instant media streaming & background file transfers',
];

function detectIsIosDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function detectIsInAppBrowser() {
  if (typeof navigator === 'undefined') return false;
  return /Instagram|FBAN|FBAV|TikTok|Snapchat|Line|Twitter/i.test(
    navigator.userAgent || ''
  );
}

function detectIsStandalone() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator?.standalone === true
  );
}

function isUserSignedIn() {
  try {
    if (localStorage.getItem('cg_session_active') === '1') return true;
    const rawUser = localStorage.getItem('user');
    return Boolean(rawUser && rawUser !== 'null' && rawUser !== 'undefined');
  } catch (_) {
    return false;
  }
}

export default function DownloadApp() {
  const isIosVisitor = useMemo(() => detectIsIosDevice(), []);
  const isInAppBrowser = useMemo(() => detectIsInAppBrowser(), []);
  const isStandalone = useMemo(() => detectIsStandalone(), []);

  const [activeTab, setActiveTab] = useState(() => (isIosVisitor ? 'ios' : 'android'));
  const [hasSession, setHasSession] = useState(() => isUserSignedIn());
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('theme') || 'dark';
    } catch (_) {
      return 'dark';
    }
  });

  const [versionInfo, setVersionInfo] = useState({
    android: DEFAULT_ANDROID_INFO,
    releaseNotes: DEFAULT_RELEASE_NOTES,
  });
  const [loadingVersion, setLoadingVersion] = useState(true);
  const [copiedSha, setCopiedSha] = useState(false);
  const [copiedSafariLink, setCopiedSafariLink] = useState(false);
  const [showIosGuideModal, setShowIosGuideModal] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.title = 'Download CloudGuard – Android App & iOS Web App';
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('theme', theme);
    } catch (_) {}
  }, [theme]);

  useEffect(() => {
    let isMounted = true;

    async function fetchVersionAndAuth() {
      try {
        const res = await fetch(`${API_BASE_URL}/api/app/version`, {
          method: 'GET',
          credentials: 'omit',
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data?.android) {
            setVersionInfo({
              android: { ...DEFAULT_ANDROID_INFO, ...data.android },
              releaseNotes:
                Array.isArray(data.releaseNotes) && data.releaseNotes.length > 0
                  ? data.releaseNotes
                  : DEFAULT_RELEASE_NOTES,
            });
          }
        }
      } catch (_) {
        // Keep safe defaults
      } finally {
        if (isMounted) setLoadingVersion(false);
      }

      try {
        const meRes = await axios.get(`${API_BASE_URL}/api/auth/me`, {
          withCredentials: true,
        });
        if (isMounted && meRes.data?.user) {
          setHasSession(true);
        }
      } catch (_) {
        // Public page: ignore unauthenticated 401
      }
    }

    fetchVersionAndAuth();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleCopySha = async () => {
    if (!versionInfo.android.sha256) return;
    try {
      await navigator.clipboard.writeText(versionInfo.android.sha256);
      setCopiedSha(true);
      setTimeout(() => setCopiedSha(false), 2000);
    } catch (_) {}
  };

  const handleCopySafariLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedSafariLink(true);
      setTimeout(() => setCopiedSafariLink(false), 2500);
    } catch (_) {}
  };

  const { android, releaseNotes } = versionInfo;
  const iosSteps = [
    {
      step: 1,
      icon: Share,
      title: 'Tap the Share button',
      detail: 'Tap the Share icon in Safari’s bottom toolbar (or Chrome/Edge toolbar on iOS 16.4+).',
    },
    {
      step: 2,
      icon: PlusSquare,
      title: 'Tap Add to Home Screen',
      detail: 'Scroll down the iOS Share sheet and select "Add to Home Screen".',
    },
    {
      step: 3,
      icon: CheckCircle2,
      title: 'Confirm & Open Vault',
      detail: 'Keep "Open as Web App" enabled and tap "Add" in the top-right corner.',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 dark:bg-[#0a0a0a] text-neutral-700 dark:text-neutral-300 font-sans selection:bg-emerald-500/30 selection:text-neutral-900 dark:selection:text-white">
      {/* Solid Opaque Sticky Top Header */}
      <header className="sticky top-0 z-40 w-full bg-white dark:bg-[#0a0a0a] border-b border-neutral-200 dark:border-neutral-800/90 transform-gpu">
        <div className="w-full h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-3 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors group shrink-0"
          >
            <ArrowLeft
              size={18}
              className="transition-transform duration-150 ease-out group-hover:-translate-x-1 transform-gpu"
            />
            <div className="flex items-center gap-2">
              <CloudGuardLogo className="h-7 w-auto flex-shrink-0 text-neutral-900 dark:text-white fill-current dark:invert" />
              <span className="font-semibold text-neutral-900 dark:text-white tracking-tight whitespace-nowrap">
                CloudGuard
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle theme"
              title="Toggle theme"
              className="p-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-neutral-700" />
              )}
            </button>

            <Link
              to={hasSession ? '/dashboard' : '/login'}
              className="text-xs font-mono uppercase tracking-widest text-neutral-700 dark:text-slate-300 hover:text-neutral-900 dark:hover:text-white px-3 sm:px-4 py-2 border border-neutral-300 dark:border-[#262626] hover:border-neutral-500 rounded-lg transition-colors shrink-0 whitespace-nowrap"
            >
              {hasSession ? 'Vault Dashboard' : 'Sign In'}
            </Link>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="w-full max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-10 pb-14 flex-1">
        {/* Hero Header */}
        <section className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-xs font-mono text-emerald-700 dark:text-emerald-400 mb-4">
            <Smartphone size={14} />
            <span>Mobile Vault Access</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-neutral-900 dark:text-white mb-3">
            Get CloudGuard on Your Phone
          </h1>
          <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 leading-relaxed">
            Zero-trust encrypted cloud storage with 120Hz media browsing, AI malware defense, and instant file previews.
          </p>

          {/* Clean Two-Tab Switcher */}
          <div className="mt-7 inline-grid grid-cols-2 p-1 rounded-xl bg-neutral-200/80 dark:bg-[#141414] border border-neutral-300/80 dark:border-[#262626] w-full max-w-sm">
            <button
              type="button"
              onClick={() => setActiveTab('android')}
              className={`px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'android'
                  ? 'bg-white dark:bg-emerald-500 text-neutral-900 dark:text-black shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              Android (APK)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ios')}
              className={`px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeTab === 'ios'
                  ? 'bg-white dark:bg-emerald-500 text-neutral-900 dark:text-black shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              iOS (Web App)
            </button>
          </div>
        </section>

        {/* Platform Content Card */}
        {activeTab === 'android' ? (
          <section className="space-y-6">
            <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 sm:p-8 shadow-sm dark:shadow-none">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-[#262626]">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-white tracking-tight">
                      CloudGuard for Android
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                      Official APK
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1.5 font-mono flex items-center gap-1.5 flex-wrap">
                    <span>v{android.latestVersion}</span>
                    <span>•</span>
                    {loadingVersion ? (
                      <span
                        aria-label="Loading APK size"
                        className="inline-block h-4 w-14 rounded bg-neutral-200 dark:bg-neutral-800 animate-pulse align-middle"
                      />
                    ) : (
                      <span>{android.fileSize}</span>
                    )}
                    <span>•</span>
                    <span>Android 8.0+</span>
                  </p>
                </div>

                <a
                  href={android.installUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm transition-colors shadow-lg shadow-emerald-500/20 shrink-0"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download Android APK</span>
                </a>
              </div>

              {/* Optional Copyable SHA-256 Checksum */}
              {android.sha256 && android.sha256.trim().length > 0 && (
                <div className="mt-5 p-3.5 rounded-xl bg-neutral-100 dark:bg-[#0a0a0a] border border-neutral-200 dark:border-[#262626]">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                      SHA-256 Checksum
                    </span>
                    <button
                      type="button"
                      onClick={handleCopySha}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      {copiedSha ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="font-mono text-[11px] text-neutral-700 dark:text-neutral-300 break-all select-all">
                    {android.sha256}
                  </p>
                </div>
              )}

              {/* 3-Step Install Guide */}
              <div className="mt-6">
                <h3 className="text-xs font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-3.5">
                  3-Step Install Guide
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-4 space-y-1.5">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-bold font-mono">
                      1
                    </span>
                    <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                      Download the APK
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      Tap &ldquo;Download Android APK&rdquo; above and open the downloaded file from your notification bar.
                    </p>
                  </div>

                  <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-4 space-y-1.5">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-bold font-mono">
                      2
                    </span>
                    <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                      Allow Install Permission
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      Allow &ldquo;Install unknown apps&rdquo; for your browser if Android prompts you once.
                    </p>
                  </div>

                  <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-4 space-y-1.5">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-bold font-mono">
                      3
                    </span>
                    <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                      Open CloudGuard &amp; sign in
                    </p>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                      Launch CloudGuard from your app drawer and sign in with Google or email + 2FA.
                    </p>
                  </div>
                </div>
              </div>

              {/* Release Highlights */}
              {releaseNotes.length > 0 && (
                <div className="mt-6 pt-5 border-t border-neutral-200 dark:border-[#262626]">
                  <h3 className="text-xs font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-3">
                    What&apos;s Included in v{android.latestVersion}
                  </h3>
                  <ul className="space-y-2">
                    {releaseNotes.map((note, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-xs sm:text-sm text-neutral-700 dark:text-neutral-300"
                      >
                        <Sparkles className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="space-y-6">
            {/* In-App Browser Safari Redirect Callout */}
            {isInAppBrowser && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-semibold text-amber-800 dark:text-amber-300">
                    In-app browsers block Home Screen installs. Open{' '}
                    <span className="font-mono underline">cloudguard.site/download</span> in Safari to install
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopySafariLink}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold transition-colors cursor-pointer shrink-0"
                >
                  {copiedSafariLink ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Link Copied</span>
                    </>
                  ) : (
                    <>
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Copy Link for Safari</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 sm:p-8 shadow-sm dark:shadow-none">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-neutral-200 dark:border-[#262626]">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-white tracking-tight">
                      CloudGuard Web App for iOS
                    </h2>
                    {isStandalone ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                        <CheckCircle2 className="w-3 h-3" />
                        Installed on Home Screen
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
                        Full-Screen iOS PWA
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1.5">
                    Full-screen encrypted vault on iPhone &amp; iPad • Always up to date automatically
                  </p>
                </div>

                {isStandalone ? (
                  <Link
                    to="/dashboard"
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm transition-colors shadow-lg shadow-emerald-500/20 shrink-0"
                  >
                    <span>Open Vault</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowIosGuideModal(true)}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm transition-colors shadow-lg shadow-emerald-500/20 cursor-pointer shrink-0"
                  >
                    <PlusSquare className="w-4 h-4 shrink-0" />
                    <span>Install on iPhone / iPad</span>
                  </button>
                )}
              </div>

              {/* Direct Inline 3-Step Visual Walkthrough */}
              <div className="mt-6">
                <h3 className="text-xs font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-3.5">
                  Add to Home Screen in 3 Taps
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {iosSteps.map((item) => {
                    const StepIcon = item.icon;
                    return (
                      <div
                        key={item.step}
                        className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-4 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-bold font-mono">
                            {item.step}
                          </span>
                          <StepIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <p className="text-sm font-semibold text-neutral-900 dark:text-white">
                          {item.title}
                        </p>
                        <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                          {item.detail}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Interactive iOS Install Visual Bottom-Sheet Modal */}
      {showIosGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install CloudGuard Web App on iOS"
          onClick={() => setShowIosGuideModal(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 overscroll-y-contain select-none"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 shadow-2xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                  Install on iPhone / iPad
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Follow these three quick gestures in Safari
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIosGuideModal(false)}
                aria-label="Close install guide"
                className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {iosSteps.map((item) => {
                const StepIcon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="flex items-start gap-3 p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200 dark:border-neutral-800"
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <StepIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-white">
                        {item.step}. {item.title}
                      </p>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 leading-relaxed">
                        {item.detail}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowIosGuideModal(false)}
              className="w-full py-2.5 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs sm:text-sm font-semibold cursor-pointer hover:opacity-90 transition-opacity"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
