import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sun, Moon } from 'lucide-react';

const THEME_EVENT = 'cloudguard:theme-changed';

export function useCloudGuardTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('theme') || 'dark';
    } catch (_) {
      return 'dark';
    }
  });

  useEffect(() => {
    const syncFromExternal = (e) => {
      if (e?.type === THEME_EVENT && (e.detail === 'light' || e.detail === 'dark')) {
        setTheme(e.detail);
        return;
      }
      if (e?.type === 'storage' && e.key === 'theme' && (e.newValue === 'light' || e.newValue === 'dark')) {
        setTheme(e.newValue);
      }
    };
    window.addEventListener(THEME_EVENT, syncFromExternal);
    window.addEventListener('storage', syncFromExternal);
    return () => {
      window.removeEventListener(THEME_EVENT, syncFromExternal);
      window.removeEventListener('storage', syncFromExternal);
    };
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next === 'dark');
    }
    try {
      localStorage.setItem('theme', next);
    } catch (_) {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: next }));
    }
  };

  return {
    theme,
    isDark: theme === 'dark',
    toggleTheme,
  };
}

export function PublicThemeToggle({ className = '' }) {
  const { isDark, toggleTheme } = useCloudGuardTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle theme"
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`p-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0 ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-amber-400" />
      ) : (
        <Moon className="w-4 h-4 text-neutral-700" />
      )}
    </button>
  );
}

export default function Footer() {
  return (
    <footer className="w-full border-t border-neutral-200 dark:border-neutral-900 bg-white/80 dark:bg-black/60 py-8 px-4 mt-auto">
      <div className="max-w-5xl mx-auto flex flex-col items-center justify-center text-center">
        {/* Navigation Links with Mobile-Safe Separators */}
        <div className="flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-5 gap-y-2 text-xs text-neutral-600 dark:text-neutral-400 mb-4 max-w-sm sm:max-w-none">
          <Link className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors" to="/pricing">Pricing</Link>
          <span className="hidden sm:inline text-neutral-300 dark:text-neutral-700">•</span>

          <Link className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors" to="/security">Security &amp; Trust</Link>
          <span className="hidden sm:inline text-neutral-300 dark:text-neutral-700">•</span>

          <Link className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors" to="/download">Download App</Link>
          <span className="hidden sm:inline text-neutral-300 dark:text-neutral-700">•</span>

          <Link className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors" to="/terms">Terms of Service</Link>
          <span className="hidden sm:inline text-neutral-300 dark:text-neutral-700">•</span>

          <Link className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors" to="/privacy">Privacy Policy</Link>
          <span className="hidden sm:inline text-neutral-300 dark:text-neutral-700">•</span>

          <Link className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors" to="/refund-policy">Refund Policy</Link>
          <span className="hidden sm:inline text-neutral-300 dark:text-neutral-700">•</span>

          <Link className="text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white transition-colors" to="/contact">Contact Us</Link>
        </div>

        {/* Copyright */}
        <p className="text-[11px] sm:text-xs text-neutral-600 dark:text-neutral-400">
          © 2026 CloudGuard. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
