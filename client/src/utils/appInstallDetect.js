/**
 * Shared environment detection helpers for native Android app, installed iOS/desktop PWA,
 * and mobile web browser visitors.
 */

export function isInstalledAppEnvironment() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/CloudGuardApp\//i.test(ua)) return true;
  if (typeof window !== 'undefined') {
    if (window.matchMedia?.('(display-mode: standalone)')?.matches) return true;
    if (window.navigator?.standalone === true) return true;
  }
  return false;
}

export function isMobileWebVisitor() {
  if (typeof navigator === 'undefined') return false;
  if (isInstalledAppEnvironment()) return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}
