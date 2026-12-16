import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Routes, Route, Navigate, useSearchParams, useLocation, useNavigate, NavLink, Link } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import axios from 'axios';
import JSZip from 'jszip';
import ResetPassword from './ResetPassword';
import CloudGuardLogo from './CloudGuardLogo';
import PasswordInput from './PasswordInput';
import OTPVerification from './OTPVerification';
import { useToast } from './context/ToastContext';
import MoveModal from './components/MoveModal';
import FolderDetailsModal from './components/FolderDetailsModal';
import FileDetailsModal from './components/FileDetailsModal';
import FilePreviewModal, { HeicPreviewImage } from './components/FilePreviewModal';
import MobilePdfViewer from './components/MobilePdfViewer';
import DeleteConfirmModal from './components/DeleteConfirmModal';
import ProfileSettings from './components/ProfileSettings';
import ShareModal from './components/ShareModal';
import ZipArchivePreview from './components/ZipArchivePreview';
import CookieConsent from './components/CookieConsent';
import GoogleAnalytics from './components/GoogleAnalytics';
import RouteSeo from './components/RouteSeo';
import QuotaUpgradeModal from './components/QuotaUpgradeModal';
import StorageCleanerModal from './components/StorageCleanerModal';
import RequestFilesModal from './components/RequestFilesModal';
import BinView from './components/BinView';
import FileGridCard from './components/FileGridCard';
import { loadMediaThumbnails, getMediaThumbnail, getPdfjs, pdfThumbnailCache } from './utils/cardPreviewGenerator';
import LandingPage from './pages/LandingPage';
import AuthPage from './pages/AuthPage';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';
import SecurityTrust from './pages/SecurityTrust';
import Pricing from './pages/Pricing';
import RefundPolicy from './pages/RefundPolicy';
import ContactUs from './pages/ContactUs';
import DownloadApp from './pages/DownloadApp';
import AppUpdateBanner from './components/AppUpdateBanner';
import MobileAppPrompt from './components/MobileAppPrompt';
import { isInstalledAppEnvironment } from './utils/appInstallDetect';
import AdminMonitor from './pages/AdminMonitor';
import PublicShareView from './pages/PublicShareView';
import PublicDropView from './pages/PublicDropView';
import PhotosView, { invalidatePhotosCache } from './pages/PhotosView';
import SubscriptionAlertBanner from './components/SubscriptionAlertBanner';
import StorageQuotaBanner from './components/StorageQuotaBanner';
import { TrialBanner, SidebarUpgradeCard } from './components/TrialBanner';
import { computeSHA256 } from './pages/Dashboard';
import { generateMediaThumbnail } from './utils/thumbnailHelper';
import { 
  downloadSingleFileWithProgress, 
  downloadBatchZipWithProgress 
} from './utils/downloadHelper';
import { HeaderDownloadButton, useDownload } from './context/DownloadContext';
import { HeaderUploadButton, useUpload, UploadProvider } from './context/UploadContext';
import {
  NotificationProvider,
  DesktopHeaderNotificationButton,
  NotificationFeedList,
  useNotifications,
} from './context/NotificationContext';
import { getCachedAccessUrl, fetchAccessUrl, prefetchAccessUrl, evictCachedAccessUrl } from './utils/accessUrlCache';
import { Folder, FolderInput, X, Search, MoreVertical, Pencil, Info, LayoutGrid, List, Check, Trash2, Image, Play, ChevronLeft, ChevronRight, Download, Clock, UploadCloud, FolderPlus, Menu, Sun, Moon, Loader2, FileText, ChevronDown, FileUp, FolderUp, ArrowUp, ArrowDown, ShieldCheck, Users, Share2, Lock, Sparkles, Smartphone } from 'lucide-react';
import { extractDroppedItems, createFolderHierarchy } from './utils/folderUpload';

import { API_BASE_URL } from "./config";

const BROWSER_ZIP_LIMIT = 300 * 1024 * 1024; // Must match downloadHelper.js 300 MB ZIP threshold
const isSequentialDownloadBatch = (items = [], totalBytes = 0) =>
  totalBytes >= BROWSER_ZIP_LIMIT || items.some((f) => (Number(f.size) || 0) >= BROWSER_ZIP_LIMIT);

/**
 * Read-only PDF Page-1 Card Preview for "Shared with me" cards using direct Backblaze B2 previewUrl
 */
function SharedPdfCardPreview({ file, fileName }) {
  const fileId = file?._id ? String(file._id) : null;
  const [thumbUrl, setThumbUrl] = useState(() => (fileId ? pdfThumbnailCache.get(fileId) || null : null));

  useEffect(() => {
    if (!fileId || !file?.previewUrl || thumbUrl) return;
    if (Number(file?.size || 0) > 15 * 1024 * 1024) return;

    let isMounted = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    (async () => {
      try {
        const res = await fetch(file.previewUrl, { signal: controller?.signal });
        if (!res.ok) return;
        const arrayBuffer = await res.arrayBuffer();
        if (!isMounted) return;

        const pdfjsLib = await getPdfjs();
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
        const page = await pdf.getPage(1);
        const unscaled = page.getViewport({ scale: 1 });
        const scale = Math.min(0.8, Math.max(0.6, 320 / (unscaled.width || 595)));
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;
        let dataUrl = null;
        try {
          dataUrl = canvas.toDataURL('image/webp', 0.8);
        } catch (_) {}
        if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
          try {
            dataUrl = canvas.toDataURL('image/png');
          } catch (_) {}
        }

        try {
          page.cleanup();
          pdf.destroy();
        } catch (_) {}

        if (dataUrl && isMounted) {
          pdfThumbnailCache.set(fileId, dataUrl);
          setThumbUrl(dataUrl);
        }
      } catch (_) {}
    })();

    return () => {
      isMounted = false;
      controller?.abort();
    };
  }, [fileId, file?.previewUrl, file?.size, thumbUrl]);

  return (
    <div className="relative w-full h-full flex items-center justify-center">
      {thumbUrl ? (
        <>
          <img
            src={thumbUrl}
            alt={fileName}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
          />
          <div className="absolute top-2 left-2 z-10 pointer-events-none">
            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider leading-none uppercase bg-red-500 text-white shadow-sm">
              PDF
            </span>
          </div>
        </>
      ) : (
        <div className="w-20 sm:w-24 h-24 sm:h-28 bg-white dark:bg-[#1c1d20] rounded-md shadow-sm border border-neutral-200/90 dark:border-neutral-700/80 p-2 sm:p-2.5 flex flex-col justify-between select-none">
          <div className="flex items-center justify-between">
            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wider leading-none uppercase bg-red-500 text-white">
              PDF
            </span>
            <div className="w-2 h-2 rounded-bl bg-neutral-200 dark:bg-neutral-700/80" />
          </div>
          <div className="space-y-1.5 my-auto px-0.5">
            <div className="h-1.5 w-full bg-neutral-200 dark:bg-neutral-700/70 rounded-full" />
            <div className="h-1.5 w-4/5 bg-neutral-200 dark:bg-neutral-700/70 rounded-full" />
            <div className="h-1.5 w-3/5 bg-neutral-200 dark:bg-neutral-700/70 rounded-full" />
          </div>
          <div className="flex items-center justify-between pt-1 border-t border-neutral-100 dark:border-neutral-800">
            <div className="h-1 w-8 bg-neutral-200 dark:bg-neutral-700/60 rounded-full" />
            <span className="text-[9px] font-mono text-neutral-400 dark:text-neutral-500 uppercase">pdf</span>
          </div>
        </div>
      )}
    </div>
  );
}

// Module-level storage cache to persist storage meter state across tab navigation
let globalStorageStatsCache = null;

// Global axios defaults & request interceptor to attach valid tokens, guarantee withCredentials, and strip invalid Authorization headers
if (Capacitor.isNativePlatform()) {
  axios.defaults.baseURL = import.meta.env.VITE_API_URL || 'https://api.cloudguard.site';
}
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

const TEXT_PREVIEW_EXTENSIONS = new Set([
  'txt', 'md', 'json', 'js', 'jsx', 'ts', 'tsx', 'html', 'css',
  'py', 'java', 'c', 'cpp', 'log', 'xml', 'yaml', 'yml', 'csv',
]);

