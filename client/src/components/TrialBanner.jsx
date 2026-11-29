import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Sparkles, ArrowRight, X } from 'lucide-react';
import { API_BASE_URL } from '../config';

/**
 * Safely parses the stored user object from localStorage / sessionStorage
 */
const getStoredUser = () => {
  try {
    const userStr = localStorage.getItem('user') || sessionStorage.getItem('user');
    return userStr ? JSON.parse(userStr) : null;
  } catch {
    return null;
  }
};

/**
 * Strict evaluation of Free Trial vs. Paid/Active accounts
 * Used to ensure <TrialBanner /> renders ONLY for genuine Free Trial users:
 * - tier/plan is 'free', 'trial', 'starter' (or default empty)
 * - subscriptionStatus !== 'active' and status !== 'active'
 * - storage quota < 50 GB (50 GB+ is a paid vault tier)
 */
export const isFreeTrialAccount = (user) => {
  if (!user) {
    return true;
  }

  // 1. Hide immediately if free trial was already used
  if (Boolean(user.trialAlreadyUsed || user.subscription?.trialAlreadyUsed)) {
    return false;
  }

  // 2. Quota check: 50 GB or higher is an active paid tier
  const FIFTY_GB = 50 * 1024 * 1024 * 1024;
  const storageLimit = Number(
    user.storageLimit ||
    user.subscription?.storageLimit ||
    user.totalLimitBytes ||
    0
  );
  if (storageLimit >= FIFTY_GB) {
    return false;
  }

  // 3. Status check: Hide expired / past_due accounts (handled by SubscriptionAlertBanner)
  const subStatus = String(
    user.subscriptionStatus ||
    user.status ||
    user.subscription?.status ||
    ''
  ).toLowerCase().trim();

  if (['expired', 'past_due'].includes(subStatus)) {
    return false;
  }

  // 4. Trial expiration date check
  const rawTrialEnd =
    user.trialEndsAt ||
    user.trialExpiresAt ||
    user.subscription?.trialExpiresAt ||
    user.trialExpiry;
  if (rawTrialEnd && new Date(rawTrialEnd) <= new Date()) {
    return false;
  }

  // 5. Tier/Plan check: Any non-free/non-trial keyword means paid
  const rawTier = String(
    user.subscriptionTier ||
    user.tier ||
    user.plan ||
    user.subscription?.planId ||
    user.subscription?.plan ||
    user.subscription?.tier ||
    ''
  ).toLowerCase().trim();

  if (subStatus === 'active' && rawTier !== 'trial' && rawTier !== 'free') {
    return false;
  }

  const paidKeywords = [
    '50gb',
    '100gb',
    '200gb',
    'essential',
    'pro',
    'ultra',
    'basic',
    'premium',
    'tier_50gb',
    'tier_100gb',
    'tier_200gb',
    'tier_1tb',
    'tier_2tb',
    'business',
    'enterprise',
    'paid',
  ];

  if (paidKeywords.some((keyword) => rawTier.includes(keyword))) {
    return false;
  }

  // 4. Explicit boolean check
  if (user.isPaid === true || user.subscription?.isPaid === true) {
    return false;
  }

  // Must match allowed free/trial tiers
  const allowedFreeTiers = ['', 'free', 'trial', 'starter', 'evaluation', 'none'];
  return allowedFreeTiers.includes(rawTier);
};

export const isPaidAccount = (user) => !isFreeTrialAccount(user);

/**
 * Checks whether the user is already on the maximum 200 GB vault tier
 */
export const isMaxTierAccount = (user) => {
  if (!user) return false;

  const TWO_HUNDRED_GB = 200 * 1024 * 1024 * 1024;
  const storageLimit = Number(
    user.storageLimit ||
    user.subscription?.storageLimit ||
    user.totalLimitBytes ||
    0
  );

  if (storageLimit >= TWO_HUNDRED_GB) {
    return true;
  }

  const rawTier = String(
    user.subscriptionTier ||
    user.tier ||
    user.plan ||
    user.subscription?.planId ||
    user.subscription?.plan ||
    user.subscription?.tier ||
    ''
  ).toLowerCase().trim();

  return (
    rawTier.includes('200gb') ||
    rawTier.includes('ultra') ||
    rawTier.includes('1tb') ||
    rawTier.includes('2tb')
  );
};

