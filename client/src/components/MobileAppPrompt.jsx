import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Smartphone, X } from 'lucide-react';
import { isMobileWebVisitor } from '../utils/appInstallDetect';

const HIDE_PROMPT_KEY = 'cg_hide_mobile_app_prompt_until';
const HIDE_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

function isPromptTemporarilyHidden() {
  try {
    const raw = localStorage.getItem(HIDE_PROMPT_KEY);
    if (!raw) return false;
    const until = Number(raw);
    return Number.isFinite(until) && until > Date.now();
  } catch (_) {
    return false;
  }
}

export default function MobileAppPrompt() {
  const location = useLocation();
  const [dismissed, setDismissed] = useState(() => isPromptTemporarilyHidden());

  if (dismissed) return null;
  if (location.pathname === '/download') return null;
  if (!isMobileWebVisitor()) return null;

  const handleDismiss = () => {
    try {
      localStorage.setItem(HIDE_PROMPT_KEY, String(Date.now() + HIDE_DURATION_MS));
    } catch (_) {}
    setDismissed(true);
  };

  return (
    <div
      role="region"
      aria-label="Mobile app install prompt"
      className="fixed bottom-4 left-3 right-3 z-30 md:hidden rounded-xl border border-neutral-200 dark:border-zinc-800 bg-white/95 dark:bg-[#141414]/95 backdrop-blur-md shadow-lg px-3.5 py-2.5 flex items-center justify-between gap-2.5"
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
          <Smartphone className="w-4 h-4" />
        </div>
        <span className="text-xs font-medium text-neutral-900 dark:text-zinc-100 truncate">
          Get the CloudGuard mobile app
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <Link
          to="/download"
          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black transition-colors whitespace-nowrap"
        >
          Install
        </Link>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss mobile app prompt"
          title="Dismiss"
          className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
