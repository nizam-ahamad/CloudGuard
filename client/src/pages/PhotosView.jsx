import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import axios from 'axios';
import {
  LayoutGrid,
  List,
  Grid3X3,
  Grid2X2,
  ChevronLeft,
  ChevronRight,
  Play,
  Image as ImageIcon,
  Download,
  RotateCw,
  Check,
  X,
  Loader2,
  Trash2,
  ChevronsUpDown,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useDownload } from '../context/DownloadContext';
import CentralizedFloatingBar from '../components/FloatingBar';
import DeleteConfirmModal from '../components/DeleteConfirmModal';
import { API_BASE_URL } from '../config';
import { getCachedAccessUrl, fetchAccessUrl, prefetchAccessUrl } from '../utils/accessUrlCache';
import { isHeicFile } from '../utils/thumbnailHelper';
import { HeicPreviewImage, preloadMediaItem, prefetchMediaUrl, getCachedPreviewEntry, putCachedPreviewEntry } from '../components/FilePreviewModal';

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

function PhotosLightboxVideo({ src, poster, onDownload }) {
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const crossOrigin =
    typeof src === 'string' &&
    (src.startsWith('https://files.cloudguard.site') || src.includes('files.cloudguard.site'))
      ? 'use-credentials'
      : undefined;

  if (hasError) {
    return (
      <div className="relative z-10 max-w-sm w-full mx-auto rounded-2xl bg-white/90 dark:bg-neutral-900/90 backdrop-blur-xl border border-neutral-200 dark:border-neutral-800 p-6 text-center shadow-2xl flex flex-col items-center gap-3 text-neutral-800 dark:text-neutral-200">
        <span className="material-symbols-outlined text-4xl text-amber-500 dark:text-amber-400">videocam_off</span>
        <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
          This video format couldn&apos;t stream inline
        </p>
        {typeof onDownload === 'function' && (
          <button
            type="button"
            onClick={onDownload}
            className="mt-1 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download Video</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex items-center justify-center w-full h-full">
      <MemoizedLightboxVideo
        key={src}
        src={src}
        poster={poster}
        crossOrigin={crossOrigin}
        onReady={() => {
          setIsLoading(false);
          setHasError(false);
        }}
        onError={() => {
          setIsLoading(false);
          setHasError(true);
        }}
        className="max-h-[80vh] w-auto max-w-full rounded-lg shadow-2xl bg-black"
      />
      {isLoading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white pointer-events-none z-20">
          <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
          <span className="text-xs font-medium drop-shadow">Loading video...</span>
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------
// MODULE-LEVEL CACHES: Persist across tab switching to prevent network refetching
// --------------------------------------------------------------------------
const ACCESS_URL_CACHE_TTL = 25 * 60 * 1000; // 25 minutes TTL
const accessUrlCache = new Map(); // fileId -> { url: string, expiresAt: number }
const heicGridThumbCache = new Map(); // fileId -> decoded blob object URL
const heicGridThumbInFlight = new Map(); // fileId -> Promise<string|null>

export const getCachedPhotosAccessUrl = (fileId) => {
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

export const setCachedPhotosAccessUrl = (fileId, url) => {
  if (!fileId || !url) return;
  accessUrlCache.set(String(fileId), {
    url,
    expiresAt: Date.now() + ACCESS_URL_CACHE_TTL,
  });
};

let globalPhotosCache = null;
let lastPhotosFetchTimestamp = 0;
const CACHE_TTL_MS = 60 * 1000; // 60 seconds fresh cache

// Compatibility cache exports so other components importing them don't break
export const invalidatePhotosCache = () => {
  globalPhotosCache = null;
  lastPhotosFetchTimestamp = 0;
};
export const fetchPhotos = async () => globalPhotosCache || [];
export const updatePhotosCacheWithNewFile = (newFile) => {
  if (globalPhotosCache && newFile) {
    globalPhotosCache = [newFile, ...globalPhotosCache];
  }
};
export const removePhotosFromCache = (fileId) => {
  if (globalPhotosCache && fileId) {
    globalPhotosCache = globalPhotosCache.filter((item) => item._id !== fileId);
  }
};

// Helper to format file sizes
const formatBytes = (bytes) => {
  const n = Number(bytes);
  if (!n || n <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(n) / Math.log(k));
  const safeI = Math.min(Math.max(0, i), sizes.length - 1);
  return `${(n / Math.pow(k, safeI)).toFixed(1)} ${sizes[safeI]}`;
};

// Date group header formatter (Google Photos style)
const getDateHeader = (dateString) => {
  if (!dateString) return 'Earlier';
  const itemDate = new Date(dateString);
  if (isNaN(itemDate.getTime())) return 'Earlier';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (itemDate.toDateString() === today.toDateString()) return 'Today';
  if (itemDate.toDateString() === yesterday.toDateString()) return 'Yesterday';

  return itemDate.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: itemDate.getFullYear() !== today.getFullYear() ? 'numeric' : undefined,
  });
};

const getMonthYearLabel = (dateString) => {
  if (!dateString) return 'Earlier';
  const itemDate = new Date(dateString);
  if (isNaN(itemDate.getTime())) return 'Earlier';
  return itemDate.toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
};

const getShortTickLabel = (dateString) => {
  if (!dateString) return '';
  const itemDate = new Date(dateString);
  if (isNaN(itemDate.getTime())) return '';
  const currentYear = new Date().getFullYear();
  if (itemDate.getFullYear() !== currentYear) {
    return itemDate.toLocaleDateString(undefined, {
      month: 'short',
      year: '2-digit',
    });
  }
  return itemDate.toLocaleDateString(undefined, {
    month: 'short',
  });
};

// Helper to normalize media items for DownloadContext
const prepareDownloadPayload = (item) => ({
  ...item,
  _id: item._id,
  id: item._id,
  name: item.originalName || item.name,
  originalName: item.originalName || item.name,
  url: item.url,
  downloadUrl: item.url,
  accessUrl: item.url,
  s3Url: item.url,
  size: item.size || 0,
  mimeType: item.mimeType,
  s3Key: item.s3Key,
});

/**
 * Grid/List tile thumbnail renderer:
 * Ensures raw .heic/.heif URLs are never fed into <img> directly when thumbnailUrl is missing
 * or fails, transparently decoding via heicDecoder.js with an in-memory Map cache.
 */
function PhotosThumbnailTile({ item, isVideo, propToken, imgClassName, iconClassName = 'w-8 h-8' }) {
  const fileId = item?._id ? String(item._id) : null;
  const isHeic = isHeicFile(item);
  const rawThumb = item?.thumbnailUrl || item?.thumbnail;
  const isRawHeicThumb = isHeic && typeof rawThumb === 'string' && /\.(heic|heif)(\?|#|$)/i.test(rawThumb);
  const safeThumb = isRawHeicThumb ? null : rawThumb;
  const initialSrc = safeThumb || (!isHeic ? (item?.url || item?.accessUrl) : null);

  const [srcFailed, setSrcFailed] = useState(false);
  const [heicDecodedUrl, setHeicDecodedUrl] = useState(() => (fileId ? heicGridThumbCache.get(fileId) || null : null));
  const [heicFailed, setHeicFailed] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const tileRef = useRef(null);

  useEffect(() => {
    setSrcFailed(false);
    setHeicFailed(false);
    if (fileId && heicGridThumbCache.has(fileId)) {
      setHeicDecodedUrl(heicGridThumbCache.get(fileId));
    } else {
      setHeicDecodedUrl(null);
    }
  }, [fileId, initialSrc]);

  const needsHeicDecode = isHeic && (!initialSrc || srcFailed) && !heicDecodedUrl && !heicFailed;

  useEffect(() => {
    if (!needsHeicDecode || isInView) return;
    const el = tileRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setIsInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [needsHeicDecode, isInView]);

  useEffect(() => {
    if (!needsHeicDecode || !isInView || !fileId) return;

    if (heicGridThumbCache.has(fileId)) {
      setHeicDecodedUrl(heicGridThumbCache.get(fileId));
      return;
    }

    let isMounted = true;
    let promise = heicGridThumbInFlight.get(fileId);
    if (!promise) {
      promise = (async () => {
        try {
          const token = propToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null);
          let accessUrl = getCachedPhotosAccessUrl(fileId) || getCachedAccessUrl(fileId);
          if (!accessUrl) {
            accessUrl = await fetchAccessUrl(fileId, token);
            if (accessUrl) {
              setCachedPhotosAccessUrl(fileId, accessUrl);
            }
          }
          if (!accessUrl) return null;

          const isFilesCdn = typeof accessUrl === 'string' && (accessUrl.startsWith('https://files.cloudguard.site') || accessUrl.includes('.cloudguard.site'));
          const res = await fetch(accessUrl, {
            ...(isFilesCdn ? { credentials: 'include' } : {}),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const arrayBuffer = await res.arrayBuffer();

          const { decodeHeicToBlob } = await import('../utils/heicDecoder');
          const blob = await decodeHeicToBlob(arrayBuffer, {
            quality: 0.78,
            maxDimension: 320,
            priority: 'low',
          });
          if (!blob) return null;

          const objectUrl = URL.createObjectURL(blob);
          heicGridThumbCache.set(fileId, objectUrl);
          return objectUrl;
        } catch (err) {
          console.warn(`[PhotosView] HEIC thumbnail decode failed for ${fileId}:`, err?.message || err);
          return null;
        } finally {
          heicGridThumbInFlight.delete(fileId);
        }
      })();
      heicGridThumbInFlight.set(fileId, promise);
    }

    promise.then((objectUrl) => {
      if (!isMounted) return;
      if (objectUrl) {
        setHeicDecodedUrl(objectUrl);
      } else {
        setHeicFailed(true);
      }
    });

    return () => {
      isMounted = false;
    };
  }, [needsHeicDecode, isInView, fileId, propToken]);

  const activeSrc = !srcFailed && initialSrc ? initialSrc : (isHeic && !heicFailed ? heicDecodedUrl : null);

  return (
    <div ref={tileRef} className="w-full h-full flex items-center justify-center">
      {activeSrc ? (
        <img
          src={activeSrc}
          alt={item.name || ''}
          loading="lazy"
          decoding="async"
          crossOrigin={typeof activeSrc === 'string' && (activeSrc.startsWith('https://files.cloudguard.site') || activeSrc.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
          className={imgClassName}
          onError={() => {
            if (!srcFailed && initialSrc) {
              setSrcFailed(true);
            } else if (isHeic) {
              setHeicFailed(true);
            } else {
              setSrcFailed(true);
            }
          }}
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-neutral-200 dark:bg-zinc-800">
          {isVideo ? (
            <Play className={`${iconClassName} text-neutral-400 dark:text-zinc-500`} />
          ) : (
            <ImageIcon className={`${iconClassName} text-neutral-400 dark:text-zinc-500`} />
          )}
        </div>
      )}
    </div>
  );
}

export default function PhotosView({ token: propToken }) {
  const toast = useToast();
  const { startDownload, activeDownload } = useDownload();
  const isDownloading = Boolean(activeDownload);

  // Initialize instantly from cache if available
  const [mediaList, setMediaList] = useState(() => globalPhotosCache || []);
  const [loading, setLoading] = useState(() => !globalPhotosCache);
  const [previewIndex, setPreviewIndex] = useState(null);

  // Track broken thumbnail IDs without fetching full-size assets from the grid
  const [brokenThumbIds, setBrokenThumbIds] = useState(() => new Set());
  const markThumbBroken = useCallback((id) => {
    if (!id) return;
    const idStr = String(id);
    setBrokenThumbIds((prev) => {
      if (prev.has(idStr)) return prev;
      const next = new Set(prev);
      next.add(idStr);
      return next;
    });
  }, []);

  // Multi-select state
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [isDeletingItems, setIsDeletingItems] = useState(false);
  const [isDownloadingItem, setIsDownloadingItem] = useState(false);

  // Layout view modes
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('photos_view_mode') || 'grid';
    } catch (e) {
      return 'grid';
    }
  });

  const [gridSize, setGridSize] = useState(() => {
    try {
      return localStorage.getItem('photos_grid_size') || 'medium';
    } catch (e) {
      return 'medium';
    }
  });

  // Mobile swipe tracking
  const touchStartX = useRef(0);
  const touchEndX = useRef(0);
  const urlCacheRef = useRef(new Map()); // fileId -> accessUrl
  const activeLoadIdRef = useRef(null);

  // Google Photos 3-state fast scrubber refs & minimal UI state
  const gridContainerRef = useRef(null);
  const trackRef = useRef(null);
  const thumbWrapRef = useRef(null);
  const sectionRefsMap = useRef(new Map());
  const sectionGeometryRef = useRef([]);
  const isScrubbingRef = useRef(false);
  const isScrollingVisibleRef = useRef(false);
  const rafRef = useRef(0);
  const scrubRafRef = useRef(0);
  const pendingScrubClientYRef = useRef(null);
  const inactivityTimerRef = useRef(null);
  const lastDateLabelRef = useRef('');
  const lastMonthYearRef = useRef('');
  const scrubThumbYRef = useRef(0);

  const [isScrollingVisible, setIsScrollingVisible] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [canScrub, setCanScrub] = useState(false);
  const [activeDateLabel, setActiveDateLabel] = useState('');
  const [activeMonthYear, setActiveMonthYear] = useState('');
  const [scrubTicks, setScrubTicks] = useState([]);
  const [activeThumbY, setActiveThumbY] = useState(0);

  const SCRUB_THUMB_HEIGHT = 44;

  // Native CloudGuard Pill Toast (Theme-Aware & Responsive)
  const showPillToast = useCallback(({ message, actionText = null, onAction = null, duration = 6000 }) => {
    if (!toast?.custom) {
      toast?.success?.(message);
      return;
    }
    toast.custom(
      (t) => (
        <div
          className={`${
            t.visible ? 'animate-in fade-in slide-in-from-bottom-3 duration-200' : 'animate-out fade-out slide-out-to-bottom-2 duration-150'
          } pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl shadow-xl border backdrop-blur-md transition-[transform,opacity] duration-150 ease-out select-none
          w-full max-w-[calc(100vw-2rem)] sm:max-w-md mx-auto
          bg-white/95 text-neutral-900 border-neutral-200/90 shadow-neutral-900/10
          dark:bg-neutral-900/95 dark:text-neutral-100 dark:border-neutral-800/90 dark:shadow-black/50`}
        >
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
          <div className="flex items-center gap-2 shrink-0">
            {actionText && onAction && (
              <>
                <div className="h-4 w-[1px] bg-neutral-200 dark:bg-neutral-800" />
                <button
                  type="button"
                  onClick={() => {
                    if (t.dismiss) t.dismiss();
                    else if (toast.dismiss) toast.dismiss(t.id);
                    onAction();
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 active:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 hover:border-emerald-500/30 transition-[transform,opacity] duration-150 ease-out cursor-pointer whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                >
                  {actionText}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                if (t.dismiss) t.dismiss();
                else if (toast.dismiss) toast.dismiss(t.id);
              }}
              className="p-1 rounded-md text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800/80 transition-colors cursor-pointer"
              title="Dismiss"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5 stroke-[2]"/>
            </button>
          </div>
        </div>
      ),
      { duration, position: 'bottom-center' }
    );
  }, [toast]);

  const isMountedRef = useRef(false);

  const fetchMedia = useCallback(async (forceReload = false) => {
    try {
      if (!globalPhotosCache || forceReload) {
        setLoading(true);
      }
      const rawToken = propToken || localStorage.getItem('token');
      const token = rawToken && rawToken !== 'null' && rawToken !== 'undefined' && rawToken !== 'cookie-session' ? rawToken : null;
      const res = await axios.get(`${API_BASE_URL}/api/photos`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        withCredentials: true,
      });

      const list = Array.isArray(res.data) ? res.data : (res.data?.photos || []);
      globalPhotosCache = list;
      lastPhotosFetchTimestamp = Date.now();
      setMediaList(list);
    } catch (err) {
      console.error('Failed to load photos:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Execute fetch ONLY once on initial mount
  useEffect(() => {
    fetchMedia();
  }, [fetchMedia]);

  // Real-time listener: refresh photos seamlessly if an upload finishes while on Photos tab
  useEffect(() => {
    const handlePhotosUpdate = () => {
      fetchMedia(false);
    };
    window.addEventListener('cloudguard:files-updated', handlePhotosUpdate);
    return () => {
      window.removeEventListener('cloudguard:files-updated', handlePhotosUpdate);
    };
  }, [fetchMedia]);

  const handleViewModeChange = (mode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('photos_view_mode', mode);
    } catch (e) {}
  };

  const handleGridSizeChange = (size) => {
    setGridSize(size);
    try {
      localStorage.setItem('photos_grid_size', size);
    } catch (e) {}
  };

  // Group media by date
  const groupedMedia = useMemo(() => {
    const groups = {};
    mediaList.forEach((item) => {
      const dateKey = getDateHeader(item.createdAt || item.uploadedAt);
      if (!groups[dateKey]) groups[dateKey] = [];
      groups[dateKey].push(item);
    });
    return groups;
  }, [mediaList]);

  const registerSectionRef = useCallback((dateGroup, el) => {
    if (el) {
      sectionRefsMap.current.set(dateGroup, el);
    } else {
      sectionRefsMap.current.delete(dateGroup);
    }
  }, []);

  const recomputeSectionGeometry = useCallback(() => {
    const scrollEl = document.scrollingElement || document.documentElement;
    const scrollY = window.scrollY || scrollEl.scrollTop || 0;
    const maxScroll = Math.max(0, scrollEl.scrollHeight - window.innerHeight);
    const hasScrollRoom = maxScroll > 140 && mediaList.length > 0;
    setCanScrub((prev) => (prev === hasScrollRoom ? prev : hasScrollRoom));

    const entries = Object.entries(groupedMedia);
    const measured = [];
    for (let i = 0; i < entries.length; i++) {
      const [dateGroup, items] = entries[i];
      const el = sectionRefsMap.current.get(dateGroup);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const firstDate = items[0]?.createdAt || items[0]?.uploadedAt;
      measured.push({
        dateGroup,
        monthYear: getMonthYearLabel(firstDate),
        shortTick: getShortTickLabel(firstDate),
        docTop: Math.max(0, rect.top + scrollY),
      });
    }
    measured.sort((a, b) => a.docTop - b.docTop);
    sectionGeometryRef.current = measured;

    if (!hasScrollRoom || !trackRef.current || measured.length === 0) {
      setScrubTicks((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const trackHeight = trackRef.current.clientHeight || Math.max(240, window.innerHeight - 104);
    const maxTrackY = Math.max(0, trackHeight - SCRUB_THUMB_HEIGHT);
    const seenMonthYear = new Set();
    const dedupedTicks = [];
    let lastTickTop = -999;

    for (let i = 0; i < measured.length; i++) {
      const sec = measured[i];
      if (!sec.shortTick || seenMonthYear.has(sec.monthYear)) continue;
      seenMonthYear.add(sec.monthYear);
      const frac = maxScroll > 0 ? Math.max(0, Math.min(1, (sec.docTop - 80) / maxScroll)) : 0;
      const centerTop = Math.max(8, Math.min(trackHeight - 20, frac * maxTrackY + SCRUB_THUMB_HEIGHT / 2 - 10));
      if (centerTop - lastTickTop < 28) continue;
      lastTickTop = centerTop;
      dedupedTicks.push({
        key: sec.monthYear,
        label: sec.shortTick,
        top: centerTop,
      });
    }
    setScrubTicks(dedupedTicks);
  }, [groupedMedia, mediaList.length]);

  const resolveSectionAtScroll = useCallback((targetScrollY) => {
    const sections = sectionGeometryRef.current;
    if (!sections || sections.length === 0) {
      return { dateGroup: '', monthYear: '' };
    }
    const probeY = targetScrollY + 120;
    let active = sections[0];
    for (let i = 0; i < sections.length; i++) {
      if (sections[i].docTop <= probeY) {
        active = sections[i];
      } else {
        break;
      }
    }
    return {
      dateGroup: active.dateGroup || '',
      monthYear: active.monthYear || active.dateGroup || '',
    };
  }, []);

  const scheduleIdleFadeOut = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    inactivityTimerRef.current = setTimeout(() => {
      inactivityTimerRef.current = null;
      if (!isScrubbingRef.current) {
        isScrollingVisibleRef.current = false;
        setIsScrollingVisible(false);
      }
    }, 1200);
  }, []);

  useEffect(() => {
    if (loading || mediaList.length === 0) {
      sectionGeometryRef.current = [];
      setCanScrub(false);
      setScrubTicks([]);
      return;
    }
    const rafId = requestAnimationFrame(() => {
      recomputeSectionGeometry();
    });
    const gridEl = gridContainerRef.current;
    let ro = null;
    let roTimer = null;
    if (typeof ResizeObserver === 'function' && gridEl) {
      ro = new ResizeObserver(() => {
        if (roTimer) clearTimeout(roTimer);
        roTimer = setTimeout(recomputeSectionGeometry, 120);
      });
      ro.observe(gridEl);
    }
    const onResize = () => recomputeSectionGeometry();
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      cancelAnimationFrame(rafId);
      if (roTimer) clearTimeout(roTimer);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [loading, mediaList.length, gridSize, viewMode, recomputeSectionGeometry]);

  useEffect(() => {
    const handleScroll = () => {
      if (isScrubbingRef.current || previewIndex !== null || loading || mediaList.length === 0) {
        return;
      }
      if (rafRef.current) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        if (isScrubbingRef.current) return;
        const scrollEl = document.scrollingElement || document.documentElement;
        const scrollY = window.scrollY || scrollEl.scrollTop || 0;
        const maxScroll = Math.max(0, scrollEl.scrollHeight - window.innerHeight);
        if (maxScroll <= 140) return;

        const progress = Math.max(0, Math.min(1, scrollY / maxScroll));
        const trackHeight = trackRef.current?.clientHeight || Math.max(240, window.innerHeight - 104);
        const maxTrackY = Math.max(0, trackHeight - SCRUB_THUMB_HEIGHT);
        const thumbY = progress * maxTrackY;
        scrubThumbYRef.current = thumbY;

        if (thumbWrapRef.current) {
          thumbWrapRef.current.style.transform = `translate3d(0, ${thumbY}px, 0)`;
        }

        const resolved = resolveSectionAtScroll(scrollY);
        if (resolved.dateGroup && resolved.dateGroup !== lastDateLabelRef.current) {
          lastDateLabelRef.current = resolved.dateGroup;
          setActiveDateLabel(resolved.dateGroup);
        }
        if (resolved.monthYear && resolved.monthYear !== lastMonthYearRef.current) {
          lastMonthYearRef.current = resolved.monthYear;
          setActiveMonthYear(resolved.monthYear);
        }
        if (!isScrollingVisibleRef.current) {
          isScrollingVisibleRef.current = true;
          setIsScrollingVisible(true);
        }
        scheduleIdleFadeOut();
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      if (scrubRafRef.current) {
        cancelAnimationFrame(scrubRafRef.current);
        scrubRafRef.current = 0;
      }
      if (inactivityTimerRef.current) {
        clearTimeout(inactivityTimerRef.current);
        inactivityTimerRef.current = null;
      }
    };
  }, [loading, mediaList.length, previewIndex, resolveSectionAtScroll, scheduleIdleFadeOut]);

  const applyScrubAtClientY = useCallback((clientY) => {
    const trackEl = trackRef.current;
    if (!trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    const trackHeight = rect.height || Math.max(240, window.innerHeight - 104);
    const maxTrackY = Math.max(1, trackHeight - SCRUB_THUMB_HEIGHT);
    const clampedY = Math.max(0, Math.min(maxTrackY, clientY - rect.top - SCRUB_THUMB_HEIGHT / 2));
    scrubThumbYRef.current = clampedY;

    if (thumbWrapRef.current) {
      thumbWrapRef.current.style.transform = `translate3d(0, ${clampedY}px, 0)`;
    }
    setActiveThumbY(clampedY);

    const progress = clampedY / maxTrackY;
    const scrollEl = document.scrollingElement || document.documentElement;
    const maxScroll = Math.max(0, scrollEl.scrollHeight - window.innerHeight);
    const targetScrollTop = progress * maxScroll;

    const resolved = resolveSectionAtScroll(targetScrollTop);
    if (resolved.dateGroup && resolved.dateGroup !== lastDateLabelRef.current) {
      lastDateLabelRef.current = resolved.dateGroup;
      setActiveDateLabel(resolved.dateGroup);
    }
    if (resolved.monthYear && resolved.monthYear !== lastMonthYearRef.current) {
      lastMonthYearRef.current = resolved.monthYear;
      setActiveMonthYear(resolved.monthYear);
    }

    pendingScrubClientYRef.current = targetScrollTop;
    if (!scrubRafRef.current) {
      scrubRafRef.current = requestAnimationFrame(() => {
        scrubRafRef.current = 0;
        const target = pendingScrubClientYRef.current;
        if (target === null) return;
        if (typeof window.scrollTo === 'function') {
          window.scrollTo({ top: target, behavior: 'instant' });
        } else {
          scrollEl.scrollTop = target;
        }
      });
    }
  }, [resolveSectionAtScroll]);

  const handleScrubStart = useCallback((e) => {
    if (!canScrub || (!isScrollingVisibleRef.current && !isScrubbingRef.current)) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();

    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    recomputeSectionGeometry();
    isScrubbingRef.current = true;
    isScrollingVisibleRef.current = true;
    setIsScrubbing(true);
    setIsScrollingVisible(true);

    const isTouchStart = e.type === 'touchstart';
    const startClientY = typeof e.clientY === 'number'
      ? e.clientY
      : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
    applyScrubAtClientY(startClientY);

    const onMove = (moveEvent) => {
      if (!isScrubbingRef.current) return;
      if (moveEvent.cancelable) moveEvent.preventDefault();
      const y = typeof moveEvent.clientY === 'number'
        ? moveEvent.clientY
        : (moveEvent.touches && moveEvent.touches[0] ? moveEvent.touches[0].clientY : null);
      if (typeof y === 'number') {
        applyScrubAtClientY(y);
      }
    };

    const endScrub = () => {
      if (isTouchStart) {
        window.removeEventListener('touchmove', onMove);
        window.removeEventListener('touchend', endScrub);
        window.removeEventListener('touchcancel', endScrub);
      } else {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', endScrub);
        window.removeEventListener('pointercancel', endScrub);
      }
      if (scrubRafRef.current) {
        cancelAnimationFrame(scrubRafRef.current);
        scrubRafRef.current = 0;
        if (pendingScrubClientYRef.current !== null) {
          const scrollEl = document.scrollingElement || document.documentElement;
          const target = pendingScrubClientYRef.current;
          if (typeof window.scrollTo === 'function') {
            window.scrollTo({ top: target, behavior: 'instant' });
          } else {
            scrollEl.scrollTop = target;
          }
        }
      }
      pendingScrubClientYRef.current = null;
      isScrubbingRef.current = false;
      setIsScrubbing(false);
      scheduleIdleFadeOut();
    };

    if (isTouchStart) {
      window.addEventListener('touchmove', onMove, { passive: false });
      window.addEventListener('touchend', endScrub);
      window.addEventListener('touchcancel', endScrub);
    } else {
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', endScrub);
      window.addEventListener('pointercancel', endScrub);
    }
  }, [applyScrubAtClientY, canScrub, recomputeSectionGeometry, scheduleIdleFadeOut]);

  // Responsive grid classes
  const gridColumnClass = useMemo(() => {
    switch (gridSize) {
      case 'small':
        return 'grid-cols-4 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8 gap-1.5 sm:gap-2';
      case 'large':
        return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4 gap-2.5 sm:gap-4';
      case 'medium':
      default:
        return 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3';
    }
  }, [gridSize]);

  // Selection handlers
  const toggleSelectItem = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === mediaList.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(mediaList.map((m) => m._id)));
    }
  };

  const deselectAll = () => {
    setSelectedIds(new Set());
  };

  // 1. Centralized Batch Download (Triggers DownloadContext progress banner, zips <1.5GB, and saves to disk)
  const handleBatchDownload = useCallback(() => {
    const selectedItems = mediaList
      .filter((m) => selectedIds.has(m._id))
      .map(prepareDownloadPayload);

    if (selectedItems.length === 0) return;

    startDownload(selectedItems);
  }, [mediaList, selectedIds, startDownload]);

  // 2. Single Item Download (List View Row Button)
  const handleSingleDownload = useCallback((item, e) => {
    if (e) e.stopPropagation();
    startDownload(prepareDownloadPayload(item));
  }, [startDownload]);

  // Carousel navigation & state
  const currentPreviewItem = previewIndex !== null ? mediaList[previewIndex] : null;
  const previewItem = currentPreviewItem;
  const mediaItems = mediaList;
  const [fullMediaUrl, setFullMediaUrl] = useState(null);
  const [loadingFullMedia, setLoadingFullMedia] = useState(false);
  const [activeHeicLoadedId, setActiveHeicLoadedId] = useState(null);
  const setOriginalUrl = setFullMediaUrl;
  const setLoadingOriginal = setLoadingFullMedia;

  const closePreview = useCallback(() => {
    setPreviewIndex(null);
    setFullMediaUrl(null);
    setActiveHeicLoadedId(null);
    activeLoadIdRef.current = null;
  }, []);

  const setPreviewItem = useCallback((item) => {
    if (!item) {
      closePreview();
      return;
    }
    const idx = mediaList.findIndex((m) => m._id === item._id);
    setPreviewIndex(idx >= 0 ? idx : null);
  }, [mediaList, closePreview]);

  // 2. Single unified media loader with cache check
  const loadMediaUrl = useCallback(async (item) => {
    if (!item || !item._id) return;

    const fileId = item._id;

    // Check cache first for 0ms instant display and 0 network requests
    const cachedLru = getCachedPreviewEntry(fileId);
    const cachedUrl = getCachedPhotosAccessUrl(fileId) || cachedLru?.signedUrl || getCachedAccessUrl(fileId) || urlCacheRef.current.get(fileId);
    if (cachedUrl) {
      setCachedPhotosAccessUrl(fileId, cachedUrl);
      urlCacheRef.current.set(fileId, cachedUrl);
      setOriginalUrl(cachedUrl);
      setLoadingOriginal(false);
      return;
    }

    // Prevent duplicate back-to-back requests for the same file
    if (activeLoadIdRef.current === fileId) {
      return;
    }
    activeLoadIdRef.current = fileId;

    setOriginalUrl(null);
    setLoadingOriginal(true);

    try {
      const token = propToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null);
      const accessUrl = await fetchAccessUrl(fileId, token);
      if (accessUrl) {
        setCachedPhotosAccessUrl(fileId, accessUrl);
        urlCacheRef.current.set(fileId, accessUrl);
        putCachedPreviewEntry(fileId, {
          signedUrl: accessUrl,
          signedUrlFetchedAt: Date.now(),
        });
      }

      // Only update state if the user hasn't already clicked away to another item
      if (activeLoadIdRef.current === fileId) {
        setOriginalUrl(accessUrl || item.url || null);
      }
    } catch (err) {
      console.error('Failed to load media asset:', err);
      if (item.url && activeLoadIdRef.current === fileId) {
        setOriginalUrl(item.url);
      }
    } finally {
      if (activeLoadIdRef.current === fileId) {
        setLoadingOriginal(false);
      }
    }
  }, [propToken]);

  const prefetchFileAccessUrl = useCallback(async (item) => {
    if (!item) return;
    const fileId = item._id || item.id;
    if (!fileId) return;
    const idStr = String(fileId);
    if (getCachedPhotosAccessUrl(idStr) || getCachedAccessUrl(idStr)) return;

    try {
      const token = propToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null);
      const url = await fetchAccessUrl(idStr, token);
      if (url) {
        setCachedPhotosAccessUrl(idStr, url);
      }
    } catch (e) {
      // Non-blocking prefetch failure ignored
    }
  }, [propToken]);

  // 3. Carousel Navigation Handlers: Only change state, do not double-fetch
  const handleNext = useCallback(() => {
    if (!currentPreviewItem || mediaList.length === 0) return;
    const currentIndex = mediaList.findIndex((m) => m._id === currentPreviewItem._id);
    const nextIndex = (currentIndex + 1) % mediaList.length;
    const nextItem = mediaList[nextIndex];
    setActiveHeicLoadedId(null);
    setPreviewIndex(nextIndex);
    loadMediaUrl(nextItem);
  }, [currentPreviewItem, mediaList, loadMediaUrl]);

  const handlePrev = useCallback(() => {
    if (!currentPreviewItem || mediaList.length === 0) return;
    const currentIndex = mediaList.findIndex((m) => m._id === currentPreviewItem._id);
    const prevIndex = (currentIndex - 1 + mediaList.length) % mediaList.length;
    const prevItem = mediaList[prevIndex];
    setActiveHeicLoadedId(null);
    setPreviewIndex(prevIndex);
    loadMediaUrl(prevItem);
  }, [currentPreviewItem, mediaList, loadMediaUrl]);

  const navigateNext = handleNext;
  const navigatePrev = handlePrev;

  // Pre-warm HEIC WebAssembly worker when lightbox opens
  useEffect(() => {
    if (previewIndex !== null) {
      import('../utils/heicDecoder')
        .then((m) => m.warmupHeicWorker?.())
        .catch(() => {});
    }
  }, [previewIndex]);

  // 3a. Stage 1 (Immediate - 0ms delay): Pre-fetch signed /access URLs for index + 1, + 2, - 1
  useEffect(() => {
    if (previewIndex === null || !currentPreviewItem || mediaList.length === 0) {
      return;
    }

    const next1 = previewIndex + 1 < mediaList.length ? mediaList[previewIndex + 1] : null;
    const next2 = previewIndex + 2 < mediaList.length ? mediaList[previewIndex + 2] : null;
    const prev1 = previewIndex - 1 >= 0 ? mediaList[previewIndex - 1] : null;
    if (!next1 && !next2 && !prev1) return;

    const abortController = new AbortController();
    const getSignedUrl = async (file) => {
      const fileId = file._id;
      const cached = getCachedPhotosAccessUrl(fileId) || getCachedAccessUrl(fileId);
      if (cached) return cached;
      const token = propToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null);
      const url = await fetchAccessUrl(fileId, token);
      if (url) {
        setCachedPhotosAccessUrl(fileId, url);
      }
      return url;
    };

    if (next1) prefetchMediaUrl(next1, getSignedUrl, abortController.signal);
    if (next2) prefetchMediaUrl(next2, getSignedUrl, abortController.signal);
    if (prev1) prefetchMediaUrl(prev1, getSignedUrl, abortController.signal);

    return () => {
      abortController.abort();
    };
  }, [previewIndex, currentPreviewItem, mediaList, propToken]);

  // 3b. Stage 2 (150ms after active lightbox item settles):
  // Pre-warm media and decode bitmaps in forward-first order (+1, then +2, then -1) with { priority: 'low' }
  const isHeic = currentPreviewItem ? isHeicFile(currentPreviewItem) : false;
  const cachedLru = currentPreviewItem ? getCachedPreviewEntry(currentPreviewItem._id) : null;
  const isLightboxBusy = loadingFullMedia || (isHeic ? (!cachedLru?.decodedBlobUrl && activeHeicLoadedId !== currentPreviewItem._id) : (!fullMediaUrl && !currentPreviewItem?.url));

  useEffect(() => {
    if (previewIndex === null || !currentPreviewItem || mediaList.length === 0 || isLightboxBusy) {
      return;
    }

    const next1 = previewIndex + 1 < mediaList.length ? mediaList[previewIndex + 1] : null;
    const next2 = previewIndex + 2 < mediaList.length ? mediaList[previewIndex + 2] : null;
    const prev1 = previewIndex - 1 >= 0 ? mediaList[previewIndex - 1] : null;
    if (!next1 && !next2 && !prev1) return;

    const abortController = new AbortController();
    const getSignedUrl = async (file) => {
      const fileId = file._id;
      const cached = getCachedPhotosAccessUrl(fileId) || getCachedAccessUrl(fileId);
      if (cached) return cached;
      const token = propToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null);
      const url = await fetchAccessUrl(fileId, token);
      if (url) {
        setCachedPhotosAccessUrl(fileId, url);
      }
      return url;
    };

    const timer = setTimeout(async () => {
      // Prioritize forward slides: index + 1, then index + 2, then index - 1
      if (next1 && !abortController.signal.aborted) {
        await preloadMediaItem(next1, getSignedUrl, abortController.signal);
      }
      if (next2 && !abortController.signal.aborted) {
        await preloadMediaItem(next2, getSignedUrl, abortController.signal);
      }
      if (prev1 && !abortController.signal.aborted) {
        await preloadMediaItem(prev1, getSignedUrl, abortController.signal);
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      abortController.abort();
    };
  }, [previewIndex, currentPreviewItem, mediaList, propToken, isLightboxBusy]);

  // 4. Grid card click handler
  const openPreview = useCallback((item, index = null) => {
    if (!item) return;
    setActiveHeicLoadedId(null);
    const targetIndex = index !== null && index >= 0 
      ? index 
      : mediaList.findIndex((m) => m._id === item._id);
    setPreviewIndex(targetIndex >= 0 ? targetIndex : null);
    loadMediaUrl(item);
  }, [mediaList, loadMediaUrl]);

  // 3. Lightbox Preview Download (Top-Right Button)
  const handlePreviewDownload = useCallback(() => {
    if (!currentPreviewItem) return;
    const downloadItem = {
      ...currentPreviewItem,
      url: fullMediaUrl || currentPreviewItem.url,
      accessUrl: fullMediaUrl || currentPreviewItem.accessUrl || currentPreviewItem.url,
    };
    startDownload(prepareDownloadPayload(downloadItem));
  }, [currentPreviewItem, fullMediaUrl, startDownload]);

  const handleDownloadMedia = async (item, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!item || isDownloadingItem) return;

    setIsDownloadingItem(true);

    const fileName = item.originalName || item.name || 'download';
    let targetUrl = item.downloadUrl || item.accessUrl || item.url || fullMediaUrl;

    if (!targetUrl && item._id) {
      try {
        const token = propToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null);
        targetUrl = getCachedPhotosAccessUrl(item._id) || getCachedAccessUrl(item._id) || (await fetchAccessUrl(item._id, token));
        if (targetUrl) {
          setCachedPhotosAccessUrl(item._id, targetUrl);
        }
      } catch (err) {
        console.warn('Failed to fetch access URL for download:', err);
      }
    }

    try {
      if (typeof startDownload === 'function') {
        // DownloadContext handles queue and starting toast
        await startDownload([{
          _id: item._id,
          id: item._id,
          name: fileName,
          url: targetUrl,
          downloadUrl: targetUrl,
          size: item.size || 0,
        }]);
        return; // Strict return: do NOT fall through
      }

      // Fallback ONLY if DownloadContext is unavailable
      if (toast?.info) toast.info(`Downloading started: "${fileName}"`);
      const res = await fetch(targetUrl);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error('Download failed:', err);
      if (toast?.error) toast.error('Failed to download file');
    } finally {
      // Reset lock after short delay to prevent double-click bounce
      setTimeout(() => setIsDownloadingItem(false), 1000);
    }
  };

  // Undo Delete (Restore from Bin)
  const handleUndoDelete = async (itemsToRestore) => {
    try {
      const rawToken = propToken || localStorage.getItem('token');
      const token = rawToken && rawToken !== 'null' && rawToken !== 'undefined' && rawToken !== 'cookie-session' ? rawToken : null;
      const fileIds = itemsToRestore.map((i) => i._id);

      await axios.post(
        `${API_BASE_URL}/api/files/restore-batch`,
        { fileIds, folderIds: [] },
        { headers: token ? { Authorization: `Bearer ${token}` } : {}, withCredentials: true }
      );

      showPillToast({ message: 'Restored from Bin', duration: 3000 });
      window.dispatchEvent(new CustomEvent('cloudguard:files-updated'));
      window.dispatchEvent(new Event('cloudguard:files-updated'));
      window.dispatchEvent(new CustomEvent('cloudguard:storage-updated'));
      window.dispatchEvent(new Event('cloudguard:storage-updated'));
      fetchMedia(true);
    } catch (err) {
      console.error('Failed to undo delete:', err);
      toast.error('Could not undo move to Bin');
    }
  };

  // Confirm Soft-Delete / Move to Bin
  const handleConfirmMoveToBin = async () => {
    const itemsToDelete = itemToDelete
      ? [itemToDelete]
      : mediaList.filter((m) => selectedIds.has(m._id));

    if (itemsToDelete.length === 0) {
      setIsDeleteModalOpen(false);
      setItemToDelete(null);
      return;
    }

    const fileIds = itemsToDelete.map((m) => m._id);
    setIsDeletingItems(true);

    try {
      const rawToken = propToken || localStorage.getItem('token');
      const token = rawToken && rawToken !== 'null' && rawToken !== 'undefined' && rawToken !== 'cookie-session' ? rawToken : null;
      const headers = token ? { Authorization: `Bearer ${token}` } : {};

      await axios.post(
        `${API_BASE_URL}/api/files/delete-batch`,
        { fileIds, folderIds: [] },
        { headers, withCredentials: true }
      );

      const fileIdSet = new Set(fileIds.map(String));
      const updated = mediaList.filter((m) => !fileIdSet.has(String(m._id)));
      globalPhotosCache = updated;
      setMediaList(updated);

      if (itemToDelete || (currentPreviewItem && fileIdSet.has(String(currentPreviewItem._id)))) {
        closePreview();
      }

      deselectAll();
      setIsDeleteModalOpen(false);
      setItemToDelete(null);

      // Trigger events so BinView, App.jsx (My Files, Recent, Storage stats) refresh immediately
      window.dispatchEvent(new CustomEvent('cloudguard:files-updated'));
      window.dispatchEvent(new Event('cloudguard:files-updated'));
      window.dispatchEvent(new CustomEvent('cloudguard:storage-updated'));
      window.dispatchEvent(new Event('cloudguard:storage-updated'));

      const itemsToRestore = [...itemsToDelete];
      const getDeleteToastContent = (items) => {
        if (!items || items.length === 0) return { action: 'Moved to Bin', target: 'item' };
        if (items.length === 1) {
          return {
            action: 'Moved to Bin',
            target: items[0].originalName || items[0].name || 'item',
          };
        }
        return {
          action: 'Moved to Bin',
          target: `${items.length} items`,
        };
      };

      const toastData = getDeleteToastContent(itemsToRestore);

      toast.custom(
        (t) => (
          <div
            className={`${
              t.visible ? 'animate-in fade-in slide-in-from-bottom-3 duration-200' : 'animate-out fade-out slide-out-to-bottom-2 duration-150'
            } pointer-events-auto flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl shadow-xl border backdrop-blur-md transition-[transform,opacity] duration-150 ease-out select-none
            w-full max-w-[calc(100vw-2rem)] sm:max-w-md mx-auto
            bg-white/95 text-neutral-900 border-neutral-200/90 shadow-neutral-900/10
            dark:bg-neutral-900/95 dark:text-neutral-100 dark:border-neutral-800/90 dark:shadow-black/50`}
          >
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
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="h-4 w-[1px] bg-neutral-200 dark:bg-neutral-800" />
              <button
                type="button"
                onClick={() => {
                  if (t.dismiss) t.dismiss();
                  else if (toast.dismiss) toast.dismiss(t.id);
                  handleUndoDelete(itemsToRestore);
                }}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 active:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 hover:border-emerald-500/30 transition-[transform,opacity] duration-150 ease-out cursor-pointer whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              >
                Undo
              </button>
              <button
                type="button"
                onClick={() => {
                  if (t.dismiss) t.dismiss();
                  else if (toast.dismiss) toast.dismiss(t.id);
                }}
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
    } catch (err) {
      console.error('Move to bin error:', err);
      toast.error('Failed to move selected items to Bin');
      fetchMedia(true);
    } finally {
      setIsDeletingItems(false);
    }
  };

  useEffect(() => {
    if (previewIndex === null) return;
    const handleKeyDown = (e) => {
      if (e.key === 'ArrowLeft') handlePrev();
      if (e.key === 'ArrowRight') handleNext();
      if (e.key === 'Escape') closePreview();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewIndex, handlePrev, handleNext, closePreview]);

  const handleTouchStart = (e) => {
    touchStartX.current = e.changedTouches[0].screenX;
  };

  const handleTouchEnd = (e) => {
    touchEndX.current = e.changedTouches[0].screenX;
    const diff = touchStartX.current - touchEndX.current;
    if (diff > 50) navigateNext();
    if (diff < -50) navigatePrev();
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 p-3 sm:p-6 lg:p-8 max-w-7xl mx-auto transition-colors duration-200">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 border-b border-zinc-200 dark:border-zinc-800/80 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            Photos & Media
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {mediaList.length} {mediaList.length === 1 ? 'item' : 'items'} in your vault
          </p>
        </div>

        {/* View Controls */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {/* 1. Reload Button (Left of Tile Resizer) */}
          <button
            type="button"
            onClick={() => {
              // Clear in-memory photos cache if present and force fresh fetch
              if (typeof globalPhotosCache !== 'undefined') globalPhotosCache = null;
              if (typeof fetchMedia === 'function') fetchMedia(true);
              else if (typeof fetchPhotos === 'function') fetchPhotos(true);
            }}
            disabled={loading}
            title="Reload photos"
            aria-label="Reload photos"
            className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700/60 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800/80 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <RotateCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-500' : ''}`} />
          </button>

          {viewMode === 'grid' && (
            <div className="flex items-center bg-zinc-200/80 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => handleGridSizeChange('small')}
                title="Small (Dense)"
                className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                  gridSize === 'small'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Grid3X3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleGridSizeChange('medium')}
                title="Medium (Default)"
                className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                  gridSize === 'medium'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleGridSizeChange('large')}
                title="Large (Spacious)"
                className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                  gridSize === 'large'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Grid2X2 className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center bg-zinc-200/80 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-800 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => handleViewModeChange('grid')}
              title="Grid View"
              className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('list')}
              title="List View"
              className={`p-1.5 rounded-md text-xs transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="space-y-6">
          {[...Array(2)].map((_, gIdx) => (
            <div key={gIdx} className="space-y-3">
              <div className="h-5 w-28 bg-zinc-200 dark:bg-zinc-800/60 rounded animate-pulse" />
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2">
                {[...Array(6)].map((_, i) => (
                  <div
                    key={i}
                    className="aspect-square bg-zinc-200 dark:bg-zinc-900 rounded-xl animate-pulse border border-zinc-300 dark:border-zinc-800/40"
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : mediaList.length === 0 ? (
        <div className="text-center py-24 border border-dashed border-zinc-300 dark:border-zinc-800 rounded-2xl bg-white/50 dark:bg-zinc-900/30">
          <ImageIcon className="w-12 h-12 text-zinc-400 dark:text-zinc-600 mx-auto mb-3" />
          <p className="text-zinc-700 dark:text-zinc-300 font-medium text-sm">No photos or media in your account</p>
          <p className="text-zinc-400 dark:text-zinc-500 text-xs mt-1">Uploaded images and videos will appear here</p>
        </div>
      ) : viewMode === 'grid' ? (
        /* GRID VIEW (Date-Grouped) */
        <div ref={gridContainerRef} className="space-y-8 pb-24">
          {Object.entries(groupedMedia).map(([dateGroup, items]) => (
            <section
              key={dateGroup}
              ref={(el) => registerSectionRef(dateGroup, el)}
              data-date-group={dateGroup}
              className="space-y-2.5"
            >
              <div className="sticky top-0 z-10 py-1.5 bg-zinc-50/90 dark:bg-[#09090b]/90 backdrop-blur-md flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800/60 transition-colors transform-gpu">
                <h2 className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 tracking-wide">
                  {dateGroup}
                </h2>
                <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                  {items.length} {items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className={`grid ${gridColumnClass}`}>
                {items.map((item) => {
                  const globalIndex = mediaList.findIndex((m) => m._id === item._id);
                  const isVideo = item.mimeType?.startsWith('video/') || item.mediaType === 'video' || item.name?.match(/\.(mp4|webm|mov|mkv)$/i);
                  const isSelected = selectedIds.has(item._id);

                  return (
                    <div
                      key={item._id}
                      onClick={() => openPreview(item, globalIndex)}
                      onMouseEnter={() => prefetchFileAccessUrl(item)}
                      onTouchStart={() => prefetchFileAccessUrl(item)}
                      className={`group relative aspect-square bg-neutral-200 dark:bg-neutral-900 rounded-lg sm:rounded-xl overflow-hidden border transition-[transform,opacity] duration-150 ease-out shadow-sm active:scale-95 touch-manipulation cursor-pointer ${
                        isSelected
                          ? 'ring-2 ring-emerald-500 border-emerald-500 dark:border-emerald-500'
                          : 'border-zinc-200 dark:border-zinc-800/70 hover:border-zinc-400 dark:hover:border-zinc-600'
                      }`}
                    >
                      {/* Checkbox Trigger */}
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectItem(item._id);
                        }}
                        className={`absolute top-1.5 left-1.5 sm:top-2 sm:left-2 z-20 w-6 h-6 rounded-md flex items-center justify-center transition-[transform,opacity] duration-150 ease-out cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-500 text-white shadow-md'
                            : 'bg-black/50 hover:bg-black/70 text-transparent hover:text-white/80 border border-white/60 opacity-80 sm:opacity-0 sm:group-hover:opacity-100'
                        }`}
                        title={isSelected ? 'Deselect item' : 'Select item'}
                      >
                        <Check className={`w-3.5 h-3.5 stroke-[3] ${isSelected ? 'opacity-100' : 'opacity-0'}`} />
                      </div>

                      {/* Card Thumbnail Container */}
                      <div className="relative w-full h-full overflow-hidden bg-neutral-200 dark:bg-neutral-900 flex items-center justify-center">
                        {(() => {
                          const displayThumbnail = item.thumbnailUrl || item.thumbnail || (!isHeicFile(item) ? (item.url || item.accessUrl) : null);
                          if (!displayThumbnail || brokenThumbIds.has(String(item._id))) {
                            return (
                              <div className="w-full h-full flex items-center justify-center bg-neutral-200 dark:bg-neutral-900">
                                {isVideo ? (
                                  <Play className="w-8 h-8 text-zinc-500" />
                                ) : (
                                  <ImageIcon className="w-8 h-8 text-zinc-500" />
                                )}
                              </div>
                            );
                          }
                          return (
                            <img
                              src={displayThumbnail}
                              alt={item.name || ''}
                              loading="lazy"
                              decoding="async"
                              crossOrigin={typeof displayThumbnail === 'string' && (displayThumbnail.startsWith('https://files.cloudguard.site') || displayThumbnail.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              onError={() => markThumbBroken(item._id)}
                            />
                          );
                        })()}

                        {/* Video Badge Overlay */}
                        {isVideo && (
                          <div className="absolute top-2 left-2 z-10 bg-black/60 backdrop-blur-md px-2 py-0.5 rounded-md flex items-center gap-1 text-[11px] font-medium text-white border border-white/10 select-none pointer-events-none">
                            <Play className="w-3 h-3 fill-white"/>
                            <span>Video</span>
                          </div>
                        )}
                      </div>

                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity hidden sm:flex items-end p-2 pointer-events-none">
                        <span className="text-[11px] text-white truncate w-full font-medium">
                          {item.originalName || item.name}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        /* LIST VIEW */
        <div ref={gridContainerRef} className="space-y-6 pb-24">
          {Object.entries(groupedMedia).map(([dateGroup, items]) => (
            <section
              key={dateGroup}
              ref={(el) => registerSectionRef(dateGroup, el)}
              data-date-group={dateGroup}
              className="space-y-2"
            >
              <div className="sticky top-0 z-10 py-1.5 bg-zinc-50/90 dark:bg-[#09090b]/90 backdrop-blur-md flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800/60 transition-colors transform-gpu">
                <h2 className="text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 tracking-wide">
                  {dateGroup}
                </h2>
                <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                  {items.length} {items.length === 1 ? 'item' : 'items'}
                </span>
              </div>

              <div className="bg-white dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800/80 rounded-xl divide-y divide-zinc-200 dark:divide-zinc-800/60 overflow-hidden shadow-sm">
                {items.map((item) => {
                  const globalIndex = mediaList.findIndex((m) => m._id === item._id);
                  const isVideo = item.mimeType?.startsWith('video/') || item.mediaType === 'video' || item.name?.match(/\.(mp4|webm|mov|mkv)$/i);
                  const isSelected = selectedIds.has(item._id);

                  return (
                    <div
                      key={item._id}
                      onClick={() => openPreview(item, globalIndex)}
                      onMouseEnter={() => prefetchFileAccessUrl(item)}
                      onTouchStart={() => prefetchFileAccessUrl(item)}
                      className={`flex items-center justify-between p-3 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-emerald-500/10 dark:bg-emerald-500/15'
                          : 'hover:bg-zinc-100/70 dark:hover:bg-zinc-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectItem(item._id);
                          }}
                          className={`w-5 h-5 rounded flex items-center justify-center transition-colors cursor-pointer shrink-0 border ${
                            isSelected
                              ? 'bg-emerald-500 border-emerald-500 text-white shadow-sm'
                              : 'border-zinc-300 dark:border-zinc-700 hover:border-emerald-500 bg-white dark:bg-zinc-800'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>

                        {/* 40x40 Thumbnail */}
                        <div className="w-10 h-10 rounded-lg bg-neutral-200 dark:bg-neutral-900 overflow-hidden shrink-0 flex items-center justify-center border border-zinc-200 dark:border-zinc-700/50 relative">
                          {(() => {
                            const displayThumbnail = item.thumbnailUrl || item.thumbnail || (!isHeicFile(item) ? (item.url || item.accessUrl) : null);
                            if (!displayThumbnail || brokenThumbIds.has(String(item._id))) {
                              return (
                                <div className="w-full h-full flex items-center justify-center bg-neutral-200 dark:bg-neutral-900">
                                  {isVideo ? (
                                    <Play className="w-4 h-4 text-zinc-500" />
                                  ) : (
                                    <ImageIcon className="w-4 h-4 text-zinc-500" />
                                  )}
                                </div>
                              );
                            }
                            return (
                              <img
                                src={displayThumbnail}
                                alt={item.name || ''}
                                loading="lazy"
                                decoding="async"
                                crossOrigin={typeof displayThumbnail === 'string' && (displayThumbnail.startsWith('https://files.cloudguard.site') || displayThumbnail.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                                className="w-full h-full object-cover object-center"
                                onError={() => markThumbBroken(item._id)}
                              />
                            );
                          })()}
                          {isVideo && (
                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center pointer-events-none">
                              <Play className="w-3.5 h-3.5 fill-white text-white" />
                            </div>
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-medium text-zinc-800 dark:text-zinc-200 truncate">
                            {item.originalName || item.name}
                          </p>
                          <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                            {formatBytes(item.size)} • {item.mediaType.toUpperCase()}
                          </p>
                        </div>
                      </div>

                      {item.url && (
                        <button
                          type="button"
                          onClick={(e) => handleSingleDownload(item, e)}
                          className="p-2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
                          title="Download"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* State 2/3 Single Top-Center Floating Date Pill (Hidden when idle) */}
      {canScrub && previewIndex === null && !loading && activeDateLabel && (
        <div
          className={`fixed top-16 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1 rounded-full bg-neutral-900/90 dark:bg-neutral-800/95 text-white text-xs font-medium shadow-lg backdrop-blur-md pointer-events-none transition-[transform,opacity] duration-150 ease-out transform-gpu ${
            isScrollingVisible || isScrubbing
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 -translate-y-1'
          }`}
        >
          {activeDateLabel}
        </div>
      )}

      {/* Right-Edge Google Photos Fast Scrubber (3-State: Idle / Scroll Thumb / Active Drag HUD) */}
      {canScrub && previewIndex === null && !loading && (
        <div
          ref={trackRef}
          className="fixed top-16 bottom-6 right-1 z-30 w-11 pointer-events-none select-none"
        >
          {/* State 3 Only: Subtle rail & deduplicated non-overlapping month/year ticks */}
          {isScrubbing && (
            <>
              <div
                className="absolute right-4 w-[2px] rounded-full bg-neutral-400/35 dark:bg-white/20 pointer-events-none"
                style={{
                  top: `${SCRUB_THUMB_HEIGHT / 2}px`,
                  bottom: `${SCRUB_THUMB_HEIGHT / 2}px`,
                }}
              />
              {scrubTicks.map((tick) => {
                const activePillCenter = activeThumbY + SCRUB_THUMB_HEIGHT / 2 - 10;
                if (Math.abs(tick.top - activePillCenter) < 28) {
                  return null;
                }
                return (
                  <div
                    key={tick.key}
                    className="absolute right-11 px-2 py-0.5 rounded-md bg-neutral-900/80 dark:bg-neutral-800/90 text-neutral-200 text-[10px] font-semibold tracking-tight whitespace-nowrap pointer-events-none shadow-sm border border-white/10"
                    style={{ transform: `translate3d(0, ${tick.top}px, 0)` }}
                  >
                    {tick.label}
                  </div>
                );
              })}
            </>
          )}

          {/* GPU-positioned thumb wrapper (transform mutated directly on scroll at 120Hz) */}
          <div
            ref={thumbWrapRef}
            className={`absolute top-0 right-0 flex items-center pointer-events-none transition-opacity duration-150 ease-out transform-gpu ${
              isScrollingVisible || isScrubbing ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              height: `${SCRUB_THUMB_HEIGHT}px`,
              transform: `translate3d(0, ${scrubThumbYRef.current}px, 0)`,
            }}
          >
            {/* State 3 Only: Active Month/Year pill anchored 1:1 to the left of the thumb */}
            {isScrubbing && activeMonthYear && (
              <div className="mr-2 px-3.5 py-1.5 rounded-full bg-neutral-900/95 dark:bg-neutral-800/95 text-white text-xs font-semibold whitespace-nowrap shadow-xl border border-white/10 pointer-events-none">
                {activeMonthYear}
              </div>
            )}

            {/* Narrow ↕ scrubber handle button (only interactive element in the track) */}
            <button
              type="button"
              onPointerDown={handleScrubStart}
              onTouchStart={(e) => {
                e.stopPropagation();
                if (!window.PointerEvent) {
                  handleScrubStart(e);
                }
              }}
              aria-label="Fast scroll timeline"
              style={{ touchAction: 'none' }}
              className={`w-10 h-11 rounded-l-full flex items-center justify-center bg-white/95 dark:bg-neutral-800/95 text-neutral-700 dark:text-neutral-200 border border-r-0 border-neutral-200 dark:border-neutral-700/80 shadow-lg transition-[transform,opacity] duration-150 ease-out ${
                isScrollingVisible || isScrubbing
                  ? 'pointer-events-auto cursor-grab active:cursor-grabbing active:scale-95'
                  : 'pointer-events-none'
              }`}
            >
              <ChevronsUpDown className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Centralized Floating Action Bar */}
      {selectedIds.size > 0 && (
        <CentralizedFloatingBar
          selectedCount={selectedIds.size}
          totalCount={mediaList.length}
          isAllSelected={selectedIds.size === mediaList.length}
          onToggleSelectAll={toggleSelectAll}
          onDownload={handleBatchDownload}
          onDelete={() => {
            setItemToDelete(null);
            setIsDeleteModalOpen(true);
          }}
          onClear={deselectAll}
          isDownloading={isDownloading}
        />
      )}

      {/* Delete / Move to Bin Confirmation Modal */}
      {(() => {
        const targetCount = itemToDelete ? 1 : selectedIds.size;
        const singleItem = itemToDelete || (selectedIds.size === 1 ? mediaList.find((m) => selectedIds.has(m._id)) : null);
        const modalTitle = singleItem
          ? `Move "${singleItem.originalName || singleItem.name || 'item'}" to Bin?`
          : `Move ${targetCount} Items to Bin?`;
        const modalDesc = targetCount > 1
          ? `Are you sure you want to move these ${targetCount} items to the Bin? Items in the bin are kept for 30 days before being permanently deleted.`
          : 'Are you sure you want to move this file to the Bin? Items in the bin are kept for 30 days before being permanently deleted.';

        return (
          <DeleteConfirmModal
            isOpen={isDeleteModalOpen}
            onClose={() => {
              if (!isDeletingItems) {
                setIsDeleteModalOpen(false);
                setItemToDelete(null);
              }
            }}
            onConfirm={handleConfirmMoveToBin}
            title={modalTitle}
            description={modalDesc}
            confirmText="Move to Bin"
            count={targetCount}
            isDeleting={isDeletingItems}
          />
        );
      })()}

      {/* Full Lightbox Carousel (Active <video> tag mounts ONLY here) */}
      {currentPreviewItem && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) closePreview();
          }}
          className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex items-center justify-center animate-enter select-none transform-gpu"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="absolute top-3 inset-x-3 sm:inset-x-6 flex items-center justify-between gap-3 text-zinc-300 z-20 pointer-events-auto">
            <div className="flex items-center gap-3 min-w-0 flex-1 pr-2">
              <span className="text-xs sm:text-sm font-medium truncate max-w-[180px] sm:max-w-md text-zinc-200" title={currentPreviewItem.originalName || currentPreviewItem.name}>
                {currentPreviewItem.originalName || currentPreviewItem.name}
              </span>
              <span className="text-xs text-zinc-500 hidden sm:inline shrink-0">
                ({previewIndex + 1} of {mediaList.length})
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {/* Move to Bin Button (Left of Download) */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setItemToDelete(currentPreviewItem);
                  setIsDeleteModalOpen(true);
                }}
                title="Move to Bin"
                aria-label="Move to Bin"
                className="p-2 rounded-full bg-neutral-800/80 hover:bg-red-600/80 active:scale-95 text-neutral-200 hover:text-white backdrop-blur-md border border-neutral-700/50 transition-[transform,opacity,background-color,border-color] duration-150 ease-out cursor-pointer shrink-0 transform-gpu"
              >
                <Trash2 className="w-4 h-4 sm:w-4.5 sm:h-4.5"/>
              </button>

              {/* Download Button (Left of Cross) */}
              <button
                type="button"
                disabled={isDownloadingItem}
                onClick={(e) => handleDownloadMedia(currentPreviewItem, e)}
                title="Download media"
                aria-label="Download media"
                className="p-2 rounded-full bg-neutral-800/80 hover:bg-neutral-700 active:scale-95 disabled:opacity-50 text-neutral-200 hover:text-white backdrop-blur-md border border-neutral-700/50 transition-[transform,opacity,background-color,border-color] duration-150 ease-out cursor-pointer shrink-0 transform-gpu"
              >
                <Download className="w-4 h-4 sm:w-4.5 sm:h-4.5"/>
              </button>

              {/* Existing Cross (✕) Close Button */}
              <button
                type="button"
                onClick={closePreview}
                className="p-2 rounded-full bg-neutral-800/80 hover:bg-neutral-700 active:scale-95 text-neutral-200 hover:text-white backdrop-blur-md border border-neutral-700/50 transition-[transform,opacity,background-color,border-color] duration-150 ease-out cursor-pointer shrink-0 transform-gpu"
                title="Close preview"
                aria-label="Close preview"
              >
                <X className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
              </button>
            </div>
          </div>

          {previewIndex > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigatePrev();
              }}
              className="absolute left-2 sm:left-6 z-20 p-2 sm:p-3 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-200 hover:text-white border border-zinc-700/60 shadow-xl transition-[transform,opacity] duration-150 ease-out cursor-pointer active:scale-95 transform-gpu"
              aria-label="Previous item"
            >
              <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          )}

          {previewIndex < mediaList.length - 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                navigateNext();
              }}
              className="absolute right-2 sm:right-6 z-20 p-2 sm:p-3 rounded-full bg-zinc-900/80 hover:bg-zinc-800 text-zinc-200 hover:text-white border border-zinc-700/60 shadow-xl transition-[transform,opacity] duration-150 ease-out cursor-pointer active:scale-95 transform-gpu"
              aria-label="Next item"
            >
              <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          )}

          <div className="max-w-5xl max-h-[82vh] w-full flex items-center justify-center p-2">
            {(currentPreviewItem.mediaType === 'video' || currentPreviewItem.mimeType?.startsWith('video/') || currentPreviewItem.name?.match(/\.(mp4|webm|mov|mkv)$/i)) ? (
              (fullMediaUrl || currentPreviewItem.url) ? (
                <PhotosLightboxVideo
                  key={fullMediaUrl || currentPreviewItem.url}
                  src={fullMediaUrl || currentPreviewItem.url}
                  poster={currentPreviewItem.thumbnailUrl || currentPreviewItem.thumbnail || undefined}
                  onDownload={(e) => handleDownloadMedia(currentPreviewItem, e)}
                />
              ) : (
                <div className="relative flex items-center justify-center max-h-[80vh] w-full min-h-[300px]">
                  {(currentPreviewItem.thumbnailUrl || currentPreviewItem.url) && (
                    <img
                      src={currentPreviewItem.thumbnailUrl || currentPreviewItem.url}
                      alt={currentPreviewItem.name}
                      loading="lazy"
                      decoding="async"
                      crossOrigin={typeof (currentPreviewItem.thumbnailUrl || currentPreviewItem.url) === 'string' && ((currentPreviewItem.thumbnailUrl || currentPreviewItem.url).startsWith('https://files.cloudguard.site') || (currentPreviewItem.thumbnailUrl || currentPreviewItem.url).includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                      className="max-h-[80vh] max-w-full object-contain rounded-lg filter blur-sm opacity-60"
                    />
                  )}
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-2">
                    <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                    <span className="text-xs font-medium">Loading video...</span>
                  </div>
                </div>
              )
            ) : (
              <div className="relative flex items-center justify-center max-h-[80vh] w-full">
                {isHeicFile(currentPreviewItem) ? (
                  <HeicPreviewImage
                    key={currentPreviewItem._id}
                    fileId={currentPreviewItem._id}
                    file={currentPreviewItem}
                    src={fullMediaUrl || currentPreviewItem.accessUrl || currentPreviewItem.url}
                    alt={currentPreviewItem.name}
                    className="max-h-[80vh] max-w-full object-contain rounded-lg shadow-2xl transition-opacity duration-300"
                    fallbackUrl={currentPreviewItem.thumbnailUrl || currentPreviewItem.thumbnail}
                    onLoad={() => setActiveHeicLoadedId(currentPreviewItem._id)}
                  />
                ) : (
                  <>
                    {/* Instant thumbnail / preview display so modal opens with zero delay */}
                    {(currentPreviewItem.thumbnailUrl || currentPreviewItem.accessUrl || currentPreviewItem.url) && (
                      <img
                        src={currentPreviewItem.thumbnailUrl || currentPreviewItem.accessUrl || currentPreviewItem.url}
                        alt={currentPreviewItem.name}
                        loading="lazy"
                        decoding="async"
                        crossOrigin={typeof (currentPreviewItem.thumbnailUrl || currentPreviewItem.accessUrl || currentPreviewItem.url) === 'string' && ((currentPreviewItem.thumbnailUrl || currentPreviewItem.accessUrl || currentPreviewItem.url).startsWith('https://files.cloudguard.site') || (currentPreviewItem.thumbnailUrl || currentPreviewItem.accessUrl || currentPreviewItem.url).includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                        className={`max-h-[80vh] max-w-full object-contain rounded-lg shadow-2xl transition-opacity duration-300 ${
                          fullMediaUrl ? 'opacity-0 absolute' : 'opacity-100'
                        }`}
                      />
                    )}
                    {/* High-res original once loaded */}
                    {fullMediaUrl && (
                      <img
                        key={fullMediaUrl}
                        src={fullMediaUrl}
                        alt={currentPreviewItem.name}
                        decoding="async"
                        onLoad={() => setLoadingFullMedia(false)}
                        crossOrigin={typeof fullMediaUrl === 'string' && (fullMediaUrl.startsWith('https://files.cloudguard.site') || fullMediaUrl.includes('files.cloudguard.site')) ? 'use-credentials' : undefined}
                        className="max-h-[80vh] max-w-full object-contain rounded-lg shadow-2xl transition-opacity duration-300 opacity-100"
                      />
                    )}
                    {/* Single centered loader when no thumbnail is available yet */}
                    {loadingFullMedia && !fullMediaUrl && !(currentPreviewItem.thumbnailUrl || currentPreviewItem.accessUrl || currentPreviewItem.url) && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-2 pointer-events-none">
                        <Loader2 className="w-8 h-8 animate-spin text-blue-500" />
                        <span className="text-xs font-medium">Loading photo...</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="absolute bottom-3 text-center text-xs text-zinc-400 z-10 pointer-events-none">
            {formatBytes(currentPreviewItem.size)} • {getDateHeader(currentPreviewItem.createdAt || currentPreviewItem.uploadedAt)} • {previewIndex + 1} of {mediaList.length}
          </div>
        </div>
      )}
    </div>
  );
}