/**
 * Top Free-Trial Banner
 * Renders STRICTLY for genuine Free-Trial users only.
 * Sleek, matte warm-stone & muted-amber styling matching CloudGuard's button UI.
 */
export function TrialBanner({ user }) {
  const [isDismissed, setIsDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('cg_trial_banner_dismissed') === 'true';
    } catch {
      return false;
    }
  });
  const [subData, setSubData] = useState(null);
  const [subLoaded, setSubLoaded] = useState(false);

  const fetchSubscriptionState = useCallback(async () => {
    const token = localStorage.getItem('token') || sessionStorage.getItem('token');
    const hasValidToken = Boolean(
      token && token !== 'null' && token !== 'undefined' && token !== 'cookie-session'
    );
    const hasCookieSession =
      typeof localStorage !== 'undefined' && localStorage.getItem('cg_session_active') === '1';

    if (!hasValidToken && !hasCookieSession) {
      setSubLoaded(true);
      return;
    }

    try {
      const headers = hasValidToken ? { Authorization: `Bearer ${token}` } : {};
      const res = await axios.get(`${API_BASE_URL}/api/payments/subscription-status`, {
        headers,
        withCredentials: true,
      });
      if (res.data?.success) {
        setSubData(res.data);
      }
    } catch {
      // Fail silently; rely on activeUser checks below
    } finally {
      setSubLoaded(true);
    }
  }, []);

  useEffect(() => {
    fetchSubscriptionState();
    window.addEventListener('cloudguard:subscription-updated', fetchSubscriptionState);
    return () => {
      window.removeEventListener('cloudguard:subscription-updated', fetchSubscriptionState);
    };
  }, [fetchSubscriptionState]);

  if (isDismissed) {
    return null;
  }

  const activeUser = user || getStoredUser();
  const mergedSubStatus = String(
    subData?.subscription?.status ||
    activeUser?.subscription?.status ||
    activeUser?.subscriptionStatus ||
    ''
  ).toLowerCase().trim();

  const rawTrialEnd =
    subData?.trialExpiresAt ||
    activeUser?.trialEndsAt ||
    activeUser?.trialExpiresAt ||
    activeUser?.subscription?.trialExpiresAt ||
    activeUser?.trialExpiry;

  // Hide immediately if user or live subscription state indicates used, expired, or past_due trial
  if (
    Boolean(activeUser?.trialAlreadyUsed || subData?.trialAlreadyUsed) ||
    ['expired', 'past_due'].includes(mergedSubStatus) ||
    (rawTrialEnd && new Date(rawTrialEnd) <= new Date())
  ) {
    return null;
  }

  // Wait for initial subscription status lookup to avoid brief banner flicker for trialAlreadyUsed accounts
  if (!subLoaded) {
    return null;
  }

  const evaluationTarget = subData ? { ...activeUser, ...subData } : activeUser;

  // Immediately return null for any paid, active, or non-free account
  if (!isFreeTrialAccount(evaluationTarget)) {
    return null;
  }

  let daysRemaining = null;
  if (rawTrialEnd) {
    const diff = new Date(rawTrialEnd).getTime() - Date.now();
    if (diff > 0) {
      daysRemaining = Math.max(1, Math.ceil(diff / (1000 * 60 * 60 * 24)));
    }
  }

  const daysText =
    daysRemaining !== null
      ? ` (${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} remaining)`
      : '';

  const handleDismiss = () => {
    try {
      sessionStorage.setItem('cg_trial_banner_dismissed', 'true');
    } catch {}
    setIsDismissed(true);
  };

  return (
    <div
      role="region"
      aria-label="Free Trial Information"
      className="relative mb-4 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4 p-3 sm:px-5 sm:py-3 bg-stone-100/90 border border-stone-300/80 text-stone-800 dark:bg-[#1e1d1b] dark:border-amber-200/15 dark:text-stone-200 shadow-none transition-all"
    >
      {/* Mobile Top Header Row: Badge on left, Dismiss button on top-right (< sm); contents on desktop */}
      <div className="flex items-center justify-between w-full sm:contents">
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-bold uppercase tracking-wider bg-amber-900/10 text-amber-800 border border-amber-700/20 dark:bg-amber-400/10 dark:text-amber-300/85 dark:border-amber-300/20 shrink-0 whitespace-nowrap sm:order-1">
          <Sparkles className="w-3 h-3" />
          <span>Free Trial</span>
        </span>

        <button
          type="button"
          onClick={handleDismiss}
          className="p-1 rounded-md text-stone-400 hover:text-stone-700 hover:bg-stone-200/60 dark:text-stone-500 dark:hover:text-stone-200 dark:hover:bg-white/5 transition-colors cursor-pointer shrink-0 sm:order-last"
          aria-label="Dismiss banner"
          title="Dismiss for this session"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Copy Block: Full-width on mobile (< sm), flex-1 on desktop */}
      <div className="w-full sm:flex-1 sm:min-w-0 sm:order-2 text-xs sm:text-sm">
        <span className="font-semibold text-stone-900 dark:text-stone-100 text-sm leading-snug block sm:inline">
          You&apos;re on the Free Trial{daysText}
        </span>
        <span className="hidden md:inline text-stone-600 dark:text-stone-300">
          {' '}— Upgrade anytime for higher encrypted storage capacity &amp; priority speeds.
        </span>
        <span className="md:hidden block text-xs leading-relaxed text-stone-600 dark:text-stone-400 mt-0.5">
          Upgrade anytime for higher storage &amp; priority speeds.
        </span>
      </div>

      {/* Action Button: Full-width on mobile (< sm), compact on desktop */}
      <Link
        to="/pricing"
        className="w-full sm:w-auto py-2 sm:py-1.5 px-3.5 rounded-lg text-xs bg-stone-800 hover:bg-stone-700 text-amber-100 border border-amber-300/20 dark:bg-[#2a2825] dark:hover:bg-[#34312d] dark:text-amber-200/90 dark:border-amber-300/20 font-medium shadow-none active:scale-95 transition-colors whitespace-nowrap cursor-pointer flex items-center justify-center gap-1.5 shrink-0 sm:order-3"
      >
        <span>Upgrade Plan</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}

