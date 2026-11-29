import React, { useState, useEffect, useMemo, useRef } from 'react';
import JSZip from 'jszip';
import {
  FileArchive,
  Folder,
  FileText,
  Image as ImageIcon,
  Search,
  Eye,
  Download,
  ArrowLeft,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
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

export default function ZipArchivePreview({ fileId, fileUrl, fileName, fileSize, onDownloadFull }) {
  const toast = useToast();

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
    setErrorMsg('');
    setSearchQuery('');
    setBusyPath(null);
    setActiveInnerPreview(null);
    revokeInnerObjectUrl();
    return () => {
      revokeInnerObjectUrl();
    };
  }, [fileUrl, fileName]);

  const exceedsAutoLimit = Number(fileSize || 0) > autoPreviewLimit;
  const shouldAutoLoad = !exceedsAutoLimit || manualLoadRequested;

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

        const parsed = allEntries.map((zipEntry) => {
          const normalizedPath = String(zipEntry.name || '').replace(/\\/g, '/');
          const trimmedPath = normalizedPath.replace(/\/+$/, '');
          const baseName = trimmedPath.split('/').pop() || trimmedPath;
          const ext = zipEntry.dir ? '' : getExtension(trimmedPath);
          const uncompressedSize = Number(zipEntry?._data?.uncompressedSize || 0);

          return {
            path: normalizedPath,
            displayPath: trimmedPath || normalizedPath,
            baseName,
            ext,
            isDir: Boolean(zipEntry.dir),
            uncompressedSize,
            entry: zipEntry,
          };
        });

        parsed.sort((a, b) => {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.displayPath.localeCompare(b.displayPath);
        });

        if (isMounted) {
          setEntries(parsed);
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

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((item) => item.displayPath.toLowerCase().includes(q));
  }, [entries, searchQuery]);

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

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.style.display = 'none';
      anchor.href = url;
      anchor.download = item.baseName || 'extracted-file';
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

  // 1. Over auto-preview size cap: ask user before fetching full ZIP into memory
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
            {formatBytes(fileSize)} • Larger than {formatBytes(autoPreviewLimit)} auto-preview limit
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2 w-full">
          <button
            type="button"
            onClick={() => setManualLoadRequested(true)}
            className="px-4 py-2 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
          >
            Load Archive Contents
          </button>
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
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/70 shrink-0">
          <button
            type="button"
            onClick={handleBackToArchive}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Archive</span>
          </button>
          <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300 truncate min-w-0 flex-1 text-right" title={activeInnerPreview.path}>
            {activeInnerPreview.path}
          </span>
        </div>

        <div className="flex-1 min-h-0 p-3 flex items-center justify-center bg-neutral-50/70 dark:bg-neutral-950 overflow-auto">
          {isImg ? (
            <img
              src={activeInnerPreview.objectUrl}
              alt={activeInnerPreview.name}
              className="max-w-full max-h-full object-contain rounded-lg shadow-sm"
            />
          ) : isPdf ? (
            <iframe
              src={activeInnerPreview.objectUrl}
              title={activeInnerPreview.name}
              className="w-full h-full border-0 rounded-lg bg-white"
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

      {/* Entry List */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
        {filteredEntries.length === 0 ? (
          <div className="h-full min-h-[180px] flex items-center justify-center text-xs text-neutral-500 dark:text-neutral-400 px-4">
            {entries.length === 0 ? 'This ZIP archive is empty.' : 'No matching entries found.'}
          </div>
        ) : (
          filteredEntries.map((item) => {
            const canPreview = !item.isDir && isPreviewableExt(item.ext);
            const isBusy = busyPath === item.path;

            return (
              <div
                key={item.path}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {item.isDir ? (
                    <Folder className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  ) : PREVIEWABLE_IMAGE_EXTS.has(item.ext) ? (
                    <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-neutral-400 dark:text-neutral-500 shrink-0" />
                  )}

                  <span
                    className="text-xs sm:text-sm text-neutral-800 dark:text-neutral-200 truncate"
                    title={item.displayPath}
                  >
                    {item.displayPath}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!item.isDir && (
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
                        title="Extract & download"
                        aria-label={`Extract ${item.baseName}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3 h-3" />
                        <span className="hidden sm:inline">Extract</span>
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
