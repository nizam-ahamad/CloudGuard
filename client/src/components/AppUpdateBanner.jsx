import React, { useEffect, useState } from 'react';
import { Download, Sparkles, ShieldAlert, X } from 'lucide-react';
import { API_BASE_URL } from '../config';

const CACHE_KEY = 'cg_app_version_cache_v1';
const CACHE_TTL_MS = 30 * 60 * 1000;

/**
 * Parse CloudGuardApp/x.y.z only on non-iOS devices (iOS PWAs self-update on reload).
 */
function getInstalledAndroidAppVersion() {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return null;
  const match = ua.match(/CloudGuardApp\/(\d+\.\d+\.\d+)/i);
  return match ? match[1] : null;
}

/**
 * Compare dotted semantic versions (e.g. "1.0.2" vs "1.1.0").
 */
function compareSemver(a, b) {
  const pa = String(a || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  return 0;
}

export default function AppUpdateBanner() {
  const [installedVersion] = useState(() => getInstalledAndroidAppVersion());
  const [versionData, setVersionData] = useState(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!installedVersion) return undefined;
    let isMounted = true;

    async function loadVersionMetadata() {
      try {
        const cachedRaw = sessionStorage.getItem(CACHE_KEY);
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          if (
            parsed &&
            parsed.data?.android?.latestVersion &&
            typeof parsed.cachedAt === 'number' &&
            Date.now() - parsed.cachedAt < CACHE_TTL_MS
          ) {
            if (isMounted) setVersionData(parsed.data);
            return;
          }
        }
      } catch (_) {
        // Ignore corrupt session cache
      }

      try {
        const res = await fetch(`${API_BASE_URL}/api/app/version`, {
          method: 'GET',
          credentials: 'omit',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.android?.latestVersion && isMounted) {
          setVersionData(data);
          try {
            sessionStorage.setItem(
              CACHE_KEY,
              JSON.stringify({ data, cachedAt: Date.now() })
            );
          } catch (_) {}
        }
      } catch (_) {
        // Fail silently if offline
      }
    }

    loadVersionMetadata();
    return () => {
      isMounted = false;
    };
  }, [installedVersion]);

  if (!installedVersion || !versionData?.android?.latestVersion) {
    return null;
  }

  const { android, releaseNotes = [] } = versionData;
  const hasUpdate = compareSemver(installedVersion, android.latestVersion) < 0;
  if (!hasUpdate) {
    return null;
  }

  const isForced =
    Boolean(android.forceUpdate) ||
    compareSemver(installedVersion, android.minSupportedVersion || '0.0.0') < 0;

  if (isForced) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Required CloudGuard App Update"
        className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overscroll-y-contain select-none"
      >
        <div className="w-full max-w-md rounded-2xl bg-[#111215] border border-zinc-800 p-6 shadow-2xl text-white space-y-5">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold tracking-tight text-white">
                Update Required (v{android.latestVersion})
              </h2>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                Your installed CloudGuard Android app (v{installedVersion}) is out of date and needs an update to continue securely.
              </p>
            </div>
          </div>

          {Array.isArray(releaseNotes) && releaseNotes.length > 0 && (
            <ul className="rounded-xl bg-zinc-900/80 border border-zinc-800 p-3.5 space-y-2 text-xs text-zinc-300">
              {releaseNotes.slice(0, 3).map((note, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          )}

          <a
            href={android.installUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm transition-colors shadow-lg shadow-emerald-500/20"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Update Now ({android.fileSize || 'APK'})</span>
          </a>
        </div>
      </div>
    );
  }

  if (dismissed) {
    return null;
  }

  return (
    <div
      role="status"
      className="fixed bottom-20 sm:bottom-6 inset-x-3 sm:inset-x-auto sm:right-6 sm:w-[380px] z-40 rounded-2xl bg-[#111215]/95 border border-zinc-800 shadow-2xl p-3.5 text-white backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm font-semibold text-white truncate">
              Update Available (v{android.latestVersion})
            </p>
            <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
              Installed: v{installedVersion} • {android.fileSize || 'New Android APK ready'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss update notification"
          title="Later"
          className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          Later
        </button>
        <a
          href={android.installUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-semibold transition-colors shadow-sm"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>Update Now</span>
        </a>
      </div>
    </div>
  );
}
