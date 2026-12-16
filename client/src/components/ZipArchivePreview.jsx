import React, { useState, useEffect, useMemo, useRef } from 'react';
import JSZip from 'jszip';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  FileArchive,
  Folder,
  FileText,
  Image as ImageIcon,
  Search,
  Eye,
  Download,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { useDownload } from '../context/DownloadContext';
import { API_BASE_URL } from '../config';

const INNER_ENTRY_MAX_BYTES = 100 * 1024 * 1024; // 100 MB uncompressed safety guard
const MAX_ARCHIVE_ENTRIES = 1000;
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 500 * 1024 * 1024; // 500 MB cumulative zip-bomb cap

const PREVIEWABLE_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const PREVIEWABLE_TEXT_EXTS = new Set(['txt', 'md', 'json', 'csv', 'html', 'xml', 'js', 'py', 'css']);
const PREVIEWABLE_PDF_EXTS = new Set(['pdf']);

function formatBytes(bytes = 0) {
  const num = Number(bytes) || 0;
  if (num === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(num) / Math.log(k)));
  return `${parseFloat((num / Math.pow(k, i)).toFixed(i === 0 ? 0 : 1))} ${sizes[i]}`;
}

function getExtension(path = '') {
  const clean = String(path).split('/').pop() || '';
  const idx = clean.lastIndexOf('.');
  return idx > 0 ? clean.slice(idx + 1).toLowerCase() : '';
}

function isPreviewableExt(ext) {
  if (!ext || ext === 'zip') return false;
  return (
    PREVIEWABLE_IMAGE_EXTS.has(ext) ||
    PREVIEWABLE_PDF_EXTS.has(ext) ||
    PREVIEWABLE_TEXT_EXTS.has(ext)
  );
}

function getPreviewMimeForExt(ext) {
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'html') return 'text/html';
  if (ext === 'json') return 'application/json';
  if (ext === 'css') return 'text/css';
  if (ext === 'xml') return 'application/xml';
  return 'text/plain';
}

