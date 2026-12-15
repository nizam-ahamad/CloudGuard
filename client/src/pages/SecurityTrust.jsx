import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Shield,
  Lock,
  Server,
  ScanSearch,
  ShieldAlert,
  KeyRound,
  Link2,
  Scale,
  Trash2,
  Mail,
  CheckCircle2,
  Bug,
} from 'lucide-react';
import CloudGuardLogo from '../CloudGuardLogo';
import Footer from '../components/Footer';

export default function SecurityTrust() {
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = 'Security & Trust – CloudGuard Vault';
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 dark:bg-[#0a0a0a] text-neutral-700 dark:text-neutral-300 font-sans selection:bg-emerald-500/30 selection:text-neutral-900 dark:selection:text-white">
      {/* Top Header */}
      <header className="sticky top-0 z-40 w-full bg-white/95 dark:bg-[#0a0a0a]/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-900 pt-[env(safe-area-inset-top)] transform-gpu">
        <div className="w-full max-w-7xl mx-auto h-14 sm:h-16 px-4 sm:px-6 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-3 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors group shrink-0"
          >
            <ArrowLeft size={18} className="transition-transform duration-150 ease-out group-hover:-translate-x-1 transform-gpu" />
            <div className="flex items-center gap-2">
              <CloudGuardLogo className="h-7 w-auto flex-shrink-0 text-neutral-900 dark:text-white fill-current dark:invert" />
              <span className="font-semibold text-neutral-900 dark:text-white tracking-tight whitespace-nowrap">CloudGuard</span>
            </div>
          </Link>
          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              to="/privacy"
              className="text-xs font-mono text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white transition-colors border border-neutral-200 dark:border-[#262626] px-3 py-1.5 rounded hover:border-neutral-300 dark:hover:border-neutral-700 shrink-0 whitespace-nowrap"
            >
              Privacy Policy &rarr;
            </Link>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-10 pb-12 lg:pb-16 flex-1">
        {/* Hero / Overview */}
        <section className="mb-10 pb-8 border-b border-neutral-200 dark:border-[#262626]">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-xs font-mono text-emerald-700 dark:text-emerald-400 mb-4">
            <Shield size={14} />
            <span>Security Architecture &amp; Compliance</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-neutral-900 dark:text-white mb-4">
            Security &amp; Trust at CloudGuard
          </h1>
          <p className="text-base sm:text-lg text-neutral-600 dark:text-neutral-400 max-w-3xl leading-relaxed">
            How CloudGuard protects your files, isolates tenant data, blocks malware, and honors India&apos;s DPDP Act, 2023.
          </p>
        </section>

        <div className="space-y-8">
          {/* 1. Infrastructure & Encryption Architecture */}
          <section className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 shadow-sm dark:shadow-none">
            <div className="flex items-center gap-3 mb-5">
              <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                <Lock size={20} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
                  Infrastructure &amp; Encryption Architecture
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Defense-in-depth transport, server-side encryption at rest, and strict tenant boundaries
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <Lock size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Encryption in Transit &amp; at Rest</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  All API and file transfers are encrypted over HTTPS (TLS 1.3), and stored objects are protected at rest with AES-256 server-side encryption so automated malware inspection and previews remain active.
                </p>
              </div>

              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <Server size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Private Storage &amp; Signed URLs</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Files reside in private Backblaze B2 buckets with zero public bucket access, delivered through Cloudflare edge caching using short-lived, cryptographically signed URLs.
                </p>
              </div>

              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <Shield size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Strict Multi-Tenant Isolation</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Every database query, signed edge session, and storage operation is scoped strictly to the authenticated account owner, preventing cross-account access.
                </p>
              </div>
            </div>
          </section>

          {/* 2. Automated Malware & Threat Protection */}
          <section className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 shadow-sm dark:shadow-none">
            <div className="flex items-center gap-3 mb-5">
              <div className="p-2 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-600 dark:text-cyan-400">
                <ScanSearch size={20} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
                  Automated Malware &amp; Threat Protection
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Pre-commit scanning before any uploaded payload becomes downloadable or shareable
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <CheckCircle2 size={16} className="text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <span>Multi-Stage File Inspection</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Uploaded files undergo automated SHA-256 threat hash checks and heuristic/executable inspection inside an isolated scanner service before becoming shareable.
                </p>
              </div>

              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <ShieldAlert size={16} className="text-cyan-600 dark:text-cyan-400 shrink-0" />
                  <span>Proactive Quarantine &amp; Blocking</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Known malicious payloads are automatically blocked or deleted immediately on detection, while unverified high-risk executables are restricted from public links to keep recipients safe.
                </p>
              </div>
            </div>
          </section>

          {/* 3. Account Security & Sharing Controls */}
          <section className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 shadow-sm dark:shadow-none">
            <div className="flex items-center gap-3 mb-5">
              <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400">
                <KeyRound size={20} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
                  Account Security &amp; Sharing Controls
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Hardened identity verification, HttpOnly cookies, and granular link governance
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <KeyRound size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Strong Authentication</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Protected by salted <code className="text-xs font-mono px-1 py-0.5 rounded bg-neutral-200/70 dark:bg-neutral-800 text-neutral-800 dark:text-emerald-300">bcrypt</code> password hashing, Google OAuth 2.0 sign-in, optional TOTP Two-Factor Authentication (2FA) with single-use backup codes, HttpOnly session cookies, and Private Vault PIN protection.
                </p>
              </div>

              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <Link2 size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Controlled External Sharing</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Public Share Links and Request Files drop links support configurable expiration timers, optional PIN locks with brute-force rate limiting, View-Only vs Download permissions, and instant revocation from your dashboard.
                </p>
              </div>
            </div>
          </section>

          {/* 4. DPDP Act, 2023 & Data Privacy Commitments */}
          <section className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 shadow-sm dark:shadow-none">
            <div className="flex items-center gap-3 mb-5">
              <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                <Scale size={20} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
                  DPDP Act, 2023 &amp; Data Privacy Commitments
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Built from the ground up around user consent, minimization, and transparent erasure
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                    <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Explicit Consent &amp; 18+ Verification</span>
                  </div>
                  <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                    Affirmative opt-in consent and age confirmation are recorded at registration with zero third-party ad trackers and zero selling or brokering of user data.
                  </p>
                </div>

                <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                    <Trash2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Self-Serve Right to Erasure</span>
                  </div>
                  <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                    Permanently delete individual files from your Bin at any time or erase your entire account, metadata, and all associated cloud objects in one step from{' '}
                    <strong className="text-neutral-900 dark:text-white font-semibold">Settings &rarr; Danger Zone</strong>.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-neutral-50 dark:bg-[#0a0a0a] border border-neutral-200/80 dark:border-[#262626] p-5 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                  <Mail size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Designated Grievance Officer</span>
                </div>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  <strong className="text-neutral-900 dark:text-white">Nizam Ahamad</strong> (
                  <a
                    href="mailto:privacy@cloudguard.site"
                    className="text-emerald-600 dark:text-emerald-400 hover:underline font-mono"
                  >
                    privacy@cloudguard.site
                  </a>
                  ) — 48-hour acknowledgement, 30-day resolution SLA, and statutory escalation rights to the Data Protection Board of India (DPBI).
                </p>
              </div>
            </div>
          </section>

          {/* 5. Responsible Security Disclosure */}
          <section className="bg-white dark:bg-[#141414] border border-neutral-200 dark:border-[#262626] rounded-2xl p-6 lg:p-8 shadow-sm dark:shadow-none">
            <div className="flex items-start gap-4">
              <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-[#0a0a0a] border border-neutral-200 dark:border-[#262626] text-emerald-600 dark:text-emerald-400 shrink-0">
                <Bug size={20} />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-neutral-900 dark:text-white tracking-tight">
                  Responsible Security Disclosure
                </h2>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  If you discover a potential security issue, authentication bypass, or vulnerability in CloudGuard, please report it responsibly with clear reproduction steps before public disclosure so our engineering team can investigate and remediate promptly.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-4 text-xs sm:text-sm">
                  <a
                    href="mailto:support@cloudguard.site"
                    className="inline-flex items-center gap-1.5 font-mono text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    <Mail size={14} />
                    <span>support@cloudguard.site</span>
                  </a>
                  <span className="text-neutral-300 dark:text-neutral-700">•</span>
                  <a
                    href="mailto:privacy@cloudguard.site"
                    className="inline-flex items-center gap-1.5 font-mono text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    <Mail size={14} />
                    <span>privacy@cloudguard.site</span>
                  </a>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Universal Footer */}
      <Footer />
    </div>
  );
}
