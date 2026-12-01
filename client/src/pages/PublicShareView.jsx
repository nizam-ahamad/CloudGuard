import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import {
  Lock,
  Download,
  Eye,
  Clock,
  ShieldAlert,
  FileText,
  Folder,
  Loader2,
  ArrowRight,
  KeyRound,
  Archive,
  X,
} from 'lucide-react';
import CloudGuardLogo from '../CloudGuardLogo';
import { API_BASE_URL } from '../config';
import { useToast } from '../context/ToastContext';

const MAX_ZIP_BYTES = 300 * 1024 * 1024;

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!n || n <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.max(0, Math.floor(Math.log(n) / Math.log(k))), sizes.length - 1);
  return `${(n / Math.pow(k, i)).toFixed(i === 0 ? 0 : i >= 2 ? 2 : 1)} ${sizes[i]}`;
}

function formatExpiry(dateVal) {
  if (!dateVal) return '';
  try {
    return new Date(dateVal).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function getPinStorageKey(token) {
  return `cg_share_pin_${token}`;
}

function readStoredPin(token) {
  if (!token) return '';
  try {
    return sessionStorage.getItem(getPinStorageKey(token)) || '';
  } catch {
    return '';
  }
}

function writeStoredPin(token, pin) {
  if (!token) return;
  try {
    if (pin) {
      sessionStorage.setItem(getPinStorageKey(token), pin);
    } else {
      sessionStorage.removeItem(getPinStorageKey(token));
    }
  } catch {
    // ignore sessionStorage quota/privacy errors
  }
}

function triggerDirectAttachmentDownload(url, fileName) {
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  if (fileName) a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function PreviewMediaBody({
  accessUrl,
  downloadUrl,
  mimeType = '',
  fileName = 'file',
  size = 0,
  allowDownload = false,
  mediaLoadError = false,
  onMediaError,
}) {
  if (!accessUrl) return null;

  const lowerMime = String(mimeType).toLowerCase();
  const ext = String(fileName).split('.').pop()?.toLowerCase() || '';
  const isCdnUrl = accessUrl.includes('files.cloudguard.site');
  const crossOriginProp = isCdnUrl ? 'use-credentials' : undefined;

  if (!mediaLoadError && lowerMime.startsWith('image/') && ext !== 'heic' && ext !== 'heif') {
    return (
      <div className="flex items-center justify-center w-full bg-black/40 rounded-xl p-2 sm:p-4 border border-neutral-800/80">
        <img
          src={accessUrl}
          alt={fileName}
          crossOrigin={crossOriginProp}
          draggable={allowDownload}
          onContextMenu={allowDownload ? undefined : (e) => e.preventDefault()}
          onError={onMediaError}
          className="max-h-[70vh] max-w-full object-contain rounded-lg select-none"
        />
      </div>
    );
  }

  if (!mediaLoadError && lowerMime.startsWith('video/')) {
    return (
      <div className="flex items-center justify-center w-full bg-black rounded-xl overflow-hidden border border-neutral-800">
        <video
          key={accessUrl}
          src={accessUrl}
          controls
          playsInline
          preload="metadata"
          crossOrigin={crossOriginProp}
          controlsList={allowDownload ? undefined : 'nodownload'}
          onContextMenu={allowDownload ? undefined : (e) => e.preventDefault()}
          onError={onMediaError}
          className="w-full max-h-[72vh] object-contain"
        />
      </div>
    );
  }

  if (!mediaLoadError && lowerMime.startsWith('audio/')) {
    return (
      <div className="flex flex-col items-center justify-center py-12 px-6 bg-neutral-900/60 rounded-xl border border-neutral-800 gap-4">
        <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center">
          <FileText className="w-7 h-7" />
        </div>
        <p className="text-sm font-medium text-neutral-200 text-center break-all max-w-md">{fileName}</p>
        <audio
          key={accessUrl}
          src={accessUrl}
          controls
          crossOrigin={crossOriginProp}
          controlsList={allowDownload ? undefined : 'nodownload'}
          onContextMenu={allowDownload ? undefined : (e) => e.preventDefault()}
          onError={onMediaError}
          className="w-full max-w-md"
        />
      </div>
    );
  }

  if (lowerMime === 'application/pdf' || ext === 'pdf') {
    return (
      <div className="w-full rounded-xl overflow-hidden border border-neutral-800 bg-neutral-950">
        <iframe
          src={allowDownload ? accessUrl : `${accessUrl}#toolbar=0`}
          title={fileName}
          className="w-full h-[72vh] bg-white"
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-14 px-6 bg-neutral-900/50 rounded-xl border border-neutral-800 text-center gap-3">
      <div className="w-16 h-16 rounded-2xl bg-neutral-800 border border-neutral-700 text-neutral-300 flex items-center justify-center">
        <FileText className="w-8 h-8" />
      </div>
      <h3 className="text-base font-semibold text-white break-all max-w-md">{fileName}</h3>
      <p className="text-xs text-neutral-400">
        {formatBytes(size)} • Inline preview is not available for this file format.
      </p>
      {allowDownload && downloadUrl ? (
        <a
          href={downloadUrl}
          className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>Download File</span>
        </a>
      ) : (
        <p className="text-xs text-amber-400 font-medium mt-1">
          The owner has disabled downloads for this shared file.
        </p>
      )}
    </div>
  );
}

export default function PublicShareView() {
  const { token } = useParams();
  const toast = useToast();
  const [status, setStatus] = useState('loading'); // 'loading' | 'pin' | 'ready' | 'expired'
  const [errorMessage, setErrorMessage] = useState('');
  const [shareData, setShareData] = useState(null);
  const [pinInput, setPinInput] = useState('');
  const [unlockedPin, setUnlockedPin] = useState(() => readStoredPin(token));
  const [pinError, setPinError] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [mediaLoadError, setMediaLoadError] = useState(false);

  // Folder viewer state
  const [busyFileId, setBusyFileId] = useState(null);
  const [folderPreview, setFolderPreview] = useState(null); // { file, accessUrl, downloadUrl }
  const [folderPreviewError, setFolderPreviewError] = useState(false);
  const [bulkProgress, setBulkProgress] = useState(null); // { mode: 'zip' | 'sequential', done, total } | null
  const [folderActionError, setFolderActionError] = useState('');

  const abortControllerRef = useRef(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const attemptUnlockWithPin = useCallback(
    async (candidatePin, isAutoRetry = false) => {
      const cleanedPin = String(candidatePin || '').trim();
      if (!cleanedPin) return false;

      if (!isAutoRetry) {
        setUnlocking(true);
        setPinError('');
      }

      try {
        const res = await fetch(`${API_BASE_URL}/api/shares/public/${encodeURIComponent(token)}/unlock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: cleanedPin }),
        });
        const data = await res.json().catch(() => ({}));

        if (!mountedRef.current) return false;

        if (res.status === 410 || res.status === 404) {
          writeStoredPin(token, '');
          setStatus('expired');
          setErrorMessage(data?.error || 'This share link has expired or been revoked.');
          return false;
        }

        if (!res.ok || !data?.success) {
          writeStoredPin(token, '');
          setUnlockedPin('');
          if (!isAutoRetry) {
            setPinError(data?.error || 'Incorrect PIN');
          }
          return false;
        }

        writeStoredPin(token, cleanedPin);
        setUnlockedPin(cleanedPin);
        setShareData(data);
        setStatus('ready');
        setPinInput('');
        return true;
      } catch {
        if (!mountedRef.current) return false;
        if (!isAutoRetry) {
          setPinError('Failed to verify PIN. Please try again.');
        }
        return false;
      } finally {
        if (mountedRef.current && !isAutoRetry) {
          setUnlocking(false);
        }
      }
    },
    [token]
  );

  const loadShare = useCallback(async () => {
    if (!token) {
      setStatus('expired');
      setErrorMessage('This share link has expired or been revoked.');
      return;
    }

    setStatus('loading');
    setErrorMessage('');
    setPinError('');
    setMediaLoadError(false);
    setFolderPreview(null);
    setFolderActionError('');

    try {
      const res = await fetch(`${API_BASE_URL}/api/shares/public/${encodeURIComponent(token)}`);
      const data = await res.json().catch(() => ({}));

      if (!mountedRef.current) return;

      if (!res.ok || !data?.success) {
        writeStoredPin(token, '');
        setStatus('expired');
        setErrorMessage(data?.error || 'This share link has expired or been revoked.');
        return;
      }

      setShareData(data);

      if (data.requiresPin) {
        const cachedPin = readStoredPin(token);
        if (cachedPin) {
          const autoUnlocked = await attemptUnlockWithPin(cachedPin, true);
          if (autoUnlocked || !mountedRef.current) return;
        }
        setStatus('pin');
      } else {
        setStatus('ready');
      }
    } catch {
      if (!mountedRef.current) return;
      setStatus('expired');
      setErrorMessage('Unable to reach CloudGuard servers. Please try again later.');
    }
  }, [token, attemptUnlockWithPin]);

  useEffect(() => {
    loadShare();
  }, [loadShare]);

  useEffect(() => {
    const titleName = shareData?.folderName || shareData?.fileName || shareData?.name;
    document.title = titleName ? `${titleName} — CloudGuard Share` : 'Shared Item — CloudGuard';
  }, [shareData]);

  const handleUnlockSubmit = async (e) => {
    e.preventDefault();
    if (unlocking) return;
    await attemptUnlockWithPin(pinInput, false);
  };

  const requestFolderFileUrl = async (fileId, mode = 'inline', signal) => {
    const res = await fetch(
      `${API_BASE_URL}/api/shares/public/${encodeURIComponent(token)}/file/${encodeURIComponent(fileId)}/access`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(signal ? { signal } : {}),
        body: JSON.stringify({
          mode,
          ...(unlockedPin ? { pin: unlockedPin } : {}),
        }),
      }
    );
    const data = await res.json().catch(() => ({}));

    if (res.status === 410) {
      setStatus('expired');
      setErrorMessage(data?.error || 'This share link has expired or been revoked.');
      throw new Error(data?.error || 'Link expired');
    }

    if (res.status === 401) {
      writeStoredPin(token, '');
      setUnlockedPin('');
      setStatus('pin');
      setPinError(data?.error || 'Please enter the PIN again.');
      throw new Error(data?.error || 'PIN required');
    }

    if (!res.ok || !data?.url) {
      throw new Error(data?.error || 'Failed to access file');
    }

    return data.url;
  };

  const handlePreviewFolderFile = async (file) => {
    if (!file?._id || busyFileId || bulkProgress) return;
    setBusyFileId(file._id);
    setFolderActionError('');
    setFolderPreviewError(false);

    try {
      const inlineUrl = await requestFolderFileUrl(file._id, 'inline');
      let downloadUrl = null;
      if (shareData?.allowDownload) {
        downloadUrl = await requestFolderFileUrl(file._id, 'attachment').catch(() => null);
      }
      setFolderPreview({
        file,
        accessUrl: inlineUrl,
        downloadUrl,
      });
    } catch (err) {
      setFolderActionError(err.message || 'Unable to preview file');
    } finally {
      setBusyFileId(null);
    }
  };

  const handleDownloadFolderFile = async (file) => {
    if (!file?._id || !shareData?.allowDownload || busyFileId || bulkProgress) return;
    setBusyFileId(file._id);
    setFolderActionError('');

    try {
      const attachmentUrl = await requestFolderFileUrl(file._id, 'attachment');
      triggerDirectAttachmentDownload(attachmentUrl, file.name);
    } catch (err) {
      setFolderActionError(err.message || 'Unable to download file');
    } finally {
      setBusyFileId(null);
    }
  };

  const handleCancelBulkDownload = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setBulkProgress(null);
    toast?.info?.('Download cancelled');
  };

  const handleBulkFolderDownload = async () => {
    const files = shareData?.files || [];
    if (!shareData?.allowDownload || files.length === 0 || bulkProgress) return;

    const totalSize = Number(shareData.totalSize) || 0;
    const isZipMode = totalSize <= MAX_ZIP_BYTES;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setFolderActionError('');
    setBulkProgress({ mode: isZipMode ? 'zip' : 'sequential', done: 0, total: files.length });

    try {
      if (isZipMode) {
        const zip = new JSZip();
        const usedNames = new Set();

        const resolveUniqueZipName = (rawName) => {
          const clean = String(rawName || 'file').replace(/[\\/:*?"<>|]/g, '_').trim() || 'file';
          if (!usedNames.has(clean)) {
            usedNames.add(clean);
            return clean;
          }
          const dotIdx = clean.lastIndexOf('.');
          const stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
          const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';
          let n = 1;
          while (usedNames.has(`${stem} (${n})${ext}`)) n += 1;
          const nextName = `${stem} (${n})${ext}`;
          usedNames.add(nextName);
          return nextName;
        };

        const CONCURRENCY = 3;
        let nextIdx = 0;
        let completed = 0;

        const worker = async () => {
          while (nextIdx < files.length) {
            if (controller.signal.aborted || !mountedRef.current) return;
            const currentIndex = nextIdx;
            nextIdx += 1;
            const f = files[currentIndex];
            const url = await requestFolderFileUrl(f._id, 'attachment', controller.signal);
            if (controller.signal.aborted || !mountedRef.current) return;
            const fileResp = await fetch(url, { signal: controller.signal });
            if (!fileResp.ok) {
              throw new Error(`Failed to fetch ${f.name}`);
            }
            const buffer = await fileResp.arrayBuffer();
            if (controller.signal.aborted || !mountedRef.current) return;
            zip.file(resolveUniqueZipName(f.name), buffer);
            completed += 1;
            if (mountedRef.current && !controller.signal.aborted) {
              setBulkProgress({ mode: 'zip', done: completed, total: files.length });
            }
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(CONCURRENCY, files.length) }, () => worker())
        );

        if (controller.signal.aborted || !mountedRef.current) return;
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        if (controller.signal.aborted || !mountedRef.current) return;

        const rawFolderName = shareData.folderName || shareData.name || 'CloudGuard_Folder';
        const safeZipName = `${rawFolderName.replace(/[\\/:*?"<>|]/g, '_').trim() || 'CloudGuard_Folder'}.zip`;
        saveAs(zipBlob, safeZipName);
      } else {
        for (let i = 0; i < files.length; i += 1) {
          if (controller.signal.aborted || !mountedRef.current) break;
          const f = files[i];
          const url = await requestFolderFileUrl(f._id, 'attachment', controller.signal);
          if (controller.signal.aborted || !mountedRef.current) break;

          triggerDirectAttachmentDownload(url, f.name);
          if (mountedRef.current && !controller.signal.aborted) {
            setBulkProgress({ mode: 'sequential', done: i + 1, total: files.length });
          }

          if (i < files.length - 1) {
            await new Promise((resolve) => {
              const timer = setTimeout(resolve, 650);
              controller.signal.addEventListener(
                'abort',
                () => {
                  clearTimeout(timer);
                  resolve();
                },
                { once: true }
              );
            });
          }
        }
      }
    } catch (err) {
      if (err?.name !== 'AbortError' && !controller.signal.aborted && mountedRef.current) {
        setFolderActionError(err.message || 'Failed to download shared folder');
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      if (mountedRef.current) {
        setBulkProgress(null);
      }
    }
  };

  const isFolderShare = shareData?.resourceType === 'folder';
  const displayTitle = isFolderShare
    ? shareData?.folderName || shareData?.name || 'Shared Folder'
    : shareData?.fileName || shareData?.name || 'Shared File';
  const isZipFolder = (Number(shareData?.totalSize) || 0) <= MAX_ZIP_BYTES;
  const hasFolderFiles = isFolderShare && Boolean(shareData?.allowDownload) && (shareData?.files?.length || 0) > 0;
  const isBulkDownloading = Boolean(bulkProgress);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-neutral-100 flex flex-col">
      {/* Full-Height Branded Dark Top Bar */}
      <header className="w-full h-16 px-4 sm:px-8 border-b border-neutral-800 bg-[#0a0a0a]/95 backdrop-blur-md flex items-center justify-between sticky top-0 z-30">
        <Link to="/" className="flex items-center gap-2.5 min-w-0">
          <CloudGuardLogo size={32} />
          <div className="flex items-center gap-2.5">
            <span className="text-base font-bold tracking-tight text-white">CloudGuard</span>
            <span className="hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Lock className="w-3 h-3" />
              Encrypted Share
            </span>
          </div>
        </Link>

        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-neutral-900 hover:bg-neutral-800 text-neutral-100 border border-neutral-700/80 transition-colors shrink-0"
        >
          <span>Start 14-Day Free Trial</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
        </Link>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        {status === 'loading' && (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-neutral-400">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
            <p className="text-sm font-medium">Verifying shared link...</p>
          </div>
        )}

        {status === 'expired' && (
          <div className="w-full max-w-md rounded-2xl bg-[#111113] border border-neutral-800 p-6 sm:p-8 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center mx-auto mb-4">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-white">Link Expired or Revoked</h1>
            <p className="text-xs sm:text-sm text-neutral-400 mt-2 leading-relaxed">
              {errorMessage || 'This share link has expired or been revoked.'}
            </p>
            <Link
              to="/"
              className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-sm font-semibold text-white transition-colors"
            >
              <span>Visit CloudGuard</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}

        {status === 'pin' && shareData && (
          <div className="w-full max-w-md rounded-2xl bg-[#111113] border border-neutral-800 p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-white">PIN Required</h1>
                <p className="text-xs text-neutral-400 truncate" title={displayTitle}>
                  {displayTitle} •{' '}
                  {isFolderShare
                    ? `${shareData.fileCount || 0} files (${formatBytes(shareData.totalSize)})`
                    : formatBytes(shareData.size)}
                </p>
              </div>
            </div>

            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="share-pin-input"
                  className="block text-xs font-medium text-neutral-300 mb-1.5"
                >
                  Enter 4–6 digit PIN to unlock
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="share-pin-input"
                    type="password"
                    inputMode="numeric"
                    autoFocus
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => {
                      setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (pinError) setPinError('');
                    }}
                    placeholder="••••••"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#0a0a0a] border border-neutral-700 text-white tracking-[0.35em] text-center font-mono text-base placeholder:tracking-normal placeholder:text-neutral-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                  />
                </div>
                {pinError && <p className="mt-2 text-xs font-medium text-red-400">{pinError}</p>}
              </div>

              <button
                type="submit"
                disabled={unlocking || pinInput.length < 4}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {unlocking ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying PIN...</span>
                  </>
                ) : (
                  <span>Unlock Shared {isFolderShare ? 'Folder' : 'File'}</span>
                )}
              </button>
            </form>

            {shareData.expiresAt && (
              <div className="mt-5 pt-4 border-t border-neutral-800/80 flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
                <Clock className="w-3.5 h-3.5" />
                <span>Expires {formatExpiry(shareData.expiresAt)}</span>
              </div>
            )}
          </div>
        )}

        {status === 'ready' && shareData && !isFolderShare && (
          <div className="w-full max-w-4xl rounded-2xl bg-[#111113] border border-neutral-800 overflow-hidden shadow-2xl">
            {/* Single File Metadata & Action Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-neutral-800 bg-[#0d0d0f]">
              <div className="min-w-0 flex-1">
                <h1 className="text-sm sm:text-base font-bold text-white truncate" title={displayTitle}>
                  {displayTitle}
                </h1>
                <div className="flex items-center gap-2 flex-wrap mt-1 text-xs text-neutral-400">
                  <span>{formatBytes(shareData.size)}</span>
                  {shareData.expiresAt && (
                    <>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-neutral-500" />
                        Expires {formatExpiry(shareData.expiresAt)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {shareData.allowDownload && shareData.downloadUrl ? (
                  <a
                    href={shareData.downloadUrl}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download File</span>
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <Eye className="w-3.5 h-3.5" />
                    <span>View-Only • Downloads Disabled</span>
                  </span>
                )}
              </div>
            </div>

            {/* Inline Media / Document Viewer */}
            <div className="p-3 sm:p-5">
              <PreviewMediaBody
                accessUrl={shareData.accessUrl}
                downloadUrl={shareData.downloadUrl}
                mimeType={shareData.mimeType}
                fileName={displayTitle}
                size={shareData.size}
                allowDownload={shareData.allowDownload}
                mediaLoadError={mediaLoadError}
                onMediaError={() => setMediaLoadError(true)}
              />
            </div>
          </div>
        )}

        {status === 'ready' && shareData && isFolderShare && (
          <div className="w-full max-w-4xl rounded-2xl bg-[#111113] border border-neutral-800 overflow-hidden shadow-2xl">
            {/* Shared Folder Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-neutral-800 bg-[#0d0d0f]">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                  <Folder className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h1 className="text-sm sm:text-base font-bold text-white truncate" title={displayTitle}>
                    {displayTitle}
                  </h1>
                  <div className="flex items-center gap-2 flex-wrap mt-0.5 text-xs text-neutral-400">
                    <span>
                      {shareData.fileCount || 0} {(shareData.fileCount || 0) === 1 ? 'file' : 'files'}
                    </span>
                    <span>•</span>
                    <span>{formatBytes(shareData.totalSize)}</span>
                    {shareData.expiresAt && (
                      <>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-neutral-500" />
                          Expires {formatExpiry(shareData.expiresAt)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {shareData.allowDownload ? (
                  hasFolderFiles && (
                    isBulkDownloading ? (
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 text-xs sm:text-sm font-semibold">
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>
                            {bulkProgress.mode === 'zip'
                              ? `Zipping (${bulkProgress.done}/${bulkProgress.total})...`
                              : `Downloading (${bulkProgress.done}/${bulkProgress.total})...`}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={handleCancelBulkDownload}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleBulkFolderDownload}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {isZipFolder ? (
                          <>
                            <Archive className="w-4 h-4" />
                            <span>Download All (.zip)</span>
                          </>
                        ) : (
                          <>
                            <Download className="w-4 h-4" />
                            <span>Download All ({shareData.files.length} files)</span>
                          </>
                        )}
                      </button>
                    )
                  )
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <Eye className="w-3.5 h-3.5" />
                    <span>View-Only • Downloads Disabled</span>
                  </span>
                )}
              </div>
            </div>

            {folderActionError && (
              <div className="mx-4 sm:mx-6 mt-4 px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-400">
                {folderActionError}
              </div>
            )}

            {/* Shared Folder File List */}
            <div className="p-3 sm:p-5">
              {(shareData.files || []).length === 0 ? (
                <div className="py-14 flex flex-col items-center justify-center text-center gap-2 text-neutral-400">
                  <Folder className="w-8 h-8 opacity-40" />
                  <p className="text-sm font-medium">This shared folder is empty.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-neutral-800 bg-[#0d0d0f] divide-y divide-neutral-800/80 overflow-hidden">
                  {shareData.files.map((file) => {
                    const isBusy = busyFileId === file._id;
                    return (
                      <div
                        key={file._id}
                        className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-neutral-900/60 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-9 h-9 rounded-lg bg-neutral-800/90 border border-neutral-700/70 text-neutral-300 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className="text-xs sm:text-sm font-medium text-neutral-100 truncate"
                              title={file.name}
                            >
                              {file.name}
                            </p>
                            <p className="text-[11px] text-neutral-400 mt-0.5">{formatBytes(file.size)}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePreviewFolderFile(file)}
                            disabled={isBusy || isBulkDownloading}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                            <span>Preview</span>
                          </button>

                          {shareData.allowDownload && (
                            <button
                              type="button"
                              onClick={() => handleDownloadFolderFile(file)}
                              disabled={isBusy || isBulkDownloading}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Download</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Inline Folder File Preview Modal */}
      {folderPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm"
          onClick={() => setFolderPreview(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-[#111113] border border-neutral-800 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 sm:gap-3 px-4 py-3 border-b border-neutral-800 shrink-0">
              <div className="min-w-0 flex-1">
                <h2
                  className="text-sm sm:text-base font-semibold text-white truncate"
                  title={folderPreview.file.name}
                >
                  {folderPreview.file.name}
                </h2>
                <p className="text-[11px] text-neutral-400">{formatBytes(folderPreview.file.size)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {shareData?.allowDownload && folderPreview.downloadUrl && (
                  <a
                    href={folderPreview.downloadUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setFolderPreview(null)}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors cursor-pointer"
                  aria-label="Close preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-3 sm:p-5 overflow-y-auto flex-1 min-h-0">
              <PreviewMediaBody
                accessUrl={folderPreview.accessUrl}
                downloadUrl={folderPreview.downloadUrl}
                mimeType={folderPreview.file.mimeType}
                fileName={folderPreview.file.name}
                size={folderPreview.file.size}
                allowDownload={Boolean(shareData?.allowDownload)}
                mediaLoadError={folderPreviewError}
                onMediaError={() => setFolderPreviewError(true)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