function ZipPdfCanvasViewer({ pdfBytes, fileName, onDownload }) {
  const scrollRef = useRef(null);
  const pagesRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [renderError, setRenderError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let loadingTask = null;
    let pdfDoc = null;

    const containerEl = pagesRef.current;
    if (containerEl) {
      containerEl.replaceChildren();
    }

    setLoading(true);
    setNumPages(0);
    setCurrentPage(1);
    setRenderError(false);

    if (!pdfBytes || pdfBytes.byteLength === 0) {
      setRenderError(true);
      setLoading(false);
      return undefined;
    }

    const renderAllPages = async () => {
      try {
        const pdfjsLib = await import('pdfjs-dist');
        if (cancelled) return;
        if (pdfjsLib.GlobalWorkerOptions) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        }
        const dataCopy = new Uint8Array(pdfBytes);
        loadingTask = pdfjsLib.getDocument({
          data: dataCopy,
          useWorkerFetch: false,
          isEvalSupported: false,
        });
        pdfDoc = await loadingTask.promise;

        if (cancelled) {
          pdfDoc.destroy().catch(() => {});
          return;
        }

        const total = pdfDoc.numPages || 0;
        setNumPages(total);
        if (total === 0) {
          setLoading(false);
          return;
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rawWidth =
          scrollRef.current?.clientWidth ||
          pagesRef.current?.clientWidth ||
          (typeof window !== 'undefined' ? window.innerWidth - 32 : 360);
        const targetCssWidth = Math.min(Math.max(rawWidth - 24, 280), 760);

        for (let pageNum = 1; pageNum <= total; pageNum += 1) {
          if (cancelled) break;

          const page = await pdfDoc.getPage(pageNum);
          if (cancelled) {
            try {
              page.cleanup();
            } catch {}
            break;
          }

          const baseViewport = page.getViewport({ scale: 1 });
          const cssScale = targetCssWidth / (baseViewport.width || 595);
          const renderViewport = page.getViewport({ scale: cssScale * dpr });

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(renderViewport.width));
          canvas.height = Math.max(1, Math.round(renderViewport.height));
          canvas.className = 'w-full max-w-full h-auto rounded-lg shadow-md bg-white block';
          canvas.setAttribute('aria-label', `${fileName || 'PDF'} page ${pageNum}`);

          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
          }

          try {
            page.cleanup();
          } catch {}

          if (cancelled) break;

          if (pagesRef.current) {
            pagesRef.current.appendChild(canvas);
          }

          if (pageNum === 1) {
            setLoading(false);
          }
        }

        if (!cancelled) {
          setLoading(false);
        }
      } catch (err) {
        if (cancelled) return;
        console.error('[ZIP PDF Preview Error]', err);
        setRenderError(true);
        setLoading(false);
      }
    };

    renderAllPages();

    return () => {
      cancelled = true;
      try {
        if (loadingTask && typeof loadingTask.destroy === 'function') {
          loadingTask.destroy().catch(() => {});
        }
      } catch {}
      try {
        if (pdfDoc && typeof pdfDoc.destroy === 'function') {
          pdfDoc.destroy().catch(() => {});
        }
      } catch {}
      try {
        if (pagesRef.current) {
          pagesRef.current.replaceChildren();
        }
      } catch {}
    };
  }, [pdfBytes, fileName]);

  const handleScroll = () => {
    const scrollEl = scrollRef.current;
    const pagesEl = pagesRef.current;
    if (!scrollEl || !pagesEl || numPages <= 1) return;

    const canvases = pagesEl.children;
    if (!canvases || canvases.length === 0) return;

    const viewportCenter = scrollEl.scrollTop + scrollEl.clientHeight * 0.35;
    let activePage = 1;
    for (let i = 0; i < canvases.length; i += 1) {
      if (canvases[i].offsetTop <= viewportCenter) {
        activePage = i + 1;
      } else {
        break;
      }
    }
    if (activePage !== currentPage) {
      setCurrentPage(activePage);
    }
  };

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center overflow-hidden rounded-lg bg-neutral-950">
      {loading && !renderError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-300 gap-2 z-20 pointer-events-none">
          <Loader2 className="w-7 h-7 animate-spin text-emerald-400" />
          <span className="text-xs font-medium">Rendering PDF pages...</span>
        </div>
      )}

      {renderError ? (
        <div className="flex flex-col items-center justify-center text-center gap-3 p-6 text-neutral-300 max-w-sm">
          <AlertTriangle className="w-9 h-9 text-amber-400" />
          <p className="text-sm font-medium text-neutral-100">Could not render PDF preview</p>
          <p className="text-xs text-neutral-400 break-words">
            {fileName ? `Use Download to open "${fileName}" locally.` : 'Use Download to open this PDF locally.'}
          </p>
          {typeof onDownload === 'function' && (
            <button
              type="button"
              onClick={onDownload}
              className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-neutral-900 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            className="w-full h-full overflow-y-auto overscroll-y-contain px-2 sm:px-3 py-3"
          >
            <div ref={pagesRef} className="w-full max-w-[760px] mx-auto flex flex-col items-center space-y-3" />
          </div>

          {numPages > 0 && !loading && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-black/75 text-white text-xs font-medium tabular-nums backdrop-blur-sm border border-white/10 shadow-lg">
              Page {currentPage} / {numPages}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ZipArchivePreview({ fileId, fileUrl, fileName, fileSize, onDownloadFull }) {
  const toast = useToast();
  const { recordBlobDownload } = useDownload();

  // Captured once on mount so resizing viewport does not disrupt an open archive
  const [autoPreviewLimit] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 768
      ? 15 * 1024 * 1024
      : 50 * 1024 * 1024
  );

  const [manualLoadRequested, setManualLoadRequested] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [entries, setEntries] = useState([]);
  const [currentPath, setCurrentPath] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyPath, setBusyPath] = useState(null);
  const [activeInnerPreview, setActiveInnerPreview] = useState(null); // { path, name, ext, objectUrl, textContent }

  const activeObjectUrlRef = useRef(null);

  const revokeInnerObjectUrl = () => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  };

  // Reset per-archive state cleanly when target file changes
  useEffect(() => {
    setManualLoadRequested(false);
    setEntries([]);
    setCurrentPath('');
    setErrorMsg('');
    setSearchQuery('');
    setBusyPath(null);
    setActiveInnerPreview(null);
    revokeInnerObjectUrl();
    return () => {
      revokeInnerObjectUrl();
    };
  }, [fileId, fileUrl, fileName]);

  const exceedsHardPreviewLimit = Number(fileSize || 0) > MAX_ARCHIVE_UNCOMPRESSED_BYTES;
  const exceedsAutoLimit = Number(fileSize || 0) > autoPreviewLimit;
  const shouldAutoLoad = !exceedsHardPreviewLimit && (!exceedsAutoLimit || manualLoadRequested);

  useEffect(() => {
    if (!shouldAutoLoad) return undefined;
    if (!fileUrl) {
      setLoading(true);
      return undefined;
    }

    const controller = new AbortController();
    let isMounted = true;

    const fetchViaStreamFallback = async () => {
      if (!fileId) {
        throw new Error('CORS_BLOCKED_NO_FILE_ID');
      }
      const token = localStorage.getItem('token') || sessionStorage.getItem('token');
      const hasValidToken =
        token && token !== 'null' && token !== 'undefined' && token !== 'cookie-session';

      const streamRes = await fetch(`${API_BASE_URL}/api/files/${fileId}/stream-zip`, {
        signal: controller.signal,
        credentials: 'include',
        ...(hasValidToken ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      });
      if (!streamRes.ok) {
        throw new Error(`HTTP_${streamRes.status}`);
      }
      return streamRes.arrayBuffer();
    };

    const loadArchive = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const isCdnUrl = typeof fileUrl === 'string' && fileUrl.includes('files.cloudguard.site');
        let arrayBuffer;

        try {
          const res = await fetch(fileUrl, {
            signal: controller.signal,
            ...(isCdnUrl ? { credentials: 'include' } : {}),
          });
          if (!res.ok) {
            if (isCdnUrl && fileId) {
              arrayBuffer = await fetchViaStreamFallback();
            } else {
              throw new Error(`HTTP_${res.status}`);
            }
          } else {
            arrayBuffer = await res.arrayBuffer();
          }
        } catch (fetchErr) {
          if (fetchErr?.name === 'AbortError' || controller.signal.aborted) throw fetchErr;
          if (fetchErr instanceof TypeError && fileId) {
            arrayBuffer = await fetchViaStreamFallback();
          } else {
            throw fetchErr;
          }
        }

        if (controller.signal.aborted || !isMounted) return;

        // Validate ZIP magic bytes ("PK" = 0x50 0x4B) before invoking JSZip
        const headerBytes = new Uint8Array(arrayBuffer.slice(0, 4));
        if (headerBytes.length < 2 || headerBytes[0] !== 0x50 || headerBytes[1] !== 0x4b) {
          if (isCdnUrl && fileId) {
            arrayBuffer = await fetchViaStreamFallback();
            const fallbackBytes = new Uint8Array(arrayBuffer.slice(0, 4));
            if (fallbackBytes.length < 2 || fallbackBytes[0] !== 0x50 || fallbackBytes[1] !== 0x4b) {
              throw new Error('INVALID_ZIP_PAYLOAD');
            }
          } else {
            throw new Error('INVALID_ZIP_PAYLOAD');
          }
        }

        const JSZipLib = JSZip.default || JSZip;
        const zip = await JSZipLib.loadAsync(arrayBuffer);
        if (controller.signal.aborted || !isMounted) return;

        const allEntries = Object.values(zip.files);

        // Pre-render Zip-bomb structure guards
        if (allEntries.length > MAX_ARCHIVE_ENTRIES) {
          if (isMounted) {
            setErrorMsg(
              'Archive contains too many entries to preview safely in browser. Download the ZIP to inspect locally.'
            );
          }
          return;
        }

        const totalDeclaredBytes = allEntries.reduce(
          (sum, zipEntry) => sum + Number(zipEntry?._data?.uncompressedSize || 0),
          0
        );
        if (totalDeclaredBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
          if (isMounted) {
            setErrorMsg('Expanded archive size exceeds 500 MB browser safety limit.');
          }
          return;
        }

        const folderMap = new Map();
        const fileItems = [];

        const ensureFolderNode = (dirFullPath) => {
          if (!dirFullPath || folderMap.has(dirFullPath)) return;
          const parts = dirFullPath.split('/');
          if (parts.length > 1) {
            ensureFolderNode(parts.slice(0, -1).join('/'));
          }
          const parentPath = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
          const baseName = parts[parts.length - 1];
          folderMap.set(dirFullPath, {
            key: `dir:${dirFullPath}`,
            path: `${dirFullPath}/`,
            fullPath: dirFullPath,
            displayPath: dirFullPath,
            parentPath,
            baseName,
            ext: '',
            isDir: true,
            uncompressedSize: 0,
            entry: null,
          });
        };

        for (const zipEntry of allEntries) {
          const normalizedPath = String(zipEntry.name || '')
            .replace(/\\/g, '/')
            .replace(/^\/+/, '');
          const trimmedPath = normalizedPath.replace(/\/+$/, '');
          if (!trimmedPath) continue;

          if (zipEntry.dir) {
            ensureFolderNode(trimmedPath);
            continue;
          }

          const parts = trimmedPath.split('/').filter(Boolean);
          if (parts.length === 0) continue;

          const parentPath = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
          if (parentPath) {
            ensureFolderNode(parentPath);
          }

          const baseName = parts[parts.length - 1];
          fileItems.push({
            key: `file:${trimmedPath}`,
            path: normalizedPath,
            fullPath: trimmedPath,
            displayPath: trimmedPath,
            parentPath,
            baseName,
            ext: getExtension(trimmedPath),
            isDir: false,
            uncompressedSize: Number(zipEntry?._data?.uncompressedSize || 0),
            entry: zipEntry,
          });
        }

        const parsed = [...folderMap.values(), ...fileItems];
        parsed.sort((a, b) => {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.baseName.localeCompare(b.baseName, undefined, {
            numeric: true,
            sensitivity: 'base',
          });
        });

        if (isMounted) {
          setEntries(parsed);
          setCurrentPath('');
        }
      } catch (err) {
        if (err?.name === 'AbortError' || controller.signal.aborted || !isMounted) return;
        console.error('[ZipArchivePreview]', err);
        const msg = String(err?.message || '').toLowerCase();
        if (msg.includes('encrypt') || msg.includes('password')) {
          setErrorMsg('Password-protected ZIP archive');
        } else {
          setErrorMsg('Unable to load archive preview directly');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadArchive();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [fileId, fileUrl, shouldAutoLoad]);

  const stats = useMemo(() => {
    let fileCount = 0;
    let folderCount = 0;
    let totalUncompressedBytes = 0;
    for (const item of entries) {
      if (item.isDir) {
        folderCount += 1;
      } else {
        fileCount += 1;
        totalUncompressedBytes += item.uncompressedSize || 0;
      }
    }
    return { fileCount, folderCount, totalUncompressedBytes };
  }, [entries]);

  const isSearching = searchQuery.trim().length > 0;

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return entries.filter(
        (item) =>
          item.baseName.toLowerCase().includes(q) ||
          item.fullPath.toLowerCase().includes(q)
      );
    }
    return entries.filter((item) => item.parentPath === currentPath);
  }, [entries, currentPath, searchQuery]);

  const breadcrumbSegments = useMemo(
    () => (currentPath ? currentPath.split('/').filter(Boolean) : []),
    [currentPath]
  );

  const handleStepUp = () => {
    if (!currentPath) return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    setCurrentPath(parts.join('/'));
  };

  const handleOpenFolder = (folderFullPath) => {
    setSearchQuery('');
    setCurrentPath(folderFullPath);
  };

  const extractSafeEntryBlob = async (entry) => {
    const declaredSize = Number(entry?._data?.uncompressedSize || 0);
    if (declaredSize > INNER_ENTRY_MAX_BYTES) {
      toast?.error?.('This file exceeds 100 MB uncompressed. Download the full ZIP to extract it.');
      return null;
    }

    const rawBlob = await entry.async('blob');
    if ((rawBlob?.size || 0) > INNER_ENTRY_MAX_BYTES) {
      toast?.error?.('This file exceeds 100 MB uncompressed. Download the full ZIP to extract it.');
      return null;
    }

    return rawBlob;
  };

  const handlePreviewInnerEntry = async (item) => {
    if (!item || item.isDir || item.ext === 'zip' || !isPreviewableExt(item.ext)) return;

    setBusyPath(item.path);
    try {
      if (PREVIEWABLE_PDF_EXTS.has(item.ext)) {
        const declaredSize = Number(item.entry?._data?.uncompressedSize || 0);
        if (declaredSize > INNER_ENTRY_MAX_BYTES) {
          toast?.error?.('This file exceeds 100 MB uncompressed. Download the full ZIP to extract it.');
          return;
        }
        const rawBytes = await item.entry.async('uint8array');
        if (!rawBytes || rawBytes.byteLength > INNER_ENTRY_MAX_BYTES) {
          toast?.error?.('This file exceeds 100 MB uncompressed. Download the full ZIP to extract it.');
          return;
        }
        revokeInnerObjectUrl();
        setActiveInnerPreview({
          path: item.displayPath,
          name: item.baseName,
          ext: item.ext,
          objectUrl: null,
          textContent: null,
          pdfBytes: new Uint8Array(rawBytes),
          item,
        });
        return;
      }

      const rawBlob = await extractSafeEntryBlob(item.entry);
      if (!rawBlob) return;

      const mimeType = rawBlob.type || getPreviewMimeForExt(item.ext);
      const typedBlob = rawBlob.type === mimeType ? rawBlob : new Blob([rawBlob], { type: mimeType });

      revokeInnerObjectUrl();
      const objectUrl = URL.createObjectURL(typedBlob);
      activeObjectUrlRef.current = objectUrl;

      let textContent = null;
      if (PREVIEWABLE_TEXT_EXTS.has(item.ext)) {
        textContent = await typedBlob.text();
      }

      setActiveInnerPreview({
        path: item.displayPath,
        name: item.baseName,
        ext: item.ext,
        objectUrl,
        textContent,
        pdfBytes: null,
        item,
      });
    } catch (err) {
      console.warn('[ZipArchivePreview] Inner preview failed:', err);
      toast?.error?.('Unable to preview this archive entry. It may be encrypted.');
    } finally {
      setBusyPath(null);
    }
  };

  const handleExtractInnerEntry = async (item) => {
    if (!item || item.isDir) return;

    setBusyPath(item.path);
    try {
      const blob = await extractSafeEntryBlob(item.entry);
      if (!blob) return;

      const entryName = item.baseName || 'extracted-file';
      recordBlobDownload?.({ name: entryName, size: blob.size });

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.style.display = 'none';
      anchor.href = url;
      anchor.download = entryName;
      document.body.appendChild(anchor);
      anchor.click();
      setTimeout(() => {
        if (anchor.parentNode) {
          document.body.removeChild(anchor);
        }
        URL.revokeObjectURL(url);
      }, 1500);
    } catch (err) {
      console.warn('[ZipArchivePreview] Extraction failed:', err);
      toast?.error?.('Failed to extract file from archive.');
    } finally {
      setBusyPath(null);
    }
  };

  const handleBackToArchive = () => {
    revokeInnerObjectUrl();
    setActiveInnerPreview(null);
  };

  // 1. Over hard 500 MB cap or auto-preview size threshold: prompt before fetching (or refuse preview > 500 MB)
  if (!shouldAutoLoad) {
    return (
      <div className="relative z-10 w-full max-w-md bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 shadow-xl flex flex-col items-center text-center gap-3">
        <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <FileArchive className="w-7 h-7" />
        </div>
        <div className="max-w-full space-y-1">
          <h4 className="text-sm sm:text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate" title={fileName}>
            {fileName || 'Archive.zip'}
          </h4>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {exceedsHardPreviewLimit
              ? `This archive (${formatBytes(fileSize)}) is too large for browser preview — download to extract locally`
              : `${formatBytes(fileSize)} • Larger than ${formatBytes(autoPreviewLimit)} auto-preview limit`}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2 w-full">
          {!exceedsHardPreviewLimit && (
            <button
              type="button"
              onClick={() => setManualLoadRequested(true)}
              className="px-4 py-2 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
            >
              Load Archive Contents
            </button>
          )}
          <button
            type="button"
            onClick={() => onDownloadFull && onDownloadFull()}
            className="px-4 py-2 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .ZIP</span>
          </button>
        </div>
      </div>
    );
  }

  // 2. Waiting for URL or parsing ZIP
  if (!fileUrl || loading) {
    return (
      <div className="relative z-10 w-full h-full min-h-[320px] flex flex-col items-center justify-center gap-2.5 text-neutral-600 dark:text-neutral-300">
        <Loader2 className="w-7 h-7 animate-spin text-amber-500" />
        <span className="text-xs font-medium">Reading archive contents...</span>
      </div>
    );
  }

  // 3. Password-protected / unreadable / failed ZIP fallback
  if (errorMsg) {
    return (
      <div className="relative z-10 w-full max-w-md bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 sm:p-8 shadow-xl flex flex-col items-center text-center gap-3">
        <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
          {errorMsg}
        </p>
        <button
          type="button"
          onClick={() => onDownloadFull && onDownloadFull()}
          className="mt-1 px-4 py-2 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer inline-flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Download to view</span>
        </button>
      </div>
    );
  }

  // 4. Inline sub-preview for extracted inner entry
  if (activeInnerPreview) {
    const isImg = PREVIEWABLE_IMAGE_EXTS.has(activeInnerPreview.ext);
    const isPdf = PREVIEWABLE_PDF_EXTS.has(activeInnerPreview.ext);

    return (
      <div className="relative z-10 w-full h-[68vh] sm:h-[72vh] flex flex-col bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/70 shrink-0">
          <button
            type="button"
            onClick={handleBackToArchive}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Archive</span>
          </button>
          <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300 truncate min-w-0 flex-1 text-center" title={activeInnerPreview.path}>
            {activeInnerPreview.path}
          </span>
          {activeInnerPreview.item && (
            <button
              type="button"
              onClick={() => handleExtractInnerEntry(activeInnerPreview.item)}
              disabled={busyPath === activeInnerPreview.item.path}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-60 cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          )}
        </div>

        <div
          className={`flex-1 min-h-0 flex items-center justify-center ${
            isPdf
              ? 'p-1 sm:p-2 bg-neutral-950 overflow-hidden'
              : 'p-3 bg-neutral-50/70 dark:bg-neutral-950 overflow-auto'
          }`}
        >
          {isImg ? (
            <img
              src={activeInnerPreview.objectUrl}
              alt={activeInnerPreview.name}
              className="max-w-full max-h-full object-contain rounded-lg shadow-sm"
            />
          ) : isPdf ? (
            <ZipPdfCanvasViewer
              pdfBytes={activeInnerPreview.pdfBytes}
              fileName={activeInnerPreview.name}
              onDownload={
                activeInnerPreview.item
                  ? () => handleExtractInnerEntry(activeInnerPreview.item)
                  : undefined
              }
            />
          ) : (
            <pre className="w-full h-full p-4 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs sm:text-sm font-mono text-neutral-800 dark:text-neutral-200 overflow-auto whitespace-pre-wrap break-words">
              {activeInnerPreview.textContent ?? ''}
            </pre>
          )}
        </div>
      </div>
    );
  }

  // 5. Interactive Archive Explorer
  return (
    <div className="relative z-10 w-full h-[68vh] sm:h-[72vh] flex flex-col bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
      {/* Archive Summary & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-3 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/60 shrink-0">
        <div className="flex items-center flex-wrap gap-2 text-xs text-neutral-600 dark:text-neutral-300">
          <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-900 dark:text-neutral-100">
            <FileArchive className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>{stats.fileCount} {stats.fileCount === 1 ? 'file' : 'files'}</span>
          </span>
          <span className="text-neutral-400">•</span>
          <span>{stats.folderCount} {stats.folderCount === 1 ? 'folder' : 'folders'}</span>
          <span className="text-neutral-400">•</span>
          <span>{formatBytes(stats.totalUncompressedBytes)} uncompressed</span>
        </div>

        <div className="relative w-full sm:w-60">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter entries..."
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-xs text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Explorer Breadcrumb Navigation Bar */}
      <div className="flex items-center gap-1.5 px-3.5 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] shrink-0 overflow-x-auto">
        {currentPath !== '' && (
          <button
            type="button"
            onClick={handleStepUp}
            title="Up one folder"
            aria-label="Up one folder"
            className="p-1 rounded-md text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        <nav aria-label="Archive folder breadcrumbs" className="flex items-center gap-1 min-w-0 text-xs">
          <button
            type="button"
            onClick={() => handleOpenFolder('')}
            className={`px-1.5 py-0.5 rounded-md truncate max-w-[180px] transition-colors cursor-pointer ${
              currentPath === '' && !isSearching
                ? 'font-semibold text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800'
            }`}
            title={fileName || 'Archive Root'}
          >
            {fileName || 'Archive'}
          </button>

          {breadcrumbSegments.map((segment, index) => {
            const segmentPath = breadcrumbSegments.slice(0, index + 1).join('/');
            const isLast = index === breadcrumbSegments.length - 1;
            return (
              <React.Fragment key={segmentPath}>
                <ChevronRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => handleOpenFolder(segmentPath)}
                  className={`px-1.5 py-0.5 rounded-md truncate max-w-[180px] transition-colors cursor-pointer ${
                    isLast && !isSearching
                      ? 'font-semibold text-neutral-900 dark:text-neutral-100 bg-neutral-100 dark:bg-neutral-800'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                  title={segment}
                >
                  {segment}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      {/* Entry List */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain divide-y divide-neutral-100 dark:divide-neutral-800/70">
        {visibleEntries.length === 0 ? (
          <div className="h-full min-h-[180px] flex items-center justify-center text-xs text-neutral-500 dark:text-neutral-400 px-4">
            {isSearching
              ? 'No matching entries found.'
              : entries.length === 0
                ? 'This ZIP archive is empty.'
                : 'This folder is empty'}
          </div>
        ) : (
          visibleEntries.map((item) => {
            const canPreview = !item.isDir && isPreviewableExt(item.ext);
            const isBusy = busyPath === item.path;

            return (
              <div
                key={item.key || item.path}
                role={item.isDir ? 'button' : undefined}
                tabIndex={item.isDir ? 0 : undefined}
                onClick={item.isDir ? () => handleOpenFolder(item.fullPath) : undefined}
                onKeyDown={
                  item.isDir
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenFolder(item.fullPath);
                        }
                      }
                    : undefined
                }
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors ${
                  item.isDir
                    ? 'hover:bg-neutral-50 dark:hover:bg-neutral-800/60 cursor-pointer focus:outline-none focus-visible:bg-neutral-100 dark:focus-visible:bg-neutral-800/80'
                    : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {item.isDir ? (
                    <Folder className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  ) : PREVIEWABLE_IMAGE_EXTS.has(item.ext) ? (
                    <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  )}

                  <div className="min-w-0 flex-1 flex flex-col">
                    <span
                      className={`text-xs sm:text-sm truncate ${
                        item.isDir
                          ? 'font-medium text-neutral-900 dark:text-neutral-100'
                          : 'text-neutral-800 dark:text-neutral-200'
                      }`}
                      title={item.fullPath}
                    >
                      {item.baseName}
                    </span>
                    {isSearching && item.parentPath && (
                      <span
                        className="text-[11px] text-neutral-400 dark:text-neutral-500 truncate"
                        title={item.parentPath}
                      >
                        {item.parentPath}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.isDir ? (
                    <ChevronRight className="w-4 h-4 text-neutral-400 dark:text-neutral-500" />
                  ) : (
                    <>
                      <span className="text-[11px] text-neutral-400 dark:text-neutral-500 tabular-nums hidden xs:inline sm:inline">
                        {formatBytes(item.uncompressedSize)}
                      </span>
                      {canPreview && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePreviewInnerEntry(item)}
                          title="Preview entry"
                          aria-label={`Preview ${item.baseName}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                          <span className="hidden sm:inline">Preview</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleExtractInnerEntry(item)}
                        title="Download file"
                        aria-label={`Download ${item.baseName}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        <span className="hidden sm:inline">Download</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