/**
 * Ultra-Compact Single-Row Sidebar Upgrade Bar (~38px height)
 * Smoothly transitions in sync with My Files, Photos, Recent, Bin, Monitor, and Settings.
 * Icon stays pinned at the exact same horizontal position in both collapsed and expanded states.
 */
export function SidebarUpgradeCard({ user, isCollapsed = false, hideIfMaxTier = false }) {
  const activeUser = user || getStoredUser();
  const isMaxTier = isMaxTierAccount(activeUser);

  // If already at maximum tier and configured to hide
  if (isMaxTier && hideIfMaxTier) {
    return null;
  }

  const label = isMaxTier ? 'Vault Plan' : 'Upgrade';

  return (
    <Link
      to="/pricing"
      title={isCollapsed ? label : undefined}
      className="group relative mx-4 my-1 flex items-center h-[38px] rounded-xl bg-stone-100/80 hover:bg-stone-200/70 border border-stone-200/90 dark:bg-[#1c1b19] dark:hover:bg-[#24221f] dark:border-white/[0.08] transition-all duration-300 ease-in-out overflow-hidden whitespace-nowrap cursor-pointer select-none"
    >
      {/* Pinned Left Icon: Exactly matches the min-w-[3rem] geometry of Bin and Monitor */}
      <div className="min-w-[3rem] w-12 flex justify-center items-center shrink-0">
        <Sparkles className="w-4 h-4 shrink-0 text-amber-700/80 dark:text-amber-300/80" />
      </div>

      {/* Label and Arrow: Smoothly fade in/out with zero horizontal jumping */}
      <div
        className={`flex items-center flex-1 min-w-0 transition-opacity duration-200 ${
          isCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <span className="flex-1 text-center text-xs font-medium text-stone-800 dark:text-stone-200 truncate whitespace-nowrap">
          {label}
        </span>
        <div className="w-12 flex items-center justify-end pr-3 shrink-0">
          <ArrowRight className="w-3.5 h-3.5 shrink-0 text-stone-400 group-hover:text-stone-700 dark:text-stone-500 dark:group-hover:text-stone-300 transition-transform duration-200 group-hover:translate-x-0.5" />
        </div>
      </div>

      {/* Floating Tooltip in Collapsed Mode (Matches Bin, Monitor, Settings) */}
      {isCollapsed && (
        <div className="absolute left-full ml-4 px-3 py-1 bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 text-neutral-800 dark:text-[#e3e3e3] text-xs rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
          {label}
        </div>
      )}
    </Link>
  );
}

export default TrialBanner;