async function fetchTextPreviewContent(url) {
  const isPresignedOrExternal =
    url.includes('X-Amz-Signature') ||
    url.includes('X-Amz-Algorithm') ||
    url.includes('AWSAccessKeyId') ||
    isExternalStorageUrl(url);
  const isCdnUrl = url.includes('files.cloudguard.site');

  // External presigned storage URLs (B2/S3) require unauthenticated GET with credentials omitted.
  // files.cloudguard.site CDN worker validates cg_vault_session cookie (never Authorization header),
  // falling back to credentials: 'omit' if edge cookies are blocked.
  let res = await window.fetch(url, {
    method: 'GET',
    credentials: isCdnUrl ? 'include' : (isPresignedOrExternal ? 'omit' : 'same-origin'),
  });
  if (!res.ok && isCdnUrl) {
    res = await window.fetch(url, { method: 'GET', credentials: 'omit' });
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return await res.text();
}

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
  const storedToken = localStorage.getItem('token') || sessionStorage.getItem('token');
  if (
    storedToken &&
    storedToken !== 'null' &&
    storedToken !== 'undefined' &&
    storedToken !== 'cookie-session' &&
    !config.headers?.Authorization &&
    !config.headers?.authorization
  ) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${storedToken}`;
  }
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

// Global 401 Interceptor to Stop Request Spam & Redirect
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    const requestUrl = error.config?.url || '';
    const isNonSessionRoute =
      requestUrl.includes('/api/auth/') ||
      requestUrl.includes('storage-stats') ||
      requestUrl.includes('/api/notifications') ||
      requestUrl.includes('/api/payments/') ||
      requestUrl.includes('/api/shares/public/') ||
      requestUrl.includes('/api/drops/public/');

    // Never force redirect to /login if the error originated from auth, stats, notifications, or payments routes
    if (error.response?.status === 401 && !isNonSessionRoute) {
      console.error('[Auth Redirect Trigger]', {
        source: 'axios.interceptors.response',
        status: error.response?.status,
        url: requestUrl,
      });
      localStorage.removeItem('cg_session_active');
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      sessionStorage.removeItem('token');
      sessionStorage.removeItem('user');
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login?expired=true';
      }
    }

    return Promise.reject(error);
  }
);

// Safely format Authorization header without sending Bearer null, undefined, or cookie-session
export const getAuthHeaders = (tok) => {
  if (tok && tok !== 'cookie-session' && tok !== 'null' && tok !== 'undefined') {
    return { Authorization: `Bearer ${tok}` };
  }
  return {};
};

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(error) { return { hasError: true }; }
  componentDidCatch(error, errorInfo) { console.error("ErrorBoundary caught an error", error, errorInfo); }
  render() {
    if (this.state.hasError) return <tr className="block md:table-row"><td colSpan="6" className="py-4 text-center text-red-500">Error rendering file item.</td></tr>;
    return this.props.children; 
  }
}

// Module-level safe 25-minute signed-URL cache for direct file access
const ACCESS_URL_CACHE_TTL = 25 * 60 * 1000; // 25 minutes
const accessUrlCache = new Map(); // fileId -> { url: string, expiresAt: number }

export const getCachedFileAccessUrl = (fileId) => {
  if (!fileId) return null;
  const idStr = String(fileId);
  const entry = accessUrlCache.get(idStr);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.url;
  }
  if (entry) {
    accessUrlCache.delete(idStr);
  }
  return null;
};

export const setCachedFileAccessUrl = (fileId, url) => {
  if (!fileId || !url) return;
  accessUrlCache.set(String(fileId), {
    url,
    expiresAt: Date.now() + ACCESS_URL_CACHE_TTL,
  });
};

/**
 * Clean In-Modal .docx Document Preview
 * Unzips word/document.xml with JSZip and renders structured paragraphs, headings, and tables.
 */
function DocxPreviewModal(props) {
  const isOpen = props.isOpen !== undefined ? props.isOpen : Boolean(props.previewFile);
  if (!isOpen || !props.previewFile) return null;
  return <DocxPreviewModalInner {...props} />;
}

function DocxPreviewModalInner({ previewFile, previewUrl, closePreview, handleDownload, token }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [blocks, setBlocks] = useState([]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && closePreview) {
        closePreview();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closePreview]);

  useEffect(() => {
    if (!previewFile) return;

    let isMounted = true;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    setLoading(true);
    setError(null);
    setBlocks([]);

    (async () => {
      try {
        const fileId = previewFile._id || previewFile.id;
        const url = previewUrl || (fileId ? await fetchAccessUrl(fileId, token) : null);
        if (!url) throw new Error('Could not resolve file access URL');

        const response = await fetch(url, {
          signal: controller?.signal,
          credentials: 'include',
        });
        if (!response.ok) throw new Error(`HTTP error ${response.status}`);
        const arrayBuffer = await response.arrayBuffer();
        if (!isMounted) return;

        const zip = await JSZip.loadAsync(arrayBuffer);
        const docXmlFile = zip.file('word/document.xml');
        if (!docXmlFile) throw new Error('No word/document.xml found');

        const xmlString = await docXmlFile.async('text');
        if (!isMounted) return;

        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(xmlString, 'text/xml');
        if (xmlDoc.getElementsByTagName('parsererror').length > 0) {
          throw new Error('XML parsing failed');
        }

        const body = xmlDoc.getElementsByTagName('w:body')[0] || xmlDoc.documentElement;
        const extracted = [];

        function getTextContent(node) {
          const textNodes = node.getElementsByTagName('w:t');
          if (textNodes.length > 0) {
            let str = '';
            for (let i = 0; i < textNodes.length; i++) {
              str += textNodes[i].textContent || '';
            }
            return str;
          }
          return node.textContent || '';
        }

        function walk(node) {
          if (!node || !node.children) return;
          for (let i = 0; i < node.children.length; i++) {
            const child = node.children[i];
            const tag = (child.localName || child.nodeName || '').replace(/^.*:/, '');

            if (tag === 'p') {
              const pStyle = child.getElementsByTagName('w:pStyle')[0] || child.getElementsByTagName('pStyle')[0];
              const styleVal = (pStyle?.getAttribute('w:val') || pStyle?.getAttribute('val') || '').trim();
              const isHeading = /heading/i.test(styleVal) || /^Title$/i.test(styleVal) || /^Subtitle$/i.test(styleVal);
              const text = getTextContent(child).trim();
              if (text) {
                extracted.push({
                  type: isHeading ? 'heading' : 'paragraph',
                  style: styleVal,
                  text,
                });
              }
            } else if (tag === 'tbl') {
              const rows = child.getElementsByTagName('w:tr');
              const tableRows = [];
              for (let r = 0; r < rows.length; r++) {
                const cells = rows[r].getElementsByTagName('w:tc');
                const rowCells = [];
                for (let c = 0; c < cells.length; c++) {
                  rowCells.push(getTextContent(cells[c]).trim());
                }
                if (rowCells.some((cell) => cell.length > 0)) {
                  tableRows.push(rowCells);
                }
              }
              if (tableRows.length > 0) {
                extracted.push({
                  type: 'table',
                  rows: tableRows,
                });
              }
            } else if (tag === 'sdt') {
              const content = child.getElementsByTagName('w:sdtContent')[0] || child.getElementsByTagName('sdtContent')[0] || child;
              walk(content);
            }
          }
        }

        walk(body);
        if (isMounted) {
          setBlocks(extracted);
          setLoading(false);
        }
      } catch (err) {
        if (controller?.signal?.aborted) return;
        if (isMounted) {
          setError(err?.message || 'Failed to parse document');
          setLoading(false);
        }
      }
    })();

    return () => {
      isMounted = false;
      controller?.abort();
    };
  }, [previewFile, previewUrl, token]);

  if (!previewFile) return null;

  return (
    <div
      className="fixed inset-0 z-50 w-screen max-w-full overflow-x-hidden flex items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-xl p-2 sm:p-4 animate-enter select-none overscroll-y-contain"
      onClick={closePreview}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl text-neutral-900 dark:text-neutral-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 w-full max-w-full px-3 sm:px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            <span className="material-symbols-outlined text-blue-600 dark:text-blue-400 text-[20px] shrink-0">description</span>
            <span
              className="block min-w-0 flex-1 truncate text-sm sm:text-base font-medium text-neutral-900 dark:text-white"
              title={previewFile.originalName || previewFile.name}
            >
              {previewFile.originalName || previewFile.name}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleDownload && handleDownload(previewFile)}
              className="p-2 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-700 hover:text-neutral-900 border border-neutral-200 dark:bg-neutral-800/80 dark:hover:bg-neutral-700 dark:text-neutral-200 dark:hover:text-white dark:border-neutral-700/50 transition-colors cursor-pointer shrink-0"
              title="Download File"
              aria-label="Download File"
            >
              <Download className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </button>
            <button
              type="button"
              onClick={closePreview}
              className="p-2 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-700 hover:text-neutral-900 border border-neutral-200 dark:bg-neutral-800/80 dark:hover:bg-neutral-700 dark:text-neutral-200 dark:hover:text-white dark:border-neutral-700/50 transition-colors cursor-pointer shrink-0"
              title="Close"
              aria-label="Close"
            >
              <X className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </button>
          </div>
        </div>

        {/* Body Container */}
        <div className="relative flex-1 overflow-y-auto overscroll-y-contain bg-neutral-100/90 dark:bg-neutral-950 p-4 sm:p-6 flex justify-center items-start">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-br from-neutral-100 via-white to-neutral-200/80 dark:from-white/5 dark:via-neutral-900/60 dark:to-black/80 backdrop-blur-md pointer-events-none select-none"
          />
          {loading ? (
            <div className="relative z-10 flex flex-col items-center justify-center py-12 gap-3 text-neutral-700 dark:text-neutral-200 my-auto">
              <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
              <span className="text-xs sm:text-sm font-medium">Parsing Word document...</span>
            </div>
          ) : error ? (
            <div className="relative z-10 bg-white/90 dark:bg-neutral-900/90 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 rounded-2xl flex flex-col items-center gap-3 text-center max-w-md p-6 my-auto shadow-xl">
              <span className="material-symbols-outlined text-4xl text-neutral-500 dark:text-neutral-400">visibility_off</span>
              <p className="font-medium text-sm">Preview not available for this file type.</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">The document may be password-protected, encrypted, or malformed. Download the file to view it in Microsoft Word.</p>
            </div>
          ) : (
            <div className="relative z-10 w-full max-w-3xl mx-auto rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-5 sm:p-8 text-neutral-900 dark:text-neutral-100 shadow-xl space-y-3 text-sm leading-relaxed select-text">
              {blocks.length === 0 ? (
                <div className="text-center py-12 text-neutral-400">
                  <p className="text-sm">This Word document is empty.</p>
                </div>
              ) : (
                blocks.map((block, index) => {
                  if (block.type === 'heading') {
                    return (
                      <h4
                        key={index}
                        className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white pt-3 pb-1 border-b border-neutral-200/60 dark:border-neutral-800/60"
                      >
                        {block.text}
                      </h4>
                    );
                  }
                  if (block.type === 'table') {
                    return (
                      <div key={index} className="overflow-x-auto my-3 rounded-lg border border-neutral-200 dark:border-neutral-700/80">
                        <table className="min-w-full divide-y divide-neutral-200 dark:divide-neutral-700 text-xs sm:text-sm">
                          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800 bg-white dark:bg-neutral-900">
                            {block.rows.map((row, rIdx) => (
                              <tr key={rIdx} className={rIdx === 0 ? 'bg-neutral-50 dark:bg-neutral-800/50 font-semibold' : ''}>
                                {row.map((cell, cIdx) => (
                                  <td key={cIdx} className="px-3 py-2 border-r last:border-r-0 border-neutral-200 dark:border-neutral-700/80">
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  }
                  return (
                    <p key={index} className="text-neutral-800 dark:text-neutral-200 leading-relaxed text-sm sm:text-base">
                      {block.text}
                    </p>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Isolated lightbox <video> player so parent polling or hover state changes never reset Chrome's media buffer mid-stream.
 */
const MemoizedLightboxVideo = React.memo(
  function MemoizedLightboxVideo({ src, poster, className, crossOrigin, onReady, onError }) {
    const videoRef = useRef(null);

    useEffect(() => {
      const videoEl = videoRef.current;
      return () => {
        if (videoEl) {
          try {
            videoEl.pause();
            videoEl.removeAttribute('src');
            videoEl.load();
          } catch (_) {}
        }
      };
    }, [src]);

    return (
      <video
        ref={videoRef}
        src={src}
        poster={poster || undefined}
        controls
        playsInline
        preload="auto"
        crossOrigin={crossOrigin}
        onLoadedData={(e) => {
          onReady?.();
          const p = e.currentTarget.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }}
        onCanPlay={() => onReady?.()}
        onPlaying={() => onReady?.()}
        onError={onError}
        className={className}
      >
        Your browser does not support the video tag.
      </video>
    );
  },
  (prev, next) => prev.src === next.src && prev.poster === next.poster
);

/**
 * Unified Media & Document File Preview Modal for My Files, Recents, and Bin
 * Matches PhotosView.jsx mobile header geometry, pinned controls, blurred video posters, and single loader.
 */
function UnifiedFilePreviewModal(props) {
  const activeFile = props.previewFile || props.file;
  const isOpen = props.isOpen !== undefined ? props.isOpen : Boolean(activeFile);
  if (!isOpen || !activeFile) return null;
  return <UnifiedFilePreviewModalInner {...props} previewFile={activeFile} />;
}

function UnifiedFilePreviewModalInner({ previewFile, previewUrl, previewText, closePreview, handleDownload }) {
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [isVideoLoading, setIsVideoLoading] = useState(true);
  const [videoError, setVideoError] = useState(false);

  const fileExt = (previewFile.type || (previewFile.name || '').split('.').pop() || '').toLowerCase();
  const isVideo = Boolean(
    previewFile.mimeType?.startsWith('video/') ||
    previewFile.mimetype?.startsWith('video/') ||
    ['mp4', 'webm', 'ogg', 'mov', 'mkv', 'avi', 'flv', 'wmv', 'm4v', '3gp'].includes(fileExt)
  );
  const isImage = Boolean(
    previewFile.mimeType?.startsWith('image/') ||
    previewFile.mimetype?.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico', 'heic', 'heif'].includes(fileExt)
  );
  const isHeic = fileExt === 'heic' || fileExt === 'heif' || previewFile?.mimeType === 'image/heic' || previewFile?.mimeType === 'image/heif';
  const isPdf = fileExt === 'pdf' || previewFile?.mimeType === 'application/pdf';
  const isMobileViewport = typeof window !== 'undefined' && (window.innerWidth < 768 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
  const isAudio = Boolean(
    previewFile?.mimeType?.startsWith('audio/') ||
    previewFile?.mimetype?.startsWith('audio/') ||
    ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(fileExt)
  );
  const isText = ['txt', 'md', 'json', 'js', 'jsx', 'ts', 'tsx', 'html', 'css', 'py', 'java', 'c', 'cpp', 'log', 'xml', 'yaml', 'yml'].includes(fileExt);
  const isZipFile = Boolean(
    fileExt === 'zip' ||
    previewFile?.mimeType === 'application/zip' ||
    previewFile?.mimeType === 'application/x-zip-compressed' ||
    previewFile?.mimetype === 'application/zip' ||
    previewFile?.mimetype === 'application/x-zip-compressed'
  );

  const displayThumbnail = previewFile.thumbnailUrl || previewFile.thumbnail || null;
  const targetUrl = previewUrl || previewFile.url || previewFile.accessUrl || previewFile.downloadUrl || '';
  const ambientBlurSrc = displayThumbnail || (isImage && !isHeic && targetUrl ? targetUrl : null);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  useEffect(() => {
    setMediaLoaded(false);
    setIsVideoLoading(true);
    setVideoError(false);
  }, [previewFile?._id || previewFile?.id, targetUrl]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && closePreview) {
        closePreview();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closePreview]);

  return (
    <div
      className="fixed inset-0 z-50 w-screen max-w-full overflow-x-hidden flex items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-xl p-2 sm:p-4 animate-enter select-none overscroll-y-contain"
      onClick={closePreview}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl text-neutral-900 dark:text-neutral-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header Bar */}
        <div className="flex items-center justify-between gap-2 sm:gap-3 w-full max-w-full px-3 sm:px-4 py-3 border-b border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
            {isVideo ? (
              <span className="material-symbols-outlined text-amber-600 dark:text-amber-400 text-[20px] shrink-0">movie</span>
            ) : isImage ? (
              <span className="material-symbols-outlined text-blue-600 dark:text-blue-400 text-[20px] shrink-0">image</span>
            ) : isPdf ? (
              <span className="material-symbols-outlined text-red-600 dark:text-red-400 text-[20px] shrink-0">picture_as_pdf</span>
            ) : isAudio ? (
              <span className="material-symbols-outlined text-emerald-600 dark:text-emerald-400 text-[20px] shrink-0">music_note</span>
            ) : isZipFile ? (
              <span className="material-symbols-outlined text-amber-600 dark:text-amber-400 text-[20px] shrink-0">folder_zip</span>
            ) : (
              <span className="material-symbols-outlined text-neutral-500 dark:text-neutral-400 text-[20px] shrink-0">description</span>
            )}
            <span
              className="block min-w-0 flex-1 truncate text-sm sm:text-base font-medium text-neutral-900 dark:text-white"
              title={previewFile.originalName || previewFile.name}
            >
              {previewFile.originalName || previewFile.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleDownload && handleDownload(previewFile)}
              title="Download File"
              aria-label="Download File"
              className="p-2 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-700 hover:text-neutral-900 border border-neutral-200 dark:bg-neutral-800/80 dark:hover:bg-neutral-700 dark:text-neutral-200 dark:hover:text-white dark:border-neutral-700/50 transition-colors cursor-pointer shrink-0"
            >
              <Download className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </button>
            <button
              type="button"
              onClick={closePreview}
              title="Close"
              aria-label="Close"
              className="p-2 rounded-full bg-neutral-100 hover:bg-neutral-200 text-neutral-700 hover:text-neutral-900 border border-neutral-200 dark:bg-neutral-800/80 dark:hover:bg-neutral-700 dark:text-neutral-200 dark:hover:text-white dark:border-neutral-700/50 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </button>
          </div>
        </div>

        {/* Media Viewport Container */}
        <div className="relative flex-1 overflow-hidden bg-neutral-100/90 dark:bg-neutral-950 p-2 sm:p-4 flex items-center justify-center min-h-[300px]">
          {ambientBlurSrc ? (
            <>
              <img
                src={ambientBlurSrc}
                alt=""
                aria-hidden="true"
                crossOrigin={typeof ambientBlurSrc === 'string' && (ambientBlurSrc.startsWith('https://files.cloudguard.site') || ambientBlurSrc.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                className="absolute inset-0 w-full h-full object-cover scale-110 blur-2xl opacity-25 dark:opacity-35 pointer-events-none select-none"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-white/35 dark:bg-black/35 pointer-events-none select-none"
              />
            </>
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-br from-neutral-100 via-white to-neutral-200/80 dark:from-white/5 dark:via-neutral-900/60 dark:to-black/80 backdrop-blur-md pointer-events-none select-none"
            />
          )}

          {isVideo ? (
            <div className="relative z-10 flex items-center justify-center w-full h-full max-h-[75vh]">
              {videoError ? (
                <div className="relative z-10 max-w-sm w-full mx-auto rounded-2xl bg-white/90 dark:bg-neutral-900/90 backdrop-blur-xl border border-neutral-200 dark:border-neutral-800 p-6 text-center shadow-2xl flex flex-col items-center gap-3 text-neutral-800 dark:text-neutral-200">
                  <span className="material-symbols-outlined text-4xl text-amber-500 dark:text-amber-400">videocam_off</span>
                  <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                    This video format couldn&apos;t stream inline
                  </p>
                  {typeof handleDownload === 'function' && (
                    <button
                      type="button"
                      onClick={() => handleDownload(previewFile)}
                      className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Video</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="relative flex items-center justify-center w-full h-full">
                  {targetUrl && (
                    <MemoizedLightboxVideo
                      key={targetUrl}
                      src={targetUrl}
                      poster={displayThumbnail || undefined}
                      crossOrigin={typeof targetUrl === 'string' && (targetUrl.startsWith('https://files.cloudguard.site') || targetUrl.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                      onReady={() => {
                        setIsVideoLoading(false);
                        setVideoError(false);
                      }}
                      onError={() => {
                        setIsVideoLoading(false);
                        setVideoError(true);
                      }}
                      className="max-h-[75vh] w-auto max-w-full rounded-lg shadow-2xl bg-black relative z-10"
                    />
                  )}

                  {isVideoLoading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-700 dark:text-neutral-200 gap-2 pointer-events-none z-20">
                      <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                      <span className="text-xs font-medium drop-shadow">Loading video...</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : isHeic ? (
            <div className="relative z-10 flex items-center justify-center w-full h-full max-h-[75vh]">
              {!mediaLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-700 dark:text-neutral-200 gap-2 z-20 pointer-events-none">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                  <span className="text-xs font-medium">Loading high-resolution photo...</span>
                </div>
              )}
              <HeicPreviewImage
                key={previewFile._id || previewFile.id}
                fileId={previewFile._id || previewFile.id}
                file={previewFile}
                src={targetUrl}
                alt={previewFile.name}
                className="max-w-full max-h-[75vh] object-contain shadow-sm rounded-lg"
                fallbackUrl={displayThumbnail}
                onLoad={() => setMediaLoaded(true)}
              />
            </div>
          ) : isImage ? (
            <div className="relative z-10 flex items-center justify-center w-full h-full max-h-[75vh]">
              {!mediaLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-700 dark:text-neutral-200 gap-2 z-20 pointer-events-none">
                  <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                  <span className="text-xs font-medium">Loading image...</span>
                </div>
              )}

              {targetUrl && (
                <img
                  src={targetUrl}
                  alt={previewFile.name}
                  loading="lazy"
                  decoding="async"
                  crossOrigin={typeof targetUrl === 'string' && (targetUrl.startsWith('https://files.cloudguard.site') || targetUrl.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                  onLoad={() => setMediaLoaded(true)}
                  onError={() => setMediaLoaded(true)}
                  className={`max-w-full max-h-[75vh] object-contain shadow-sm rounded-lg transition-opacity duration-300 relative z-10 ${
                    mediaLoaded ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              )}
            </div>
          ) : isPdf ? (
            <div className="w-full h-[75vh] relative z-10 flex items-center justify-center">
              {isMobileViewport ? (
                <MobilePdfViewer
                  url={targetUrl}
                  fileName={previewFile.originalName || previewFile.name}
                  onDownload={() => handleDownload && handleDownload(previewFile)}
                />
              ) : (
                <>
                  {!mediaLoaded && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-700 dark:text-neutral-200 gap-2 pointer-events-none">
                      <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                      <span className="text-xs font-medium">Loading document...</span>
                    </div>
                  )}
                  {targetUrl && (
                    <iframe
                      src={targetUrl}
                      onLoad={() => setMediaLoaded(true)}
                      className="w-full h-full border-0 rounded-lg bg-white relative z-10"
                      title="PDF Preview"
                    />
                  )}
                </>
              )}
            </div>
          ) : isText ? (
            <pre className="relative z-10 w-full h-full max-h-[75vh] text-left bg-white dark:bg-neutral-950 text-neutral-800 dark:text-neutral-200 p-6 rounded-lg overflow-auto overscroll-y-contain text-sm font-mono whitespace-pre-wrap shadow-inner border border-neutral-200 dark:border-neutral-800">
              {previewText || 'Loading preview...'}
            </pre>
          ) : isAudio ? (
            <div className="relative z-10 w-full max-w-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 shadow-xl flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-3xl">music_note</span>
              </div>
              <div className="max-w-full px-2">
                <h4 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-white truncate" title={previewFile.name}>
                  {previewFile.name}
                </h4>
              </div>
              <audio
                controls
                autoPlay
                preload="metadata"
                src={targetUrl}
                crossOrigin={typeof targetUrl === 'string' && (targetUrl.startsWith('https://files.cloudguard.site') || targetUrl.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                className="w-full max-w-md"
              />
            </div>
          ) : isZipFile ? (
            <ZipArchivePreview
              fileId={previewFile._id || previewFile.id}
              fileName={previewFile.originalName || previewFile.name}
              fileSize={previewFile.size}
              fileUrl={targetUrl}
              onDownloadFull={() => handleDownload && handleDownload(previewFile)}
            />
          ) : (
            <div className="relative z-10 bg-white/90 dark:bg-neutral-900/90 border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 rounded-2xl flex flex-col items-center gap-3 p-8 text-center shadow-xl">
              <span className="material-symbols-outlined text-4xl text-neutral-500 dark:text-neutral-400">visibility_off</span>
              <p className="text-sm">Preview not available for this file type.</p>
              <button
                type="button"
                onClick={() => handleDownload && handleDownload(previewFile)}
                className="mt-2 px-4 py-2 rounded-lg bg-primary text-white text-xs font-medium hover:bg-primary/90 transition-colors cursor-pointer"
              >
                Download to view
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AuthenticatedLoginRedirect() {
  const [searchParams] = useSearchParams();
  const rawRedirect = searchParams.get('redirect');
  const plan = searchParams.get('plan');
  const cycle = searchParams.get('cycle');

  let dest = '/dashboard';
  if (rawRedirect && rawRedirect.startsWith('/') && !rawRedirect.startsWith('//')) {
    dest = rawRedirect;
    const extraParams = new URLSearchParams();
    if (plan) extraParams.set('plan', plan);
    if (cycle) extraParams.set('cycle', cycle);
    const extraStr = extraParams.toString();
    if (extraStr) {
      dest += (dest.includes('?') ? '&' : '?') + extraStr;
    }
  }

  return <Navigate to={dest} replace />;
}

function AppContent() {
  const toast = useToast();
  const { triggerDownload, startDownload, runTrackedDownload } = useDownload();
  const { unreadCount, refreshNotifications, clearNotifications } = useNotifications();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isLoading, setIsLoading] = useState(true);


  useEffect(() => {
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        setTimeout(() => setIsLoading(false), 300);
      });
    } else {
      setTimeout(() => setIsLoading(false), 300);
    }
  }, []);
  const [theme, setTheme] = useState(() => {
    const savedTheme = localStorage.getItem('theme');
    if (savedTheme) return savedTheme;
    return 'dark';
  });

  useEffect(() => {
    const root = window.document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('theme', theme);
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('cloudguard:theme-changed', { detail: theme }));
  }, [theme]);

  useEffect(() => {
    const syncTheme = (e) => {
      if (e?.type === 'cloudguard:theme-changed' && (e.detail === 'light' || e.detail === 'dark')) {
        setTheme((prev) => (prev === e.detail ? prev : e.detail));
      } else if (e?.type === 'storage' && e.key === 'theme' && (e.newValue === 'light' || e.newValue === 'dark')) {
        setTheme((prev) => (prev === e.newValue ? prev : e.newValue));
      }
    };
    window.addEventListener('cloudguard:theme-changed', syncTheme);
    window.addEventListener('storage', syncTheme);
    return () => {
      window.removeEventListener('cloudguard:theme-changed', syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  // Dynamic token verification helper (supports legacy token & HttpOnly cookie session):
  const getActiveToken = () => {
    if (typeof window !== 'undefined' && window.location.search.includes('expired=true')) {
      localStorage.removeItem('cg_session_active');
      localStorage.removeItem('token');
      sessionStorage.removeItem('token');
      return null;
    }
    return localStorage.getItem('token') || sessionStorage.getItem('token') || (localStorage.getItem('cg_session_active') === '1' ? 'cookie-session' : null);
  };

  const [token, setToken] = useState(() => getActiveToken());
  const [user, setUser] = useState(() => {
    const userStr = localStorage.getItem('user') || sessionStorage.getItem('user');
    return userStr ? JSON.parse(userStr) : null;
  });

  // Listen for cross-component auth changes
  useEffect(() => {
    const syncAuth = () => {
      const activeToken = getActiveToken();
      const storedUser = localStorage.getItem('user') || sessionStorage.getItem('user');
      setToken(activeToken);
      setUser(storedUser ? JSON.parse(storedUser) : null);
    };

    window.addEventListener('cloudguard:auth-changed', syncAuth);
    window.addEventListener('auth-change', syncAuth);
    window.addEventListener('storage', syncAuth);
    syncAuth();

    return () => {
      window.removeEventListener('cloudguard:auth-changed', syncAuth);
      window.removeEventListener('auth-change', syncAuth);
      window.removeEventListener('storage', syncAuth);
    };
  }, [location.pathname]);

  // Validate active session on mount with HttpOnly cookie
  useEffect(() => {
    if (window.location.search.includes('expired=true')) {
      localStorage.removeItem('cg_session_active');
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      sessionStorage.removeItem('token');
      sessionStorage.removeItem('user');
      setToken(null);
      setUser(null);
      return;
    }
    const isSessionActive = localStorage.getItem('cg_session_active') === '1' || Boolean(localStorage.getItem('token') || sessionStorage.getItem('token'));
    if (!isSessionActive) return;

    axios.get(`${API_BASE_URL}/api/auth/me`, { withCredentials: true })
      .then((res) => {
        if (res.data?.user) {
          setUser(res.data.user);
          localStorage.setItem('user', JSON.stringify(res.data.user));
        }
      })
      .catch((err) => {
        if (err.response?.status === 401) {
          localStorage.removeItem('cg_session_active');
          localStorage.removeItem('token');
          localStorage.removeItem('user');
          sessionStorage.removeItem('token');
          sessionStorage.removeItem('user');
          setToken(null);
          setUser(null);
          setIsAdmin(false);
        }
      });
  }, []);

  const [isAdmin, setIsAdmin] = useState(null);
  const fetchedAdminTokenRef = useRef(null);
  const adminCheckPromiseRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const activeToken = getActiveToken();
    if (!activeToken) {
      fetchedAdminTokenRef.current = null;
      adminCheckPromiseRef.current = null;
      setIsAdmin(false);
      return;
    }

    if (fetchedAdminTokenRef.current === activeToken) {
      return;
    }

    // Reset isAdmin to null whenever token changes before /api/admin/me resolves
    setIsAdmin(null);

    if (!adminCheckPromiseRef.current || adminCheckPromiseRef.current.token !== activeToken) {
      adminCheckPromiseRef.current = {
        token: activeToken,
        promise: axios.get(`${API_BASE_URL}/api/admin/me`, {
          headers: activeToken && activeToken !== 'cookie-session' ? { Authorization: `Bearer ${activeToken}` } : {}
        })
      };
    }

    adminCheckPromiseRef.current.promise
      .then((res) => {
        if (!cancelled) {
          fetchedAdminTokenRef.current = activeToken;
          setIsAdmin(Boolean(res.data?.isAdmin));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsAdmin(false);
          adminCheckPromiseRef.current = null;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const refreshUser = async () => {
    try {
      const activeToken = getActiveToken();
      if (!activeToken) return;
      const res = await axios.get(`${API_BASE_URL}/api/payments/subscription-status`, {
        headers: activeToken && activeToken !== 'cookie-session' ? { Authorization: `Bearer ${activeToken}` } : {}
      });
      if (res.data?.success) {
        setUser((prev) => {
          const updated = {
            ...(prev || {}),
            ...res.data,
            plan: res.data.plan || res.data.subscription?.planId || prev?.plan || 'free',
            subscription: res.data.subscription || prev?.subscription,
            storageLimit: res.data.storageLimit || prev?.storageLimit
          };
          if (localStorage.getItem('token') || localStorage.getItem('cg_session_active')) {
            localStorage.setItem('user', JSON.stringify(updated));
          } else {
            sessionStorage.setItem('user', JSON.stringify(updated));
          }
          return updated;
        });
      }
    } catch (err) {
      console.error('Failed to refresh user subscription status:', err);
    }
  };

  // Clear ?expired=true from address bar on /login without full reload
  useEffect(() => {
    if (window.location.pathname === '/login' && window.location.search.includes('expired=true')) {
      localStorage.removeItem('cg_session_active');
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      sessionStorage.removeItem('token');
      sessionStorage.removeItem('user');
      setToken(null);
      setUser(null);
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  }, [location.pathname, location.search]);
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '', remember: false });
  const [authError, setAuthError] = useState('');
  const [isUnverified, setIsUnverified] = useState(false);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [isForgotSuccess, setIsForgotSuccess] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [isForgotLoading, setIsForgotLoading] = useState(false);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);

  useEffect(() => {
    if (token && !localStorage.getItem('has_seen_vault_tour')) {
      setShowWelcomeModal(true);
    }
  }, [token]);

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    setForgotError('');
    setIsForgotSuccess(false);
    setIsForgotLoading(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/auth/forgot-password`, { 
        email: forgotEmail,
        frontendUrl: window.location.origin
      });
      setIsForgotSuccess(true);
    } catch (err) {
      setForgotError(err.response?.data?.error || 'Failed to send reset email');
    } finally {
      setIsForgotLoading(false);
    }
  };
  const defaultStorageLimit = 5368709120; // 5 GB default
  const [storageStats, setStorageStats] = useState(() => globalStorageStatsCache || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isCleanerOpen, setIsCleanerOpen] = useState(false);
  const [requestFilesModalState, setRequestFilesModalState] = useState({ isOpen: false, folder: null });
  const [previewFile, setPreviewFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewText, setPreviewText] = useState("");
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const previewRequestIdRef = useRef(0);
  const previewUrlCacheRef = useRef(new Map());

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setIsCollapsed(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Automatically close mobile search and clear query on Escape key or navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSearchQuery('');
        setIsMobileSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    setIsMobileSearchOpen(false);
  }, [location.pathname, searchParams]);

  const handleClosePreview = useCallback(() => {
    previewRequestIdRef.current += 1;
    setPreviewFile(null);
    setPreviewUrl(null);
    setPreviewText("");
    setIsPreviewOpen(false);
    if (typeof document !== 'undefined') {
      document.body.style.overflow = '';
    }
  }, []);
  const closePreview = handleClosePreview;

  const formatBytes = (bytes, decimals = 1) => {
    const numericBytes = Number(bytes);
    if (!numericBytes || isNaN(numericBytes) || numericBytes <= 0) {
      return '0 B';
    }

    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(numericBytes) / Math.log(k));
    const safeIndex = Math.min(i, sizes.length - 1);

    return `${parseFloat((numericBytes / Math.pow(k, safeIndex)).toFixed(dm))} ${sizes[safeIndex]}`;
  };

  const formatSize = (bytes) => {
    if (bytes === '--') return '--';
    if (bytes === 0) return '0 B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const fetchStorageStats = useCallback(async () => {
    try {
      const token = getActiveToken();
      if (!token) return;

      const res = await axios.get(`${API_BASE_URL}/api/files/storage-stats`, {
        headers: getAuthHeaders(token),
      });

      if (res.data) {
        globalStorageStatsCache = res.data;
        setStorageStats(res.data);
      }
    } catch (err) {
      if (err.response?.status !== 401) {
        console.error('Failed to sync storage stats:', err);
      }
    }
  }, []);

// Storage stats fetched in coordinated batch below


  const handleResendOtp = async () => {
    try {
      setAuthError('');
      await axios.post(`${API_BASE_URL}/api/auth/resend-otp`, { email: authForm.email });
      setAuthMode('verify');
      addToast('success', 'Verification code resent!');
      setIsUnverified(false);
    } catch (err) {
      addToast('error', 'Failed to resend code.');
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    setIsUnverified(false);
    setIsAuthLoading(true);

    if (authMode === 'register') {
      const passwordRegex = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
      if (!passwordRegex.test(authForm.password)) {
        setAuthError('Password must be at least 8 characters long and contain at least 1 letter and 1 number.');
        setIsAuthLoading(false);
        return;
      }
    }

    try {
      if (authMode === 'register') {
        await axios.post(`${API_BASE_URL}/api/auth/register`, authForm);
        setAuthMode('verify');
        addToast('success', 'Vault initialized. Welcome to your secure space.');
      } else {
        const res = await axios.post(`${API_BASE_URL}/api/auth/login`, { email: authForm.email, password: authForm.password });
        const { token: newToken, user: newUser } = res.data;
        if (authForm.remember) {
          localStorage.setItem('token', newToken);
          localStorage.setItem('user', JSON.stringify(newUser));
        } else {
          sessionStorage.setItem('token', newToken);
          sessionStorage.setItem('user', JSON.stringify(newUser));
        }
        setToken(newToken);
        setUser(newUser);
        setViewMode('all');
        setCurrentDirectory('');
      }
    } catch (err) {
      if (err.response?.data?.unverified) {
        setIsUnverified(true);
      } else {
        setIsUnverified(false);
      }
      const extracted = err.response?.data?.error || err.response?.data?.message || err.message || 'An unexpected error occurred';
      setAuthError(typeof extracted === 'string' ? extracted : JSON.stringify(extracted));
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleLogout = () => {
    try {
      axios.post(`${API_BASE_URL}/api/auth/logout`, {}, { withCredentials: true }).catch(() => {});
    } catch (e) {}
    globalStorageStatsCache = null;
    localStorage.removeItem('cg_session_active');
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
    setToken(null);
    setUser(null);
    setIsAdmin(false);
    fetchedAdminTokenRef.current = null;
    adminCheckPromiseRef.current = null;
    setShowProfileMenu(false);
    invalidatePhotosCache();
  };

  const [files, setFiles] = useState([]);
  const [recentSkip, setRecentSkip] = useState(0);
  const [hasMoreRecent, setHasMoreRecent] = useState(false);
  const [isLoadingMoreRecent, setIsLoadingMoreRecent] = useState(false);
  const RECENT_PAGE_SIZE = 10;
  const [sortBy, setSortBy] = useState('date');
  const [sortOrder, setSortOrder] = useState('desc');
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const sortDropdownRef = useRef(null);
  const [upgradeWelcomeData, setUpgradeWelcomeData] = useState(null);
  const [fileToDelete, setFileToDelete] = useState(null);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [itemsToDelete, setItemsToDelete] = useState([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedFolderIds, setSelectedFolderIds] = useState([]);
  const [selectedFileIds, setSelectedFileIds] = useState([]);
  const totalSelectedCount = selectedFolderIds.length + selectedFileIds.length;
  const isSelectionActive = totalSelectedCount > 0;
  const selectedFiles = selectedFileIds;
  const setSelectedFiles = setSelectedFileIds;
  const selectedFolders = selectedFolderIds;
  const setSelectedFolders = setSelectedFolderIds;
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState({ percent: 0, text: '' });
  const abortDownloadRef = useRef(null);
  const [itemsToMove, setItemsToMove] = useState([]);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  
  const { enqueueFiles, quotaUpgradeState, resumePausedUpload, cancelPausedUpload, startFolderPrep, updateFolderPrep, clearFolderPrep } = useUpload();
  const [uploadQueue, setUploadQueue] = useState([]);
  const [isUploadDrawerOpen, setIsUploadDrawerOpen] = useState(true);
  const isQueueProcessing = useRef(false);
  const isUploading = uploadQueue.some(item => ['uploading', 'queued', 'analyzing'].includes(item.status));
  const [viewMode, setViewMode] = useState('all');
  const [currentDirectory, setCurrentDirectory] = useState('');
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const [isUploadMenuOpen, setIsUploadMenuOpen] = useState(false);
  const [pendingFolderUpload, setPendingFolderUpload] = useState(null);
  const [excludeDevFolders, setExcludeDevFolders] = useState(false);
  const [isReadingFolder, setIsReadingFolder] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounterRef = useRef(0);
  const desktopUploadMenuRef = useRef(null);
  const mobileUploadMenuRef = useRef(null);

  useEffect(() => {
    if (!isUploadMenuOpen) return;

    const handleOutsideClick = (e) => {
      const clickedDesktop = desktopUploadMenuRef.current && desktopUploadMenuRef.current.contains(e.target);
      const clickedMobile = mobileUploadMenuRef.current && mobileUploadMenuRef.current.contains(e.target);
      if (!clickedDesktop && !clickedMobile) {
        setIsUploadMenuOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsUploadMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUploadMenuOpen]);

  useEffect(() => {
    if (!isSortMenuOpen) return;

    const handleOutsideClick = (e) => {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(e.target)) {
        setIsSortMenuOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsSortMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSortMenuOpen]);
  const prevUploadRef = useRef({ time: 0, loaded: 0 });
  const abortControllerRef = useRef(null);
  const activeFolderIdRef = useRef(null);
  const lastFetchedFolderIdRef = useRef(undefined);
  const isNavigatingRef = useRef(false);
  const filesInFlightRef = useRef(false);
  const activeFetchingFolderRef = useRef(undefined);
  const isRefreshingRef = useRef(false);
  const storageStatsDebounceTimerRef = useRef(null);
  const [isFilesLoading, setIsFilesLoading] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [activeMenuId, setActiveMenuId] = useState(null);
  const [activeFolderMenuId, setActiveFolderMenuId] = useState(null);
  const [shareModalTarget, setShareModalTarget] = useState(null);
  const [sharedItems, setSharedItems] = useState({ folders: [], files: [] });
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedAccessLock, setSharedAccessLock] = useState(null);
  const [sharedFolderId, setSharedFolderId] = useState(null);
  const [sharedBreadcrumbs, setSharedBreadcrumbs] = useState([]);
  const [sharedMenuState, setSharedMenuState] = useState(null);
  const sharedMenuRef = useRef(null);
  const closeSharedMenu = useCallback(() => setSharedMenuState(null), []);
  const openSharedMenu = useCallback((e, { id, item, itemType, context }) => {
    e.stopPropagation();
    const triggerEl = e.currentTarget;
    setSharedMenuState((prev) => {
      if (prev?.id === id) return null;
      const rect = triggerEl.getBoundingClientRect();
      return { id, rect, item, itemType, context };
    });
  }, []);
  const [sharedByMeItems, setSharedByMeItems] = useState([]);
  const [sharedByMeLoading, setSharedByMeLoading] = useState(false);
  const [sharedSubTab, setSharedSubTab] = useState('with-me');
  const [selectedSharedIds, setSelectedSharedIds] = useState([]);
  const [showBulkRemoveSharedModal, setShowBulkRemoveSharedModal] = useState(false);
  const [isSharedActionLoading, setIsSharedActionLoading] = useState(false);

  const sharedByMeIdSet = useMemo(
    () => new Set(sharedByMeItems.map((entry) => String(entry.item?._id))),
    [sharedByMeItems]
  );

  const isSharedByMeTab = sharedSubTab === 'by-me' && sharedByMeItems.length > 0;

  const visibleSharedEntries = useMemo(() => {
    if (isSharedByMeTab) {
      return sharedByMeItems
        .filter((entry) => entry?.item?._id)
        .map((entry) => ({
          id: String(entry.item._id),
          isFolder: entry.itemType === 'folder',
          item: entry.item,
          entry,
        }));
    }
    return [
      ...(sharedItems.folders || []).map((folder) => ({
        id: String(folder._id),
        isFolder: true,
        item: folder,
      })),
      ...(sharedItems.files || []).map((file) => ({
        id: String(file._id),
        isFolder: false,
        item: file,
      })),
    ];
  }, [isSharedByMeTab, sharedByMeItems, sharedItems.folders, sharedItems.files]);

  const selectedSharedEntries = useMemo(
    () => visibleSharedEntries.filter((entry) => selectedSharedIds.includes(entry.id)),
    [visibleSharedEntries, selectedSharedIds]
  );

  const isAllSharedSelected =
    visibleSharedEntries.length > 0 &&
    visibleSharedEntries.every((entry) => selectedSharedIds.includes(entry.id));

  useEffect(() => {
    setSelectedSharedIds([]);
    setShowBulkRemoveSharedModal(false);
  }, [sharedSubTab, sharedFolderId, viewMode, location.pathname, searchParams]);

  const isSettingsOpen = searchParams.get('view') === 'settings' && location.pathname === '/dashboard';
  const isSharedActive = location.pathname === '/dashboard' && !searchParams.get('view') && (searchParams.get('tab') === 'shared' || viewMode === 'shared');
  const isFilesActive = location.pathname === '/dashboard' && !searchParams.get('view') && searchParams.get('tab') !== 'recent' && searchParams.get('tab') !== 'bin' && searchParams.get('tab') !== 'shared' && viewMode === 'all';
  const isRecentActive = location.pathname === '/dashboard' && !searchParams.get('view') && (searchParams.get('tab') === 'recent' || viewMode === 'recent');
  const isBinActive = location.pathname === '/dashboard' && (searchParams.get('view') === 'bin' || searchParams.get('tab') === 'bin' || viewMode === 'bin');
  const isPhotosActive = location.pathname === '/dashboard/photos';
  const isSearchSupportedView = isFilesActive || isRecentActive;

  useEffect(() => {
    if (!isSearchSupportedView) {
      setSearchQuery('');
      setIsMobileSearchOpen(false);
    }
  }, [isSearchSupportedView, location.pathname, searchParams]);

  // Automatically synchronize viewMode with route and query params
  useEffect(() => {
    if (searchParams.get('view') === 'settings') {
      setViewMode('settings');
    } else if (searchParams.get('view') === 'bin' || searchParams.get('tab') === 'bin') {
      setViewMode('bin');
    } else if (searchParams.get('tab') === 'shared') {
      setViewMode('shared');
    } else if (searchParams.get('tab') === 'recent') {
      setViewMode('recent');
    } else if (viewMode === 'settings' || viewMode === 'bin' || viewMode === 'shared') {
      setViewMode('all');
    }
  }, [location.pathname, searchParams]);
  const folderParam = searchParams.get('folder');
  const [currentFolderId, setCurrentFolderId] = useState(folderParam || null);
  const [isContentLoading, setIsContentLoading] = useState(false);
  const [breadcrumbs, setBreadcrumbs] = useState([{ id: null, name: 'Home' }]);
  const [folders, setFolders] = useState([]);
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [fileToMove, setFileToMove] = useState(null);
  const [moveFolders, setMoveFolders] = useState([]);
  const [isMoveLoading, setIsMoveLoading] = useState(false);
  const [folderToDelete, setFolderToDelete] = useState(null);
  const [isDeletingFolder, setIsDeletingFolder] = useState(false);
  const [showRenameFolderModal, setShowRenameFolderModal] = useState(false);
  const [folderToRename, setFolderToRename] = useState(null);
  const [newRenameFolderName, setNewRenameFolderName] = useState('');
  const [isRenamingFolder, setIsRenamingFolder] = useState(false);
  const [folderView, setFolderView] = useState(() => {
    return localStorage.getItem('cloudguard_folder_view') || 'grid';
  });

  const handleSetFolderView = (view) => {
    setFolderView(view);
    localStorage.setItem('cloudguard_folder_view', view);
  };
  const [sharedViewMode, setSharedViewMode] = useState(() => {
    return localStorage.getItem('cloudguard_shared_view') || 'grid';
  });

  const handleSetSharedViewMode = (view) => {
    setSharedViewMode(view);
    localStorage.setItem('cloudguard_shared_view', view);
    closeSharedMenu();
  };
  const [showRenameFileModal, setShowRenameFileModal] = useState(false);
  const [fileToRename, setFileToRename] = useState(null);
  const [newRenameFileName, setNewRenameFileName] = useState('');
  const [isRenamingFile, setIsRenamingFile] = useState(false);
  const [showFolderDetailsModal, setShowFolderDetailsModal] = useState(false);
  const [folderToView, setFolderToView] = useState(null);
  const [fileDetailsTarget, setFileDetailsTarget] = useState(null);

  const handleRenameFileSubmit = async (e) => {
    e.preventDefault();
    const trimmed = (newRenameFileName || '').trim();
    if (!fileToRename || !trimmed || isRenamingFile) return;

    const targetId = String(fileToRename._id || fileToRename.id || '');
    if (!targetId) return;

    try {
      setIsRenamingFile(true);
      const res = await axios.patch(
        `${API_BASE_URL}/api/files/${targetId}/rename`,
        { newName: trimmed, name: trimmed },
        { headers: getAuthHeaders(token) }
      );
      const updatedFields = res.data?.file || {};
      const finalName = updatedFields.name || res.data?.name || trimmed;
      const finalOriginalName = updatedFields.originalName || finalName;

      const patchFileRecord = (entry) =>
        entry && String(entry._id || entry.id) === targetId
          ? { ...entry, ...updatedFields, name: finalName, originalName: finalOriginalName }
          : entry;

      setFiles((prev) => prev.map(patchFileRecord));
      setFileDetailsTarget((prev) => patchFileRecord(prev));
      setPreviewFile((prev) => patchFileRecord(prev));

      accessUrlCache.delete(targetId);
      evictCachedAccessUrl(targetId);

      setShowRenameFileModal(false);
      setFileToRename(null);
      setNewRenameFileName('');
      addToast('success', 'File renamed');
      window.dispatchEvent(
        new CustomEvent('cloudguard:files-updated', { detail: { folderId: currentFolderId } })
      );
    } catch (err) {
      addToast('error', err.response?.data?.error || 'Failed to rename file');
    } finally {
      setIsRenamingFile(false);
    }
  };

  const handleRenameFolderSubmit = async (e) => {
    if (e) e.preventDefault();
    const trimmed = (newRenameFolderName || '').trim();
    if (!folderToRename || !trimmed || isRenamingFolder) return;
    try {
      setIsRenamingFolder(true);
      await axios.patch(`${API_BASE_URL}/api/folders/${folderToRename._id}/rename`, { 
        newName: trimmed,
        name: trimmed 
      }, { headers: getAuthHeaders(token) });
      setShowRenameFolderModal(false);
      setFolderToRename(null);
      setNewRenameFolderName('');
      toast.success('Folder renamed successfully');
      fetchFolders(currentFolderId);
    } catch (err) {
      console.error('Rename failed:', err);
      if (err.response?.status === 409) {
        toast.error(
          err.response?.data?.error || `A folder named "${trimmed}" already exists here.`
        );
      } else {
        toast.error(err.response?.data?.error || 'Failed to rename folder');
      }
    } finally {
      setIsRenamingFolder(false);
    }
  };

// confirmFolderDelete replaced by handleConfirmPermanentDelete below

  const toggleFolderSelect = (folderId, e) => {
    e?.stopPropagation();
    const idStr = String(folderId);
    setSelectedFolderIds(prev => 
      prev.includes(idStr) ? prev.filter(id => id !== idStr) : [...prev, idStr]
    );
  };

  const toggleFileSelect = (fileId, e) => {
    e?.stopPropagation();
    const idStr = String(fileId);
    setSelectedFileIds(prev => 
      prev.includes(idStr) ? prev.filter(id => id !== idStr) : [...prev, idStr]
    );
  };

  const handleClearSelection = () => {
    setSelectedFolderIds([]);
    setSelectedFileIds([]);
  };
  const clearSelection = handleClearSelection;

  const handleSelectAllFiles = (e) => {
    e?.stopPropagation();
    const visibleFiles = filteredFiles.filter(f => !f.isFolder);
    if (visibleFiles.length > 0 && selectedFileIds.length === visibleFiles.length) {
      // If all files are currently selected, deselect all files
      setSelectedFileIds([]);
    } else {
      // Select all files ONLY (do NOT touch selectedFolderIds)
      setSelectedFileIds(visibleFiles.map(f => String(f._id || f.id)));
    }
  };

  const openMoveModal = async (items) => {
    const itemsArray = Array.isArray(items) ? items : [items];
    setItemsToMove(itemsArray);
    setFileToMove(itemsArray.length === 1 ? itemsArray[0] : itemsArray);
    setShowMoveModal(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/folders?all=true`, { headers: getAuthHeaders(token) });
      setMoveFolders(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to fetch folders for move', err);
      setMoveFolders([]);
    }
  };

  const handleBatchMove = () => {
    const selectedFoldersList = folders
      .filter(f => selectedFolderIds.includes(String(f._id)))
      .map(f => ({ ...f, isFolder: true }));
    const selectedFilesList = files
      .filter(f => selectedFileIds.includes(String(f._id)));
    const allSelected = [...selectedFoldersList, ...selectedFilesList];
    if (allSelected.length === 0) return;
    openMoveModal(allSelected);
  };

  const handleOpenMoveModal = handleBatchMove;
  const handleBatchDelete = () => setShowBulkDeleteModal(true);

  const handleCancelDownload = (e) => {
    e?.stopPropagation();
    if (abortDownloadRef.current) {
      abortDownloadRef.current();
      abortDownloadRef.current = null;
    }
    setIsDownloading(false);
    setDownloadProgress({ percent: 0, text: '' });
    toast.info('Download cancelled');
  };

  const handleBatchDownload = async () => {
    const pickedFolders = folders.filter((f) => selectedFolderIds.includes(String(f._id || f.id)));
    const pickedFiles = files.filter((f) => selectedFileIds.includes(String(f._id || f.id)));
    if (pickedFolders.length === 0 && pickedFiles.length === 0) return;

    try {
      setIsDownloading(true);

      // Case 1 & Case 2: Files only (preserve existing single-file & multi-file batch behavior)
      if (pickedFolders.length === 0) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('cloudguard:open-download-tray'));
          window.dispatchEvent(new CustomEvent('cloudguard:download-tray-opened'));
        }
        if (pickedFiles.length === 1) {
          const file = pickedFiles[0];
          const isLarge = (file.size || 0) >= 1 * 1024 * 1024 * 1024;
          const result = await startDownload(file);

          if (isLarge || result?.mode === 'stream') {
            toast.info(`Download started in browser: ${file.name}`);
          } else {
            toast.success(`Downloaded: ${file.name}`);
          }
        } else {
          const result = await startDownload(pickedFiles);
          if (result?.mode === 'stream') {
            toast.info(`${pickedFiles.length} downloads started in browser`);
          } else {
            toast.success(`Downloaded ${pickedFiles.length} files as ZIP`);
          }
        }

        setSelectedFiles([]);
        setSelectedFolderIds([]);
        return;
      }

      // Case 3: Single folder only -> {folder.name}.zip
      if (pickedFolders.length === 1 && pickedFiles.length === 0) {
        const downloaded = await handleSharedFolderDownload(pickedFolders[0]);
        if (downloaded) {
          setSelectedFiles([]);
          setSelectedFolderIds([]);
        }
        return;
      }

      // Case 4: Multiple folders or mixed folders + files -> CloudGuard_Batch.zip or sequential files
      setDownloadProgress({ percent: 0, text: 'Preparing selected items...' });
      const result = await runTrackedDownload(
        {
          name: `Preparing ${pickedFolders.length + pickedFiles.length} items...`,
          initialText: 'Fetching folder contents...',
          autoOpenTray: true,
        },
        async (onProgress, registerCancel) => {
          const abortController = new AbortController();
          registerCancel(() => abortController.abort());

          const manifests = await Promise.all(
            pickedFolders.map((folder) => fetchSharedFolderManifest(folder, abortController.signal))
          );

          const { combinedFiles, totalBytes } = buildCombinedBatchEntries(manifests, pickedFiles);
          if (combinedFiles.length === 0) {
            toast.info('This folder is empty.');
            return { skipped: true };
          }

          const willStreamSequentially = isSequentialDownloadBatch(combinedFiles, totalBytes);
          const resolvedDisplayName = willStreamSequentially
            ? `${combinedFiles.length} files`
            : 'CloudGuard_Batch.zip';

          const syncProgress = (progress) => {
            setDownloadProgress({ percent: progress.percent || 0, text: progress.text || '' });
            onProgress(progress);
          };

          syncProgress({
            name: resolvedDisplayName,
            percent: 0,
            loaded: 0,
            total: totalBytes,
            speed: '',
            text: `Preparing ${combinedFiles.length} items...`,
          });

          const batchRes = await downloadBatchZipWithProgress(
            combinedFiles,
            syncProgress,
            registerCancel,
            (noticeMsg) => toast.info(noticeMsg),
            { zipFileName: 'CloudGuard_Batch.zip' }
          );

          if (batchRes?.mode === 'stream') {
            toast.info(`${combinedFiles.length} downloads started in browser`);
          } else {
            toast.success('Downloaded CloudGuard_Batch.zip');
          }
          return { ...batchRes, totalBytes, name: resolvedDisplayName };
        }
      );

      if (!result?.skipped) {
        setSelectedFiles([]);
        setSelectedFolderIds([]);
      }
    } catch (err) {
      if (!isDownloadAbortError(err)) {
        console.error('Download failed:', err);
        toast.error(err.response?.data?.error || err.message || 'Download failed. Check your network connection.');
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const fetchFolders = useCallback(async (targetFolderId, searchOverride) => {
    const pathname = window.location.pathname;
    if (pathname !== '/dashboard' && pathname !== '/dashboard/') {
      return;
    }
    try {
      const q = searchOverride !== undefined ? (searchOverride || '').trim() : (searchQuery || '').trim();
      let url;
      if (q) {
        url = `${API_BASE_URL}/api/folders?search=${encodeURIComponent(q)}`;
      } else {
        const parentId = targetFolderId !== undefined ? (targetFolderId || null) : (searchParams.get('folder') || null);
        url = parentId 
          ? `${API_BASE_URL}/api/folders?parentId=${parentId}` 
          : `${API_BASE_URL}/api/folders`;
      }
      const response = await axios.get(url, { headers: getAuthHeaders(token) });
      setFolders(response.data);
    } catch (error) {
      console.error('Error fetching folders:', error);
    }
  }, [token, searchParams, searchQuery]);

  const handleCreateFolder = async (e) => {
    if (e) e.preventDefault();
    const trimmedName = (newFolderName || '').trim();
    
    if (!trimmedName || isCreatingFolder) return;

    try {
      setIsCreatingFolder(true);

      const response = await axios.post(`${API_BASE_URL}/api/folders`, {
        name: trimmedName,
        parentId: currentFolderId || null
      }, { headers: getAuthHeaders(token) });

      if (response.status === 201) {
        setShowNewFolderModal(false);
        setNewFolderName('');
        toast.success(`Folder "${trimmedName}" created`);
        fetchFolders(currentFolderId);
      }
    } catch (err) {
      console.error('Folder creation error:', err);

      // Handle 409 Duplicate Name Conflict specifically
      if (err.response?.status === 409) {
        toast.error(
          err.response?.data?.error || `A folder named "${trimmedName}" already exists here.`
        );
      } else {
        toast.error(err.response?.data?.error || 'Failed to create folder. Please try again.');
      }
    } finally {
      setIsCreatingFolder(false);
    }
  };

  useEffect(() => {
    const urlFolderId = searchParams.get('folder') || null;
    if (urlFolderId !== currentFolderId) {
      setCurrentFolderId(urlFolderId);
    }

    if (urlFolderId) {
      axios.get(`${API_BASE_URL}/api/folders/${urlFolderId}`, { headers: getAuthHeaders(token) })
        .then(res => {
          const folderData = res.data;
          if (folderData?.ancestors && Array.isArray(folderData.ancestors) && folderData.ancestors.length > 0) {
            const crumbs = [{ id: null, name: 'Home' }];
            folderData.ancestors.forEach(a => {
              crumbs.push({ id: a._id || a.id, name: a.name });
            });
            if (!crumbs.some(c => String(c.id) === String(folderData._id))) {
              crumbs.push({ id: folderData._id, name: folderData.name });
            }
            setBreadcrumbs(crumbs);
          } else {
            setBreadcrumbs(prev => {
              const existingIndex = prev.findIndex(b => b.id === folderData._id);
              if (existingIndex >= 0) {
                return prev.slice(0, existingIndex + 1);
              }
              if (prev.length > 0 && prev[prev.length - 1].id === folderData.parentId) {
                return [...prev, { id: folderData._id, name: folderData.name }];
              }
              return [{ id: null, name: 'Home' }, { id: folderData._id, name: folderData.name }];
            });
          }
        })
        .catch(err => console.error('Failed to fetch breadcrumb folder', err));
    } else {
      setBreadcrumbs([{ id: null, name: 'Home' }]);
    }
  }, [searchParams, token]);

  // 1. Clean Home Breadcrumb Handler: Only clears folder and resets URL
  const handleNavigateHome = () => {
    if (searchQuery) {
      setSearchQuery('');
    }

    // If already at root /dashboard with no folder and no query, do nothing
    if (
      window.location.pathname === '/dashboard' &&
      !window.location.search &&
      !currentFolderId &&
      !searchQuery
    ) {
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    clearSelection();
    setCurrentFolderId(null);
    setBreadcrumbs([{ id: null, name: 'Home' }]);

    navigate('/dashboard');
    // DO NOT call fetchFolders(null) or fetchFiles(null) here!
  };

  // 2. Clean Folder Click Handler: Only updates state and URL
  const handleFolderClick = (folder) => {
    const folderId = folder?._id || folder;
    if (!folderId) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    if (searchQuery) {
      setSearchQuery('');
    }

    if (currentFolderId === folderId) {
      fetchFolders(folderId, '');
      fetchFiles(folderId, true);
      return;
    }

    clearSelection();
    setCurrentFolderId(folderId);
    setBreadcrumbs(prev => {
      const existingIndex = prev.findIndex(b => b.id === folderId);
      if (existingIndex >= 0) {
        return prev.slice(0, existingIndex + 1);
      }
      return [...prev, { id: folderId, name: folder.name || 'Folder' }];
    });

    navigate(`/dashboard?folder=${folderId}`);
    // DO NOT call fetchFolders(folderId) or fetchFiles(folderId) here!
    // The URL listener useEffect will execute the fetch cleanly once.
  };

  const handleBreadcrumbClick = (folderId, index) => {
    const targetId = folderId || null;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    if (searchQuery) {
      setSearchQuery('');
    }

    if (currentFolderId === targetId) return;

    clearSelection();
    setCurrentFolderId(targetId);
    setBreadcrumbs(prev => prev.slice(0, index + 1));

    navigate(targetId ? `/dashboard?folder=${targetId}` : '/dashboard');
  };

  const handleCloseSettings = () => {
    setViewMode('all');
    const newParams = new URLSearchParams(searchParams);
    newParams.delete('view');
    setSearchParams(newParams);
  };

  const handleNavClick = (tab) => {
    setCurrentDirectory('');
    setIsSidebarOpen(false);

    // 1. Immediately dismiss settings in query string
    const newParams = new URLSearchParams(searchParams);
    newParams.delete('view');

    // 2. Navigate cleanly to the target view and update viewMode
    if (tab === 'files') {
      newParams.delete('tab');
      newParams.delete('folder');
      setViewMode('all');
      handleNavigateHome();
      return;
    } else if (tab === 'recent') {
      newParams.set('tab', 'recent');
      setViewMode('recent');
      setSearchParams(newParams);
      if (location.pathname !== '/dashboard') {
        navigate('/dashboard?tab=recent');
      }
    } else if (tab === 'bin') {
      newParams.delete('tab');
      newParams.delete('folder');
      newParams.set('view', 'bin');
      setViewMode('bin');
      setSearchParams(newParams);
      if (location.pathname !== '/dashboard') {
        navigate('/dashboard?view=bin');
      }
      return;
    } else if (tab === 'photos') {
      newParams.delete('tab');
      setViewMode('all');
      setSearchParams(newParams);
      navigate('/dashboard/photos');
    } else if (tab === 'shared') {
      newParams.delete('folder');
      newParams.set('tab', 'shared');
      setViewMode('shared');
      setSharedFolderId(null);
      setSharedBreadcrumbs([]);
      setSearchParams(newParams);
      if (location.pathname !== '/dashboard') {
        navigate('/dashboard?tab=shared');
      }
      return;
    }
  };

  const handleNavigateHomeRoot = (e) => {
    if (e) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
    }

    setIsSidebarOpen(false);
    setCurrentDirectory('');
    setViewMode('all');

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    if (typeof clearSelection === 'function') {
      clearSelection();
    }

    setCurrentFolderId(null);
    setBreadcrumbs([{ id: null, name: 'Home' }]);

    const newParams = new URLSearchParams(searchParams);
    newParams.delete('view');
    newParams.delete('tab');
    newParams.delete('folder');
    setSearchParams(newParams);

    navigate('/dashboard');
  };
  const handlePasswordUpdate = async (e) => {
    e.preventDefault();
    const passwordRegex = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
    if (!passwordRegex.test(newPassword)) {
      addToast('error', 'Password must be at least 8 characters with 1 letter and 1 number.');
      return;
    }
    setIsUpdatingPassword(true);
    try {
      await axios.put(`${API_BASE_URL}/api/auth/password`, { currentPassword, newPassword });
      addToast('success', 'Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      const extracted = err.response?.data?.error || err.response?.data?.message || err.message || 'Failed to update password.';
      addToast('error', typeof extracted === 'string' ? extracted : JSON.stringify(extracted));
    } finally {
      setIsUpdatingPassword(false);
    }
  };


  const fetchFiles = useCallback(async (folderId = undefined, force = false) => {
    const targetId = folderId !== undefined
      ? (folderId || null)
      : (searchParams.get('folder') || null);

    // Prevent duplicate back-to-back trigger for identical folder
    if (!force && lastFetchedFolderIdRef.current === targetId && files.length > 0) {
      return;
    }
    lastFetchedFolderIdRef.current = targetId;

    // ROUTE GUARD: Never fetch files if user is in Photos, Trash, or Settings
    const currentPath = window.location.pathname;
    if (currentPath !== '/dashboard' && currentPath !== '/dashboard/') {
      return;
    }
    if (viewMode === 'settings' || viewMode === 'bin' || viewMode === 'shared') {
      return;
    }

    // DUPLICATE GUARD: Do not abort if the exact same folder is already fetching
    if (filesInFlightRef.current && activeFetchingFolderRef.current === targetId) {
      return;
    }

    activeFolderIdRef.current = targetId;

    // 1. Abort any previous in-flight file requests
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    abortControllerRef.current = new AbortController();

    filesInFlightRef.current = true;
    activeFetchingFolderRef.current = targetId;

    try {
      setIsFilesLoading(true);
      setIsContentLoading(true);

      const authToken = getActiveToken();
      const isRecentTab = searchParams.get('tab') === 'recent' || viewMode === 'recent' || new URLSearchParams(window.location.search).get('tab') === 'recent';
      
      const queryParams = {};
      if (searchQuery) {
        queryParams.search = searchQuery;
      } else if (isRecentTab) {
        queryParams.recent = 'true';
        queryParams.limit = RECENT_PAGE_SIZE;
        queryParams.skip = 0;
      } else if (targetId) {
        queryParams.folderId = targetId;
      }

      const res = await axios.get(`${API_BASE_URL}/api/files`, {
        params: queryParams,
        headers: getAuthHeaders(authToken),
        signal: abortControllerRef.current.signal,
      });

      // 2. CRITICAL RACE CONDITION GUARD:
      // If user clicked away to another folder while this request was traveling, discard it!
      if (activeFolderIdRef.current !== targetId) {
        return;
      }

      if (isRecentTab && res.data && typeof res.data === 'object' && !Array.isArray(res.data)) {
        setFiles(res.data.files || []);
        setHasMoreRecent(Boolean(res.data.hasMore));
      } else {
        const fileList = Array.isArray(res.data) ? res.data : (res.data?.files || []);
        setFiles(fileList);
        setHasMoreRecent(false);
      }
      loadMediaThumbnails(authToken);
    } catch (err) {
      // Ignore canceled requests from AbortController
      if (axios.isCancel(err) || err.name === 'CanceledError' || err.name === 'AbortError' || err.code === 'ERR_CANCELED') {
        return;
      }
      if (err.response && err.response.status === 401) {
        console.error('[Auth Redirect Trigger]', {
          source: 'fetchFiles',
          status: err.response.status,
          url: `${API_BASE_URL}/api/files`,
        });
        const savedTheme = localStorage.getItem('theme');
        localStorage.clear();
        if (savedTheme === 'light' || savedTheme === 'dark') {
          localStorage.setItem('theme', savedTheme);
        }
        sessionStorage.clear();
        window.location.href = '/login?expired=true';
        return;
      }
      console.error('Error fetching files:', err);
    } finally {
      filesInFlightRef.current = false;
      // Only turn off skeleton if we are still on the requested folder
      if (activeFolderIdRef.current === targetId) {
        setIsFilesLoading(false);
        setIsContentLoading(false);
      }
    }
  }, [searchParams, viewMode, token, searchQuery, files.length]);

  const handleLoadMoreRecent = async () => {
    if (isLoadingMoreRecent || !hasMoreRecent) return;
    setIsLoadingMoreRecent(true);

    try {
      const nextSkip = files.length;
      const authToken = getActiveToken();
      const res = await axios.get(`${API_BASE_URL}/api/files`, {
        params: { recent: 'true', limit: RECENT_PAGE_SIZE, skip: nextSkip },
        headers: getAuthHeaders(authToken),
      });

      const newItems = res.data?.files || (Array.isArray(res.data) ? res.data : []);
      const hasMore = res.data?.hasMore !== undefined 
        ? Boolean(res.data.hasMore) 
        : newItems.length === RECENT_PAGE_SIZE;

      setFiles((prev) => {
        const existingIds = new Set(prev.map(f => String(f._id || f.id)));
        const uniqueNew = newItems.filter(f => !existingIds.has(String(f._id || f.id)));
        return [...prev, ...uniqueNew];
      });
      setRecentSkip(nextSkip);
      setHasMoreRecent(hasMore);
    } catch (err) {
      console.error('Failed to load more recent files:', err);
    } finally {
      setIsLoadingMoreRecent(false);
    }
  };

  const fetchContents = useCallback(async (targetFolderId) => {
    setIsContentLoading(true);
    setIsFilesLoading(true);
    try {
      await Promise.all([
        fetchFiles(targetFolderId),
        fetchFolders(targetFolderId)
      ]);
    } catch (err) {
      console.error('Error fetching folder contents:', err);
    } finally {
      setIsContentLoading(false);
      setIsFilesLoading(false);
    }
  }, [fetchFiles, fetchFolders]);

  const refreshCurrentView = useCallback(() => {
    if (isRefreshingRef.current) return;
    isRefreshingRef.current = true;

    const activeId = currentFolderId || null;
    lastFetchedFolderIdRef.current = undefined;
    fetchFolders(activeId);
    fetchFiles(activeId, true);

    setTimeout(() => {
      isRefreshingRef.current = false;
    }, 300);
  }, [currentFolderId, fetchFolders, fetchFiles]);

  // Helper to build Google Drive style move messages
  const getMoveSuccessMessage = (items, destinationName) => {
    const dest = destinationName || 'Home';
    if (!items || items.length === 0) return `Moved to ${dest}`;
    if (items.length === 1) {
      const name = items[0].name || items[0].fileName || 'Item';
      return `"${name}" moved to ${dest}`;
    }
    return `${items.length} items moved to ${dest}`;
  };

  // Universal CloudGuard Native Toast Formatter (Theme-Aware, Full-Width, Non-clamping, Safe Mobile View)
  const showPillToast = ({
    message,
    actionText = null,
    onAction = null,
    duration = 6000,
  }) => {
    toast.custom(
      (t) => (
        <div
          className={`${
            t.visible ? 'animate-in fade-in slide-in-from-bottom-3 duration-200' : 'animate-out fade-out slide-out-to-bottom-2 duration-150'
          } pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl shadow-xl border backdrop-blur-md transition-all select-none
          w-full max-w-[calc(100vw-2rem)] sm:max-w-md mx-auto
          bg-white/95 text-neutral-900 border-neutral-200/90 shadow-neutral-900/10
          dark:bg-neutral-900/95 dark:text-neutral-100 dark:border-neutral-800/90 dark:shadow-black/50`}
        >
          {/* Status Dot */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>

            <p className="text-xs sm:text-sm font-medium truncate leading-tight">
              <span className="font-semibold text-neutral-900 dark:text-white" title={typeof message === 'string' ? message : undefined}>
                {message}
              </span>
            </p>
          </div>

          {/* Right: Divider, Optional Action (Undo) & Dismiss Icon */}
          <div className="flex items-center gap-2 shrink-0">
            {actionText && onAction && (
              <>
                <div className="h-4 w-[1px] bg-neutral-200 dark:bg-neutral-800" />
                <button
                  onClick={() => {
                    toast.dismiss(t.id);
                    onAction();
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 active:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 hover:border-emerald-500/30 transition-all cursor-pointer whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                >
                  {actionText}
                </button>
              </>
            )}

            <button
              onClick={() => toast.dismiss(t.id)}
              className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800/80 transition-colors cursor-pointer"
              title="Dismiss"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5 stroke-[2]"/>
            </button>
          </div>
        </div>
      ),
      {
        duration,
        position: 'bottom-center',
      }
    );
  };

  // Undo Move Function
  const handleUndoMove = async (movedItems, sourceFolderId) => {
    try {
      const token = getActiveToken();

      const folderIds = movedItems
        .filter((i) => i.type === 'folder' || i.isFolder || i.parentId !== undefined)
        .map((i) => i._id || i.id || i);
      const fileIds = movedItems
        .filter((i) => i.type !== 'folder' && !i.isFolder && i.parentId === undefined)
        .map((i) => i._id || i.id || i);

      // 1. AWAIT completion of backend reverse move FIRST
      await axios.post(
        `${API_BASE_URL}/api/folders/move-batch`,
        {
          destinationId: sourceFolderId || null,
          targetFolderId: sourceFolderId || null,
          parentId: sourceFolderId || null,
          folderIds,
          fileIds,
          items: movedItems,
        },
        { headers: getAuthHeaders(token) }
      );

      // 2. Clear selections & invalidate caching ref
      setSelectedFolderIds([]);
      setSelectedFileIds([]);
      lastFetchedFolderIdRef.current = undefined;

      // 3. Determine current directory from URL
      const params = new URLSearchParams(window.location.search);
      const activeFolder = params.get('folder') || null;

      // 4. Synchronously flush files state to avoid lingering artifacts
      setFiles([]);

      // 5. Sequential atomic reload
      await fetchFolders(activeFolder);
      await fetchFiles(activeFolder);
      fetchStorageStats();

      showPillToast({ message: 'Move undone', duration: 3000 });
    } catch (err) {
      console.error('Failed to undo move:', err);
      toast.error('Could not undo move');
    }
  };

  const handleMoveConfirm = async (targetFolderId, customItems, destinationFolderObj) => {
    try {
      setIsMoveLoading(true);
      const items = (customItems && customItems.length > 0)
        ? customItems
        : (itemsToMove.length > 0 ? itemsToMove : (Array.isArray(fileToMove) ? fileToMove : (fileToMove ? [fileToMove] : [])));
      if (!items || items.length === 0) return;

      const destinationId = (!targetFolderId || targetFolderId === 'null' || targetFolderId === 'root' || targetFolderId === 'undefined') ? null : targetFolderId;
      const destinationName = destinationFolderObj?.name || (destinationId ? (moveFolders.find(f => String(f._id) === String(destinationId))?.name || 'Folder') : 'Home');
      const sourceFolderId = currentFolderId || null;

      const authToken = getActiveToken();

      // Separate into folder and file IDs
      const folderIds = [];
      const fileIds = [];

      items.forEach((item) => {
        if (!item) return;
        const isF = item.isFolder || item.type === 'folder' || item.parentId !== undefined || (!item.s3Key && !item.mimeType && !item.size);
        const id = String(item._id || item.id || item);
        if (isF) folderIds.push(id);
        else fileIds.push(id);
      });

      // 1. Execute Move API call
      if (items.length === 1) {
        const item = items[0];
        const isFolder = item.isFolder || item.type === 'folder' || item.parentId !== undefined || (!item.s3Key && !item.mimeType && !item.size);
        const itemId = item._id || item.id;

        if (isFolder) {
          if (String(itemId) === String(destinationId)) {
            addToast('error', 'Cannot move a folder into itself');
            setIsMoveLoading(false);
            return;
          }
          await axios.put(
            `${API_BASE_URL}/api/folders/${itemId}/move`,
            { parentId: destinationId, targetFolderId: destinationId, destinationId },
            { headers: getAuthHeaders(authToken) }
          );
        } else {
          await axios.put(
            `${API_BASE_URL}/api/files/${itemId}/move`,
            { folderId: destinationId, targetFolderId: destinationId, destinationId },
            { headers: getAuthHeaders(authToken) }
          );
        }
      } else {
        const payload = {
          destinationId,
          targetFolderId: destinationId,
          parentId: destinationId,
          folderIds,
          fileIds,
          items,
        };

        await axios.post(`${API_BASE_URL}/api/folders/move-batch`, payload, {
          headers: getAuthHeaders(authToken),
        });
      }

      // 2. Close modal & clear selection FIRST to prevent double-render re-fetches
      setShowMoveModal(false);
      setItemsToMove([]);
      setFileToMove(null);
      clearSelection();

      // Ensure setFiles and setFolders remove the moved items whether destinationId is an ObjectId OR null (Home)
      const movedFileIdSet = new Set(fileIds);
      const movedFolderIdSet = new Set(folderIds);

      setFiles((prevFiles) => prevFiles.filter((file) => !movedFileIdSet.has(String(file._id || file.id))));
      setFolders((prevFolders) => prevFolders.filter((folder) => !movedFolderIdSet.has(String(folder._id || folder.id))));

      // 3. Invalidate duplicate cache ref & trigger background re-sync
      lastFetchedFolderIdRef.current = undefined;
      if (typeof fetchFiles === 'function') fetchFiles(sourceFolderId, true);
      if (typeof fetchFolders === 'function') fetchFolders(sourceFolderId);
      if (typeof fetchStorageStats === 'function') fetchStorageStats();

      // 4. Render Google Drive Toast with Undo in Native CloudGuard Pill Style
      const toastMessage = getMoveSuccessMessage(items, destinationName);

      showPillToast({
        message: toastMessage,
        actionText: 'Undo',
        onAction: () => handleUndoMove(items, sourceFolderId),
        duration: 6000,
      });
    } catch (err) {
      console.error('Batch move error:', err);
      addToast('error', err.response?.data?.error || err.response?.data?.message || 'Failed to move items');
    } finally {
      setIsMoveLoading(false);
    }
  };

  const handleExecuteBatchMove = handleMoveConfirm;

  useEffect(() => {
    if (token && token !== 'cookie-session') {
      axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
    } else {
      delete axios.defaults.headers.common['Authorization'];
    }
  }, [token]);

  // Navigation & route listener effect (Single Source of Truth for Folder Navigation):
  useEffect(() => {
    const token = getActiveToken();
    if (!token) return;

    // Strict route guard: Only run on the main dashboard view
    const pathname = window.location.pathname;
    if (pathname !== '/dashboard' && pathname !== '/dashboard/') {
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);
    const activeFolderId = searchParams.get('folder') || null;

    // Skip duplicate execution if already fetching or loaded for this exact folder
    if (lastFetchedFolderIdRef.current === activeFolderId) {
      return;
    }
    lastFetchedFolderIdRef.current = activeFolderId;

    // Trigger single coordinated fetch
    fetchFolders(activeFolderId);
    fetchFiles(activeFolderId, true);
    fetchStorageStats();
  }, [location.search, location.pathname, window.location.search, window.location.pathname]);

  // Real-time listener for live upload completion events across the app
  useEffect(() => {
    const handleRefresh = (event) => {
      // Prevent files & folders refetch from saturating HTTP sockets when user is on Photos tab
      const isPhotosRoute = (window.location.pathname && window.location.pathname.includes('/photos')) ||
                            (location?.pathname && location.pathname.includes('/photos'));

      if (!isPhotosRoute) {
        globalStorageStatsCache = null;
        lastFetchedFolderIdRef.current = undefined;
        const params = new URLSearchParams(window.location.search);
        const activeFolderId = currentFolderId || params.get('folder') || null;
        if (typeof fetchFiles === 'function') fetchFiles(activeFolderId, true);
        if (typeof fetchFolders === 'function') fetchFolders(activeFolderId);
      }

      // Debounce storage stats updates during active uploads to prevent Chrome socket queue starvation
      if (event?.type === 'cloudguard:all-uploads-completed') {
        if (storageStatsDebounceTimerRef.current) {
          clearTimeout(storageStatsDebounceTimerRef.current);
          storageStatsDebounceTimerRef.current = null;
        }
        if (typeof fetchStorageStats === 'function') fetchStorageStats();
      } else {
        if (storageStatsDebounceTimerRef.current) {
          clearTimeout(storageStatsDebounceTimerRef.current);
        }
        storageStatsDebounceTimerRef.current = setTimeout(() => {
          if (typeof fetchStorageStats === 'function') fetchStorageStats();
          storageStatsDebounceTimerRef.current = null;
        }, 3000);
      }
    };

    window.addEventListener('cloudguard:files-updated', handleRefresh);
    window.addEventListener('cloudguard:storage-updated', handleRefresh);
    window.addEventListener('cloudguard:all-uploads-completed', handleRefresh);
    return () => {
      if (storageStatsDebounceTimerRef.current) {
        clearTimeout(storageStatsDebounceTimerRef.current);
        storageStatsDebounceTimerRef.current = null;
      }
      window.removeEventListener('cloudguard:files-updated', handleRefresh);
      window.removeEventListener('cloudguard:storage-updated', handleRefresh);
      window.removeEventListener('cloudguard:all-uploads-completed', handleRefresh);
    };
  }, [fetchFiles, fetchStorageStats, fetchFolders, currentFolderId, location?.pathname]);

  // Upgrade Welcome Modal listener: detects ?upgraded=true or sessionStorage payload
  useEffect(() => {
    const isDashboard = location.pathname === '/dashboard' || location.pathname === '/dashboard/';
    if (!isDashboard) return;

    const isUpgraded = searchParams.get('upgraded') === 'true';
    const urlOrderId = (searchParams.get('order_id') || searchParams.get('orderId') || '').trim();
    if (urlOrderId && !isUpgraded) {
      navigate(`/pricing?order_id=${encodeURIComponent(urlOrderId)}`, { replace: true });
      return;
    }

    let welcomePayload = null;
    try {
      const raw = sessionStorage.getItem('cloudguard_upgrade_welcome');
      if (raw) {
        welcomePayload = JSON.parse(raw);
        sessionStorage.removeItem('cloudguard_upgrade_welcome');
      }
    } catch (e) {
      console.error('Failed to parse upgrade welcome payload:', e);
    }

    if (isUpgraded || welcomePayload) {
      // 1. Remove ?upgraded=true from address bar
      if (isUpgraded) {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('upgraded');
        const qs = nextParams.toString();
        navigate(qs ? `/dashboard?${qs}` : '/dashboard', { replace: true });
      }

      // 2. Trigger fresh storage and user profile fetch
      globalStorageStatsCache = null;
      if (typeof fetchStorageStats === 'function') fetchStorageStats();
      if (typeof refreshUser === 'function') refreshUser();

      // 3. Open welcome modal
      setUpgradeWelcomeData({
        planName: welcomePayload?.planName || 'CloudGuard Vault',
        storageGB: welcomePayload?.storageGB || (user?.subscription?.planId === 'tier_200gb' ? 200 : user?.subscription?.planId === 'tier_100gb' ? 100 : 50),
        billingCycle: welcomePayload?.billingCycle || 'annual',
        expiresAt: welcomePayload?.expiresAt || null,
      });
    }
  }, [location.pathname, searchParams]);

  // Separate trigger ONLY for search query or viewMode changes (never on folder navigation)
  useEffect(() => {
    const token = getActiveToken();
    if (!token) return;

    const currentPath = window.location.pathname;
    if (currentPath !== '/dashboard' && currentPath !== '/dashboard/') {
      return;
    }
    if (viewMode === 'settings' || viewMode === 'bin' || viewMode === 'shared') {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const activeFolderId = params.get('folder') || null;
    fetchFiles(activeFolderId, true);
    if (searchQuery && searchQuery.trim()) {
      fetchFolders(null, searchQuery.trim());
    } else {
      fetchFolders(activeFolderId, '');
    }
  }, [viewMode, searchQuery]);

  const fetchSharedItems = useCallback(async (targetFolderId = null) => {
    const activeToken = getActiveToken();
    if (!activeToken) return;
    setSharedLoading(true);
    try {
      const headers = getAuthHeaders();
      if (!targetFolderId) {
        const res = await axios.get(`${API_BASE_URL}/api/shares/with-me`, {
          headers,
          withCredentials: true,
        });
        setSharedItems({
          folders: Array.isArray(res.data?.folders) ? res.data.folders : [],
          files: Array.isArray(res.data?.files) ? res.data.files : [],
        });
        setSharedBreadcrumbs([]);
        setSharedFolderId(null);
        setSharedAccessLock(null);
      } else {
        const res = await axios.get(`${API_BASE_URL}/api/shares/folder/${targetFolderId}/contents`, {
          headers,
          withCredentials: true,
        });
        setSharedItems({
          folders: Array.isArray(res.data?.folders) ? res.data.folders : [],
          files: Array.isArray(res.data?.files) ? res.data.files : [],
        });
        setSharedBreadcrumbs(Array.isArray(res.data?.breadcrumbs) ? res.data.breadcrumbs : []);
        setSharedFolderId(targetFolderId);
        setSharedAccessLock(null);
      }
    } catch (err) {
      const errStatus = err.response?.status;
      const errCode = err.response?.data?.code;
      const lockCodes = ['SUBSCRIPTION_PAST_DUE', 'SUBSCRIPTION_EXPIRED', 'TRIAL_EXPIRED'];

      if (errStatus === 403 && lockCodes.includes(errCode)) {
        setSharedAccessLock({
          code: errCode,
          message: err.response?.data?.error || 'Choose a plan to access Shared with Me.',
        });
        setSharedItems({ folders: [], files: [] });
        setSharedBreadcrumbs([]);
        setSharedFolderId(null);
      } else {
        setSharedAccessLock(null);
        console.error('Failed to load shared items:', err);
        addToast('error', err.response?.data?.error || 'Failed to load shared items');
      }
    } finally {
      setSharedLoading(false);
    }
  }, []);

  const fetchSharedByMe = useCallback(async () => {
    const activeToken = getActiveToken();
    if (!activeToken) return;
    setSharedByMeLoading(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/shares/by-me`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      setSharedByMeItems(items);
      if (items.length === 0) {
        setSharedSubTab('with-me');
      }
    } catch (err) {
      console.warn('Failed to fetch outbound shares:', err?.message || err);
    } finally {
      setSharedByMeLoading(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      fetchSharedByMe();
    } else {
      setSharedByMeItems([]);
      setSharedSubTab('with-me');
    }
  }, [token, fetchSharedByMe]);

  const activeTabParam = searchParams.get('tab');
  const activeViewParam = searchParams.get('view');

  // Snap outer scroll to top cleanly when switching tabs or opening/closing folders
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, viewMode, currentFolderId, sharedFolderId, activeTabParam, activeViewParam]);

  useEffect(() => {
    if (viewMode === 'shared' || searchParams.get('tab') === 'shared') {
      fetchSharedItems(sharedFolderId);
      fetchSharedByMe();
    }
  }, [viewMode, searchParams, fetchSharedItems, fetchSharedByMe]);

  useEffect(() => {
    if (token && user) {
      refreshNotifications();
    } else if (!token) {
      clearNotifications();
    }
  }, [token, user, refreshNotifications, clearNotifications]);

  useEffect(() => {
    const handleSharesUpdated = () => {
      if (viewMode === 'shared' || searchParams.get('tab') === 'shared') {
        fetchSharedItems(sharedFolderId);
        fetchSharedByMe();
      }
    };
    const handleCloseProfileMenu = () => setShowProfileMenu(false);
    window.addEventListener('cloudguard:shares-updated', handleSharesUpdated);
    window.addEventListener('cloudguard:notification-tray-opened', handleCloseProfileMenu);
    window.addEventListener('cloudguard:upload-tray-opened', handleCloseProfileMenu);
    window.addEventListener('cloudguard:download-tray-opened', handleCloseProfileMenu);
    window.addEventListener('cloudguard:close-all-trays', handleCloseProfileMenu);
    return () => {
      window.removeEventListener('cloudguard:shares-updated', handleSharesUpdated);
      window.removeEventListener('cloudguard:notification-tray-opened', handleCloseProfileMenu);
      window.removeEventListener('cloudguard:upload-tray-opened', handleCloseProfileMenu);
      window.removeEventListener('cloudguard:download-tray-opened', handleCloseProfileMenu);
      window.removeEventListener('cloudguard:close-all-trays', handleCloseProfileMenu);
    };
  }, [viewMode, searchParams, sharedFolderId, fetchSharedItems, fetchSharedByMe]);

  const handleNavigateToSharedInbox = useCallback(() => {
    setShowProfileMenu(false);
    setSharedSubTab('with-me');
    handleNavClick('shared');
  }, [handleNavClick]);

  const handleSortByName = () => {
    if (sortBy === 'name') {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy('name');
      setSortOrder('asc');
    }
  };

  const handleSortByDate = () => {
    if (sortBy === 'date') {
      setSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy('date');
      setSortOrder('desc');
    }
  };

  // Dynamic delete success message helper
  const getDeleteSuccessMessage = (items) => {
    if (!items || items.length === 0) return 'Permanently deleted item';
    if (items.length === 1) {
      const name = items[0].name || items[0].fileName || 'Item';
      return `Permanently deleted "${name}"`;
    }
    return `Permanently deleted ${items.length} items`;
  };

  // Bulletproof folder detector: checks item properties AND cross-references folders state
  const checkIsFolder = (item) => {
    if (!item) return false;
    if (item.isFolder === true || item.type === 'folder') return true;
    const idStr = String(item._id || item.id || '');
    if (Array.isArray(folders) && folders.some((f) => String(f._id || f.id) === idStr)) {
      return true;
    }
    // Folders never have size (or size is undefined), mimeType, or originalName
    if (item.size === undefined && !item.mimeType && !item.originalName && item.name) {
      return true;
    }
    return false;
  };

  // Dedicated Undo Delete Handler
  const handleUndoDelete = async (itemsToRestore) => {
    try {
      const token = getActiveToken();
      const headers = getAuthHeaders(token);

      const folderIds = (itemsToRestore || []).filter(checkIsFolder).map((i) => i._id || i.id);
      const fileIds = (itemsToRestore || []).filter((i) => !checkIsFolder(i)).map((i) => i._id || i.id);

      await axios.post(
        `${API_BASE_URL}/api/files/restore-batch`,
        { fileIds, folderIds },
        { headers }
      );

      showPillToast({ message: 'Deletion undone', duration: 3000 });
      lastFetchedFolderIdRef.current = undefined;
      const activeFolderId = currentFolderId || new URLSearchParams(window.location.search).get('folder') || null;
      if (typeof fetchFiles === 'function') {
        await fetchFiles(activeFolderId, true);
      }
      if (typeof fetchFolders === 'function') {
        await fetchFolders(activeFolderId);
      }
      if (typeof fetchStorageStats === 'function') {
        fetchStorageStats();
      }
      invalidatePhotosCache();
    } catch (e) {
      console.error('Failed to undo deletion:', e);
      toast.error('Could not undo deletion');
    }
  };

  // Dynamic message formatting with single-line truncation
  const getDeleteToastContent = (items) => {
    if (!items || items.length === 0) return { action: 'Moved to Bin', target: 'Item' };
    if (items.length === 1) {
      return {
        action: 'Moved to Bin',
        target: items[0].name || items[0].fileName || 'Item',
      };
    }
    return {
      action: 'Moved to Bin',
      target: `${items.length} items`,
    };
  };

  const triggerDeleteToast = (itemsToRestore) => {
    const toastData = getDeleteToastContent(itemsToRestore);

    // Trigger toast using full theme-aware classes:
    toast.custom(
      (t) => (
        <div
          className={`${
            t.visible ? 'animate-in fade-in slide-in-from-bottom-3 duration-200' : 'animate-out fade-out slide-out-to-bottom-2 duration-150'
          } pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl shadow-xl border backdrop-blur-md transition-all select-none
          w-full max-w-[calc(100vw-2rem)] sm:max-w-md mx-auto
          bg-white/95 text-neutral-900 border-neutral-200/90 shadow-neutral-900/10
          dark:bg-neutral-900/95 dark:text-neutral-100 dark:border-neutral-800/90 dark:shadow-black/50`}
        >
          {/* Left: Status Dot & Truncated Filename */}
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>

            <p className="text-xs sm:text-sm font-medium truncate leading-tight">
              <span className="text-neutral-500 dark:text-neutral-400 font-normal mr-1">
                {toastData.action}
              </span>
              <span className="font-semibold text-neutral-900 dark:text-white" title={toastData.target}>
                "{toastData.target}"
              </span>
              <span className="text-neutral-400 dark:text-neutral-500 text-[11px] ml-1.5 hidden sm:inline">
                • Auto-deletes in 30 days
              </span>
            </p>
          </div>

          {/* Right: Divider, Undo Pill Button & Close Icon */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Subtle Vertical Divider */}
            <div className="h-4 w-[1px] bg-neutral-200 dark:bg-neutral-800" />

            {/* Polished Interactive Undo Button */}
            <button
              onClick={() => {
                toast.dismiss(t.id);
                handleUndoDelete(itemsToRestore);
              }}
              className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 active:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 hover:border-emerald-500/30 transition-all cursor-pointer whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            >
              Undo
            </button>

            {/* Clean Dismiss Button */}
            <button
              onClick={() => toast.dismiss(t.id)}
              className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800/80 transition-colors cursor-pointer"
              title="Dismiss"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5 stroke-[2]"/>
            </button>
          </div>
        </div>
      ),
      {
        duration: 6000,
        position: 'bottom-center',
      }
    );
  };

  // Confirm Deletion Handler
  const handleConfirmPermanentDelete = async (customTarget) => {
    const target = itemToDelete || (customTarget && !Array.isArray(customTarget) ? customTarget : (Array.isArray(customTarget) && customTarget.length === 1 ? customTarget[0] : null)) || folderToDelete || fileToDelete;

    let bulkTargets = (itemsToDelete && itemsToDelete.length > 0) ? itemsToDelete : (Array.isArray(customTarget) && customTarget.length > 1 ? customTarget : null);
    if (!target && !bulkTargets && showBulkDeleteModal) {
      const selectedFoldersList = folders
        .filter((f) => selectedFolderIds.includes(String(f._id || f.id)))
        .map((f) => ({ ...f, isFolder: true }));
      const selectedFilesList = files
        .filter((f) => selectedFileIds.includes(String(f._id || f.id)));
      bulkTargets = [...selectedFoldersList, ...selectedFilesList];
    }

    setIsDeleteModalOpen(false);
    setFolderToDelete(null);
    setFileToDelete(null);
    setShowBulkDeleteModal(false);

    // CASE A: Single Item Deletion (from three dots menu)
    if (target && !bulkTargets) {
      const rawTargetId = target._id || target.id;
      if (!rawTargetId) {
        console.warn('handleConfirmPermanentDelete: Target missing valid id, aborting');
        return;
      }
      const targetId = String(rawTargetId);
      const isFolder = checkIsFolder(target);

      setItemToDelete(null);

      // 1. Optimistic UI update: remove immediately from state
      if (isFolder) {
        setFolders((prev) => prev.filter((f) => String(f._id || f.id) !== targetId));
      } else {
        setFiles((prev) => prev.filter((f) => String(f._id || f.id) !== targetId));
      }

      try {
        const token = getActiveToken();
        const headers = getAuthHeaders(token);

        // 2. Call dedicated folder or file delete endpoint
        if (isFolder) {
          await axios.delete(`${API_BASE_URL}/api/folders/${targetId}`, { headers });
        } else {
          await axios.delete(`${API_BASE_URL}/api/files/${targetId}`, { headers });
        }

        fetchStorageStats();
        invalidatePhotosCache();

        // 3. Trigger toast with working interactive Undo callback
        const itemsToRestore = [target];
        triggerDeleteToast(itemsToRestore);
      } catch (err) {
        console.error('Delete failed:', err);
        toast.error('Failed to delete item');
        const activeFolderId = currentFolderId || new URLSearchParams(window.location.search).get('folder') || null;
        lastFetchedFolderIdRef.current = undefined;
        fetchFolders(activeFolderId);
        fetchFiles(activeFolderId, true);
      }
      return;
    }

    // CASE B: Bulk Deletion (from Floating Bar)
    if (bulkTargets && bulkTargets.length > 0) {
      const folderIds = bulkTargets.filter(checkIsFolder).map((i) => i._id || i.id).filter(Boolean);
      const fileIds = bulkTargets.filter((i) => !checkIsFolder(i)).map((i) => i._id || i.id).filter(Boolean);

      if (folderIds.length === 0 && fileIds.length === 0) {
        console.warn('handleConfirmPermanentDelete: Bulk targets contain no valid IDs, aborting');
        return;
      }

      setItemsToDelete([]);
      setSelectedFolderIds([]);
      setSelectedFileIds([]);
      clearSelection();

      if (folderIds.length > 0) {
        setFolders((prev) => prev.filter((f) => !folderIds.map(String).includes(String(f._id || f.id))));
      }
      if (fileIds.length > 0) {
        setFiles((prev) => prev.filter((f) => !fileIds.map(String).includes(String(f._id || f.id))));
      }

      try {
        const token = getActiveToken();
        const headers = getAuthHeaders(token);

        await axios.post(
          `${API_BASE_URL}/api/files/delete-batch`,
          { fileIds, folderIds },
          { headers }
        );

        fetchStorageStats();
        invalidatePhotosCache();

        // 3. Trigger toast with working interactive Undo callback
        const itemsToRestore = [...bulkTargets];
        triggerDeleteToast(itemsToRestore);
      } catch (err) {
        console.error('Bulk delete failed:', err);
        toast.error('Failed to delete items');
        const activeFolderId = currentFolderId || new URLSearchParams(window.location.search).get('folder') || null;
        lastFetchedFolderIdRef.current = undefined;
        fetchFolders(activeFolderId);
        fetchFiles(activeFolderId, true);
      }
    }
  };

  const confirmFolderDelete = () => handleConfirmPermanentDelete(folderToDelete);
  const confirmDelete = () => handleConfirmPermanentDelete(fileToDelete);
  const handleBulkDelete = () => handleConfirmPermanentDelete();

  const addToast = (type, message) => {
    toast.show(message, type);
  };

  useEffect(() => {
    const processNext = async () => {
      const isProcessing = uploadQueue.some(f => f.status === 'uploading' || f.status === 'analyzing');
      if (isProcessing) return;

      const nextItem = uploadQueue.find(f => f.status === 'queued');
      if (!nextItem) return;

      const { id, file, name, size } = nextItem;
      abortControllerRef.current = new AbortController();

      setUploadQueue(prev => prev.map(item => item.id === id ? { ...item, status: 'uploading' } : item));
      prevUploadRef.current = { time: Date.now(), loaded: 0, speed: 0 };

      let finalStatus = 'completed';
      let errorMsg = null;
      let securityThreat = false;
      let currentFileId = null;

      try {
        // Ensure actual File reference is resolved whether nextItem is a File or an Object wrapper
        const fileObj = nextItem.file instanceof File ? nextItem.file : (nextItem instanceof File ? nextItem : nextItem.file || nextItem);

        const payload = {
          fileName: fileObj.name || name,
          name: fileObj.name || name,
          fileSize: fileObj.size !== undefined ? fileObj.size : size,
          size: fileObj.size !== undefined ? fileObj.size : size,
          mimeType: fileObj.type || 'application/octet-stream',
          type: fileObj.type || 'application/octet-stream',
          folderId: currentFolderId || null,
          folder: currentFolderId || null,
        };

        // 1. Request presigned direct S3 upload ticket with quota enforcement
        const presignRes = await axios.post(`${API_BASE_URL}/api/files/presigned-url`, payload, {
          headers: getAuthHeaders(getActiveToken()),
        });
        const presignedUrl = presignRes.data.presignedUrl || presignRes.data.signedUrl;
        const fileId = presignRes.data.fileId;
        currentFileId = fileId;

        // 2. Direct S3 Upload with native progress tracking (without server proxying)
        const s3Axios = axios.create();
        delete s3Axios.defaults.headers.common['Authorization'];
        const [thumbnailData] = await Promise.all([
          generateMediaThumbnail(fileObj).catch(() => null),
          s3Axios.put(presignedUrl, fileObj, {
            headers: {
              'Content-Type': fileObj.type || 'application/octet-stream'
            },
            transformRequest: [(data, headers) => {
              if (headers) {
                delete headers.Authorization;
                delete headers.authorization;
              }
              return data;
            }],
            signal: abortControllerRef.current.signal,
            onUploadProgress: (progressEvent) => {
              const totalBytes = fileObj.size !== undefined ? fileObj.size : size;
              const percentCompleted = totalBytes > 0 ? Math.round((progressEvent.loaded * 100) / totalBytes) : 100;
              const now = Date.now();
              const timeElapsed = now - prevUploadRef.current.time;
              if (timeElapsed >= 500) {
                const bytesLoadedSinceLast = progressEvent.loaded - prevUploadRef.current.loaded;
                const speedBps = (bytesLoadedSinceLast / timeElapsed) * 1000;
                prevUploadRef.current = { time: now, loaded: progressEvent.loaded, speed: speedBps };
              }

              setUploadQueue(prev => prev.map(item => item.id === id ? {
                ...item,
                progress: percentCompleted,
                loadedBytes: progressEvent.loaded,
                speed: prevUploadRef.current.speed
              } : item));
            }
          }),
        ]);

        // 3. Status update to analyzing
        setUploadQueue(prev => prev.map(item => item.id === id ? { ...item, status: 'analyzing' } : item));

        // Compute client-side SHA-256 using Web Crypto API
        const computedSha256 = nextItem.fileHash || await computeSHA256(fileObj);

        // 4. Finalize & graceful scan execution (auto-purged on threat)
        const finalizeRes = await axios.post(`${API_BASE_URL}/api/files/finalize-upload`, {
          fileId: currentFileId,
          sha256: computedSha256 || undefined,
          thumbnail: thumbnailData || undefined,
        }, {
          signal: abortControllerRef.current.signal
        });

        if (finalizeRes.data && finalizeRes.data.isMalicious) {
          finalStatus = 'threat_detected';
          securityThreat = true;
        } else if (finalizeRes.data && finalizeRes.data.file) {
          finalStatus = 'completed';
          const uploadedFile = finalizeRes.data.file;
          setFiles(prevFiles => {
            const safePrevFiles = Array.isArray(prevFiles) ? prevFiles : [];
            if (safePrevFiles.some(pf => pf?._id === uploadedFile?._id)) return safePrevFiles;
            return [uploadedFile, ...safePrevFiles];
          });
          invalidatePhotosCache();
          window.dispatchEvent(
            new CustomEvent('cloudguard:media-uploaded', {
              detail: uploadedFile
            })
          );
        }
      } catch (err) {
        if (axios.isCancel(err) || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          finalStatus = 'failed';
          errorMsg = 'Canceled';
          if (currentFileId) {
            try { await axios.delete(`${API_BASE_URL}/api/files/${currentFileId}`); } catch(e){}
          }
        } else if (err.response?.data?.isMalicious || err.response?.data?.error === 'File blocked: Malicious content detected') {
          finalStatus = 'threat_detected';
          securityThreat = true;
          errorMsg = 'Security threat intercepted';
        } else {
          finalStatus = 'failed';
          errorMsg = err.response?.data?.error || 'Upload failed';
        }
      }

      setUploadQueue(prev => {
        const currentItem = prev.find(i => i.id === id);
        if (currentItem && currentItem.status === 'failed' && currentItem.error === 'Canceled') {
          return prev;
        }
        return prev.map(item => item.id === id ? { ...item, status: finalStatus, error: errorMsg } : item);
      });

      if (securityThreat) {
        addToast('error', `Threat detected: "${name}" was automatically purged from storage.`);
      } else if (finalStatus === 'completed') {
        addToast('success', `"${name}" uploaded & verified clean.`);
        invalidatePhotosCache();
      } else if (finalStatus === 'failed' && errorMsg !== 'Canceled') {
        addToast('error', errorMsg || `Upload failed for ${name}`);
      }

      // Single Batch Refresh: Only call fetchFiles() and fetchStorageStats() once when the ENTIRE queue finishes
      const remainingQueued = uploadQueue.filter(
        item => item.id !== id && ['queued', 'uploading', 'analyzing'].includes(item.status)
      ).length;

      if (remainingQueued === 0) {
        try {
          lastFetchedFolderIdRef.current = undefined;
          await fetchFiles(currentFolderId || null, true);
          await fetchStorageStats();
        } catch (err) {
          console.error("Failed to fetch updates:", err);
        }
      }
    };

    processNext();
  }, [uploadQueue, fetchFiles, fetchStorageStats, currentFolderId, addToast]);


  const handleFileUpload = async (filesToUpload) => {
    if (!filesToUpload || filesToUpload.length === 0) return;

    const totalUploadSize = Array.from(filesToUpload).reduce((sum, file) => sum + file.size, 0);
    const availableBytes = (storageStats?.storageLimit || storageStats?.totalLimitBytes || defaultStorageLimit) - (storageStats?.storageUsed || storageStats?.usedBytes || 0);
    
    if (totalUploadSize > availableBytes) {
      addToast('error', "Upload Failed: Insufficient storage space.");
      return;
    }

    const newItems = Array.from(filesToUpload).map(file => ({
      id: Date.now() + Math.random().toString(36).substr(2, 9),
      file,
      name: file.name,
      size: file.size,
      progress: 0,
      loadedBytes: 0,
      speed: 0,
      status: 'queued',
      error: null
    }));

    setUploadQueue(prev => [...prev, ...newItems]);
    setIsUploadDrawerOpen(true);
  };

  const getFilesFromEntry = async (entry, path = '') => {
    if (entry.isFile) {
      return new Promise((resolve) => {
        entry.file(file => {
          file.customPath = path + file.name;
          resolve([file]);
        });
      });
    } else if (entry.isDirectory) {
      const dirReader = entry.createReader();
      return new Promise((resolve) => {
        dirReader.readEntries(async (entries) => {
          let files = [];
          for (let i = 0; i < entries.length; i++) {
            const nestedFiles = await getFilesFromEntry(entries[i], path + entry.name + '/');
            files = files.concat(nestedFiles);
          }
          resolve(files);
        });
      });
    }
    return [];
  };

  const handleFolderSelect = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    setIsReadingFolder(true);
    await new Promise((r) => setTimeout(r, 0));

    try {
      const items = files.map((file) => ({
        file,
        relativePath: (file.webkitRelativePath || file.name).replace(/\\/g, '/'),
      }));

      const hasDirectory = items.some((item) => {
        const rawPath = item.relativePath || item.file?.name || '';
        return rawPath.replace(/\\/g, '/').includes('/');
      });

      if (hasDirectory) {
        const totalBytes = items.reduce((sum, item) => sum + (item.file?.size || 0), 0);
        const firstDirItem = items.find((item) => (item.relativePath || '').replace(/\\/g, '/').includes('/'));
        const folderName = firstDirItem
          ? firstDirItem.relativePath.replace(/\\/g, '/').split('/')[0]
          : 'Folder';

        setExcludeDevFolders(false);
        setIsReadingFolder(false);
        setPendingFolderUpload({
          folderName,
          fileCount: items.length,
          totalBytes,
          items,
        });
        return;
      }

      setIsReadingFolder(false);
      await processFolderUpload(items);
    } catch (err) {
      console.error('Error selecting folder:', err);
    } finally {
      setIsReadingFolder(false);
    }
  };

  const handleUploadFolderClick = (e) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    setIsUploadMenuOpen(false);
    folderInputRef.current?.click();
  };

  const processFolderUpload = async (itemsWithPaths) => {
    if (!itemsWithPaths || itemsWithPaths.length === 0) return;
    const token = getActiveToken();

    // 1. Pre-flight quota check: storageUsed + totalBatchBytes > storageLimit
    const totalBatchBytes = itemsWithPaths.reduce((sum, item) => sum + (item.file?.size || 0), 0);
    const storageUsed = storageStats?.storageUsed || storageStats?.usedBytes || storageStats?.used || 0;
    const storageLimit = storageStats?.storageLimit || storageStats?.totalLimitBytes || storageStats?.limit || defaultStorageLimit || 5368709120;

    if (storageUsed + totalBatchBytes > storageLimit) {
      if (toast && typeof toast.error === 'function') {
        toast.error('Storage quota exceeded. Not enough space in your vault for this folder.');
      }
      return;
    }

    const activeFolderId = currentFolderId || new URLSearchParams(window.location.search).get('folder') || null;

    const hasDirectory = itemsWithPaths.some((item) => {
      const rawPath = item.relativePath || item.file?.name || '';
      return rawPath.replace(/\\/g, '/').includes('/');
    });

    // If a mobile browser returns flat files with no webkitRelativePath folder prefix
    if (!hasDirectory) {
      const flatFiles = itemsWithPaths.map((item) => item.file).filter(Boolean);
      if (flatFiles.length > 0) {
        if (typeof enqueueFiles === 'function') {
          enqueueFiles(flatFiles, activeFolderId);
        } else {
          await handleFileUpload(flatFiles);
        }
      }
      return;
    }

    // 0ms Tray Open: resolve initial folder name and trigger tray immediately
    const firstRel = itemsWithPaths[0]?.relativePath || itemsWithPaths[0]?.file?.name || 'Folder';
    const initialFolderName = firstRel.replace(/\\/g, '/').split('/')[0] || 'Folder';

    const abortController = new AbortController();
    if (typeof startFolderPrep === 'function') {
      startFolderPrep({
        folderName: initialFolderName,
        createdCount: 0,
        totalFolders: 0,
        totalFiles: itemsWithPaths.length,
        abortController,
      });
    }

    // Yield immediately so React paints and opens the tray at 0ms before heavy path extraction
    await new Promise((r) => setTimeout(r, 0));

    // Determine folder stats for folder preparation progress
    const uniqueDirs = new Set();
    let rootFolderName = initialFolderName;
    for (const item of itemsWithPaths) {
      const rawPath = item.relativePath || item.file?.name || '';
      const cleanPath = rawPath.replace(/\\/g, '/');
      if (cleanPath.includes('/')) {
        const parts = cleanPath.split('/');
        if (!rootFolderName || rootFolderName === 'Folder') {
          rootFolderName = parts[0];
        }
        parts.pop(); // remove file name
        let accumulated = '';
        for (const p of parts) {
          accumulated = accumulated ? `${accumulated}/${p}` : p;
          uniqueDirs.add(accumulated);
        }
      }
    }

    if (typeof updateFolderPrep === 'function') {
      updateFolderPrep({
        folderName: rootFolderName,
        totalFolders: uniqueDirs.size,
        totalFiles: itemsWithPaths.length,
        createdCount: 0,
      });
    }

    try {
      // 2. Create directory tree in database (bulk ensure-tree with depth fallback)
      const folderMap = await createFolderHierarchy(
        itemsWithPaths,
        activeFolderId,
        token,
        {
          onProgress: (progress) => {
            if (typeof updateFolderPrep === 'function') {
              updateFolderPrep({
                ...progress,
                folderName: rootFolderName,
                totalFolders: uniqueDirs.size,
                totalFiles: itemsWithPaths.length,
              });
            }
          },
          signal: abortController.signal,
        }
      );

      // 3. Map each file to resolved targetFolderId and pass batch to enqueueFiles(...)
      const filesToEnqueue = itemsWithPaths.map((item) => {
        let targetFolderId = activeFolderId;
        const rawPath = item.relativePath || item.file?.name || '';
        const relPath = rawPath.replace(/\\/g, '/');
        if (relPath.includes('/')) {
          const dirPath = relPath.substring(0, relPath.lastIndexOf('/'));
          targetFolderId = folderMap.get(dirPath) || activeFolderId;
        }
        return {
          file: item.file,
          targetFolderId,
        };
      });

      if (typeof enqueueFiles === 'function') {
        enqueueFiles(filesToEnqueue, activeFolderId);
      } else {
        await handleFileUpload(filesToEnqueue);
      }

      // 4. Dispatch files-updated event so new folder appears immediately
      window.dispatchEvent(
        new CustomEvent('cloudguard:files-updated', { detail: { folderId: activeFolderId } })
      );
    } catch (err) {
      if (err.name === 'AbortError' || abortController.signal.aborted) {
        if (toast && typeof toast.info === 'function') {
          toast.info('Folder preparation cancelled');
        }
        return;
      }
      console.error('Folder upload processing error:', err);
      const errorMsg = err?.response?.data?.error || err?.message || 'Failed to upload folder';
      if (toast && typeof toast.error === 'function') {
        toast.error(errorMsg);
      }
    } finally {
      if (typeof clearFolderPrep === 'function') {
        clearFolderPrep();
      }
    }
  };

  const onDragEnter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    setIsDragging(true);
  };

  const onDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = 'copy';
    }
    setIsDragging(true);
  };

  const onDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (!e.currentTarget.contains(e.relatedTarget) || dragCounterRef.current === 0) {
      dragCounterRef.current = 0;
      setIsDragging(false);
    }
  };

  const onDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDragging(false);

    // Synchronously capture DataTransfer files and FileSystemEntry handles before any await
    const rawFiles = Array.from(e.dataTransfer?.files || []);
    const rawEntries = Array.from(e.dataTransfer?.items || [])
      .map((item) => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
      .filter(Boolean);

    if (rawFiles.length === 0 && rawEntries.length === 0) {
      return;
    }

    try {
      setIsReadingFolder(true);
      const items = await extractDroppedItems(rawEntries, rawFiles);
      if (!items || items.length === 0) {
        toast.error('No readable files found in dropped item.');
        return;
      }

      const hasFolderStructure = items.some((item) => {
        const rawPath = item.relativePath || item.file?.name || '';
        return rawPath.replace(/\\/g, '/').includes('/');
      });

      if (hasFolderStructure) {
        const totalBytes = items.reduce((sum, item) => sum + (item.file?.size || 0), 0);
        const firstDirItem = items.find((item) => (item.relativePath || '').replace(/\\/g, '/').includes('/'));
        const folderName = firstDirItem
          ? firstDirItem.relativePath.replace(/\\/g, '/').split('/')[0]
          : 'Folder';

        setExcludeDevFolders(false);
        setPendingFolderUpload({
          folderName,
          fileCount: items.length,
          totalBytes,
          items,
        });
        return;
      }

      // Flat file drop: pre-flight quota check and immediate enqueue into activeFolderId
      const flatFiles = items.map((item) => item.file).filter(Boolean);
      if (flatFiles.length === 0) {
        toast.error('No readable files found in dropped item.');
        return;
      }

      const totalBatchBytes = flatFiles.reduce((sum, file) => sum + (file.size || 0), 0);
      const storageUsed = storageStats?.storageUsed || storageStats?.usedBytes || storageStats?.used || 0;
      const storageLimit = storageStats?.storageLimit || storageStats?.totalLimitBytes || storageStats?.limit || defaultStorageLimit || 5368709120;

      if (storageUsed + totalBatchBytes > storageLimit) {
        toast.error('Storage quota exceeded. Not enough space in your vault for these files.');
        return;
      }

      const activeFolderId = currentFolderId || new URLSearchParams(window.location.search).get('folder') || null;
      if (typeof enqueueFiles === 'function') {
        enqueueFiles(flatFiles, activeFolderId);
      } else {
        await handleFileUpload(flatFiles);
      }
    } catch (err) {
      console.error('Drop error:', err);
      toast.error(err?.message || 'Failed to read dropped files.');
    } finally {
      setIsReadingFolder(false);
    }
  };

  const onFileInputChange = async (e) => {
    if (e.target.files && e.target.files.length > 0) {
      const allFiles = Array.from(e.target.files);
      if (typeof enqueueFiles === 'function') {
        enqueueFiles(allFiles, currentFolderId);
      } else {
        await handleFileUpload(allFiles);
      }
      e.target.value = null; // Clear input to allow re-uploading same file name
    }
  };

  const triggerFileInput = () => {
    fileInputRef.current?.click();
  };

  const getIconForType = (type) => {
    if (!type || typeof type !== 'string') return 'insert_drive_file';
    switch (type.toLowerCase()) {
      case 'pdf': return 'picture_as_pdf';
      case 'zip': return 'folder_zip';
      case 'pptx': return 'slideshow';
      case 'png': 
      case 'jpg':
      case 'jpeg': return 'image';
      case 'folder': return 'folder';
      case 'mp4':
      case 'webm':
      case 'ogg': return 'movie';
      default: return 'insert_drive_file';
    }
  };

  const PREVIEW_URL_CACHE_TTL_MS = 20 * 60 * 1000;

  const getCachedPreviewUrl = useCallback((fileId) => {
    if (!fileId) return null;
    const idStr = String(fileId);
    const entry = previewUrlCacheRef.current.get(idStr);
    if (entry && entry.expiresAt > Date.now()) {
      return entry.url;
    }
    if (entry) {
      previewUrlCacheRef.current.delete(idStr);
    }
    return getCachedFileAccessUrl(idStr) || getCachedAccessUrl(idStr);
  }, []);

  const cachePreviewUrl = useCallback((fileId, url) => {
    if (!fileId || !url) return;
    const idStr = String(fileId);
    previewUrlCacheRef.current.set(idStr, {
      url,
      expiresAt: Date.now() + PREVIEW_URL_CACHE_TTL_MS,
    });
    setCachedFileAccessUrl(idStr, url);
  }, []);

  const prefetchFileAccessUrl = useCallback(async (file) => {
    if (!file || file.isFolder) return;
    const fileId = file._id || file.id;
    if (!fileId) return;
    const idStr = String(fileId);
    if (getCachedPreviewUrl(idStr)) return;

    try {
      const url = await fetchAccessUrl(idStr, token);
      if (url) {
        cachePreviewUrl(idStr, url);
      }
    } catch (e) {
      // Non-blocking prefetch failure ignored
    }
  }, [token, getCachedPreviewUrl, cachePreviewUrl]);

  const handlePreview = async (file) => {
    if (file.isFolder) {
      setCurrentDirectory(file.diskName || file.name);
      return;
    }
    if (file.isMalicious || file.status === 'Malicious' || file.status === 'malware' || file.securityStatus === 'threat_purged') {
      addToast('error', 'Cannot preview infected file');
      return;
    }
    
    const reqId = ++previewRequestIdRef.current;

    try {
      const type = (file.type || (file.name || '').split('.').pop() || '').toLowerCase();
      const isVideoFile = Boolean(
        file.mimeType?.startsWith('video/') ||
        file.mimetype?.startsWith('video/') ||
        ['mp4', 'mkv', 'webm', 'mov', 'avi', 'flv', 'wmv', 'ogg', 'm4v', '3gp'].includes(type)
      );
      const cachedUrl = getCachedPreviewUrl(file._id);
      const isTextPreviewFile = !isVideoFile && TEXT_PREVIEW_EXTENSIONS.has(type);

      if (cachedUrl) {
        if (previewRequestIdRef.current !== reqId) return;
        setPreviewUrl(cachedUrl);
        setPreviewFile(file);
        setIsPreviewOpen(true);

        if (isTextPreviewFile) {
          setPreviewText('Loading...');
          const text = await fetchTextPreviewContent(cachedUrl);
          if (previewRequestIdRef.current !== reqId) return;
          setPreviewText(text);
        }
        return;
      }

      setPreviewUrl(null);
      setPreviewFile(file);
      setIsPreviewOpen(true);
      if (isTextPreviewFile) {
        setPreviewText('Loading...');
      }

      const url = await fetchAccessUrl(file._id, token);
      if (previewRequestIdRef.current !== reqId) return;
      if (!url) throw new Error("Could not fetch secure access URL");
      cachePreviewUrl(file._id, url);
      setPreviewUrl(url);

      if (isTextPreviewFile) {
        const text = await fetchTextPreviewContent(url);
        if (previewRequestIdRef.current !== reqId) return;
        setPreviewText(text);
      }
    } catch (err) {
      if (previewRequestIdRef.current !== reqId) return;
      addToast('error', "Preview failed: " + err.message);
      handleClosePreview();
    }
  };

  const sanitizeZipBaseName = (name, fallback = 'CloudGuard_Archive') =>
    String(name || fallback).replace(/[\\/:*?"<>|]/g, '_').trim() || fallback;

  const fetchSharedFolderManifest = async (folder, signal) => {
    const folderId = folder?._id || folder?.id;
    if (!folderId) throw new Error('Invalid folder selected');
    const res = await axios.get(`${API_BASE_URL}/api/shares/folder/${folderId}/download-manifest`, {
      headers: getAuthHeaders(),
      withCredentials: true,
      ...(signal ? { signal } : {}),
    });
    return res.data || { folderName: folder?.name || 'Shared_Folder', totalFiles: 0, totalBytes: 0, files: [] };
  };

  const mapManifestFilesToBatch = (manifestFiles = []) =>
    manifestFiles.map((mf) => ({
      name: mf.name || 'file',
      archivePath: mf.archivePath || mf.name || 'file',
      size: Number(mf.size) || 0,
      mimeType: mf.mimeType,
      s3Url: mf.downloadUrl,
      url: mf.downloadUrl,
      downloadUrl: mf.downloadUrl,
    }));

  const buildCombinedBatchEntries = (manifests = [], standaloneFiles = []) => {
    const usedArchivePaths = new Set();
    const combinedFiles = [];
    const rootNameCounts = new Map();

    for (const manifest of manifests) {
      const folderName = sanitizeZipBaseName(manifest.folderName, 'Folder');
      const count = (rootNameCounts.get(folderName) || 0) + 1;
      rootNameCounts.set(folderName, count);
      const uniqueRootPrefix = count > 1 ? `${folderName} (${count})` : folderName;

      for (const mf of manifest.files || []) {
        let archivePath = mf.archivePath || mf.name || 'file';
        if (count > 1) {
          const slashIdx = archivePath.indexOf('/');
          archivePath = slashIdx >= 0 ? `${uniqueRootPrefix}${archivePath.slice(slashIdx)}` : `${uniqueRootPrefix}/${archivePath}`;
        }
        usedArchivePaths.add(archivePath);
        combinedFiles.push({
          name: mf.name || 'file',
          archivePath,
          size: Number(mf.size) || 0,
          mimeType: mf.mimeType,
          s3Url: mf.downloadUrl,
          url: mf.downloadUrl,
          downloadUrl: mf.downloadUrl,
        });
      }
    }

    for (const sf of standaloneFiles) {
      const fileName = sanitizeZipBaseName(sf.originalName || sf.name, 'file');
      let archivePath = fileName;
      if (usedArchivePaths.has(archivePath)) {
        const dotIdx = fileName.lastIndexOf('.');
        const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
        const ext = dotIdx > 0 ? fileName.slice(dotIdx) : '';
        let counter = 1;
        while (usedArchivePaths.has(`${stem} (${counter})${ext}`)) {
          counter++;
        }
        archivePath = `${stem} (${counter})${ext}`;
      }
      usedArchivePaths.add(archivePath);
      combinedFiles.push({
        ...sf,
        name: sf.originalName || sf.name || fileName,
        archivePath,
      });
    }

    const totalBytes = combinedFiles.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
    return { combinedFiles, totalBytes };
  };

  const isDownloadAbortError = (err) =>
    err?.message === 'DOWNLOAD_CANCELLED' ||
    err?.name === 'AbortError' ||
    err?.name === 'CanceledError' ||
    err?.code === 'ERR_CANCELED' ||
    Boolean(axios.isCancel?.(err));

  const handleSharedFolderDownload = async (folder) => {
    if (!folder || !folder._id) return false;
    const neutralFolderName = sanitizeZipBaseName(folder.name, 'Shared_Folder');

    try {
      setIsDownloading(true);
      setDownloadProgress({ percent: 0, text: `Preparing ${folder.name || 'folder'}...` });

      const result = await runTrackedDownload(
        {
          name: neutralFolderName,
          initialText: 'Fetching folder contents...',
          autoOpenTray: true,
        },
        async (onProgress, registerCancel) => {
          const abortController = new AbortController();
          registerCancel(() => abortController.abort());

          const manifest = await fetchSharedFolderManifest(folder, abortController.signal);
          const manifestFiles = Array.isArray(manifest.files) ? manifest.files : [];

          if (manifestFiles.length === 0) {
            toast.info('This folder is empty.');
            return { skipped: true };
          }

          const folderLabel = sanitizeZipBaseName(manifest.folderName || folder.name, 'Shared_Folder');
          const batchItems = mapManifestFilesToBatch(manifestFiles);
          const totalBytes = batchItems.reduce((sum, mf) => sum + (Number(mf.size) || 0), 0);
          const willStreamSequentially = isSequentialDownloadBatch(batchItems, totalBytes);
          const resolvedDisplayName = willStreamSequentially
            ? `${folderLabel} (${manifestFiles.length} files)`
            : `${folderLabel}.zip`;

          const syncProgress = (progress) => {
            setDownloadProgress({ percent: progress.percent || 0, text: progress.text || '' });
            onProgress(progress);
          };

          syncProgress({
            name: resolvedDisplayName,
            percent: 0,
            loaded: 0,
            total: totalBytes,
            speed: '',
            text: `0 B / ${manifestFiles.length} files`,
          });

          const batchRes = await downloadBatchZipWithProgress(
            batchItems,
            syncProgress,
            registerCancel,
            (noticeMsg) => toast.info(noticeMsg),
            { zipFileName: `${folderLabel}.zip` }
          );

          if (batchRes?.mode === 'stream') {
            toast.info(`${manifestFiles.length} downloads started in browser`);
          } else {
            toast.success(`Downloaded ${folderLabel}.zip`);
          }
          return { ...batchRes, totalBytes, name: resolvedDisplayName };
        }
      );

      return !result?.skipped;
    } catch (err) {
      if (!isDownloadAbortError(err)) {
        toast.error(err.response?.data?.error || err.message || 'Shared folder download failed');
      }
      return false;
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSharedFileDownload = async (file) => {
    if (!file || !file._id) return;
    try {
      const res = await axios.get(`${API_BASE_URL}/api/shares/file/${file._id}/access?download=true`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      const signedUrl = res.data?.url;
      if (!signedUrl) throw new Error('Could not generate shared download URL');

      const a = document.createElement('a');
      a.href = signedUrl;
      a.download = file.originalName || file.name || 'download';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(`Download started: ${file.originalName || file.name}`);
    } catch (err) {
      toast.error(err.response?.data?.error || err.message || 'Shared download failed');
    }
  };

  const handleSharedFilePreview = async (file) => {
    if (!file || !file._id) return;
    const reqId = ++previewRequestIdRef.current;
    try {
      const res = await axios.get(`${API_BASE_URL}/api/shares/file/${file._id}/access`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      if (previewRequestIdRef.current !== reqId) return;
      const signedUrl = res.data?.url;
      if (!signedUrl) throw new Error('Could not generate shared preview URL');

      const accessFile = res.data?.file || file;
      const fileName = accessFile.originalName || accessFile.name || file.name || 'file';
      const ext = (fileName.split('.').pop() || '').toLowerCase();

      setPreviewUrl(signedUrl);
      setPreviewFile({
        ...accessFile,
        name: fileName,
        type: ext,
        isShared: true,
      });
      setIsPreviewOpen(true);

      if (TEXT_PREVIEW_EXTENSIONS.has(ext)) {
        setPreviewText('Loading...');
        try {
          const text = await fetchTextPreviewContent(signedUrl);
          if (previewRequestIdRef.current !== reqId) return;
          setPreviewText(text);
        } catch (textErr) {
          if (previewRequestIdRef.current !== reqId) return;
          setPreviewText(`Failed to load text preview (${textErr.message}).`);
        }
      }
    } catch (err) {
      if (previewRequestIdRef.current !== reqId) return;
      addToast('error', err.response?.data?.error || err.message || 'Shared preview failed');
    }
  };

  const handleRemoveFromShared = async (shareId, itemLabel) => {
    if (!shareId) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/shares/${shareId}`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      toast.success(`Removed "${itemLabel}" from Shared with me`);
      fetchSharedItems(sharedFolderId);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to remove shared item');
    }
  };

  const handleRevokeByMeShare = async (shareId, recipientLabel, itemName) => {
    if (!shareId) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/shares/${shareId}`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      toast.success(`Removed ${recipientLabel} from "${itemName}"`);
      fetchSharedByMe();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to revoke share access');
    }
  };

  const toggleSharedSelect = useCallback((itemId, e) => {
    if (e) e.stopPropagation();
    const idStr = String(itemId);
    setSelectedSharedIds((prev) =>
      prev.includes(idStr) ? prev.filter((id) => id !== idStr) : [...prev, idStr]
    );
  }, []);

  const handleToggleSharedSelectAll = useCallback(() => {
    if (isAllSharedSelected) {
      setSelectedSharedIds([]);
    } else {
      setSelectedSharedIds(visibleSharedEntries.map((entry) => entry.id));
    }
  }, [isAllSharedSelected, visibleSharedEntries]);

  const handleSharedBatchDownload = async () => {
    if (selectedSharedEntries.length === 0) return;

    const selectedFolders = selectedSharedEntries.filter((e) => e.isFolder).map((e) => e.item);
    const selectedFiles = selectedSharedEntries.filter((e) => !e.isFolder).map((e) => e.item);

    const resolveStandaloneSharedFiles = async (files, signal) => {
      if (files.length === 0) return [];
      if (isSharedByMeTab) {
        return files;
      }
      return Promise.all(
        files.map(async (f) => {
          const res = await axios.get(`${API_BASE_URL}/api/shares/file/${f._id}/access?download=true`, {
            headers: getAuthHeaders(),
            withCredentials: true,
            ...(signal ? { signal } : {}),
          });
          const signedUrl = res.data?.url;
          if (!signedUrl) {
            throw new Error(`Could not generate download URL for "${f.originalName || f.name}"`);
          }
          return {
            ...f,
            _id: undefined,
            id: undefined,
            name: f.originalName || f.name || 'file',
            s3Url: signedUrl,
            url: signedUrl,
            downloadUrl: signedUrl,
          };
        })
      );
    };

    // Case 2: Single folder only -> delegate cleanly to tracked {folder.name}.zip runner
    if (selectedFolders.length === 1 && selectedFiles.length === 0) {
      const downloaded = await handleSharedFolderDownload(selectedFolders[0]);
      if (downloaded) {
        setSelectedSharedIds([]);
      }
      return;
    }

    const isSingleFile = selectedFolders.length === 0 && selectedFiles.length === 1;
    const trackedName = isSingleFile
      ? (selectedFiles[0].originalName || selectedFiles[0].name || 'Shared File')
      : `Preparing ${selectedFolders.length + selectedFiles.length} items...`;
    const initialTotalSize = selectedFolders.length === 0
      ? selectedFiles.reduce((sum, f) => sum + (Number(f.size) || 0), 0)
      : 0;

    try {
      setIsDownloading(true);
      setDownloadProgress({ percent: 0, text: 'Preparing shared items...' });

      const result = await runTrackedDownload(
        {
          name: trackedName,
          size: initialTotalSize,
          initialText: isSingleFile ? 'Preparing download...' : 'Fetching shared items...',
          autoOpenTray: true,
        },
        async (onProgress, registerCancel) => {
          const abortController = new AbortController();
          registerCancel(() => abortController.abort());

          const syncProgress = (progress) => {
            setDownloadProgress({ percent: progress.percent || 0, text: progress.text || '' });
            onProgress(progress);
          };

          // Case 1: Single file only
          if (isSingleFile) {
            const [resolvedSingle] = await resolveStandaloneSharedFiles(selectedFiles, abortController.signal);
            const singleRes = await downloadSingleFileWithProgress(
              resolvedSingle,
              syncProgress,
              registerCancel
            );
            const fileName = resolvedSingle.originalName || resolvedSingle.name || 'file';
            if (singleRes?.mode === 'stream') {
              toast.info(`Download started in browser: ${fileName}`);
            } else {
              toast.success(`Downloaded: ${fileName}`);
            }
            return { ...singleRes, totalBytes: Number(resolvedSingle.size) || 0 };
          }

          // Case 3: Multiple files only
          if (selectedFolders.length === 0 && selectedFiles.length > 1) {
            const resolvedFiles = await resolveStandaloneSharedFiles(selectedFiles, abortController.signal);
            const totalBytes = resolvedFiles.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
            const willStreamSequentially = isSequentialDownloadBatch(resolvedFiles, totalBytes);
            const resolvedDisplayName = willStreamSequentially
              ? `${resolvedFiles.length} files`
              : 'CloudGuard_Shared_Batch.zip';

            syncProgress({
              name: resolvedDisplayName,
              percent: 0,
              loaded: 0,
              total: totalBytes,
              speed: '',
              text: `Preparing ${resolvedFiles.length} files...`,
            });

            const batchRes = await downloadBatchZipWithProgress(
              resolvedFiles,
              syncProgress,
              registerCancel,
              (noticeMsg) => toast.info(noticeMsg),
              { zipFileName: 'CloudGuard_Shared_Batch.zip' }
            );
            if (batchRes?.mode === 'stream') {
              toast.info(`${resolvedFiles.length} downloads started in browser`);
            } else {
              toast.success(`Downloaded ${resolvedFiles.length} files as ZIP`);
            }
            return { ...batchRes, totalBytes, name: resolvedDisplayName };
          }

          // Case 4: Multiple folders or mixed folders + standalone files -> CloudGuard_Shared_Batch.zip
          const [manifests, resolvedStandaloneFiles] = await Promise.all([
            Promise.all(selectedFolders.map((folder) => fetchSharedFolderManifest(folder, abortController.signal))),
            resolveStandaloneSharedFiles(selectedFiles, abortController.signal),
          ]);

          const { combinedFiles, totalBytes } = buildCombinedBatchEntries(manifests, resolvedStandaloneFiles);

          if (combinedFiles.length === 0) {
            toast.info('This folder is empty.');
            return { skipped: true };
          }

          const willStreamSequentially = isSequentialDownloadBatch(combinedFiles, totalBytes);
          const resolvedDisplayName = willStreamSequentially
            ? `${combinedFiles.length} files`
            : 'CloudGuard_Shared_Batch.zip';

          syncProgress({
            name: resolvedDisplayName,
            percent: 0,
            loaded: 0,
            total: totalBytes,
            speed: '',
            text: `Preparing ${combinedFiles.length} items...`,
          });

          const batchRes = await downloadBatchZipWithProgress(
            combinedFiles,
            syncProgress,
            registerCancel,
            (noticeMsg) => toast.info(noticeMsg),
            { zipFileName: 'CloudGuard_Shared_Batch.zip' }
          );

          if (batchRes?.mode === 'stream') {
            toast.info(`${combinedFiles.length} downloads started in browser`);
          } else {
            toast.success('Downloaded CloudGuard_Shared_Batch.zip');
          }
          return { ...batchRes, totalBytes, name: resolvedDisplayName };
        }
      );

      if (!result?.skipped) {
        setSelectedSharedIds([]);
      }
    } catch (err) {
      if (!isDownloadAbortError(err)) {
        toast.error(err.response?.data?.error || err.message || 'Shared download failed');
      }
    } finally {
      setIsDownloading(false);
    }
  };

  const handleConfirmBulkSharedAction = async () => {
    if (selectedSharedEntries.length === 0) {
      setShowBulkRemoveSharedModal(false);
      return;
    }

    setIsSharedActionLoading(true);
    try {
      const shareIds = isSharedByMeTab
        ? selectedSharedEntries.flatMap((entry) =>
            (entry.entry?.recipients || []).map((r) => r.shareId).filter(Boolean)
          )
        : selectedSharedEntries.map((entry) => entry.item?.shareId).filter(Boolean);

      if (shareIds.length === 0) {
        setShowBulkRemoveSharedModal(false);
        return;
      }

      await Promise.all(
        shareIds.map((shareId) =>
          axios.delete(`${API_BASE_URL}/api/shares/${shareId}`, {
            headers: getAuthHeaders(),
            withCredentials: true,
          })
        )
      );

      if (isSharedByMeTab) {
        toast.success(`Stopped sharing ${selectedSharedEntries.length} ${selectedSharedEntries.length === 1 ? 'item' : 'items'}`);
        fetchSharedByMe();
      } else {
        toast.success(`Removed ${selectedSharedEntries.length} ${selectedSharedEntries.length === 1 ? 'item' : 'items'} from Shared with me`);
        fetchSharedItems(sharedFolderId);
      }

      setSelectedSharedIds([]);
      setShowBulkRemoveSharedModal(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update selected shares');
    } finally {
      setIsSharedActionLoading(false);
    }
  };

  useEffect(() => {
    if (!sharedMenuState) return;
    const handlePointerDown = (event) => {
      if (sharedMenuRef.current && sharedMenuRef.current.contains(event.target)) return;
      if (event.target?.closest?.('[data-shared-menu-trigger="true"]')) return;
      closeSharedMenu();
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        closeSharedMenu();
      }
    };
    const handleViewportChange = () => closeSharedMenu();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [sharedMenuState, closeSharedMenu]);

  const renderSharedMenuPortal = () => {
    if (!sharedMenuState || typeof document === 'undefined') return null;
    const { rect, item, itemType, context } = sharedMenuState;
    if (!rect || !item) return null;

    const MENU_WIDTH = 184;
    const isByMe = context === 'by-me';
    const isFolder = itemType === 'folder';
    const hasDestructive = isByMe || Boolean(item.shareId);
    const ESTIMATED_HEIGHT = isByMe ? 180 : hasDestructive ? 136 : 96;

    const left = Math.max(
      12,
      Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 12)
    );
    const openUpward =
      window.innerHeight - rect.bottom < ESTIMATED_HEIGHT + 16 &&
      rect.top > ESTIMATED_HEIGHT + 16;
    const top = openUpward
      ? Math.max(12, rect.top - ESTIMATED_HEIGHT - 6)
      : Math.min(window.innerHeight - ESTIMATED_HEIGHT - 12, rect.bottom + 6);

    const itemName = item.originalName || item.name || (isFolder ? 'Folder' : 'File');
    const itemIdStr = String(item._id);

    return createPortal(
      <div
        ref={sharedMenuRef}
        onClick={(e) => e.stopPropagation()}
        style={{ position: 'fixed', top: `${top}px`, left: `${left}px`, width: `${MENU_WIDTH}px` }}
        className="z-[9999] rounded-xl bg-white/95 dark:bg-[#18181b]/95 backdrop-blur-md border border-neutral-200 dark:border-neutral-800 shadow-2xl p-1.5 select-none overscroll-y-contain animate-in fade-in zoom-in-95"
      >
        <button
          type="button"
          onClick={() => {
            closeSharedMenu();
            if (isByMe) {
              if (isFolder) {
                setViewMode('all');
                handleFolderClick(item);
              } else {
                handlePreview(item);
              }
            } else if (isFolder) {
              fetchSharedItems(item._id);
            } else {
              handleSharedFilePreview(item);
            }
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
        >
          {isFolder ? (
            <>
              <Folder className="w-4 h-4 text-neutral-400 shrink-0" />
              <span>Open</span>
            </>
          ) : (
            <>
              <span className="material-symbols-outlined text-[16px] text-neutral-400 shrink-0">visibility</span>
              <span>Preview</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            closeSharedMenu();
            if (isFolder) {
              handleSharedFolderDownload(item);
            } else if (isByMe) {
              handleDownload(item);
            } else {
              handleSharedFileDownload(item);
            }
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
        >
          <Download className="w-4 h-4 text-neutral-400 shrink-0" />
          <span>Download</span>
        </button>

        {isByMe && (
          <button
            type="button"
            onClick={() => {
              closeSharedMenu();
              setShareModalTarget({ item, itemType });
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
          >
            <Share2 className="w-4 h-4 text-neutral-400 shrink-0" />
            <span>Manage sharing</span>
          </button>
        )}

        {isByMe ? (
          <>
            <div className="h-[1px] bg-neutral-200 dark:bg-neutral-800 my-1" />
            <button
              type="button"
              onClick={() => {
                closeSharedMenu();
                setSelectedSharedIds([itemIdStr]);
                setShowBulkRemoveSharedModal(true);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer text-left"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Stop sharing</span>
            </button>
          </>
        ) : item.shareId ? (
          <>
            <div className="h-[1px] bg-neutral-200 dark:bg-neutral-800 my-1" />
            <button
              type="button"
              onClick={() => {
                closeSharedMenu();
                handleRemoveFromShared(item.shareId, itemName);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer text-left"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span>Remove from shared</span>
            </button>
          </>
        ) : null}
      </div>,
      document.body
    );
  };

  const handleDownload = async (file) => {
    if (!file || file.isFolder) return;
    if (file.isShared) {
      return handleSharedFileDownload(file);
    }
    if (file.isMalicious || file.status === 'Malicious' || file.status === 'malware' || file.securityStatus === 'threat_purged') {
      toast.error('Cannot download infected file');
      return;
    }
    try {
      const isLarge = (file.size || 0) >= 1 * 1024 * 1024 * 1024;
      const fileId = file._id || file.id;
      const cachedUrl = getCachedFileAccessUrl(fileId) || getCachedAccessUrl(fileId);
      const downloadPayload = cachedUrl ? { ...file, accessUrl: cachedUrl, url: cachedUrl } : file;
      const res = await triggerDownload(downloadPayload);
      if (isLarge || res?.mode === 'stream') {
        toast.info(`Download started in browser: ${file.name}`);
      } else {
        toast.success(`Downloaded: ${file.name}`);
      }
    } catch (err) {
      if (err.message !== 'DOWNLOAD_CANCELLED') {
        toast.error(err.message || 'Download failed. Check your network connection.');
      }
    }
  };

  const sortedFolders = useMemo(() => {
    let result = [...folders];
    if (searchQuery && searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(folder => (folder.name || '').toLowerCase().includes(q));
    }
    return result.sort((a, b) => {
      if (sortBy === 'name') {
        const cmp = String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true });
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      const timeA = new Date(a.updatedAt || a.uploadedAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.updatedAt || b.uploadedAt || b.createdAt || 0).getTime();
      return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
    });
  }, [folders, sortBy, sortOrder, searchQuery]);

  const sortedFiles = useMemo(() => {
    return [...files].sort((a, b) => {
      if (sortBy === 'name') {
        const cmp = String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base', numeric: true });
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      const timeA = a.mtimeMs || new Date(a.updatedAt || a.uploadedAt || a.createdAt || a.uploadDate || 0).getTime();
      const timeB = b.mtimeMs || new Date(b.updatedAt || b.uploadedAt || b.createdAt || b.uploadDate || 0).getTime();
      return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
    });
  }, [files, sortBy, sortOrder]);

  const searchFiltered = sortedFiles.filter(file => file.name.toLowerCase().includes(searchQuery.toLowerCase()));
  const filteredFiles = searchFiltered;
  const selectableFiles = filteredFiles.filter(f => !f.isFolder);
  const isAllFilesSelected = selectableFiles.length > 0 && selectedFileIds.length === selectableFiles.length;
  const isSomeFilesSelected = selectedFileIds.length > 0 && selectedFileIds.length < selectableFiles.length;

  // Calculate total counts across folders + files
  const currentFolders = viewMode === 'recent' ? [] : sortedFolders;
  const currentFiles = selectableFiles;
  const totalViewItems = (currentFolders?.length || 0) + (currentFiles?.length || 0);
  const totalSelected = (selectedFolders?.length || 0) + (selectedFiles?.length || 0);
  const isAllSelected = totalViewItems > 0 && totalSelected === totalViewItems;

  // 1. Clear Selection Handler (Fixes broken ✕ button)
  const handleClearAllSelection = () => {
    if (typeof setSelectedFiles === 'function') setSelectedFiles([]);
    if (typeof setSelectedFolders === 'function') setSelectedFolders([]);
    setSelectedFileIds([]);
    setSelectedFolderIds([]);
  };

  // 2. Unified Select All / Deselect All
  const handleToggleSelectAll = () => {
    if (isAllSelected) {
      handleClearAllSelection();
    } else {
      // Select all folders and all files in the current directory
      if (typeof setSelectedFolders === 'function') {
        setSelectedFolders(currentFolders.map((f) => (f._id ? String(f._id) : String(f))));
      }
      if (typeof setSelectedFiles === 'function') {
        setSelectedFiles(currentFiles.map((f) => (f._id ? String(f._id) : String(f))));
      }
    }
  };
  const setIsMoveModalOpen = (val) => {
    if (val) handleOpenMoveModal();
    else setShowMoveModal(false);
  };
  const setIsDeleteModalOpen = (val) => {
    if (val) handleBatchDelete();
    else setShowBulkDeleteModal(false);
  };

  const SplashOverlay = () => isLoading ? (
    <div className="fixed inset-0 z-[9999] bg-white dark:bg-[#131314] flex items-center justify-center">
      <div className="animate-pulse">
        <CloudGuardLogo size={200} />
      </div>
    </div>
  ) : null;

  const isExpired = typeof window !== 'undefined' && window.location.search.includes('expired=true');
  const activeToken = isExpired ? null : (token || getActiveToken());
  if (!activeToken) {
    const authContent = (() => {
      if (window.location.pathname.startsWith('/reset-password/')) {
        const resetToken = window.location.pathname.split('/reset-password/')[1];
        return <ResetPassword token={resetToken} />;
      }

      if (authMode === 'verify') {
        return (
          <div className="min-h-screen bg-white dark:bg-[#131314] text-slate-900 dark:text-zinc-100 flex items-center justify-center p-4">
            <OTPVerification 
              email={authForm.email} 
              onVerifySuccess={(verifiedToken, verifiedUser) => {
                if (verifiedUser) {
                  localStorage.setItem('cg_session_active', '1');
                  const useNativeBearer =
                    Capacitor.isNativePlatform() &&
                    verifiedToken &&
                    verifiedToken !== 'cookie-session' &&
                    verifiedToken !== 'null' &&
                    verifiedToken !== 'undefined';
                  if (useNativeBearer) {
                    localStorage.setItem('token', verifiedToken);
                    setToken(verifiedToken);
                  } else {
                    localStorage.removeItem('token');
                    setToken('cookie-session');
                  }
                  sessionStorage.removeItem('token');
                  localStorage.setItem('user', JSON.stringify(verifiedUser));
                  setUser(verifiedUser);
                } else {
                  setAuthMode('login');
                }
              }}
              onCancel={() => setAuthMode('login')}
            />
          </div>
        );
      }

      return (
        <div className="min-h-screen bg-white dark:bg-[#131314] text-slate-900 dark:text-zinc-100 flex items-center justify-center p-4">
        <SplashOverlay />
        <div className="bg-surface dark:bg-[#1e1f20] w-full max-w-md rounded-2xl shadow-xl border border-outline-variant dark:border-zinc-800 p-8">
          <div className="flex flex-col items-center mb-8">
            <div className="mb-4">
              <CloudGuardLogo size={175} />
            </div>
            <h1 className="font-headline-md text-primary dark:text-[#e3e3e3] font-bold">CloudGuard</h1>
            <p className="text-on-surface-variant dark:text-[#c4c7c5] mt-2 font-body-md text-center">
              {authMode === 'login' ? 'Sign in to access your secure storage' : 'Create an account to get started'}
            </p>
          </div>

          {authError && (
            <div className="mb-6 p-3 bg-error/10 border border-error/20 rounded-lg text-error text-sm text-center flex flex-col items-center">
              <span>{authError}</span>
              {isUnverified && (
                <button
                  type="button"
                  onClick={handleResendOtp}
                  className="mt-2 text-secondary dark:text-blue-400 dark:hover:text-blue-300 hover:underline font-bold"
                >
                  Verify Now / Resend Code
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            {authMode === 'register' && (
              <div>
                <label className="block text-sm font-medium text-on-surface dark:text-[#c4c7c5] mb-1">Full Name</label>
                <input 
                  type="text" 
                  required 
                  maxLength={50}
                  className="w-full px-4 py-2 bg-white dark:bg-[#1e1f20] dark:text-zinc-200 rounded-lg border-2 border-[#282a2c] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-200"
                  value={authForm.name}
                  onChange={e => setAuthForm({...authForm, name: e.target.value})}
                />
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-on-surface dark:text-[#c4c7c5] mb-1">Email</label>
              <input 
                type="email" 
                required 
                maxLength={120}
                className="w-full px-4 py-2 bg-white dark:bg-[#1e1f20] dark:text-zinc-200 rounded-lg border-2 border-[#282a2c] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-200"
                value={authForm.email}
                onChange={e => setAuthForm({...authForm, email: e.target.value})}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-on-surface dark:text-[#c4c7c5] mb-1">Password</label>
              <PasswordInput 
                required 
                className="w-full px-4 py-2 bg-white dark:bg-[#1e1f20] dark:text-zinc-200 rounded-lg border-2 border-[#282a2c] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all duration-200"
                value={authForm.password}
                onChange={e => setAuthForm({...authForm, password: e.target.value})}
              />
              {authMode === 'register' && (
                <p className="text-xs text-on-surface-variant dark:text-[#c4c7c5] mt-1">
                  Must be at least 8 characters with 1 letter and 1 number
                </p>
              )}
            </div>
            
            {authMode === 'login' && (
              <div className="flex items-center justify-between mt-2">
                <div className="flex items-center">
                  <input 
                    type="checkbox" 
                    id="remember" 
                    className="rounded border-outline-variant text-secondary focus:ring-secondary w-4 h-4"
                    checked={authForm.remember}
                    onChange={e => setAuthForm({...authForm, remember: e.target.checked})}
                  />
                  <label htmlFor="remember" className="ml-2 text-sm text-on-surface-variant dark:text-[#c4c7c5]">Remember me</label>
                </div>
                <button 
                  type="button" 
                  onClick={() => setShowForgotModal(true)}
                  className="text-sm text-secondary dark:text-blue-400 dark:hover:text-blue-300 hover:underline font-medium"
                >
                  Forgot password?
                </button>
              </div>
            )}

            <button 
              type="submit" 
              disabled={isAuthLoading}
              className={`w-full py-3 bg-primary dark:bg-zinc-800 text-on-primary dark:text-[#e3e3e3] rounded-lg font-medium hover:bg-primary/90 dark:hover:bg-zinc-700 transition-colors mt-6 shadow-sm ${isAuthLoading ? 'opacity-70 cursor-not-allowed' : ''}`}
            >
              {isAuthLoading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="animate-spin inline-block w-4 h-4 border-[2px] border-current border-t-transparent rounded-full" role="status" aria-label="loading"></span>
                  Processing...
                </span>
              ) : (
                authMode === 'login' ? 'Sign In' : 'Create Account'
              )}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button 
              type="button"
              onClick={() => {
                setAuthMode(authMode === 'login' ? 'register' : 'login');
                setAuthError('');
                setIsUnverified(false);
              }}
              className="text-secondary dark:text-blue-400 dark:hover:text-blue-300 text-sm hover:underline font-medium"
            >
              {authMode === 'login' ? "Don't have an account? Sign up" : "Already have an account? Sign in"}
            </button>
          </div>
        </div>

        {/* Forgot Password Modal */}
        {showForgotModal && (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 w-full max-w-sm rounded-xl shadow-xl p-6 relative text-neutral-900 dark:text-neutral-100">
              <button 
                onClick={() => {
                  setShowForgotModal(false);
                  setIsForgotSuccess(false);
                  setForgotError('');
                  setForgotEmail('');
                }}
                className="absolute top-4 right-4 text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface dark:hover:text-[#e3e3e3]"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
              
              {isForgotSuccess ? (
                <div className="py-4 text-center">
                  <div className="w-16 h-16 bg-success/10 rounded-full flex items-center justify-center mx-auto mb-4">
                    <svg className="w-8 h-8 text-success" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <h3 className="font-title-lg font-bold text-on-surface dark:text-[#e3e3e3] mb-2">Check your inbox</h3>
                  <p className="text-sm text-on-surface-variant dark:text-[#c4c7c5] mb-6">
                    We've sent a password reset link to <strong>{forgotEmail}</strong>.
                  </p>
                  <button 
                    onClick={() => {
                      setShowForgotModal(false);
                      setIsForgotSuccess(false);
                      setForgotEmail('');
                    }}
                    className="w-full py-2 bg-surface-container-high dark:bg-zinc-800 text-on-surface dark:text-[#e3e3e3] rounded-lg font-medium transition-colors hover:bg-surface-container-highest dark:hover:bg-zinc-700"
                  >
                    Back to Login
                  </button>
                </div>
              ) : (
                <div className="text-left">
                  <h3 className="font-title-lg text-on-surface dark:text-[#e3e3e3] mb-2">Reset Password</h3>
                  <p className="text-sm text-on-surface-variant dark:text-[#c4c7c5] mb-6">Enter your email and we'll send you a link to reset your password.</p>
                  
                  {forgotError && <div className="mb-4 p-2 bg-error/10 text-error text-sm rounded-lg">{forgotError}</div>}
                  
                  <form onSubmit={handleForgotSubmit}>
                    <label className="block text-sm font-medium text-on-surface dark:text-[#c4c7c5] mb-1">Email address</label>
                    <input 
                      type="email" 
                      required 
                      maxLength={120}
                      className="w-full px-4 py-2 bg-white dark:bg-[#131314] border border-outline-variant dark:border-zinc-700 dark:text-zinc-200 rounded-lg focus:ring-2 focus:ring-secondary outline-none transition-all mb-4"
                      value={forgotEmail}
                      onChange={e => setForgotEmail(e.target.value)}
                    />
                    <button 
                      type="submit" 
                      disabled={isForgotLoading}
                      className={`w-full py-2 bg-primary dark:bg-zinc-800 text-on-primary dark:text-[#e3e3e3] rounded-lg font-medium transition-colors ${isForgotLoading ? 'opacity-70 cursor-not-allowed' : 'hover:bg-primary/90 dark:hover:bg-zinc-700'}`}
                    >
                      {isForgotLoading ? 'Sending...' : 'Send Reset Link'}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      );
    })();

    return (
      <>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/register" element={<AuthPage />} />
          <Route path="/signup" element={<AuthPage />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/security" element={<SecurityTrust />} />
          <Route path="/download" element={<DownloadApp />} />
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/privacy-policy" element={<Navigate to="/privacy" replace />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/terms-and-conditions" element={<Navigate to="/terms" replace />} />
          <Route path="/refund-policy" element={<RefundPolicy />} />
          <Route path="/refund" element={<Navigate to="/refund-policy" replace />} />
          <Route path="/contact" element={<ContactUs />} />
          <Route path="/s/:token" element={<PublicShareView />} />
          <Route path="/drop/:token" element={<PublicDropView />} />
          <Route path="/reset-password/:token" element={authContent} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <CookieConsent />
        <GoogleAnalytics />
        <RouteSeo />
        <AppUpdateBanner />
        <MobileAppPrompt />
      </>
    );
  }
  const dashboardContent = (
    <div className="flex min-h-screen w-full bg-white dark:bg-[#131314] text-slate-900 dark:text-zinc-100">
      <SplashOverlay />
      
      {/* Onboarding Welcome Modal */}
      {showWelcomeModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1e1f20] rounded-2xl border border-neutral-200 dark:border-zinc-800 w-full max-w-md p-6 relative shadow-2xl">
            <h3 className="font-title-lg text-neutral-900 dark:text-[#e3e3e3] text-xl font-bold">Welcome to your vault</h3>
            <p className="font-body-md text-neutral-600 dark:text-[#c4c7c5] mt-2">
              Your secure digital space is ready. Upload documents, run malware scans, and manage your files safely.
            </p>
            <div className="flex justify-end mt-4">
              <button 
                onClick={() => {
                  setShowWelcomeModal(false);
                  localStorage.setItem('has_seen_vault_tour', 'true');
                }}
                className="px-4 py-2 bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-zinc-800 dark:text-[#e3e3e3] dark:hover:bg-zinc-700 rounded-xl transition-colors font-medium cursor-pointer"
              >
                Get Started
              </button>
            </div>
          </div>
        </div>
      )}
      {/* SideNavBar */}
      <aside className={`bg-slate-50 dark:bg-[#1e1f20] h-screen ${isCollapsed ? 'w-[72px]' : 'w-64'} fixed left-0 top-0 border-r border-slate-200 dark:border-zinc-800 flex flex-col shrink-0 overflow-hidden overscroll-y-contain pb-3 z-50 transform transition-[width,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] md:translate-x-0 ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        {/* Fixed Single-Row Sidebar Header (h-16 locked in both states) */}
        <div className="h-16 px-3 mb-1 flex items-center justify-between shrink-0 relative">
          <div
            onClick={handleNavigateHomeRoot}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleNavigateHomeRoot(e);
              }
            }}
            role="button"
            tabIndex={0}
            title="CloudGuard Home"
            className={`flex items-center min-w-0 cursor-pointer select-none transition-opacity duration-200 ${
              isCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <div className="w-10 h-10 flex justify-center items-center shrink-0">
              <CloudGuardLogo className="h-9 w-auto shrink-0" />
            </div>
            <h1
              className={`font-headline-md text-xl font-bold text-primary dark:text-[#e3e3e3] whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                isCollapsed
                  ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none'
                  : 'max-w-[140px] opacity-100 translate-x-0 ml-2'
              }`}
            >
              CloudGuard
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setIsCollapsed(true)}
            title="Collapse sidebar (Ctrl+B)"
            aria-label="Collapse sidebar"
            className={`hidden md:flex items-center justify-center w-8 h-8 rounded-lg text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface dark:hover:text-white hover:bg-surface-container-high dark:hover:bg-white/5 transition-opacity duration-200 cursor-pointer shrink-0 ${
              isCollapsed ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            <span className="material-symbols-outlined w-4 h-4 !text-[18px] inline-flex items-center justify-center leading-none">
              view_sidebar
            </span>
          </button>

          {/* Centered Expand Button in Collapsed Mode (exact same h-16 box, zero vertical jump) */}
          <button
            type="button"
            onClick={() => setIsCollapsed(false)}
            title="Expand sidebar (Ctrl+B)"
            aria-label="Expand sidebar"
            className={`hidden md:flex absolute inset-0 m-auto items-center justify-center w-10 h-10 rounded-xl text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface dark:hover:text-white hover:bg-surface-container-high dark:hover:bg-white/5 transition-opacity duration-200 cursor-pointer ${
              isCollapsed ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <span className="material-symbols-outlined w-4 h-4 !text-[18px] inline-flex items-center justify-center leading-none rotate-180">
              view_sidebar
            </span>
          </button>
        </div>

        {/* Main Navigation */}
        <nav className="flex-1 px-3 space-y-0.5">
          <button 
            type="button"
            onClick={() => handleNavClick('files')}
            title={isCollapsed ? 'My Files' : undefined}
            className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${isFilesActive ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]' : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'}`}
          >
            <span className="w-5 h-5 shrink-0 flex items-center justify-center">
              <span className="material-symbols-outlined w-4 h-4 !text-[17px] inline-flex items-center justify-center leading-none shrink-0" data-weight={isFilesActive ? "fill" : ""}>folder_open</span>
            </span>
            <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>My Files</span>
          </button>

          <button 
            type="button"
            onClick={() => handleNavClick('photos')}
            title={isCollapsed ? 'Photos' : undefined}
            className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
              isPhotosActive
                ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
                : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
            }`}
          >
            <span className="w-5 h-5 shrink-0 flex items-center justify-center">
              <span className="material-symbols-outlined w-4 h-4 !text-[17px] inline-flex items-center justify-center leading-none shrink-0" data-weight={isPhotosActive ? "fill" : ""}>photo_library</span>
            </span>
            <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>Photos</span>
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('shared')}
            title={isCollapsed ? 'Shared with me' : undefined}
            className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
              isSharedActive
                ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
                : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
            }`}
          >
            <span className="relative w-5 h-5 shrink-0 flex items-center justify-center">
              <Users className="w-4 h-4 shrink-0" />
              {isCollapsed && unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500" />
              )}
            </span>
            <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>Shared with me</span>
            {!isCollapsed && unreadCount > 0 && (
              <span className="ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
          
          <button 
            type="button"
            onClick={() => handleNavClick('recent')}
            title={isCollapsed ? 'Recent' : undefined}
            className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${isRecentActive ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]' : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'}`}
          >
            <span className="w-5 h-5 shrink-0 flex items-center justify-center">
              <span className="material-symbols-outlined w-4 h-4 !text-[17px] inline-flex items-center justify-center leading-none shrink-0" data-weight={isRecentActive ? "fill" : ""}>history</span>
            </span>
            <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>Recent</span>
          </button>

          <button 
            type="button"
            onClick={() => handleNavClick('bin')}
            title={isCollapsed ? 'Bin' : undefined}
            className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
              isBinActive
                ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
                : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
            }`}
          >
            <span className="w-5 h-5 shrink-0 flex items-center justify-center">
              <span className="material-symbols-outlined w-4 h-4 !text-[17px] inline-flex items-center justify-center leading-none shrink-0" data-weight={isBinActive ? "fill" : ""}>delete</span>
            </span>
            <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>Bin</span>
          </button>
        </nav>

        {/* Persistent Sidebar Upgrade Card (Free/Trial & Vault Plan) */}
        <div className="my-1.5 shrink-0 [&>a]:!mx-3 [&>a]:!my-0 [&>a]:!h-10 [&>a>div:first-child]:!min-w-[3rem] [&>a>div:first-child]:!w-12">
          <SidebarUpgradeCard user={user} isCollapsed={isCollapsed} />
        </div>

        {/* Tools Section (Matches Upper Sidebar Tab Pill Styling) */}
        <div className="px-3 pt-1.5 pb-2 shrink-0">
          {!isCollapsed && (
            <div className="px-3.5 mb-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 select-none">
              Tools
            </div>
          )}
          <div className="flex flex-col gap-0.5">
            {/* Smart Storage Cleaner Trigger */}
            <button
              type="button"
              onClick={() => {
                setIsSidebarOpen(false);
                setIsCleanerOpen(true);
              }}
              title={isCollapsed ? 'Clean Up Storage' : undefined}
              className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
                isCleanerOpen
                  ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
                  : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
              }`}
            >
              <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                <Sparkles className="w-4 h-4 shrink-0 text-emerald-500 dark:text-emerald-400" />
              </span>
              <span
                className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isCollapsed
                    ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none'
                    : 'max-w-[160px] opacity-100 translate-x-0 ml-3'
                }`}
              >
                Clean Up Storage
              </span>
            </button>

            {/* Request Files Trigger */}
            <button
              type="button"
              onClick={() => {
                setIsSidebarOpen(false);
                setRequestFilesModalState({ isOpen: true, folder: null });
              }}
              title={isCollapsed ? 'Request Files' : undefined}
              className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
                requestFilesModalState.isOpen
                  ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
                  : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
              }`}
            >
              <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                <FolderUp className="w-4 h-4 shrink-0" />
              </span>
              <span
                className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isCollapsed
                    ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none'
                    : 'max-w-[160px] opacity-100 translate-x-0 ml-3'
                }`}
              >
                Request Files
              </span>
            </button>
          </div>
        </div>

        {/* Footer Navigation */}
        <div className="flex flex-col gap-0.5 mt-auto border-t border-slate-200 dark:border-zinc-800 pt-2 px-3 shrink-0">
          {!isInstalledAppEnvironment() && (
            <button
              type="button"
              onClick={() => {
                setIsSidebarOpen(false);
                navigate('/download');
              }}
              title={isCollapsed ? 'Get Mobile App' : undefined}
              className="group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800/60 hover:text-neutral-900 dark:hover:text-white"
            >
              <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                <Smartphone className="w-4 h-4 shrink-0" />
              </span>
              <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>
                Get Mobile App
              </span>
              {!isCollapsed && (
                <span className="hidden md:inline-flex ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                  APK / iOS
                </span>
              )}
            </button>
          )}
          {isAdmin === true && (
            <button 
              type="button"
              onClick={() => { 
                setIsSidebarOpen(false); 
                navigate('/monitor');
              }}
              title={isCollapsed ? 'Monitor' : undefined}
              className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${location.pathname === '/monitor' ? 'bg-surface-container-low dark:bg-[#282a2c] text-neutral-900 dark:text-white' : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800/60 hover:text-neutral-900 dark:hover:text-white'}`}
            >
              <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                <span className="material-symbols-outlined w-4 h-4 !text-[17px] inline-flex items-center justify-center leading-none shrink-0" data-weight={location.pathname === '/monitor' ? "fill" : ""}>monitoring</span>
              </span>
              <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>Monitor</span>
            </button>
          )}
          <button 
            type="button"
            onClick={() => { 
              setViewMode('settings'); 
              setIsSidebarOpen(false); 
              navigate('/dashboard?view=settings');
            }}
            title={isCollapsed ? 'Settings' : undefined}
            className={`group relative w-full h-10 flex items-center px-3.5 rounded-full font-semibold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${isSettingsOpen ? 'bg-surface-container-low dark:bg-[#282a2c] text-neutral-900 dark:text-white' : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800/60 hover:text-neutral-900 dark:hover:text-white'}`}
          >
            <span className="w-5 h-5 shrink-0 flex items-center justify-center">
              <span className="material-symbols-outlined w-4 h-4 !text-[17px] inline-flex items-center justify-center leading-none shrink-0" data-weight={isSettingsOpen ? "fill" : ""}>settings</span>
            </span>
            <span className={`font-semibold text-[13px] sm:text-sm whitespace-nowrap overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'max-w-0 opacity-0 -translate-x-1 ml-0 pointer-events-none' : 'max-w-[160px] opacity-100 translate-x-0 ml-3'}`}>Settings</span>
          </button>
        </div>
      </aside>

      {/* TopAppBar */}
      <header className={`fixed top-0 right-0 w-full z-30 transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none transform-gpu ${isCollapsed ? 'md:w-[calc(100%-72px)]' : 'md:w-[calc(100%-256px)]'}`}>
        <div className="bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md h-16 border-b border-neutral-200/80 dark:border-neutral-800/80 flex justify-between items-center px-2.5 sm:px-6">
          {/* 1. Left: Hamburger & Brand Title */}
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="md:hidden p-1.5 -ml-1 sm:ml-0 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              <Menu className="w-5 h-5"/>
            </button>

            <div 
              onClick={handleNavigateHomeRoot}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleNavigateHomeRoot(e);
                }
              }}
              role="button"
              tabIndex={0}
              className="flex items-center gap-1.5 sm:gap-2.5 cursor-pointer select-none shrink-0 md:hidden"
            >
              <CloudGuardLogo className="w-8 h-8 sm:w-12 sm:h-12 shrink-0 transition-transform active:scale-95"/>
              <span className="text-base sm:text-xl font-bold tracking-tight text-neutral-900 dark:text-white">
                CloudGuard
              </span>
            </div>
          </div>

          {/* 2. Center: Desktop Search (Hidden on mobile and outside My Files / Recent) */}
          <div className="hidden md:flex flex-1 max-w-md mx-4">
            {isSearchSupportedView && (
              <div className="relative w-full focus-within:ring-2 focus-within:ring-secondary rounded-xl transition-all">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-sm">search</span>
                <input 
                  value={searchQuery} 
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setSearchQuery('');
                      setIsMobileSearchOpen(false);
                      e.currentTarget.blur();
                    }
                  }}
                  maxLength={100}
                  className="w-full bg-neutral-100 dark:bg-neutral-800/80 text-neutral-900 dark:text-white border border-neutral-200 dark:border-neutral-700/60 rounded-xl pl-9 pr-9 py-2 text-xs outline-none placeholder-neutral-400 focus:ring-2 focus:ring-blue-500/40 transition-all" 
                  placeholder="Search files, folders..." 
                  type="text" 
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    title="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors cursor-pointer"
                  >
                    <X size={14} strokeWidth={2} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 3. Right: Header Action Group (Strictly in-flow flex items, zero absolute positioning) */}
          <div className="flex items-center gap-1 sm:gap-3 shrink-0">
            {/* Mobile Search Toggle Button (Only on My Files & Recent) */}
            {isSearchSupportedView && (
              <button
                type="button"
                onClick={() => {
                  if (isMobileSearchOpen) {
                    setSearchQuery('');
                    setIsMobileSearchOpen(false);
                  } else {
                    setIsMobileSearchOpen(true);
                  }
                }}
                className="md:hidden p-1.5 sm:p-2 rounded-xl text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:text-white dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                aria-label={isMobileSearchOpen ? 'Clear and close search' : 'Toggle Search'}
                title={isMobileSearchOpen ? 'Clear and close search' : 'Search files and folders'}
              >
                {isMobileSearchOpen ? (
                  <X className="w-5 h-5 text-neutral-700 dark:text-neutral-300"/>
                ) : (
                  <Search className="w-5 h-5 text-neutral-700 dark:text-neutral-300"/>
                )}
              </button>
            )}

            {/* Header Upload Tray */}
            <HeaderUploadButton />

            {/* Header Download Tray */}
            <HeaderDownloadButton />

            {/* Desktop-Only Header Notifications Bell */}
            <DesktopHeaderNotificationButton onNavigateToShared={handleNavigateToSharedInbox} />

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="relative p-1.5 sm:p-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === 'dark' ? (
                <Sun className="w-5 h-5 text-amber-400"/>
              ) : (
                <Moon className="w-5 h-5 text-neutral-700 dark:text-neutral-300"/>
              )}
            </button>

            {/* User Profile Avatar with dropdown */}
            <div className="relative">
              <div 
                onClick={(e) => {
                  e.stopPropagation();
                  const nextOpen = !showProfileMenu;
                  if (nextOpen) {
                    window.dispatchEvent(new CustomEvent('cloudguard:user-menu-opened'));
                  }
                  setShowProfileMenu(nextOpen);
                }}
                className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs sm:text-sm font-semibold shadow-sm select-none shrink-0 cursor-pointer"
              >
                {user?.name ? user.name.charAt(0).toUpperCase() : 'S'}
                {unreadCount > 0 && (
                  <span
                    className="sm:hidden absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center shadow ring-2 ring-white dark:ring-[#131314] pointer-events-none"
                    aria-label={`${unreadCount} unread notifications`}
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </div>
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute right-0 mt-2 ${
                  unreadCount > 0 ? 'w-72 max-w-[calc(100vw-1.5rem)] sm:w-48' : 'w-48'
                } bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 shadow-xl rounded-xl overflow-hidden overscroll-y-contain z-50 transition-all duration-200 ease-out origin-top-right ${showProfileMenu ? 'opacity-100 scale-100 visible translate-y-0' : 'opacity-0 scale-95 invisible -translate-y-2 pointer-events-none'}`}
              >
                <div className="px-4 py-3 border-b border-neutral-200 dark:border-zinc-800 bg-neutral-50 dark:bg-[#131314] cursor-default">
                  <p className="text-sm font-bold text-neutral-900 dark:text-[#e3e3e3] truncate">{user?.name || 'User'}</p>
                  <p className="text-xs text-neutral-500 dark:text-[#c4c7c5] truncate">{user?.email || ''}</p>
                </div>
                {unreadCount > 0 && (
                  <div className="sm:hidden">
                    <NotificationFeedList
                      onNavigateToShared={handleNavigateToSharedInbox}
                      onItemClick={() => setShowProfileMenu(false)}
                    />
                    <div className="w-full h-px bg-neutral-200 dark:bg-zinc-800" />
                  </div>
                )}
                <button 
                  type="button"
                  onClick={() => { 
                    setShowProfileMenu(false); 
                    setViewMode('settings'); 
                    navigate('/dashboard?view=settings');
                  }}
                  className="w-full text-left px-4 py-3 text-neutral-700 dark:text-[#e3e3e3] hover:bg-neutral-100 dark:hover:bg-zinc-800/70 text-sm flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">person</span> Profile Settings
                </button>
                <div className="w-full h-px bg-neutral-200 dark:bg-zinc-800"></div>
                <button 
                  type="button"
                  onClick={() => {
                    setShowProfileMenu(false);
                    setIsSignOutModalOpen(true);
                  }}
                  className="w-full text-left px-4 py-3 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-sm flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">logout</span> Sign out
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Collapsible Mobile Search Sub-Bar */}
        {isSearchSupportedView && isMobileSearchOpen && (
          <div className="md:hidden w-full px-4 py-2.5 bg-white/95 dark:bg-black/95 border-b border-neutral-200 dark:border-neutral-800/80 backdrop-blur-md transition-colors duration-200">
            <div className="relative flex items-center w-full">
              <Search className="absolute left-3.5 w-4 h-4 text-neutral-400 dark:text-neutral-400 pointer-events-none"/>
              <input
                type="text"
                autoFocus
                maxLength={100}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setSearchQuery('');
                    setIsMobileSearchOpen(false);
                    e.currentTarget.blur();
                  }
                }}
                placeholder="Search files, folders..."
                className="w-full pl-10 pr-10 py-2 text-sm bg-neutral-100 dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 dark:placeholder-neutral-500 border border-neutral-200 dark:border-neutral-800 rounded-xl focus:outline-none focus:border-blue-500/80 focus:ring-1 focus:ring-blue-500/80 transition-colors"
              />
              {(searchQuery || isMobileSearchOpen) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIsMobileSearchOpen(false);
                  }}
                  aria-label="Clear and close search"
                  title="Clear and close search"
                  className="absolute right-3 p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5"/>
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content Canvas */}
      <main 
        onClick={() => { setShowProfileMenu(false); setIsSidebarOpen(false); setActiveMenuId(null); setActiveFolderMenuId(null); closeSharedMenu(); }} 
        className={`pt-24 pb-28 px-margin-mobile md:px-margin-desktop max-w-container-max mx-auto w-full min-h-screen bg-white dark:bg-[#131314] transition-[margin,padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isCollapsed ? 'md:ml-[72px]' : 'md:ml-64'}`}
      >
        <TrialBanner user={user} />
        <SubscriptionAlertBanner />
        <StorageQuotaBanner
          storageUsed={storageStats?.storageUsed || storageStats?.usedBytes || storageStats?.used || 0}
          storageLimit={storageStats?.storageLimit || storageStats?.totalLimitBytes || storageStats?.limit || defaultStorageLimit || 5368709120}
        />
        {isSettingsOpen ? (
          <div className="max-w-3xl mx-auto space-y-6">
            <h2 className="font-headline-md text-headline-md font-bold text-on-surface dark:text-[#e3e3e3] mb-8">Profile Settings</h2>
            
            <ProfileSettings 
              user={user} 
              setUser={setUser} 
              addToast={addToast} 
              onClose={handleCloseSettings} 
            />
          </div>
        ) : location.pathname === '/dashboard/photos' ? (
          <PhotosView token={token} />
        ) : viewMode === 'shared' || searchParams.get('tab') === 'shared' ? (
          <div className="space-y-6 pb-28">
            {/* Header & Interactive Breadcrumbs */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg font-bold text-on-surface dark:text-[#e3e3e3] mb-1">
                  {sharedSubTab === 'by-me' && sharedByMeItems.length > 0 ? 'Shared by me' : 'Shared with me'}
                </h2>
                <p className="text-xs sm:font-body-md sm:text-body-md text-on-surface-variant dark:text-zinc-400">
                  {sharedSubTab === 'by-me' && sharedByMeItems.length > 0
                    ? 'Manage files and folders you have shared with other CloudGuard users.'
                    : 'Read-only files and folders shared with your vault.'}
                </p>
              </div>

              <div className="flex items-center gap-2.5 self-start sm:self-auto flex-wrap max-w-full">
                {sharedByMeItems.length > 0 && (
                  <div className="inline-flex items-center p-1 rounded-xl bg-neutral-100 dark:bg-zinc-900 border border-neutral-200 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setSharedSubTab('with-me')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        sharedSubTab === 'with-me'
                          ? 'bg-white dark:bg-zinc-800 text-neutral-900 dark:text-white shadow-sm'
                          : 'text-neutral-500 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      Shared with me
                    </button>
                    <button
                      type="button"
                      onClick={() => setSharedSubTab('by-me')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        sharedSubTab === 'by-me'
                          ? 'bg-white dark:bg-zinc-800 text-neutral-900 dark:text-white shadow-sm'
                          : 'text-neutral-500 dark:text-zinc-400 hover:text-neutral-900 dark:hover:text-white'
                      }`}
                    >
                      <span>Shared by me</span>
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        {sharedByMeItems.length}
                      </span>
                    </button>
                  </div>
                )}

                {/* Grid / List Mode Segmented Toggle (Matches My Files) */}
                <div className="flex items-center bg-neutral-100 dark:bg-neutral-800/80 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700/60 select-none shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSetSharedViewMode('grid')}
                    className={`p-1.5 rounded-md transition-all cursor-pointer ${
                      sharedViewMode === 'grid'
                        ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                        : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                    }`}
                    title="Grid view"
                    aria-label="Grid view"
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetSharedViewMode('list')}
                    className={`p-1.5 rounded-md transition-all cursor-pointer ${
                      sharedViewMode === 'list'
                        ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                        : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                    }`}
                    title="List view"
                    aria-label="List view"
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>

                {sharedSubTab === 'with-me' && sharedFolderId && (
                  <button
                    type="button"
                    onClick={() => fetchSharedItems(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-neutral-100 hover:bg-neutral-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-neutral-700 dark:text-zinc-200 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Back to Shared root</span>
                  </button>
                )}
              </div>
            </div>

            {sharedSubTab === 'by-me' && sharedByMeItems.length > 0 ? (
              sharedViewMode === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                  {sharedByMeItems.map((entry) => {
                    const isFolder = entry.itemType === 'folder';
                    const itemObj = entry.item;
                    const itemIdStr = String(itemObj._id);
                    const isSelected = selectedSharedIds.includes(itemIdStr);
                    const byMeGridMenuKey = `shared-by-me-grid:${entry.itemType}:${itemIdStr}`;
                    const isMenuOpen = sharedMenuState?.id === byMeGridMenuKey;
                    const firstRecipient = entry.recipients[0]?.name || entry.recipients[0]?.email || '';
                    const recipientSummary = entry.recipients.length > 1
                      ? `${firstRecipient} +${entry.recipients.length - 1}`
                      : firstRecipient;

                    return (
                      <div
                        key={`${entry.itemType}:${itemObj._id}`}
                        onClick={() => {
                          if (isFolder) {
                            setViewMode('all');
                            handleFolderClick(itemObj);
                          } else {
                            handlePreview(itemObj);
                          }
                        }}
                        className={`group relative flex flex-col justify-between p-3 sm:p-4 rounded-xl border transition-colors duration-150 cursor-pointer select-none ${
                          isFolder ? 'min-h-[120px]' : ''
                        } ${
                          isMenuOpen ? 'z-40' : 'z-0'
                        } ${
                          isSelected
                            ? 'ring-2 ring-emerald-500 border-emerald-500 dark:border-emerald-500 bg-emerald-500/5 shadow-md'
                            : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 bg-white dark:bg-neutral-900/60 hover:bg-neutral-50/90 dark:hover:bg-neutral-800/50 shadow-sm dark:shadow-none'
                        }`}
                      >
                        {/* Top-Left Selection Checkbox */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSharedSelect(itemIdStr, e);
                          }}
                          aria-label={isSelected ? `Deselect ${itemObj.name}` : `Select ${itemObj.name}`}
                          className={`absolute top-2.5 left-2.5 z-20 w-5 h-5 rounded-md border flex items-center justify-center transition-all cursor-pointer ${
                            isSelected
                              ? 'opacity-100 bg-emerald-600 border-emerald-600 text-white shadow-md'
                              : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-white/90 dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white shadow-sm'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                        </button>

                        {/* Three Dots Menu */}
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute top-2.5 right-2.5 shrink-0 z-20"
                        >
                          <button
                            type="button"
                            data-shared-menu-trigger="true"
                            onClick={(e) =>
                              openSharedMenu(e, {
                                id: byMeGridMenuKey,
                                item: itemObj,
                                itemType: entry.itemType,
                                context: 'by-me',
                              })
                            }
                            className="p-1.5 rounded-lg bg-black/80 hover:bg-black text-white shadow-md backdrop-blur-sm border border-white/15 transition-all flex items-center justify-center shrink-0 cursor-pointer opacity-100"
                            title="More options"
                            aria-label="More options"
                          >
                            <MoreVertical size={16} className="text-white stroke-[2.5]" />
                          </button>
                        </div>

                        {isFolder ? (
                          <div className="flex flex-col items-center justify-center flex-1 pt-3 pb-1">
                            <Folder className="w-8 h-8 text-blue-600 fill-blue-500/20 dark:text-blue-400 dark:fill-blue-400/25 shrink-0 mb-2" />
                            <span
                              className="text-xs sm:text-sm font-medium text-neutral-800 dark:text-neutral-200 truncate max-w-full text-center"
                              title={itemObj.name}
                            >
                              {itemObj.name}
                            </span>
                            {recipientSummary && (
                              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate max-w-full text-center mt-1" title={recipientSummary}>
                                Shared with {recipientSummary}
                              </p>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="w-full h-32 sm:h-36 rounded-lg overflow-hidden bg-neutral-100 dark:bg-neutral-800/50 flex items-center justify-center mb-2.5 border border-neutral-200/60 dark:border-neutral-800/60 relative">
                              {itemObj.thumbnailUrl ? (
                                <img
                                  src={itemObj.thumbnailUrl}
                                  alt={itemObj.name}
                                  loading="lazy"
                                  decoding="async"
                                  crossOrigin={typeof itemObj.thumbnailUrl === 'string' && itemObj.thumbnailUrl.includes('files.cloudguard.site') ? 'use-credentials' : undefined}
                                  className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                                />
                              ) : (
                                <FileText className="w-8 h-8 text-neutral-400 dark:text-zinc-500" />
                              )}
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <p
                                className="text-xs sm:text-sm font-medium text-neutral-800 dark:text-neutral-200 truncate"
                                title={itemObj.name}
                              >
                                {itemObj.name}
                              </p>
                              <p className="text-[11px] text-neutral-400 dark:text-zinc-500 truncate">
                                {formatSize(itemObj.size || 0)}
                              </p>
                              {recipientSummary && (
                                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate" title={recipientSummary}>
                                  Shared with {recipientSummary}
                                </p>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
              <div className="space-y-3">
                {sharedByMeItems.map((entry) => {
                  const isFolder = entry.itemType === 'folder';
                  const itemObj = entry.item;
                  const itemIdStr = String(itemObj._id);
                  const isSelected = selectedSharedIds.includes(itemIdStr);
                  const byMeMenuKey = `shared-by-me-folder:${itemIdStr}`;
                  const isByMeMenuOpen = isFolder && sharedMenuState?.id === byMeMenuKey;

                  return (
                    <div
                      key={`${entry.itemType}:${itemObj._id}`}
                      className={`group relative rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors duration-150 ${
                        isByMeMenuOpen ? 'z-40' : 'z-0'
                      } ${
                        isSelected
                          ? 'ring-2 ring-emerald-500 border-emerald-500 dark:border-emerald-500 bg-emerald-500/5 shadow-md'
                          : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 bg-white dark:bg-neutral-900/60 shadow-sm dark:shadow-none'
                      }`}
                    >
                      {/* Top-Left Selection Checkbox & Item Info */}
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSharedSelect(itemIdStr, e);
                          }}
                          aria-label={isSelected ? `Deselect ${itemObj.name}` : `Select ${itemObj.name}`}
                          className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all cursor-pointer shrink-0 ${
                            isSelected
                              ? 'opacity-100 bg-emerald-600 border-emerald-600 text-white shadow-md'
                              : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-white dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                        </button>

                        <div
                          onClick={() => {
                            if (!isFolder) handlePreview(itemObj);
                          }}
                          className={`flex items-center gap-3 min-w-0 flex-1 ${!isFolder ? 'cursor-pointer' : ''}`}
                        >
                          <div className="w-11 h-11 rounded-lg bg-neutral-100 dark:bg-zinc-800/80 border border-neutral-200/70 dark:border-zinc-700/60 flex items-center justify-center shrink-0 overflow-hidden">
                            {isFolder ? (
                              <Folder className="w-5 h-5 text-blue-600 fill-blue-500/20 dark:text-blue-400 dark:fill-blue-400/25" />
                            ) : itemObj.thumbnailUrl ? (
                              <img
                                src={itemObj.thumbnailUrl}
                                alt={itemObj.name}
                                loading="lazy"
                                decoding="async"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <FileText className="w-5 h-5 text-neutral-400 dark:text-zinc-500" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate" title={itemObj.name}>
                              {itemObj.name}
                            </p>
                            <p className="text-xs text-neutral-500 dark:text-zinc-400">
                              {isFolder ? 'Folder' : formatSize(itemObj.size || 0)} • {entry.recipients.length} {entry.recipients.length === 1 ? 'recipient' : 'recipients'}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Recipient Chips & + Share */}
                      <div className="flex items-center flex-wrap gap-2 sm:justify-end">
                        {entry.recipients.map((recipient) => (
                          <div
                            key={recipient.shareId}
                            className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-neutral-100 dark:bg-zinc-800/90 border border-neutral-200 dark:border-zinc-700/80 text-xs"
                          >
                            <span className="font-medium text-neutral-800 dark:text-zinc-200 max-w-[140px] truncate" title={recipient.email}>
                              {recipient.name || recipient.email}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                              Viewer
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRevokeByMeShare(recipient.shareId, recipient.email, itemObj.name)}
                              title={`Remove access for ${recipient.email}`}
                              className="p-0.5 rounded-full text-neutral-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-neutral-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                              aria-label={`Remove ${recipient.email}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}

                        <button
                          type="button"
                          onClick={() => setShareModalTarget({ item: itemObj, itemType: entry.itemType })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 transition-colors cursor-pointer shrink-0"
                        >
                          <Share2 className="w-3 h-3" />
                          <span>+ Share</span>
                        </button>

                        {isFolder && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="relative shrink-0"
                          >
                            <button
                              type="button"
                              data-shared-menu-trigger="true"
                              onClick={(e) =>
                                openSharedMenu(e, {
                                  id: byMeMenuKey,
                                  item: itemObj,
                                  itemType: 'folder',
                                  context: 'by-me',
                                })
                              }
                              className="p-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-neutral-700 dark:text-zinc-200 border border-neutral-200 dark:border-zinc-700 transition-colors flex items-center justify-center shrink-0 cursor-pointer opacity-100"
                              title="More options"
                              aria-label="More options"
                            >
                              <MoreVertical size={16} className="stroke-[2.5]" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              )
            ) : (
              <>
            {sharedBreadcrumbs.length > 0 && (
              <nav className="flex items-center flex-wrap gap-1.5 text-xs sm:text-sm text-neutral-500 dark:text-zinc-400 bg-neutral-50 dark:bg-[#1e1f20] px-3.5 py-2 rounded-xl border border-neutral-200/80 dark:border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => fetchSharedItems(null)}
                  className="font-medium text-neutral-700 dark:text-zinc-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors cursor-pointer"
                >
                  Shared with me
                </button>
                {sharedBreadcrumbs.map((crumb, idx) => {
                  const isLast = idx === sharedBreadcrumbs.length - 1;
                  return (
                    <React.Fragment key={crumb._id}>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-neutral-400" />
                      {isLast ? (
                        <span className="font-semibold text-neutral-900 dark:text-white truncate max-w-[200px]">
                          {crumb.name}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => fetchSharedItems(crumb._id)}
                          className="font-medium text-neutral-700 dark:text-zinc-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors truncate max-w-[180px] cursor-pointer"
                        >
                          {crumb.name}
                        </button>
                      )}
                    </React.Fragment>
                  );
                })}
              </nav>
            )}

            {sharedLoading ? (
              <div className="flex flex-col items-center justify-center py-20 text-neutral-400 gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
                <span className="text-xs font-medium">Loading shared items...</span>
              </div>
            ) : sharedAccessLock ? (
              <div className="rounded-2xl border border-neutral-200 dark:border-zinc-800 bg-white dark:bg-[#1e1f20] py-16 px-6 text-center flex flex-col items-center justify-center shadow-sm dark:shadow-none">
                <div className="w-12 h-12 rounded-full bg-amber-500/10 dark:bg-amber-500/15 border border-amber-500/20 flex items-center justify-center mb-4">
                  <Lock className="w-6 h-6 text-amber-600 dark:text-amber-400" />
                </div>
                <h3 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-[#e3e3e3] mb-1.5">
                  Shared Vaults Locked
                </h3>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-zinc-400 max-w-md mb-6">
                  {sharedAccessLock.message}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/pricing')}
                  className="px-5 py-2.5 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity shadow-sm cursor-pointer"
                >
                  View Plans
                </button>
              </div>
            ) : sharedItems.folders.length === 0 && sharedItems.files.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-zinc-800 bg-neutral-50/70 dark:bg-[#1e1f20]/60 py-16 px-6 text-center flex flex-col items-center justify-center">
                <div className="w-12 h-12 rounded-full bg-neutral-200/70 dark:bg-zinc-800/80 flex items-center justify-center mb-4">
                  <Users className="w-6 h-6 text-neutral-500 dark:text-zinc-400" />
                </div>
                <h3 className="text-sm sm:text-base font-semibold text-neutral-900 dark:text-[#e3e3e3] mb-1.5">
                  {sharedFolderId ? 'This shared folder is empty' : 'Nothing shared with you yet'}
                </h3>
                <p className="text-xs sm:text-sm text-neutral-500 dark:text-zinc-400 max-w-md">
                  {sharedFolderId
                    ? 'There are no active files or subfolders inside this directory.'
                    : 'Files and folders shared with you by other CloudGuard users will appear here.'}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {/* Shared Folders (Grid or List) */}
                {sharedItems.folders.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-zinc-400">
                      Folders ({sharedItems.folders.length})
                    </h3>
                    {sharedViewMode === 'grid' ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                        {sharedItems.folders.map((folder) => {
                          const menuKey = `shared-folder:${folder._id}`;
                          const isMenuOpen = sharedMenuState?.id === menuKey;
                          const ownerName = folder.sharedBy?.name || folder.sharedBy?.email;
                          const folderIdStr = String(folder._id);
                          const isSelected = selectedSharedIds.includes(folderIdStr);

                          return (
                            <div
                              key={folder._id}
                              onClick={() => fetchSharedItems(folder._id)}
                              className={`group relative flex flex-col justify-between p-4 rounded-xl border transition-colors duration-150 cursor-pointer select-none min-h-[120px] ${
                                isMenuOpen ? 'z-40' : 'z-0'
                              } ${
                                isSelected
                                  ? 'ring-2 ring-emerald-500 border-emerald-500 dark:border-emerald-500 bg-emerald-500/5 shadow-md'
                                  : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 bg-white dark:bg-neutral-900/60 hover:bg-neutral-50/90 dark:hover:bg-neutral-800/50 shadow-sm dark:shadow-none'
                              }`}
                            >
                              {/* Top-Left Selection Checkbox */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSharedSelect(folderIdStr, e);
                                }}
                                aria-label={isSelected ? `Deselect ${folder.name}` : `Select ${folder.name}`}
                                className={`absolute top-2.5 left-2.5 z-20 w-5 h-5 rounded-md border flex items-center justify-center transition-[transform,opacity,background-color,border-color] duration-150 ease-out cursor-pointer ${
                                  isSelected
                                    ? 'opacity-100 bg-emerald-600 border-emerald-600 text-white shadow-md'
                                    : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-white/90 dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white shadow-sm'
                                }`}
                              >
                                {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                              </button>

                              {/* Three Dots Menu */}
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute top-2.5 right-2.5 shrink-0 z-20"
                              >
                                <button
                                  type="button"
                                  data-shared-menu-trigger="true"
                                  onClick={(e) =>
                                    openSharedMenu(e, {
                                      id: menuKey,
                                      item: folder,
                                      itemType: 'folder',
                                      context: 'with-me',
                                    })
                                  }
                                  className="p-1.5 rounded-lg bg-black/80 hover:bg-black text-white shadow-md backdrop-blur-sm border border-white/15 transition-[transform,opacity,background-color,border-color] duration-150 ease-out flex items-center justify-center shrink-0 cursor-pointer opacity-100"
                                  title="More options"
                                  aria-label="More options"
                                >
                                  <MoreVertical size={16} className="text-white stroke-[2.5]" />
                                </button>
                              </div>

                              <div className="flex flex-col items-center justify-center flex-1 pt-3 pb-1">
                                <Folder className="w-8 h-8 text-blue-600 fill-blue-500/20 dark:text-blue-400 dark:fill-blue-400/25 shrink-0 mb-2" />
                                <span
                                  className="text-xs sm:text-sm font-medium text-neutral-800 dark:text-neutral-200 truncate max-w-full text-center"
                                  title={folder.name}
                                >
                                  {folder.name}
                                </span>
                              </div>

                              {ownerName && (
                                <p className="text-[11px] text-neutral-500 dark:text-zinc-400 truncate text-center mt-1">
                                  Shared by {ownerName}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex flex-col space-y-2">
                        {sharedItems.folders.map((folder) => {
                          const menuKey = `shared-folder:${folder._id}`;
                          const isMenuOpen = sharedMenuState?.id === menuKey;
                          const ownerName = folder.sharedBy?.name || folder.sharedBy?.email;
                          const folderIdStr = String(folder._id);
                          const isSelected = selectedSharedIds.includes(folderIdStr);

                          return (
                            <div
                              key={folder._id}
                              onClick={() => fetchSharedItems(folder._id)}
                              className={`group relative flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-colors duration-150 cursor-pointer select-none ${
                                isMenuOpen ? 'z-40' : 'z-0'
                              } ${
                                isSelected
                                  ? 'ring-2 ring-emerald-500 border-emerald-500 dark:border-emerald-500 bg-emerald-500/5 shadow-md'
                                  : 'bg-white border-neutral-200 hover:bg-neutral-50/90 hover:border-neutral-300 shadow-sm dark:bg-neutral-900/60 dark:border-neutral-800/80 dark:hover:bg-neutral-800/50 dark:hover:border-neutral-700 dark:shadow-none'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSharedSelect(folderIdStr, e);
                                  }}
                                  aria-label={isSelected ? `Deselect ${folder.name}` : `Select ${folder.name}`}
                                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-[transform,opacity,background-color,border-color] duration-150 ease-out ${
                                    isSelected
                                      ? 'opacity-100 bg-emerald-600 border-emerald-600 text-white shadow-sm'
                                      : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-white dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                                </button>

                                <Folder className="w-5 h-5 text-blue-600 fill-blue-500/20 dark:text-blue-400 dark:fill-blue-400/25 shrink-0" />

                                <div className="min-w-0 flex-1">
                                  <p
                                    className="text-sm font-medium text-neutral-800 dark:text-neutral-200 truncate"
                                    title={folder.name}
                                  >
                                    {folder.name}
                                  </p>
                                  {ownerName && (
                                    <p className="text-[11px] text-neutral-500 dark:text-zinc-400 truncate">
                                      Shared by {ownerName}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="relative shrink-0 z-20"
                              >
                                <button
                                  type="button"
                                  data-shared-menu-trigger="true"
                                  onClick={(e) =>
                                    openSharedMenu(e, {
                                      id: menuKey,
                                      item: folder,
                                      itemType: 'folder',
                                      context: 'with-me',
                                    })
                                  }
                                  className="p-1.5 rounded-lg bg-slate-200/80 dark:bg-black/70 text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-black transition-colors cursor-pointer border border-slate-300/60 dark:border-white/10 shadow-xs flex items-center justify-center shrink-0 opacity-100"
                                  title="More options"
                                  aria-label="More options"
                                >
                                  <MoreVertical size={16} className="stroke-[2.5]" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Shared Files (Grid or List) */}
                {sharedItems.files.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-zinc-400">
                      Files ({sharedItems.files.length})
                    </h3>
                    {sharedViewMode === 'grid' ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
                        {sharedItems.files.map((file) => {
                          const menuKey = `shared-file:${file._id}`;
                          const isMenuOpen = sharedMenuState?.id === menuKey;
                          const fileName = file.originalName || file.name || 'File';
                          const ownerName = file.sharedBy?.name || file.sharedBy?.email;
                          const fileIdStr = String(file._id);
                          const isSelected = selectedSharedIds.includes(fileIdStr);

                          return (
                            <div
                              key={file._id}
                              onClick={() => handleSharedFilePreview(file)}
                              className={`group relative flex flex-col justify-between p-3 rounded-xl border transition-colors duration-150 cursor-pointer select-none ${
                                isMenuOpen ? 'z-40' : 'z-0'
                              } ${
                                isSelected
                                  ? 'ring-2 ring-emerald-500 border-emerald-500 dark:border-emerald-500 bg-emerald-500/5 shadow-md'
                                  : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700 bg-white dark:bg-neutral-900/60 hover:bg-neutral-50/90 dark:hover:bg-neutral-800/50 shadow-sm dark:shadow-none'
                              }`}
                            >
                              {/* Top-Left Selection Checkbox */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSharedSelect(fileIdStr, e);
                                }}
                                aria-label={isSelected ? `Deselect ${fileName}` : `Select ${fileName}`}
                                className={`absolute top-2.5 left-2.5 z-20 w-5 h-5 rounded-md border flex items-center justify-center transition-[transform,opacity,background-color,border-color] duration-150 ease-out cursor-pointer ${
                                  isSelected
                                    ? 'opacity-100 bg-emerald-600 border-emerald-600 text-white shadow-md'
                                    : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-white/90 dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white shadow-sm'
                                }`}
                              >
                                {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                              </button>

                              {/* Three Dots Menu */}
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute top-2.5 right-2.5 shrink-0 z-20"
                              >
                                <button
                                  type="button"
                                  data-shared-menu-trigger="true"
                                  onClick={(e) =>
                                    openSharedMenu(e, {
                                      id: menuKey,
                                      item: file,
                                      itemType: 'file',
                                      context: 'with-me',
                                    })
                                  }
                                  className="p-1.5 rounded-lg bg-black/80 hover:bg-black text-white shadow-md backdrop-blur-sm border border-white/15 transition-[transform,opacity,background-color,border-color] duration-150 ease-out flex items-center justify-center shrink-0 cursor-pointer opacity-100"
                                  title="More options"
                                  aria-label="More options"
                                >
                                  <MoreVertical size={16} className="text-white stroke-[2.5]" />
                                </button>
                              </div>

                              {/* Preview Thumbnail */}
                              <div className="w-full h-32 sm:h-36 rounded-lg overflow-hidden bg-neutral-100 dark:bg-neutral-800/50 flex items-center justify-center mb-2.5 border border-neutral-200/60 dark:border-neutral-800/60 relative">
                                {file.thumbnailUrl ? (
                                  <img
                                    src={file.thumbnailUrl}
                                    alt={fileName}
                                    loading="lazy"
                                    decoding="async"
                                    crossOrigin={typeof file.thumbnailUrl === 'string' && file.thumbnailUrl.includes('files.cloudguard.site') ? 'use-credentials' : undefined}
                                    className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                                  />
                                ) : (file.mimeType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) && file.previewUrl ? (
                                  <SharedPdfCardPreview file={file} fileName={fileName} />
                                ) : (
                                  <FileText className="w-8 h-8 text-neutral-400 dark:text-zinc-500" />
                                )}
                              </div>

                              {/* Metadata */}
                              <div className="min-w-0 space-y-0.5">
                                <p
                                  className="text-xs sm:text-sm font-medium text-neutral-800 dark:text-neutral-200 truncate"
                                  title={fileName}
                                >
                                  {fileName}
                                </p>
                                <p className="text-[11px] text-neutral-400 dark:text-zinc-500 truncate">
                                  {formatSize(file.size)}
                                </p>
                                {ownerName && (
                                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate">
                                    Shared by {ownerName}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex flex-col space-y-2">
                        {sharedItems.files.map((file) => {
                          const menuKey = `shared-file:${file._id}`;
                          const isMenuOpen = sharedMenuState?.id === menuKey;
                          const fileName = file.originalName || file.name || 'File';
                          const ownerName = file.sharedBy?.name || file.sharedBy?.email;
                          const fileIdStr = String(file._id);
                          const isSelected = selectedSharedIds.includes(fileIdStr);

                          return (
                            <div
                              key={file._id}
                              onClick={() => handleSharedFilePreview(file)}
                              className={`group relative flex items-center justify-between gap-3 px-4 py-3 rounded-xl border transition-colors duration-150 cursor-pointer select-none ${
                                isMenuOpen ? 'z-40' : 'z-0'
                              } ${
                                isSelected
                                  ? 'ring-2 ring-emerald-500 border-emerald-500 dark:border-emerald-500 bg-emerald-500/5 shadow-md'
                                  : 'bg-white border-neutral-200 hover:bg-neutral-50/90 hover:border-neutral-300 shadow-sm dark:bg-neutral-900/60 dark:border-neutral-800/80 dark:hover:bg-neutral-800/50 dark:hover:border-neutral-700 dark:shadow-none'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSharedSelect(fileIdStr, e);
                                  }}
                                  aria-label={isSelected ? `Deselect ${fileName}` : `Select ${fileName}`}
                                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-[transform,opacity,background-color,border-color] duration-150 ease-out ${
                                    isSelected
                                      ? 'opacity-100 bg-emerald-600 border-emerald-600 text-white shadow-sm'
                                      : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-white dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                                </button>

                                <div className="w-10 h-10 rounded-lg overflow-hidden bg-neutral-100 dark:bg-zinc-800/80 border border-neutral-200/70 dark:border-zinc-700/60 flex items-center justify-center shrink-0">
                                  {file.thumbnailUrl ? (
                                    <img
                                      src={file.thumbnailUrl}
                                      alt={fileName}
                                      loading="lazy"
                                      decoding="async"
                                      crossOrigin={typeof file.thumbnailUrl === 'string' && file.thumbnailUrl.includes('files.cloudguard.site') ? 'use-credentials' : undefined}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <FileText className="w-5 h-5 text-neutral-400 dark:text-zinc-500" />
                                  )}
                                </div>

                                <div className="min-w-0 flex-1">
                                  <p
                                    className="text-sm font-medium text-neutral-800 dark:text-neutral-200 truncate"
                                    title={fileName}
                                  >
                                    {fileName}
                                  </p>
                                  <p className="text-[11px] text-neutral-500 dark:text-zinc-400 truncate">
                                    {formatSize(file.size)}{ownerName ? ` • Shared by ${ownerName}` : ''}
                                  </p>
                                </div>
                              </div>

                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="relative shrink-0 z-20"
                              >
                                <button
                                  type="button"
                                  data-shared-menu-trigger="true"
                                  onClick={(e) =>
                                    openSharedMenu(e, {
                                      id: menuKey,
                                      item: file,
                                      itemType: 'file',
                                      context: 'with-me',
                                    })
                                  }
                                  className="p-1.5 rounded-lg bg-slate-200/80 dark:bg-black/70 text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-black transition-colors cursor-pointer border border-slate-300/60 dark:border-white/10 shadow-xs flex items-center justify-center shrink-0 opacity-100"
                                  title="More options"
                                  aria-label="More options"
                                >
                                  <MoreVertical size={16} className="stroke-[2.5]" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
              </>
            )}
          </div>
        ) : viewMode === 'bin' || searchParams.get('view') === 'bin' || searchParams.get('tab') === 'bin' ? (
          <BinView onStorageUpdate={fetchStorageStats} searchQuery={searchQuery} token={token} />
        ) : (
          <>
        {/* Page Title */}
        <div className="mb-3 sm:mb-stack-lg flex flex-col md:flex-row md:justify-between md:items-end gap-2.5 sm:gap-4">
          <div>
            <h2 className="font-headline-lg-mobile md:font-headline-lg text-headline-lg-mobile md:text-headline-lg font-bold text-on-surface dark:text-[#e3e3e3] mb-1 sm:mb-2">My Files</h2>
            <p className="text-xs sm:font-body-md sm:text-body-md text-on-surface-variant dark:text-zinc-400">Manage and secure your digital vault.</p>
          </div>
          <div className="flex items-center gap-3 sm:gap-4 bg-white dark:bg-[#1e1f20] p-3 sm:p-5 rounded-xl border border-outline-variant dark:border-zinc-800/50 shadow-sm w-fit dark:text-zinc-300">
            <div className="relative w-12 h-12 sm:w-16 sm:h-16 shrink-0">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                <path className="text-surface-dim" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="currentColor" strokeWidth="3"></path>
                <path className="text-secondary" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="currentColor" strokeDasharray={`${storageStats ? Math.min(((storageStats.storageUsed || storageStats.usedBytes || storageStats.used || 0) / (storageStats.storageLimit || storageStats.totalLimitBytes || storageStats.limit || defaultStorageLimit)) * 100, 100) : 0}, 100`} strokeWidth="3"></path>
              </svg>
              <div className="absolute inset-0 flex items-center justify-center font-label-md text-[10px] sm:text-xs font-bold text-on-surface dark:text-[#c4c7c5]">
                {storageStats
                  ? `${Math.min(100, Math.round(((storageStats.storageUsed || storageStats.usedBytes || storageStats.used || 0) / (storageStats.storageLimit || storageStats.totalLimitBytes || storageStats.limit || defaultStorageLimit)) * 100))}%`
                  : '...'}
              </div>
            </div>
            <div className="flex flex-col justify-center">
              <p className="font-label-md text-[11px] sm:text-label-md text-on-surface-variant dark:text-[#c4c7c5] uppercase tracking-wider">Storage Used</p>
              <p className="text-xs sm:font-body-md sm:text-body-md font-medium dark:text-[#e3e3e3]">
                {storageStats
                  ? `${formatBytes(storageStats.storageUsed || storageStats.usedBytes || storageStats.used || 0)} / ${formatBytes(storageStats.storageLimit || storageStats.totalLimitBytes || storageStats.limit || defaultStorageLimit, 0)}`
                  : 'Loading...'}
              </p>
            </div>
          </div>
        </div>

        {/* Dropzone */}
        {viewMode === 'all' && (
          <section className="mb-3 sm:mb-stack-lg">
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={onFileInputChange} 
              style={{ display: 'none' }}
              multiple
            />
            <input
              ref={folderInputRef}
              type="file"
              webkitdirectory=""
              directory=""
              multiple
              className="hidden"
              onChange={handleFolderSelect}
            />
            {/* Desktop Drag-and-Drop Area (Hidden on mobile) */}
            <div 
              onDragEnter={onDragEnter}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop} 
              onClick={triggerFileInput}
              className={`hidden sm:flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-2xl text-center mb-6 cursor-pointer group transition-colors ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-500/10 dark:bg-emerald-500/10 ring-2 ring-emerald-500/30'
                  : 'border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/30 hover:bg-neutral-100/50 dark:hover:bg-neutral-800/30'
              }`}
            >
              <div className="p-3 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 mb-3 group-hover:scale-110 transition-transform">
                <UploadCloud className="w-6 h-6"/>
              </div>
              <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                Drag & drop files or folders here
              </p>
              <p className="text-xs text-neutral-400 mt-1 mb-4">
                Securely upload documents, images, and archives. Maximum file size 5GB.
              </p>
              
              <div className="flex items-center gap-3">
                {/* Desktop Upload ▾ Dropdown */}
                <div ref={desktopUploadMenuRef} className="relative inline-block">
                  <button 
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsUploadMenuOpen((prev) => !prev);
                    }}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 hover:opacity-90 transition-opacity cursor-pointer flex items-center gap-1.5"
                  >
                    <span>Upload</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${isUploadMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isUploadMenuOpen && (
                    <div 
                      className="absolute left-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-48 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl p-1.5 z-40 text-left"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsUploadMenuOpen(false);
                          fileInputRef.current?.click();
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <FileUp className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                        <span>Upload Files</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleUploadFolderClick}
                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                      >
                        <FolderUp className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                        <span>Upload Folder</span>
                      </button>
                    </div>
                  )}
                </div>

                <button 
                  onClick={(e) => { e.stopPropagation(); setShowNewFolderModal(true); }}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-neutral-100 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                >
                  + New Folder
                </button>
              </div>
            </div>

            {/* Mobile Compact Upload Bar (Visible only on mobile) */}
            <div className="flex sm:hidden items-center gap-2 mb-3 sm:mb-4">
              <div ref={mobileUploadMenuRef} className="relative inline-block flex-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsUploadMenuOpen((prev) => !prev);
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 text-xs font-semibold shadow-sm hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4"/>
                  <span>Upload Files</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-150 ${isUploadMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {isUploadMenuOpen && (
                  <div 
                    className="absolute left-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-48 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl p-1.5 z-40 text-left"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsUploadMenuOpen(false);
                        fileInputRef.current?.click();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      <FileUp className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                      <span>Upload Files</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleUploadFolderClick}
                      className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      <FolderUp className="w-4 h-4 text-neutral-500 dark:text-neutral-400" />
                      <span>Upload Folder</span>
                    </button>
                  </div>
                )}
              </div>

              <button
                onClick={() => setShowNewFolderModal(true)}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 text-xs font-semibold border border-neutral-200/80 dark:border-neutral-700/60 active:scale-[0.98] transition-transform cursor-pointer"
              >
                <FolderPlus className="w-4 h-4"/>
                <span>New Folder</span>
              </button>
            </div>
          </section>
        )}



        {/* Recent Files Table */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <h3 className="font-title-lg text-title-lg text-on-surface dark:text-[#e3e3e3] flex items-center gap-2 flex-wrap min-w-0">
                {viewMode === 'recent' ? 'Recent Files' : (
                  breadcrumbs.map((crumb, index) => (
                    <React.Fragment key={crumb.id || 'home'}>
                      <span 
                        className={`cursor-pointer hover:underline truncate ${index === breadcrumbs.length - 1 ? 'font-bold text-neutral-900 dark:text-neutral-100' : 'text-neutral-500 dark:text-neutral-400'}`}
                        onClick={() => handleBreadcrumbClick(crumb.id, index)}
                      >
                        {crumb.name}
                      </span>
                      {index < breadcrumbs.length - 1 && <span className="text-neutral-400 dark:text-neutral-600 shrink-0">&gt;</span>}
                    </React.Fragment>
                  ))
                )}
              </h3>
            </div>
            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              <div className="flex items-center gap-2 sm:gap-4 w-full sm:w-auto justify-between sm:justify-end">
                {/* Grid / List Mode Segmented Toggle (Matches PhotosView) */}
                <div className="flex items-center bg-neutral-100 dark:bg-neutral-800/80 p-0.5 rounded-lg border border-neutral-200 dark:border-neutral-700/60 select-none">
                  {/* Grid View Button */}
                  <button
                    type="button"
                    onClick={() => handleSetFolderView('grid')}
                    className={`p-1.5 rounded-md transition-all cursor-pointer ${
                      folderView === 'grid'
                        ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                        : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                    }`}
                    title="Grid view"
                    aria-label="Grid view"
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>

                  {/* List View Button */}
                  <button
                    type="button"
                    onClick={() => handleSetFolderView('list')}
                    className={`p-1.5 rounded-md transition-all cursor-pointer ${
                      folderView === 'list'
                        ? 'bg-white dark:bg-neutral-700 text-neutral-900 dark:text-white shadow-sm'
                        : 'text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                    }`}
                    title="List view"
                    aria-label="List view"
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
                {viewMode !== 'recent' && (
                  <div className="relative inline-block" ref={sortDropdownRef}>
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsSortMenuOpen(prev => !prev);
                      }}
                      className="px-2.5 sm:px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 flex items-center gap-1 text-neutral-800 dark:text-neutral-100 whitespace-nowrap cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-sm">sort</span>
                      <span className="hidden sm:inline">Sort: </span>
                      <span>{sortBy === 'name' ? 'Name' : 'Date'}</span>
                      {sortOrder === 'asc' ? (
                        <ArrowUp className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isSortMenuOpen && (
                      <div className="absolute right-0 top-full mt-2 w-48 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl p-1.5 z-40 text-left select-none">
                        <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
                          Sort by
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (sortBy !== 'name') {
                              setSortBy('name');
                              setSortOrder('asc');
                            }
                            setIsSortMenuOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs sm:text-sm rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                        >
                          <span>Name</span>
                          {sortBy === 'name' && <Check className="w-3.5 h-3.5 text-blue-500" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (sortBy !== 'date') {
                              setSortBy('date');
                              setSortOrder('desc');
                            }
                            setIsSortMenuOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs sm:text-sm rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                        >
                          <span>Date</span>
                          {sortBy === 'date' && <Check className="w-3.5 h-3.5 text-blue-500" />}
                        </button>

                        <div className="my-1 border-t border-neutral-100 dark:border-neutral-800" />

                        <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
                          Sort direction
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const target = sortBy === 'name' ? 'asc' : 'desc';
                            setSortOrder(target);
                            setIsSortMenuOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs sm:text-sm rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                        >
                          <span>{sortBy === 'name' ? 'A to Z' : 'New to old'}</span>
                          {sortOrder === (sortBy === 'name' ? 'asc' : 'desc') && (
                            <Check className="w-3.5 h-3.5 text-blue-500" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const target = sortBy === 'name' ? 'desc' : 'asc';
                            setSortOrder(target);
                            setIsSortMenuOpen(false);
                          }}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs sm:text-sm rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                        >
                          <span>{sortBy === 'name' ? 'Z to A' : 'Old to new'}</span>
                          {sortOrder === (sortBy === 'name' ? 'desc' : 'asc') && (
                            <Check className="w-3.5 h-3.5 text-blue-500" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {(isContentLoading || isFilesLoading) ? (
            <div className="space-y-2 mt-4 animate-pulse">
              {/* Folder Skeletons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-12 bg-neutral-900/60 border border-neutral-800/60 rounded-lg" />
                ))}
              </div>

              {/* File Row Skeletons */}
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-12 w-full bg-neutral-900/40 border border-neutral-800/40 rounded-lg flex items-center justify-between px-4"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-5 h-5 bg-neutral-800 rounded" />
                    <div className="w-36 h-3 bg-neutral-800 rounded" />
                  </div>
                  <div className="w-16 h-3 bg-neutral-800 rounded" />
                </div>
              ))}
            </div>
          ) : (
            <>
          {viewMode !== 'recent' && sortedFolders.length > 0 && (
            <div className="mb-6">
              <div className="text-neutral-500 dark:text-neutral-400 text-xs font-semibold uppercase tracking-wider mb-3">
                Folders
              </div>
              {folderView === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                  {sortedFolders.map((folder, index) => {
                    const isSelected = selectedFolderIds.includes(String(folder._id));
                    const isRightColumn = index % 2 === 1;
                    return (
                      <div 
                        key={folder._id}
                        onClick={() => handleFolderClick(folder)}
                        className={`group relative flex flex-col justify-between p-4 rounded-xl border transition-all duration-150 cursor-pointer select-none min-h-[120px] ${
                          activeFolderMenuId === folder._id ? 'z-50' : 'z-0'
                        } ${
                          isSelected 
                            ? 'bg-emerald-500/10 dark:bg-emerald-500/15 border-emerald-500 dark:border-emerald-500 ring-2 ring-emerald-500/40 shadow-md' 
                            : 'bg-white border-neutral-200 hover:bg-neutral-50/90 hover:border-neutral-300 shadow-sm dark:bg-neutral-900/60 dark:border-neutral-800/80 dark:hover:bg-neutral-800/50 dark:hover:border-neutral-700 dark:shadow-none'
                        }`}
                      >
                        {/* Selection Checkbox in top-left corner */}
                        <div 
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFolderSelect(folder._id, e);
                          }}
                          className={`absolute top-3 left-3 z-10 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                            isSelected
                              ? 'opacity-100 bg-emerald-500 border-emerald-500 text-white shadow-sm'
                              : isSelectionActive
                                ? 'opacity-100 md:opacity-50 md:hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900/80'
                                : 'opacity-100 md:opacity-0 md:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white shadow-sm'
                          }`}
                          title={isSelected ? "Deselect folder" : "Select folder"}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                        </div>

                        {/* Top-Right: Three Dots Action Menu */}
                        <div 
                          onClick={(e) => e.stopPropagation()} 
                          className="absolute top-2.5 right-2.5 shrink-0 z-20"
                        >
                          <button 
                            type="button"
                            onClick={(e) => { 
                              e.stopPropagation(); 
                              setActiveFolderMenuId(activeFolderMenuId === folder._id ? null : folder._id); 
                            }}
                            className="p-1.5 rounded-lg bg-black/80 hover:bg-black text-white shadow-md backdrop-blur-sm border border-white/15 transition-all flex items-center justify-center shrink-0 cursor-pointer opacity-100"
                            title="More options"
                            aria-label="More options"
                          >
                            <MoreVertical size={16} className="text-white stroke-[2.5]" />
                          </button>

                          {activeFolderMenuId === folder._id && (
                            <div
                              className={`absolute top-full mt-1.5 w-44 sm:w-48 rounded-xl bg-white/95 dark:bg-[#18181b]/95 backdrop-blur-md border border-neutral-200 dark:border-neutral-800 shadow-2xl p-1.5 z-[100] overscroll-y-contain transform transition-all duration-150 ease-out ${
                                isRightColumn 
                                  ? 'right-0 sm:right-0 sm:left-auto origin-top-right' 
                                  : 'left-0 sm:left-auto sm:right-0 origin-top-left'
                              } animate-in fade-in zoom-in-95`}
                            >
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setActiveFolderMenuId(null);
                                  handleSharedFolderDownload(folder);
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Download className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Download</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setShareModalTarget({ item: folder, itemType: 'folder' });
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Share2 className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Share</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setRequestFilesModalState({ isOpen: true, folder });
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <FolderUp className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Request Files</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  openMoveModal({ ...folder, isFolder: true });
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <FolderInput className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Move</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setFolderToRename(folder);
                                  setNewRenameFolderName(folder.name);
                                  setShowRenameFolderModal(true);
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Pencil className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Rename</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setFolderToView(folder);
                                  setShowFolderDetailsModal(true);
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Info className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Folder Details</span>
                              </button>
                              <div className="h-[1px] bg-neutral-200 dark:bg-neutral-800 my-1" />
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setFolderToDelete(folder); 
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Card Content: Permanently Visible Folder Icon + Name */}
                        <div className="flex flex-col items-center justify-center flex-1 pt-3 pb-1">
                          <Folder className="w-8 h-8 text-blue-600 fill-blue-500/20 dark:text-blue-400 dark:fill-blue-400/25 shrink-0 transition-transform mb-2" />
                          <div className="flex items-center justify-center gap-1.5 max-w-full">
                            <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200 group-hover:text-black dark:group-hover:text-white truncate transition-colors">
                              {folder.name}
                            </span>
                            {sharedByMeIdSet.has(String(folder._id)) && (
                              <span title="Shared" className="inline-flex items-center text-neutral-400 dark:text-zinc-400 shrink-0">
                                <Users className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col">
                  {sortedFolders.map(folder => {
                    const isSelected = selectedFolderIds.includes(String(folder._id));
                    return (
                      <div 
                        key={folder._id}
                        onClick={() => handleFolderClick(folder)}
                        className={`group relative flex items-center justify-between px-4 py-3 rounded-xl border transition-[transform,opacity,background-color,border-color] duration-150 ease-out cursor-pointer select-none mb-2 ${
                          activeFolderMenuId === folder._id ? 'z-50' : 'z-0'
                        } ${
                          isSelected 
                            ? 'bg-emerald-500/10 dark:bg-emerald-500/15 border-emerald-500 dark:border-emerald-500 ring-2 ring-emerald-500/40' 
                            : 'bg-white border-neutral-200 hover:bg-neutral-50/90 hover:border-neutral-300 shadow-sm dark:bg-neutral-900/60 dark:border-neutral-800/80 dark:hover:bg-neutral-800/50 dark:hover:border-neutral-700 dark:shadow-none'
                        }`}
                      >
                        {/* Left: Checkbox Slot + Permanent Folder Icon + Folder Name */}
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {/* Dedicated Checkbox Slot (Smooth Fade-in on Hover / Visible when Selected) */}
                          <div 
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFolderSelect(folder._id, e);
                            }}
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer transition-[transform,opacity,background-color,border-color] duration-150 ease-out ${
                              isSelected
                                ? 'opacity-100 bg-emerald-500 border-emerald-500 text-white shadow-sm'
                                : isSelectionActive
                                  ? 'opacity-100 md:opacity-50 md:hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900/80'
                                  : 'opacity-100 md:opacity-0 md:group-hover:opacity-100 border-neutral-400 dark:border-neutral-500 bg-neutral-100 dark:bg-neutral-900/80 hover:border-neutral-900 dark:hover:border-white'
                            }`}
                            title={isSelected ? "Deselect folder" : "Select folder"}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white"/>}
                          </div>

                          {/* Folder Icon: ALWAYS VISIBLE */}
                          <Folder className="w-5 h-5 text-blue-600 fill-blue-500/20 dark:text-blue-400 dark:fill-blue-400/25 shrink-0"/>

                          {/* Folder Name */}
                          <span className="text-sm font-medium text-neutral-800 dark:text-neutral-200 group-hover:text-black dark:group-hover:text-white truncate transition-colors">
                            {folder.name}
                          </span>
                          {sharedByMeIdSet.has(String(folder._id)) && (
                            <span title="Shared" className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-neutral-100 dark:bg-zinc-800 text-neutral-500 dark:text-zinc-400 text-[10px] font-medium shrink-0">
                              <Users className="w-3 h-3" />
                            </span>
                          )}
                        </div>

                        {/* Right: Three Dots Action Menu */}
                        <div 
                          onClick={(e) => e.stopPropagation()} 
                          className="shrink-0 ml-3 flex items-center relative"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveFolderMenuId(activeFolderMenuId === folder._id ? null : folder._id);
                            }}
                            className="p-1.5 rounded-lg bg-slate-200/80 dark:bg-black/70 text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-black transition-colors cursor-pointer border border-slate-300/60 dark:border-white/10 shadow-xs flex items-center justify-center shrink-0 opacity-100"
                            title="More options"
                            aria-label="More options"
                          >
                            <MoreVertical size={16} className="stroke-[2.5]"/>
                          </button>

                          {activeFolderMenuId === folder._id && (
                            <div className="absolute right-0 top-full mt-1.5 w-44 sm:w-48 rounded-xl bg-white/95 dark:bg-[#18181b]/95 backdrop-blur-md border border-neutral-200 dark:border-neutral-800 shadow-2xl p-1.5 z-[100] overscroll-y-contain transform-gpu transition-[transform,opacity] duration-150 ease-out origin-top-right animate-in fade-in zoom-in-95">
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setActiveFolderMenuId(null);
                                  handleSharedFolderDownload(folder);
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Download className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Download</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setShareModalTarget({ item: folder, itemType: 'folder' });
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Share2 className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Share</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setRequestFilesModalState({ isOpen: true, folder });
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <FolderUp className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Request Files</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  openMoveModal({ ...folder, isFolder: true });
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <FolderInput className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Move</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setFolderToRename(folder);
                                  setNewRenameFolderName(folder.name);
                                  setShowRenameFolderModal(true);
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Pencil className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Rename</span>
                              </button>
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setFolderToView(folder);
                                  setShowFolderDetailsModal(true);
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-neutral-700 dark:text-zinc-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Info className="w-4 h-4 text-neutral-400 dark:text-zinc-400 shrink-0" />
                                <span>Folder Details</span>
                              </button>
                              <div className="h-[1px] bg-neutral-200 dark:bg-neutral-800 my-1" />
                              <button 
                                onClick={(e) => { 
                                  e.stopPropagation(); 
                                  setFolderToDelete(folder); 
                                  setActiveFolderMenuId(null); 
                                }} 
                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer text-left"
                              >
                                <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {viewMode !== 'recent' && sortedFolders.length > 0 && (
            <div className="text-neutral-500 dark:text-neutral-400 text-xs font-semibold uppercase tracking-wider mb-3">
              Files
            </div>
          )}

          {folderView === 'grid' ? (
            filteredFiles.length === 0 ? (
              <div className="bg-white dark:bg-[#1e1f20] rounded-xl border border-neutral-200 dark:border-zinc-800/50 shadow-sm p-8 sm:p-16 text-center select-none">
                {files.length === 0 ? (
                  <div className="flex flex-col items-center justify-center">
                    <div className="w-12 h-12 rounded-2xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200/60 dark:border-neutral-700/40 flex items-center justify-center text-neutral-400 dark:text-neutral-500 mb-3">
                      <FileText className="w-6 h-6 stroke-[1.5]"/>
                    </div>
                    <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">
                      No files uploaded yet
                    </p>
                    <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs">
                      Upload files or drag and drop documents into this folder to get started.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center">
                    <div className="w-12 h-12 rounded-2xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200/60 dark:border-neutral-700/40 flex items-center justify-center text-neutral-400 dark:text-neutral-500 mb-3">
                      <Search className="w-6 h-6 stroke-[1.5]"/>
                    </div>
                    <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">
                      No files match your search
                    </p>
                    <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs">
                      Try searching for a different keyword or file extension.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 pb-4 sm:pb-32">
                {filteredFiles.map((file, index) => (
                  <ErrorBoundary key={file?._id || file?.id || Math.random()}>
                    <div className="relative">
                      {sharedByMeIdSet.has(String(file._id)) && (
                        <span
                          title="Shared"
                          className="pointer-events-none absolute top-2.5 right-11 z-20 inline-flex items-center justify-center w-6 h-6 rounded-lg bg-black/70 text-emerald-400 backdrop-blur-sm border border-white/15 shadow-sm"
                        >
                          <Users className="w-3.5 h-3.5" />
                        </span>
                      )}
                      <FileGridCard
                      file={file}
                      index={index}
                      totalFiles={filteredFiles.length}
                      isSelected={selectedFileIds.includes(String(file._id))}
                      isSelectionActive={isSelectionActive}
                      onToggleSelect={toggleFileSelect}
                      onPreview={handlePreview}
                      onDownload={handleDownload}
                      onShare={(f) => setShareModalTarget({ item: f, itemType: 'file' })}
                      onMove={openMoveModal}
                      onRename={(f) => {
                        setFileToRename(f);
                        setNewRenameFileName(f.name);
                        setShowRenameFileModal(true);
                      }}
                      onDetails={(f) => setFileDetailsTarget(f)}
                      onDelete={(f) => setFileToDelete(f)}
                      activeMenuId={activeMenuId}
                      setActiveMenuId={setActiveMenuId}
                      formatSize={formatSize}
                      token={token}
                      prefetchAccessUrl={prefetchFileAccessUrl}
                    />
                    </div>
                  </ErrorBoundary>
                ))}
              </div>
            )
          ) : (
            <div className="bg-white dark:bg-[#1e1f20] rounded-xl border border-neutral-200 dark:border-zinc-800/50 shadow-sm dark:text-zinc-300 overflow-visible">
            <div className="overflow-visible md:overflow-x-auto w-full pb-4 sm:pb-32">
              <table className="w-full text-left md:border-collapse block md:table md:min-w-[800px]">
                <thead className="hidden md:table-header-group">
                  <tr className="border-b border-neutral-200 dark:border-zinc-800/50 bg-neutral-50/80 dark:bg-[#1e1f20] text-neutral-500 dark:text-neutral-400 text-xs font-semibold uppercase tracking-wider">
                    <th className="w-12 text-center p-0 align-middle">
                      <div className="flex items-center justify-center w-full h-full">
                        <div 
                          onClick={(e) => handleSelectAllFiles(e)}
                          className={`w-5 h-5 rounded border transition-all flex items-center justify-center cursor-pointer ${
                            isAllFilesSelected
                              ? 'opacity-100 bg-emerald-500 text-white border-emerald-500 shadow-sm'
                              : isSomeFilesSelected
                                ? 'opacity-100 border-neutral-300 bg-neutral-900/90 text-white'
                                : isSelectionActive
                                  ? 'opacity-40 hover:opacity-100 border-neutral-500 bg-neutral-900/80 hover:border-white'
                                  : 'opacity-0 hover:opacity-100 border-neutral-500 bg-neutral-900/80 hover:border-white'
                          }`}
                          title={isAllFilesSelected ? "Deselect all files" : "Select all files"}
                        >
                          {isAllFilesSelected && <Check className="w-3.5 h-3.5 stroke-[3] text-white" />}
                          {isSomeFilesSelected && <div className="w-2.5 h-0.5 bg-white rounded-full" />}
                        </div>
                      </div>
                    </th>
                    <th className="py-4 px-6 font-medium">
                      <button
                        type="button"
                        onClick={handleSortByName}
                        className="cursor-pointer select-none inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-white transition-colors"
                      >
                        <span>File Name</span>
                        {sortBy === 'name' && (
                          sortOrder === 'asc' ? (
                            <ArrowUp className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                          )
                        )}
                      </button>
                    </th>
                    <th className="py-4 px-6 font-medium">
                      <button
                        type="button"
                        onClick={handleSortByDate}
                        className="cursor-pointer select-none inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-white transition-colors"
                      >
                        <span>Date Modified</span>
                        {sortBy === 'date' && (
                          sortOrder === 'desc' ? (
                            <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <ArrowUp className="w-3.5 h-3.5 shrink-0" />
                          )
                        )}
                      </button>
                    </th>
                    <th className="py-4 px-6 font-medium">Size</th>
                    <th className="py-4 px-6 font-medium">Security Status</th>
                    <th className="py-4 px-6 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="block md:table-row-group font-body-md text-body-md text-on-surface dark:text-zinc-300 divide-y divide-outline-variant/50 dark:divide-zinc-800/50">
                  {filteredFiles.length === 0 ? (
                    <tr className="block md:table-row">
                      <td colSpan="6" className="py-8 text-center block md:table-cell">
                        {files.length === 0 ? (
                          <div className="flex flex-col items-center justify-center py-16 text-center select-none">
                            <div className="w-12 h-12 rounded-2xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200/60 dark:border-neutral-700/40 flex items-center justify-center text-neutral-400 dark:text-neutral-500 mb-3">
                              <FileText className="w-6 h-6 stroke-[1.5]"/>
                            </div>
                            <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">
                              No files uploaded yet
                            </p>
                            <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs">
                              Upload files or drag and drop documents into this folder to get started.
                            </p>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center py-16 text-center select-none">
                            <div className="w-12 h-12 rounded-2xl bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200/60 dark:border-neutral-700/40 flex items-center justify-center text-neutral-400 dark:text-neutral-500 mb-3">
                              <Search className="w-6 h-6 stroke-[1.5]"/>
                            </div>
                            <p className="text-sm font-medium text-neutral-600 dark:text-neutral-300">
                              No files match your search
                            </p>
                            <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs">
                              Try searching for a different keyword or file extension.
                            </p>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : 
                    filteredFiles.map((file, index) => (
                    <ErrorBoundary key={file?._id || file?.id || Math.random()}>
                    <tr 
                      onClick={() => file.isFolder ? setCurrentDirectory(file.diskName || file.name) : handlePreview(file)}
                      onMouseEnter={() => !file.isFolder && prefetchFileAccessUrl(file)}
                      onTouchStart={() => !file.isFolder && prefetchFileAccessUrl(file)}
                      className={`flex flex-wrap md:table-row items-center py-2.5 sm:py-3 px-3 sm:px-4 md:p-0 hover:bg-surface-bright dark:hover:bg-zinc-800/70 dark:text-zinc-300 transition-colors group md:h-14 ${
                        activeMenuId === (file._id || file.id) ? 'relative z-50' : 'relative z-0'
                      } ${
                        selectedFileIds.includes(String(file._id)) ? 'bg-emerald-500/10 dark:bg-emerald-500/15' : ''
                      } ${file.isFolder || (!file.isMalicious && file.status !== 'Malicious' && file.status !== 'malware' && file.securityStatus !== 'threat_purged') ? 'cursor-pointer' : ''}`}
                    >
                      <td className="w-12 text-center p-0 align-middle" onClick={(e) => e.stopPropagation()}>
                        {!file.isFolder && (
                          <div className="flex items-center justify-center w-full h-full">
                            <div 
                              onClick={(e) => toggleFileSelect(file._id, e)}
                              className={`w-5 h-5 rounded border transition-all flex items-center justify-center cursor-pointer ${
                                selectedFileIds.includes(String(file._id))
                                  ? 'opacity-100 bg-emerald-500 text-white border-emerald-500 shadow-sm'
                                  : isSelectionActive
                                    ? 'opacity-100 md:opacity-40 md:hover:opacity-100 border-neutral-500 bg-neutral-900/80 hover:border-white'
                                    : 'opacity-100 md:opacity-0 md:group-hover:opacity-100 border-neutral-500 bg-neutral-900/80 hover:border-white'
                              }`}
                              title={selectedFileIds.includes(String(file._id)) ? "Deselect file" : "Select file"}
                            >
                              {selectedFileIds.includes(String(file._id)) && (
                                <Check className="w-3.5 h-3.5 stroke-[3] text-white" />
                              )}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="flex-1 min-w-0 block md:table-cell md:py-3 md:px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded flex items-center justify-center shrink-0 bg-surface-dim text-on-surface-variant overflow-hidden">
                            {(file.thumbnailUrl || getMediaThumbnail(file._id) || file.thumbnail) ? (
                              <img
                                src={file.thumbnailUrl || getMediaThumbnail(file._id) || file.thumbnail}
                                alt=""
                                className="w-full h-full object-cover rounded"
                                loading="lazy"
                                decoding="async"
                                crossOrigin={typeof (file.thumbnailUrl || getMediaThumbnail(file._id) || file.thumbnail) === 'string' && ((file.thumbnailUrl || getMediaThumbnail(file._id) || file.thumbnail).startsWith('https://files.cloudguard.site') || (file.thumbnailUrl || getMediaThumbnail(file._id) || file.thumbnail).includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                  if (e.currentTarget.nextElementSibling) {
                                    e.currentTarget.nextElementSibling.style.display = 'inline-block';
                                  }
                                }}
                              />
                            ) : null}
                            <span 
                              className="material-symbols-outlined text-sm"
                              style={{ display: (file.thumbnailUrl || getMediaThumbnail(file._id) || file.thumbnail) ? 'none' : 'inline-block' }}
                            >
                              {getIconForType(file.type)}
                            </span>
                          </div>
                          <div className="flex flex-col min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-medium truncate max-w-full md:max-w-[250px]" title={file.name}>{file.name}</span>
                              {sharedByMeIdSet.has(String(file._id)) && (
                                <span title="Shared" className="inline-flex items-center text-neutral-400 dark:text-zinc-400 shrink-0">
                                  <Users className="w-3.5 h-3.5" />
                                </span>
                              )}
                            </div>
                            <div className="md:hidden flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-gray-500 dark:text-zinc-400 mt-0.5 whitespace-nowrap min-w-0">
                              <span className="whitespace-nowrap">{file.date}</span>
                              <span className="shrink-0">•</span>
                              <span className="whitespace-nowrap">{formatSize(file.size)}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden md:table-cell py-3 px-6 text-on-surface-variant dark:text-[#c4c7c5]">{file.date}</td>
                      <td className="hidden md:table-cell py-3 px-6 text-on-surface-variant dark:text-[#c4c7c5]">{formatSize(file.size)}</td>
                      <td className="block md:table-cell ml-auto md:ml-0 md:py-3 md:px-6 shrink-0">
                        {!file.isFolder && (
                          file.status === 'Safe' && file.securityStatus !== 'unverified' && Number(file.size || 0) <= 512 * 1024 * 1024 ? (
                            <div className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-[#dcfce7] text-[#166534] border border-[#bbf7d0]" title="Safe">
                              <span className="material-symbols-outlined text-[14px]">check_circle</span>
                              <span className="font-label-md text-[11px] hidden sm:inline">Safe</span>
                            </div>
                          ) : (file.status === 'unverified' || file.securityStatus === 'unverified' || file.status === 'unscanned_too_large' || file.securityStatus === 'unscanned_too_large' || Number(file.size || 0) > 512 * 1024 * 1024) && file.status !== 'Malicious' && file.status !== 'malware' && !file.isMalicious ? (
                            <div
                              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25"
                              title={Number(file.size || 0) > 512 * 1024 * 1024 ? 'Unverified — Exceeds 512 MB scan limit' : 'Unverified — Deep scan incomplete'}
                            >
                              <span className="material-symbols-outlined text-[14px] shrink-0">warning</span>
                              <span className="font-label-md text-[11px] hidden sm:inline">Unverified</span>
                            </div>
                          ) : file.status === 'Malicious' || file.status === 'malware' ? (
                            <div className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-error/10 text-error border border-error/20" title="Malicious">
                              <span className="material-symbols-outlined text-[14px]">warning</span>
                              <span className="font-label-md text-[11px] hidden sm:inline">Malicious</span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-full bg-surface-container-high text-on-surface-variant border border-outline-variant" title={file.status || 'Pending'}>
                              <span className="material-symbols-outlined text-[14px]">hourglass_empty</span>
                              <span className="font-label-md text-[11px] hidden sm:inline">{file.status || 'Pending'}</span>
                            </div>
                          )
                        )}
                      </td>
                      <td className="block md:table-cell ml-2 md:ml-0 md:py-3 md:px-6 md:text-right relative">
                        <div className="flex relative justify-end">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setActiveMenuId(activeMenuId === (file._id || file.id) ? null : (file._id || file.id)); }}
                            className="p-1.5 rounded-lg bg-slate-200/80 dark:bg-black/70 text-slate-900 dark:text-white hover:bg-slate-300 dark:hover:bg-black transition-colors cursor-pointer border border-slate-300/60 dark:border-white/10 shadow-xs flex items-center justify-center shrink-0 opacity-100"
                            title="More options"
                            aria-label="More options"
                          >
                            <MoreVertical size={18} className="stroke-[2.5]" />
                          </button>
                          
                          <div className={`absolute right-0 w-44 bg-white dark:bg-[#1e1f20] rounded-xl shadow-xl border border-neutral-200 dark:border-zinc-800 z-[100] overflow-hidden overscroll-y-contain flex flex-col py-1 transform-gpu transition-[transform,opacity] duration-150 ease-out ${index >= filteredFiles.length - 2 && filteredFiles.length > 3 ? 'bottom-full mb-2 origin-bottom-right' : 'top-full mt-2 origin-top-right'} ${activeMenuId === (file._id || file.id) ? 'opacity-100 scale-100 pointer-events-auto' : 'opacity-0 scale-95 pointer-events-none'}`}>
                            {!file.isFolder && (
                              <button 
                                onClick={(e) => { e.stopPropagation(); handlePreview(file); setActiveMenuId(null); }} 
                                onMouseEnter={() => prefetchFileAccessUrl(file)}
                                onTouchStart={() => prefetchFileAccessUrl(file)}
                                className="w-full text-left px-4 py-2.5 text-sm text-neutral-700 dark:text-[#e3e3e3] hover:text-gray-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-700/80 transition-colors flex items-center gap-3 cursor-pointer"
                              >
                                <span className="material-symbols-outlined text-[18px]">visibility</span> Preview
                              </button>
                            )}
                            {!file.isFolder && !file.isMalicious && file.status !== 'Malicious' && file.status !== 'malware' && file.securityStatus !== 'threat_purged' && (
                              <button onClick={(e) => { e.stopPropagation(); setActiveMenuId(null); handleDownload(file); }} className="w-full text-left px-4 py-2.5 text-sm text-neutral-700 dark:text-[#e3e3e3] hover:text-gray-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-700/80 transition-colors flex items-center gap-3 cursor-pointer">
                                <span className="material-symbols-outlined text-[18px]">download</span> Download
                              </button>
                            )}
                            {!file.isFolder && (
                              <button onClick={(e) => { e.stopPropagation(); setShareModalTarget({ item: file, itemType: 'file' }); setActiveMenuId(null); }} className="w-full text-left px-4 py-2.5 text-sm text-neutral-700 dark:text-[#e3e3e3] hover:text-gray-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-700/80 transition-colors flex items-center gap-3 cursor-pointer">
                                <Share2 size={18} strokeWidth={1.5} /> Share
                              </button>
                            )}
                            {!file.isFolder && (
                              <button onClick={(e) => { e.stopPropagation(); openMoveModal(file); setActiveMenuId(null); }} className="w-full text-left px-4 py-2.5 text-sm text-neutral-700 dark:text-[#e3e3e3] hover:text-gray-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-700/80 transition-colors flex items-center gap-3 cursor-pointer">
                                <FolderInput size={18} strokeWidth={1.5} /> Move
                              </button>
                            )}
                            <button onClick={(e) => { 
                              e.stopPropagation(); 
                              setFileToRename(file); 
                              setNewRenameFileName(file.name); 
                              setShowRenameFileModal(true); 
                              setActiveMenuId(null); 
                            }} className="w-full text-left px-4 py-2.5 text-sm text-neutral-700 dark:text-[#e3e3e3] hover:text-gray-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-700/80 transition-colors flex items-center gap-3 cursor-pointer">
                              <Pencil size={18} strokeWidth={1.5} /> Rename
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveMenuId(null);
                                setFileDetailsTarget(file);
                              }}
                              className="w-full text-left px-4 py-2.5 text-sm text-neutral-700 dark:text-[#e3e3e3] hover:text-gray-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-700/80 transition-colors flex items-center gap-3 cursor-pointer"
                            >
                              <Info size={18} strokeWidth={1.5} /> Details
                            </button>
                            <div className="border-t border-neutral-200 dark:border-neutral-700 my-1"></div>
                            <button onClick={(e) => { e.stopPropagation(); setFileToDelete(file); setActiveMenuId(null); }} className="w-full text-left px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors flex items-center gap-3 cursor-pointer">
                              <span className="material-symbols-outlined text-[18px]">delete</span> Delete
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                    </ErrorBoundary>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

          {/* Load More Button Container */}
          {(viewMode === 'recent' || new URLSearchParams(window.location.search).get('tab') === 'recent') && hasMoreRecent && (
            <div className="flex justify-center items-center py-6">
              <button
                type="button"
                onClick={handleLoadMoreRecent}
                disabled={isLoadingMoreRecent}
                className="flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 shadow-sm transition-all cursor-pointer disabled:opacity-50"
              >
                {isLoadingMoreRecent ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-neutral-400 border-t-transparent rounded-full animate-spin" />
                    <span>Loading more files...</span>
                  </>
                ) : (
                  <span>Load More</span>
                )}
              </button>
            </div>
          )}
            </>
          )}
          </section>
          </>
        )}
      </main>

      {/* Folder Delete Modal */}
      <DeleteConfirmModal
        isOpen={Boolean(folderToDelete)}
        onClose={() => setFolderToDelete(null)}
        onConfirm={confirmFolderDelete}
        title={`Move "${folderToDelete?.name}" to Bin?`}
        description="Items in the bin are kept for 30 days before being permanently deleted."
        confirmText="Move to Bin"
        isDeleting={isDeletingFolder}
        count={1}
      />

      {/* Folder Details Modal */}
      <FolderDetailsModal
        isOpen={showFolderDetailsModal}
        onClose={() => {
          setShowFolderDetailsModal(false);
          setFolderToView(null);
        }}
        folder={folderToView}
        folders={folders}
        files={files}
        token={token}
      />

      {/* File Details Modal */}
      {fileDetailsTarget && (
        <FileDetailsModal
          file={fileDetailsTarget}
          locationPath={viewMode === 'recent' ? 'Recent' : (breadcrumbs?.map(b => b.name).join(' > ') || 'My Files')}
          onClose={() => setFileDetailsTarget(null)}
        />
      )}

      {/* Rename Folder Modal */}
      {showRenameFolderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#1e1f20] rounded-2xl w-full max-w-md shadow-2xl p-6 border border-neutral-200 dark:border-zinc-800">
            <h3 className="font-title-lg text-title-lg text-gray-900 dark:text-white mb-2">Rename Folder</h3>
            <p className="text-neutral-600 dark:text-neutral-300 text-sm mb-6">Enter a new name for your folder.</p>
            <form onSubmit={handleRenameFolderSubmit}>
              <input 
                autoFocus
                type="text" 
                required 
                maxLength={60}
                disabled={isRenamingFolder}
                className="w-full px-4 py-3 bg-white dark:bg-[#131314] border border-neutral-200 dark:border-zinc-700 text-neutral-900 dark:text-zinc-200 rounded-xl focus:ring-2 focus:ring-secondary outline-none transition-all mb-6 font-body-md disabled:opacity-60"
                placeholder="Folder name" 
                value={newRenameFolderName} 
                onChange={(e) => setNewRenameFolderName(e.target.value)}
              />
              <div className="flex items-center justify-end gap-3">
                <button 
                  type="button" 
                  disabled={isRenamingFolder}
                  onClick={() => { 
                    if (!isRenamingFolder) {
                      setShowRenameFolderModal(false); 
                      setFolderToRename(null); 
                      setNewRenameFolderName(''); 
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors duration-200 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={isRenamingFolder || !newRenameFolderName.trim()}
                  className={`flex items-center justify-center gap-2 px-6 py-2 text-sm font-medium bg-primary text-on-primary rounded-xl transition-colors duration-200 min-w-[100px] ${(!newRenameFolderName.trim() || isRenamingFolder) ? 'opacity-50 cursor-not-allowed' : 'hover:bg-primary/90'}`}
                >
                  {isRenamingFolder ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0"/>
                      <span>Renaming...</span>
                    </>
                  ) : (
                    <span>Rename</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename File Modal */}
      {showRenameFileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-[#1e1f20] rounded-2xl w-full max-w-md shadow-2xl p-6 border border-neutral-200 dark:border-zinc-800">
            <h3 className="font-title-lg text-title-lg text-gray-900 dark:text-white mb-2">Rename File</h3>
            <p className="text-neutral-600 dark:text-neutral-300 text-sm mb-6">Enter a new name for your file.</p>
            <form onSubmit={handleRenameFileSubmit}>
              <input 
                autoFocus
                type="text" 
                required 
                maxLength={120}
                className="w-full px-4 py-3 bg-white dark:bg-[#131314] border border-neutral-200 dark:border-zinc-700 text-neutral-900 dark:text-zinc-200 rounded-xl focus:ring-2 focus:ring-secondary outline-none transition-all mb-6 font-body-md"
                placeholder="File name" 
                value={newRenameFileName} 
                onChange={(e) => setNewRenameFileName(e.target.value)}
              />
              <div className="flex items-center justify-end gap-3">
                <button 
                  type="button" 
                  disabled={isRenamingFile}
                  onClick={() => {
                    if (!isRenamingFile) {
                      setShowRenameFileModal(false);
                      setFileToRename(null);
                      setNewRenameFileName('');
                    }
                  }}
                  className="px-4 py-2 text-sm font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors duration-200 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={isRenamingFile || !newRenameFileName.trim()}
                  className={`flex items-center justify-center gap-2 px-6 py-2 text-sm font-medium bg-primary text-on-primary rounded-xl transition-colors duration-200 min-w-[100px] ${(!newRenameFileName.trim() || isRenamingFile) ? 'opacity-50 cursor-not-allowed' : 'hover:bg-primary/90'}`}
                >
                  {isRenamingFile ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span>Renaming...</span>
                    </>
                  ) : (
                    <span>Rename</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Google Drive-Style Hierarchical Move Modal */}
      <MoveModal
        isOpen={showMoveModal}
        onClose={() => {
          setShowMoveModal(false);
          setFileToMove(null);
          setItemsToMove([]);
        }}
        itemsToMove={itemsToMove}
        itemToMove={fileToMove}
        folders={moveFolders}
        currentPath={breadcrumbs}
        onMove={handleMoveConfirm}
        onFolderCreated={(newFolder) => {
          if (newFolder) {
            setMoveFolders(prev => {
              if (prev.some(f => (f._id || f.id) === (newFolder._id || newFolder.id))) return prev;
              return [...prev, newFolder];
            });
          }
        }}
        initialFolderId={currentFolderId}
        isMoving={isMoveLoading}
      />

      {/* Preview Modal */}
      {isPreviewOpen && previewFile && (previewFile.name || '').toLowerCase().endsWith('.docx') && Number(previewFile.size || 0) <= 25 * 1024 * 1024 ? (
        <DocxPreviewModal
          isOpen={isPreviewOpen}
          previewFile={previewFile}
          previewUrl={previewUrl}
          closePreview={handleClosePreview}
          handleDownload={handleDownload}
          token={token}
        />
      ) : isPreviewOpen && previewFile ? (
        <UnifiedFilePreviewModal
          isOpen={isPreviewOpen}
          previewFile={previewFile}
          previewUrl={previewUrl}
          previewText={previewText}
          closePreview={handleClosePreview}
          handleDownload={handleDownload}
        />
      ) : null}

      {/* Share Item Modal */}
      <ShareModal
        isOpen={Boolean(shareModalTarget)}
        onClose={() => {
          setShareModalTarget(null);
          fetchSharedByMe();
        }}
        item={shareModalTarget?.item || null}
        itemType={shareModalTarget?.itemType || 'file'}
      />

      {/* Delete Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={Boolean(fileToDelete || showBulkDeleteModal)}
        onClose={() => { setFileToDelete(null); setShowBulkDeleteModal(false); }}
        onConfirm={showBulkDeleteModal ? handleBulkDelete : confirmDelete}
        title={
          showBulkDeleteModal
            ? `Move ${selectedFolderIds.length + selectedFileIds.length} items to Bin?`
            : `Move "${fileToDelete?.name}" to Bin?`
        }
        description={
          showBulkDeleteModal
            ? `Are you sure you want to move these ${selectedFolderIds.length + selectedFileIds.length} items to the Bin? Items in the bin are kept for 30 days before being permanently deleted.`
            : 'Are you sure you want to move this file to the Bin? Items in the bin are kept for 30 days before being permanently deleted.'
        }
        confirmText="Move to Bin"
        count={showBulkDeleteModal ? (selectedFolderIds.length + selectedFileIds.length) : 1}
        isDeleting={isDeleting || isBulkDeleting}
      />

      {/* Unified Floating Action Pill (Matches PhotosView) */}
      {totalSelected > 0 && location.pathname !== '/dashboard/photos' && viewMode !== 'bin' && viewMode !== 'shared' && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2 sm:py-2.5 rounded-full bg-neutral-900/95 dark:bg-neutral-800/95 backdrop-blur-md border border-neutral-700/60 shadow-2xl text-white select-none max-w-[95vw]">
          
          {/* 1. Counter */}
          <span className="text-xs text-neutral-300 font-medium pl-1 whitespace-nowrap">
            {totalSelected} <span className="hidden sm:inline">selected</span>
          </span>

          {/* Vertical Divider */}
          <div className="h-4 w-[1px] bg-neutral-700 shrink-0" />

          {/* 2. Unified Select All */}
          <button
            onClick={handleToggleSelectAll}
            className="text-xs font-medium px-2 py-1 rounded-md hover:bg-white/10 transition-colors cursor-pointer text-white whitespace-nowrap"
          >
            {isAllSelected ? (
              <>
                <span className="sm:hidden">Deselect</span>
                <span className="hidden sm:inline">Deselect All</span>
              </>
            ) : (
              <>
                <span className="sm:hidden">All</span>
                <span className="hidden sm:inline">Select All ({totalViewItems})</span>
              </>
            )}
          </button>

          {/* 3. Move Action (Supports both folders and files) */}
          <button
            onClick={() => setIsMoveModalOpen(true)}
            className="flex items-center gap-1.5 text-xs font-medium px-2.5 sm:px-3 py-1.5 rounded-md hover:bg-white/10 transition-colors cursor-pointer text-white shrink-0"
            title="Move"
          >
            <FolderInput className="w-3.5 h-3.5"/>
            <span className="hidden sm:inline">Move</span>
          </button>

          {/* 4. Download Action (Supports files, folders, and mixed selections) */}
          {(selectedFolders.length > 0 || selectedFiles.length > 0) && (
            <button
              onClick={handleBatchDownload}
              disabled={isDownloading}
              className="flex items-center gap-1.5 text-xs font-medium px-2.5 sm:px-3 py-1.5 rounded-md hover:bg-white/10 transition-colors cursor-pointer text-white disabled:opacity-50 shrink-0 whitespace-nowrap"
              title={isDownloading ? (downloadProgress?.text || 'Downloading...') : 'Download'}
            >
              <Download className={`w-3.5 h-3.5 text-blue-400 ${isDownloading ? 'animate-bounce' : ''}`} />
              <span className="hidden sm:inline">
                {isDownloading
                  ? (downloadProgress?.percent > 0 ? `Downloading (${downloadProgress.percent}%)` : 'Downloading...')
                  : 'Download'}
              </span>
            </button>
          )}

          {/* 5. Delete Action (Supports both folders and files) */}
          <button
            onClick={() => setIsDeleteModalOpen(true)}
            className="flex items-center gap-1.5 text-xs font-medium px-2.5 sm:px-3 py-1.5 rounded-md bg-red-600/90 hover:bg-red-600 transition-colors cursor-pointer text-white shrink-0 whitespace-nowrap"
            title="Delete"
          >
            <Trash2 className="w-3.5 h-3.5"/>
            <span className="hidden sm:inline">Delete</span>
          </button>

          {/* 6. Clear Selection: Now calls handleClearAllSelection */}
          <button
            onClick={handleClearAllSelection}
            className="p-1 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer ml-0.5 shrink-0"
            title="Clear selection"
          >
            <X className="w-3.5 h-3.5"/>
          </button>
        </div>
      )}

      {/* Bulk Shared Remove / Revoke Confirmation Modal */}
      <DeleteConfirmModal
        isOpen={showBulkRemoveSharedModal}
        onClose={() => !isSharedActionLoading && setShowBulkRemoveSharedModal(false)}
        onConfirm={handleConfirmBulkSharedAction}
        title={
          isSharedByMeTab
            ? `Stop sharing ${selectedSharedIds.length} ${selectedSharedIds.length === 1 ? 'item' : 'items'}?`
            : `Remove ${selectedSharedIds.length} ${selectedSharedIds.length === 1 ? 'item' : 'items'} from Shared with me?`
        }
        description={
          isSharedByMeTab
            ? 'Recipients will immediately lose read-only access to the selected items. Your original files will remain safe in My Files.'
            : 'These items will be removed from your Shared with me list. The owner’s original files will not be deleted.'
        }
        confirmText={isSharedByMeTab ? 'Stop Sharing' : 'Remove'}
        count={selectedSharedIds.length}
        isDeleting={isSharedActionLoading}
      />

      {/* Shared Tab Bottom Floating Action Pill */}
      {(viewMode === 'shared' || searchParams.get('tab') === 'shared') && selectedSharedIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2 sm:py-2.5 rounded-full bg-neutral-900/95 dark:bg-neutral-800/95 backdrop-blur-md border border-neutral-700/60 shadow-2xl text-white select-none max-w-[95vw]">
          {/* Selected Counter */}
          <span className="text-xs text-neutral-300 font-medium pl-1 whitespace-nowrap">
            {selectedSharedIds.length} <span className="hidden sm:inline">selected</span>
          </span>

          {/* Vertical Divider */}
          <div className="h-4 w-[1px] bg-neutral-700 shrink-0" />

          {/* Select All / Deselect All */}
          <button
            type="button"
            onClick={handleToggleSharedSelectAll}
            className="text-xs font-medium px-2 py-1 rounded-md hover:bg-white/10 transition-colors cursor-pointer text-white whitespace-nowrap"
          >
            {isAllSharedSelected ? (
              <>
                <span className="sm:hidden">Deselect</span>
                <span className="hidden sm:inline">Deselect All</span>
              </>
            ) : (
              <>
                <span className="sm:hidden">All</span>
                <span className="hidden sm:inline">Select All ({visibleSharedEntries.length})</span>
              </>
            )}
          </button>

          {/* Download Action (Files, Folders, or Mixed Batches) */}
          {selectedSharedIds.length > 0 && (
            <button
              type="button"
              onClick={handleSharedBatchDownload}
              disabled={isDownloading}
              className="flex items-center gap-1.5 text-xs font-medium px-2.5 sm:px-3 py-1.5 rounded-md hover:bg-white/10 transition-colors cursor-pointer text-white disabled:opacity-50 shrink-0 whitespace-nowrap"
              title={isDownloading ? (downloadProgress?.text || 'Downloading...') : 'Download'}
            >
              <Download className={`w-3.5 h-3.5 text-blue-400 ${isDownloading ? 'animate-bounce' : ''}`} />
              <span className="hidden sm:inline">
                {isDownloading
                  ? (downloadProgress?.percent > 0 ? `Downloading (${downloadProgress.percent}%)` : 'Downloading...')
                  : 'Download'}
              </span>
            </button>
          )}

          {/* Remove (Shared with me root) or Stop Sharing (Shared by me) */}
          {(isSharedByMeTab || selectedSharedEntries.some((entry) => Boolean(entry.item?.shareId))) && (
            <button
              type="button"
              onClick={() => setShowBulkRemoveSharedModal(true)}
              className="flex items-center gap-1.5 text-xs font-medium px-2.5 sm:px-3 py-1.5 rounded-md bg-red-600/90 hover:bg-red-600 transition-colors cursor-pointer text-white shrink-0 whitespace-nowrap"
              title={isSharedByMeTab ? 'Stop Sharing' : 'Remove'}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isSharedByMeTab ? 'Stop Sharing' : 'Remove'}</span>
            </button>
          )}

          {/* Dismiss (X) */}
          <button
            type="button"
            onClick={() => setSelectedSharedIds([])}
            className="p-1 rounded-full hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer ml-0.5 shrink-0"
            title="Clear selection"
            aria-label="Clear selection"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* New Folder Modal */}
      {showNewFolderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm select-none animate-in fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-5 shadow-2xl">
            
            {/* Modal Header */}
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-neutral-900 dark:text-white">
                <FolderPlus className="w-4 h-4 text-blue-500 shrink-0"/>
                <span>New Folder</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isCreatingFolder) {
                    setShowNewFolderModal(false);
                    setNewFolderName('');
                  }
                }}
                disabled={isCreatingFolder}
                className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                title="Close"
              >
                <X className="w-4 h-4"/>
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleCreateFolder} className="space-y-4">
              <input
                type="text"
                autoFocus
                maxLength={60}
                disabled={isCreatingFolder}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name"
                className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-white border border-neutral-200 dark:border-neutral-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-60 transition-all"
              />

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isCreatingFolder}
                  onClick={() => {
                    setShowNewFolderModal(false);
                    setNewFolderName('');
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                
                <button
                  type="submit"
                  disabled={isCreatingFolder || !newFolderName.trim()}
                  className="flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 hover:opacity-90 active:scale-95 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed min-w-[84px]"
                >
                  {isCreatingFolder ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0"/>
                      <span>Creating...</span>
                    </>
                  ) : (
                    <span>Create</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Branded Sign-Out Confirmation Modal */}
      {isSignOutModalOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm select-none animate-in fade-in"
          onClick={() => setIsSignOutModalOpen(false)}
        >
          <div 
            className="rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl p-6 max-w-sm w-full"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="signout-modal-title"
          >
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-10 h-10 rounded-xl bg-red-500/10 dark:bg-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]">logout</span>
              </div>
              <div className="flex-1 min-w-0 pt-0.5">
                <h3 id="signout-modal-title" className="text-base font-semibold text-neutral-900 dark:text-white">
                  Sign out of CloudGuard?
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
                  You will need to sign in again to access your vault. Any active uploads or downloads in this tab will be interrupted.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsSignOutModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-xl text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  handleLogout();
                  setIsSignOutModalOpen(false);
                  navigate('/login');
                }}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 hover:bg-red-500 active:scale-95 text-white transition-all shadow-sm cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Branded Folder Upload Confirmation Modal */}
      {pendingFolderUpload && (() => {
        const items = pendingFolderUpload.items || [];
        const isDevIgnoredPath = (relPath) => /(^|\/)(node_modules|\.git)(\/|$)/i.test(relPath || '');

        let devCount = 0;
        let devBytes = 0;
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const relPath = (item.relativePath || item.file?.name || '').replace(/\\/g, '/');
          if (isDevIgnoredPath(relPath)) {
            devCount++;
            devBytes += (item.file?.size || 0);
          }
        }

        const activeItems = excludeDevFolders
          ? items.filter((i) => !isDevIgnoredPath((i.relativePath || i.file?.name || '').replace(/\\/g, '/')))
          : items;

        const effectiveCount = activeItems.length;
        const effectiveBytes = activeItems.reduce((sum, i) => sum + (i.file?.size || 0), 0);

        return (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150 select-none"
            onClick={() => setPendingFolderUpload(null)}
          >
            <div 
              className="w-full max-w-md rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="folder-upload-modal-title"
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-3 sm:gap-4">
                <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-500 flex items-center justify-center shrink-0">
                    <FolderUp className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <div className="flex-1 min-w-0 pt-0.5">
                    <h3 id="folder-upload-modal-title" className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white leading-tight">
                      Upload Folder to Vault?
                    </h3>
                    <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      {pendingFolderUpload.folderName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingFolderUpload(null)}
                  className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-white transition-colors cursor-pointer shrink-0"
                  title="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Summary Box */}
              <div className="bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 rounded-xl p-3.5 text-xs space-y-1.5 text-neutral-700 dark:text-neutral-300">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-neutral-500 dark:text-neutral-400">Folder</span>
                  <span className="font-semibold text-neutral-900 dark:text-white truncate max-w-[220px]">
                    {pendingFolderUpload.folderName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-neutral-500 dark:text-neutral-400">Contents</span>
                  <span className="font-semibold text-neutral-900 dark:text-white">
                    {effectiveCount.toLocaleString()} {effectiveCount === 1 ? 'file' : 'files'}{' '}
                    <span className="font-normal text-neutral-500 dark:text-neutral-400">
                      ({formatBytes(effectiveBytes)})
                    </span>
                  </span>
                </div>
                <div className="pt-2 border-t border-neutral-200/80 dark:border-neutral-700/60 text-[11px] text-neutral-500 dark:text-neutral-400">
                  Security: All files will be encrypted and scanned for threats before storage.
                </div>
              </div>

              {/* Dev Folders Exclude Checkbox */}
              {devCount > 0 && (
                <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-neutral-800 dark:text-neutral-200 text-xs cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={excludeDevFolders}
                    onChange={(e) => setExcludeDevFolders(e.target.checked)}
                    className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-neutral-300 dark:border-neutral-700 cursor-pointer"
                  />
                  <span className="font-medium">
                    Exclude <span className="font-mono text-[11px]">node_modules</span> & <span className="font-mono text-[11px]">.git</span> ({devCount.toLocaleString()} {devCount === 1 ? 'file' : 'files'}, {formatBytes(devBytes)})
                  </span>
                </label>
              )}

              {/* Footer Buttons */}
              <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingFolderUpload(null)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs sm:text-sm font-medium cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingFolderUpload(null);
                    processFolderUpload(activeItems);
                  }}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 hover:opacity-90 text-xs sm:text-sm font-semibold shadow-sm cursor-pointer transition-opacity"
                >
                  Start Upload
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 0ms Instant Visual Feedback Pill While Reading Folder Contents */}
      {isReadingFolder && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-white/95 dark:bg-neutral-900/95 text-neutral-800 dark:text-neutral-100 border border-neutral-200 dark:border-neutral-800 shadow-2xl backdrop-blur-md max-w-[92vw] text-xs sm:text-sm font-medium pointer-events-none select-none">
          <Loader2 className="w-4 h-4 text-blue-500 animate-spin shrink-0"/>
          <span className="truncate">Reading folder contents...</span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/login" element={<AuthenticatedLoginRedirect />} />
        <Route path="/register" element={<AuthenticatedLoginRedirect />} />
        <Route path="/signup" element={<AuthenticatedLoginRedirect />} />
        <Route path="/dashboard" element={dashboardContent} />
        <Route path="/dashboard/photos" element={dashboardContent} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/security" element={<SecurityTrust />} />
        <Route path="/download" element={<DownloadApp />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/privacy-policy" element={<Navigate to="/privacy" replace />} />
        <Route path="/terms" element={<TermsOfService />} />
        <Route path="/terms-and-conditions" element={<Navigate to="/terms" replace />} />
        <Route path="/refund-policy" element={<RefundPolicy />} />
        <Route path="/refund" element={<Navigate to="/refund-policy" replace />} />
        <Route path="/contact" element={<ContactUs />} />
        <Route path="/s/:token" element={<PublicShareView />} />
        <Route path="/drop/:token" element={<PublicDropView />} />
        <Route 
          path="/monitor" 
          element={
            !token ? (
              <Navigate to="/login" replace />
            ) : isAdmin === null ? (
              <div className="min-h-screen bg-black" />
            ) : isAdmin === false ? (
              <Navigate to="/dashboard" replace />
            ) : (
              <AdminMonitor />
            )
          } 
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
      <CookieConsent />
      <GoogleAnalytics />
      <RouteSeo />
      <AppUpdateBanner />
      <MobileAppPrompt />
      <QuotaUpgradeModal
        quotaData={quotaUpgradeState}
        onResume={resumePausedUpload}
        onCancel={cancelPausedUpload}
        user={user}
        refreshUser={refreshUser}
      />
      <StorageCleanerModal
        isOpen={isCleanerOpen}
        onClose={() => setIsCleanerOpen(false)}
        token={token}
        onCleaned={() => {
          const activeFolderId = currentFolderId || searchParams.get('folder') || null;
          lastFetchedFolderIdRef.current = undefined;
          fetchFiles(activeFolderId, true);
          fetchFolders(activeFolderId);
          fetchStorageStats();
          invalidatePhotosCache();
        }}
      />
      <RequestFilesModal
        isOpen={requestFilesModalState.isOpen}
        initialFolder={requestFilesModalState.folder}
        onClose={() => setRequestFilesModalState({ isOpen: false, folder: null })}
      />

      {/* Upgrade Welcome Modal */}
      {upgradeWelcomeData && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150 transform-gpu"
          onClick={() => setUpgradeWelcomeData(null)}
        >
          <div 
            className="w-full max-w-md rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-5 sm:p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header: Emerald Check/Shield Badge + Title + Subtitle */}
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white leading-tight">
                  Welcome to {upgradeWelcomeData.planName}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 leading-normal">
                  Your encrypted vault capacity has been upgraded and activated.
                </p>
              </div>
            </div>

            {/* Summary Box */}
            <div className="bg-neutral-100 dark:bg-neutral-800/60 border border-neutral-200 dark:border-neutral-700/60 rounded-xl p-3.5 text-xs space-y-2 text-neutral-700 dark:text-neutral-300">
              <div className="flex items-center justify-between">
                <span className="text-neutral-500 dark:text-neutral-400">Storage Quota:</span>
                <span className="font-semibold text-neutral-900 dark:text-white">{upgradeWelcomeData.storageGB} GB</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-500 dark:text-neutral-400">Billing Cycle:</span>
                <span className="font-semibold text-neutral-900 dark:text-white">
                  {upgradeWelcomeData.billingCycle === 'annual' ? 'Annual' : 'Monthly'}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-neutral-200/60 dark:border-neutral-700/40">
                <span className="text-neutral-500 dark:text-neutral-400">Security:</span>
                <span className="font-medium text-emerald-600 dark:text-emerald-400 text-[11px] text-right">
                  Zero-trust encryption & real-time malware defense active
                </span>
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setUpgradeWelcomeData(null);
                  setViewMode('settings');
                  navigate('/dashboard?view=settings');
                }}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs sm:text-sm font-medium cursor-pointer transition-colors text-center"
              >
                View Invoice & Plan
              </button>
              <button
                type="button"
                onClick={() => setUpgradeWelcomeData(null)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 hover:opacity-90 text-xs sm:text-sm font-semibold shadow-sm cursor-pointer transition-opacity text-center"
              >
                Start Using Vault
              </button>
            </div>
          </div>
        </div>
      )}
      {renderSharedMenuPortal()}
    </>
  );
}

export default function App() {
  return (
    <NotificationProvider>
      <AppContent />
    </NotificationProvider>
  );
}
