import './polyfills'
import { Component, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { GoogleOAuthProvider } from '@react-oauth/google'
import { Capacitor } from '@capacitor/core'
import axios from 'axios'
import './index.css'
import App from './App.jsx'
import { ToastProvider } from './context/ToastContext'
import { DownloadProvider } from './context/DownloadContext'
import { UploadProvider } from './context/UploadContext'
import { API_BASE_URL } from './config'

const NATIVE_API_BASE = (import.meta.env.VITE_API_URL || 'https://api.cloudguard.site').replace(/\/+$/, '');

if (Capacitor.isNativePlatform()) {
  axios.defaults.baseURL = NATIVE_API_BASE;
}

// Ensure cross-origin Set-Cookie (cg_vault_session, cg_auth_token) from api.cloudguard.site is sent & received on all API requests
axios.defaults.withCredentials = true;

const isExternalStorageUrl = (urlStr = '') => {
  const s = String(urlStr || '');
  return (
    s.includes('X-Amz-Signature') ||
    s.includes('X-Amz-Algorithm') ||
    s.includes('AWSAccessKeyId') ||
    s.includes('files.cloudguard.site') ||
    s.includes('backblazeb2.com') ||
    s.includes('amazonaws.com')
  );
};

// Ensure credentials on every API request and strip Authorization headers on storage URLs or invalid placeholders
axios.interceptors.request.use((config) => {
  const fullUrl = config.baseURL && config.url && !/^https?:\/\//i.test(config.url)
    ? `${config.baseURL}${config.url}`
    : (config.url || '');
  if (isExternalStorageUrl(fullUrl)) {
    if (config.headers?.Authorization) delete config.headers.Authorization;
    if (config.headers?.authorization) delete config.headers.authorization;
    config.withCredentials = false;
    return config;
  }

  config.withCredentials = true;

  const authHeader = config.headers?.Authorization || config.headers?.authorization;
  if (typeof authHeader === 'string') {
    const trimmed = authHeader.trim();
    if (
      trimmed === 'Bearer' ||
      trimmed === 'Bearer null' ||
      trimmed === 'Bearer undefined' ||
      trimmed === 'Bearer cookie-session' ||
      trimmed.includes('cookie-session')
    ) {
      if (config.headers?.Authorization) delete config.headers.Authorization;
      if (config.headers?.authorization) delete config.headers.authorization;
    }
  }
  return config;
});

// Wrap native window.fetch to strip Authorization headers on external storage URLs and guarantee credentials on API calls
const originalFetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const isNative = Capacitor.isNativePlatform();
  let resolvedInput = input;
  const rawUrl = typeof input === 'string' ? input : input?.url || '';
  if (isNative && typeof input === 'string' && input.startsWith('/api/')) {
    resolvedInput = `${NATIVE_API_BASE}${input}`;
  }
  const url = typeof resolvedInput === 'string' ? resolvedInput : rawUrl;

  if (isExternalStorageUrl(url)) {
    const storageHeaders = new Headers(init.headers || (resolvedInput instanceof Request ? resolvedInput.headers : undefined));
    storageHeaders.delete('Authorization');
    storageHeaders.delete('authorization');
    const isCdnUrl = url.includes('files.cloudguard.site');
    const credentials = init.credentials ?? (isCdnUrl ? 'include' : 'omit');
    return originalFetch(resolvedInput, {
      ...init,
      credentials,
      headers: storageHeaders,
    });
  }

  const isApiCall =
    url.includes('/api/') ||
    url.startsWith('/api') ||
    url.includes('/api') ||
    url.includes('api.cloudguard.site') ||
    url === 'https://cloudguard.site' ||
    url.startsWith('https://cloudguard.site/') ||
    url === 'https://www.cloudguard.site' ||
    url.startsWith('https://www.cloudguard.site/') ||
    url.includes('localhost:5000') ||
    (API_BASE_URL && url.startsWith(API_BASE_URL));

  if (!isApiCall) return originalFetch(resolvedInput, init);

  const headers = new Headers(init.headers || (resolvedInput instanceof Request ? resolvedInput.headers : undefined));
  const authVal = headers.get('Authorization') || headers.get('authorization') || '';
  if (/^Bearer\s+(null|undefined|cookie-session|\[object Object\]|)$/i.test(authVal.trim())) {
    headers.delete('Authorization');
    headers.delete('authorization');
  }

  if (isNative && !headers.get('Authorization') && !headers.get('authorization')) {
    const nativeToken = localStorage.getItem('token') || sessionStorage.getItem('token');
    if (
      nativeToken &&
      nativeToken !== 'null' &&
      nativeToken !== 'undefined' &&
      nativeToken !== 'cookie-session'
    ) {
      headers.set('Authorization', `Bearer ${nativeToken}`);
    }
  }

  return originalFetch(resolvedInput, {
    ...init,
    credentials: init.credentials || 'include',
    headers,
  });
};

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

// Global PWA BeforeInstallPrompt Capture
window.__deferredPwaPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__deferredPwaPrompt = e;
  window.dispatchEvent(new CustomEvent('cloudguard:pwa-prompt-ready'));
});

window.addEventListener('appinstalled', () => {
  window.__deferredPwaPrompt = null;
  window.dispatchEvent(new CustomEvent('cloudguard:pwa-installed'));
});

// Service Worker Registration
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window.addEventListener === 'function') {
  window.addEventListener('load', () => {
    try {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('PWA Service Worker registration skipped:', err);
      });
    } catch (_) {}
  });
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('Root ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-zinc-800 bg-zinc-900/90 p-6 text-center shadow-2xl space-y-4">
            <h1 className="text-lg font-semibold text-white">Unable to render on this browser</h1>
            <p className="text-sm text-zinc-400">
              Your browser could not initialize this page cleanly. Try reloading or visiting CloudGuard in an updated browser.
            </p>
            <a
              href="https://cloudguard.site"
              className="inline-block rounded-lg bg-emerald-500 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400 transition-colors"
            >
              https://cloudguard.site
            </a>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <BrowserRouter>
        <ToastProvider>
          <DownloadProvider>
            <UploadProvider>
              <ErrorBoundary>
                <App />
              </ErrorBoundary>
            </UploadProvider>
          </DownloadProvider>
        </ToastProvider>
      </BrowserRouter>
    </GoogleOAuthProvider>
  </StrictMode>,
);

try {
  window.__cgBootSucceeded = true;
  var bootStyleEl = document.getElementById('cg-boot-base');
  if (bootStyleEl && bootStyleEl.parentNode) {
    bootStyleEl.parentNode.removeChild(bootStyleEl);
  }
} catch (_) {}
