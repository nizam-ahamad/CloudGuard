import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import axios from 'axios';
import {
  Lock,
  UploadCloud,
  CheckCircle2,
  ShieldAlert,
  Clock,
  Loader2,
  ArrowRight,
  KeyRound,
  FileText,
  X,
  RotateCw,
} from 'lucide-react';
import CloudGuardLogo from '../CloudGuardLogo';
import { API_BASE_URL } from '../config';
import { computeFileSHA256 } from '../utils/cryptoHelper';
import { generateMediaThumbnail } from '../utils/thumbnailHelper';

const MAX_DROP_FILE_BYTES = 500 * 1024 * 1024;
const DROP_MEDIA_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|tiff?|ico|mp4|webm|mov|mkv|m4v|avi)$/i;
const s3DropAxios = axios.create({ withCredentials: false });

function dataUrlToWebpBlob(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/webp;base64,')) {
    return null;
  }
  try {
    const base64 = dataUrl.slice('data:image/webp;base64,'.length);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'image/webp' });
  } catch {
    return null;
  }
}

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

function formatSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

function readStoredDropPin(token) {
  if (!token) return '';
  try {
    return sessionStorage.getItem(`cg_drop_pin_${token}`) || '';
  } catch {
    return '';
  }
}

function writeStoredDropPin(token, pin) {
  if (!token) return;
  try {
    if (pin) {
      sessionStorage.setItem(`cg_drop_pin_${token}`, pin);
    } else {
      sessionStorage.removeItem(`cg_drop_pin_${token}`);
    }
  } catch {
    // ignore storage errors
  }
}

export default function PublicDropView() {
  const { token } = useParams();
  const [status, setStatus] = useState('loading'); // 'loading' | 'pin' | 'ready' | 'expired'
  const [errorMessage, setErrorMessage] = useState('');
  const [dropData, setDropData] = useState(null);
  const [pinInput, setPinInput] = useState('');
  const [unlockedPin, setUnlockedPin] = useState(() => readStoredDropPin(token));
  const [pinError, setPinError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [dropNotice, setDropNotice] = useState('');
  const [items, setItems] = useState([]);
  const [globalSpeed, setGlobalSpeed] = useState('');
  const itemsRef = useRef([]);
  const activeCountRef = useRef(0);
  const speedSamplesRef = useRef([]);
  const emaSpeedRef = useRef(0);
  const fileInputRef = useRef(null);
  const mountedRef = useRef(true);

  const hasUploading = items.some((it) => it.status === 'uploading');

  useEffect(() => {
    if (!hasUploading) {
      setGlobalSpeed('');
      speedSamplesRef.current = [];
      emaSpeedRef.current = 0;
      return undefined;
    }

    const tickSpeed = () => {
      const now = Date.now();
      const activeItems = (itemsRef.current || []).filter((it) => it.status === 'uploading');
      if (activeItems.length === 0) {
        setGlobalSpeed('');
        speedSamplesRef.current = [];
        emaSpeedRef.current = 0;
        return;
      }

      const totalUploadedBytes = activeItems.reduce(
        (sum, it) => sum + (Number(it.uploadedBytes) || 0),
        0
      );
      const samples = speedSamplesRef.current.filter((s) => now - s.time <= 2000);
      if (samples.length > 0 && totalUploadedBytes < samples[0].bytes) {
        speedSamplesRef.current = [{ time: now, bytes: totalUploadedBytes }];
        return;
      }
      samples.push({ time: now, bytes: totalUploadedBytes });
      speedSamplesRef.current = samples;

      const oldest = samples[0];
      const deltaSec = (now - oldest.time) / 1000;
      const deltaBytes = Math.max(0, totalUploadedBytes - oldest.bytes);
      if (deltaSec >= 0.4 && deltaBytes > 0) {
        const instantSpeed = deltaBytes / deltaSec;
        emaSpeedRef.current =
          emaSpeedRef.current > 0
            ? 0.35 * instantSpeed + 0.65 * emaSpeedRef.current
            : instantSpeed;
        setGlobalSpeed(formatSpeed(emaSpeedRef.current));
      }
    };

    tickSpeed();
    const intervalId = setInterval(tickSpeed, 500);
    return () => clearInterval(intervalId);
  }, [hasUploading]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const updateItems = useCallback((updater) => {
    setItems((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      itemsRef.current = next;
      return next;
    });
  }, []);

  const attemptUnlockWithPin = useCallback(
    async (candidatePin, isAutoRetry = false) => {
      const cleaned = String(candidatePin || '').trim();
      if (!cleaned) return false;

      if (!isAutoRetry) {
        setUnlocking(true);
        setPinError('');
      }

      try {
        const res = await fetch(`${API_BASE_URL}/api/drops/public/${encodeURIComponent(token)}/unlock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: cleaned }),
        });
        const data = await res.json().catch(() => ({}));

        if (!mountedRef.current) return false;

        if (res.status === 410 || res.status === 404) {
          writeStoredDropPin(token, '');
          setStatus('expired');
          setErrorMessage(data?.error || 'This file request link has expired, reached its limit, or been revoked.');
          return false;
        }

        if (!res.ok || !data?.success) {
          writeStoredDropPin(token, '');
          setUnlockedPin('');
          if (!isAutoRetry) {
            setPinError(data?.error || 'Incorrect PIN');
          }
          return false;
        }

        writeStoredDropPin(token, cleaned);
        setUnlockedPin(cleaned);
        setDropData(data);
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

  const loadDrop = useCallback(async () => {
    if (!token) {
      setStatus('expired');
      setErrorMessage('This file request link has expired, reached its limit, or been revoked.');
      return;
    }

    setStatus('loading');
    setErrorMessage('');
    setPinError('');
    setDropNotice('');

    try {
      const res = await fetch(`${API_BASE_URL}/api/drops/public/${encodeURIComponent(token)}`);
      const data = await res.json().catch(() => ({}));

      if (!mountedRef.current) return;

      if (!res.ok || !data?.success) {
        writeStoredDropPin(token, '');
        setStatus('expired');
        setErrorMessage(data?.error || 'This file request link has expired, reached its limit, or been revoked.');
        return;
      }

      setDropData(data);

      if (data.requiresPin) {
        const cachedPin = readStoredDropPin(token);
        if (cachedPin) {
          const unlocked = await attemptUnlockWithPin(cachedPin, true);
          if (unlocked || !mountedRef.current) return;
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
    loadDrop();
  }, [loadDrop]);

  useEffect(() => {
    document.title = dropData?.title ? `${dropData.title} — CloudGuard Request` : 'Encrypted File Request — CloudGuard';
  }, [dropData?.title]);

  const uploadSingleDropItem = useCallback(
    async (entry) => {
      const { id, file } = entry;
      const setItemPatch = (patch) => {
        if (!mountedRef.current) return;
        updateItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
      };

      try {
        setItemPatch({ status: 'hashing', progress: 0, uploadedBytes: 0, speed: '', error: null });
        const isMediaFile =
          Boolean(file.type?.startsWith('image/') || file.type?.startsWith('video/')) ||
          DROP_MEDIA_EXT_REGEX.test(file.name || '');

        const [sha256, thumbDataUrl] = await Promise.all([
          computeFileSHA256(file),
          isMediaFile ? generateMediaThumbnail(file, 512, 0.78).catch(() => null) : Promise.resolve(null),
        ]);
        const thumbnailBlob = dataUrlToWebpBlob(thumbDataUrl);

        const ticketRes = await fetch(
          `${API_BASE_URL}/api/drops/public/${encodeURIComponent(token)}/presigned-url`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: file.name,
              fileSize: file.size,
              mimeType: file.type || 'application/octet-stream',
              ...(unlockedPin ? { pin: unlockedPin } : {}),
            }),
          }
        );
        const ticketData = await ticketRes.json().catch(() => ({}));

        if (!ticketRes.ok || !ticketData?.presignedUrl) {
          if (ticketRes.status === 410) {
            setStatus('expired');
            setErrorMessage(ticketData?.error || 'This file request link has expired, reached its limit, or been revoked.');
          }
          throw new Error(ticketData?.error || 'Failed to prepare upload');
        }

        setItemPatch({ status: 'uploading', progress: 1, uploadedBytes: 0, speed: '' });

        let uploadedThumbnailKey = null;
        const thumbUploadPromise =
          thumbnailBlob && ticketData.thumbnailUploadUrl && ticketData.thumbnailKey
            ? s3DropAxios
                .put(ticketData.thumbnailUploadUrl, thumbnailBlob, {
                  headers: { 'Content-Type': 'image/webp' },
                  transformRequest: [
                    (data, reqHeaders) => {
                      if (reqHeaders) {
                        delete reqHeaders.Authorization;
                        delete reqHeaders.authorization;
                      }
                      return data;
                    },
                  ],
                })
                .then(() => {
                  uploadedThumbnailKey = ticketData.thumbnailKey;
                })
                .catch((thumbErr) => {
                  console.warn('[Drop Thumbnail Upload Notice]:', thumbErr?.message || thumbErr);
                })
            : Promise.resolve();

        let lastSpeedSampleTime = Date.now();
        let lastSpeedSampleBytes = 0;
        let itemEmaSpeed = 0;
        let currentItemSpeed = '';

        await Promise.all([
          thumbUploadPromise,
          s3DropAxios.put(ticketData.presignedUrl, file, {
            headers: { 'Content-Type': file.type || 'application/octet-stream' },
            transformRequest: [
              (data, reqHeaders) => {
                if (reqHeaders) {
                  delete reqHeaders.Authorization;
                  delete reqHeaders.authorization;
                }
                return data;
              },
            ],
            onUploadProgress: (evt) => {
              if (!mountedRef.current) return;
              const loaded = Number(evt.loaded) || 0;
              const total = Number(evt.total) || file.size || 0;
              const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0;

              const now = Date.now();
              const deltaMs = now - lastSpeedSampleTime;
              if (deltaMs >= 400) {
                const deltaBytes = Math.max(0, loaded - lastSpeedSampleBytes);
                if (deltaBytes > 0) {
                  const instantRate = deltaBytes / (deltaMs / 1000);
                  itemEmaSpeed =
                    itemEmaSpeed > 0 ? 0.4 * instantRate + 0.6 * itemEmaSpeed : instantRate;
                  currentItemSpeed = formatSpeed(itemEmaSpeed);
                }
                lastSpeedSampleTime = now;
                lastSpeedSampleBytes = loaded;
              }

              setItemPatch({
                status: 'uploading',
                progress: pct,
                uploadedBytes: Math.min(loaded, file.size || loaded),
                ...(currentItemSpeed ? { speed: currentItemSpeed } : {}),
              });
            },
          }),
        ]);

        setItemPatch({ status: 'scanning', progress: 98, uploadedBytes: file.size || 0, speed: '' });

        const finRes = await fetch(
          `${API_BASE_URL}/api/drops/public/${encodeURIComponent(token)}/finalize-upload`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileId: ticketData.fileId,
              sha256,
              ...(uploadedThumbnailKey ? { thumbnailKey: uploadedThumbnailKey } : {}),
              ...(unlockedPin ? { pin: unlockedPin } : {}),
            }),
          }
        );
        const finData = await finRes.json().catch(() => ({}));

        if (finData?.isMalicious) {
          setItemPatch({
            status: 'blocked',
            progress: 100,
            error: finData.message || 'Security threat blocked and deleted.',
          });
          return;
        }

        if (!finRes.ok || !finData?.success) {
          throw new Error(finData?.error || 'Failed to finalize upload');
        }

        setItemPatch({ status: 'delivered', progress: 100 });
        setDropData((prev) =>
          prev
            ? {
                ...prev,
                remainingSlots: Math.max(0, (Number(prev.remainingSlots) || 0) - 1),
              }
            : prev
        );
      } catch (err) {
        setItemPatch({
          status: 'error',
          progress: 100,
          error: err?.message || 'Upload failed',
        });
      }
    },
    [token, unlockedPin, updateItems]
  );

  // Pump up to 2 concurrent drop uploads
  useEffect(() => {
    if (status !== 'ready') return;
    const queued = items.filter((it) => it.status === 'queued');
    if (queued.length === 0 || activeCountRef.current >= 2) return;

    const slots = Math.max(0, 2 - activeCountRef.current);
    const toStart = queued.slice(0, slots);
    if (toStart.length === 0) return;

    toStart.forEach((entry) => {
      activeCountRef.current += 1;
      updateItems((prev) => prev.map((it) => (it.id === entry.id ? { ...it, status: 'hashing' } : it)));
      uploadSingleDropItem(entry).finally(() => {
        activeCountRef.current = Math.max(0, activeCountRef.current - 1);
      });
    });
  }, [items, status, uploadSingleDropItem, updateItems]);

  const handleSelectedFiles = (fileList) => {
    if (!fileList || fileList.length === 0 || status !== 'ready') return;
    setDropNotice('');

    const remainingSlots = Math.max(0, Number(dropData?.remainingSlots ?? 0));
    const inQueuePending = itemsRef.current.filter((it) =>
      ['queued', 'hashing', 'uploading', 'scanning'].includes(it.status)
    ).length;
    const availableSlots = Math.max(0, remainingSlots - inQueuePending);

    if (availableSlots <= 0) {
      setDropNotice('Maximum file limit for this request has been reached.');
      return;
    }

    const incoming = Array.from(fileList);
    const validToAdd = [];
    const notices = [];

    for (const file of incoming) {
      if (!file || file.size === 0) {
        notices.push(`Skipped empty file "${file?.name || 'file'}"`);
        continue;
      }
      if (file.size > MAX_DROP_FILE_BYTES) {
        notices.push(`"${file.name}" exceeds the 500 MB limit`);
        continue;
      }
      if (validToAdd.length >= availableSlots) {
        notices.push(`Only ${availableSlots} slot${availableSlots === 1 ? '' : 's'} remaining on this link`);
        break;
      }
      validToAdd.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        name: file.name,
        size: file.size,
        uploadedBytes: 0,
        speed: '',
        status: 'queued',
        progress: 0,
        error: null,
      });
    }

    if (notices.length > 0) {
      setDropNotice(notices.join(' • '));
    }

    if (validToAdd.length > 0) {
      updateItems((prev) => [...prev, ...validToAdd]);
    }
  };

  const handleRetryItem = (id) => {
    updateItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? { ...it, status: 'queued', progress: 0, uploadedBytes: 0, speed: '', error: null }
          : it
      )
    );
  };

  const handleRemoveItem = (id) => {
    updateItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleUnlockSubmit = async (e) => {
    e.preventDefault();
    if (unlocking) return;
    await attemptUnlockWithPin(pinInput, false);
  };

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
              Encrypted File Request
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
            <p className="text-sm font-medium">Verifying file request...</p>
          </div>
        )}

        {status === 'expired' && (
          <div className="w-full max-w-md rounded-2xl bg-[#111113] border border-neutral-800 p-6 sm:p-8 text-center shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center mx-auto mb-4">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-bold text-white">File Request Unavailable</h1>
            <p className="text-xs sm:text-sm text-neutral-400 mt-2 leading-relaxed">
              {errorMessage || 'This file request link has expired, reached its limit, or been revoked.'}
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

        {status === 'pin' && dropData && (
          <div className="w-full max-w-md rounded-2xl bg-[#111113] border border-neutral-800 p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-white">PIN Required</h1>
                <p className="text-xs text-neutral-400 truncate">{dropData.title || 'Protected File Request'}</p>
              </div>
            </div>

            <form onSubmit={handleUnlockSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="drop-pin-input"
                  className="block text-xs font-medium text-neutral-300 mb-1.5"
                >
                  Enter 4–6 digit PIN to upload files
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="drop-pin-input"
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
                  <span>Unlock Upload Dropzone</span>
                )}
              </button>
            </form>

            {dropData.expiresAt && (
              <div className="mt-5 pt-4 border-t border-neutral-800/80 flex items-center justify-center gap-1.5 text-[11px] text-neutral-500">
                <Clock className="w-3.5 h-3.5" />
                <span>Expires {formatExpiry(dropData.expiresAt)}</span>
              </div>
            )}
          </div>
        )}

        {status === 'ready' && dropData && (
          <div className="w-full max-w-2xl rounded-2xl bg-[#111113] border border-neutral-800 overflow-hidden shadow-2xl">
            {/* Header Info */}
            <div className="px-5 sm:px-7 py-5 border-b border-neutral-800 bg-[#0d0d0f]">
              <h1 className="text-lg sm:text-xl font-bold text-white">{dropData.title || 'File Request'}</h1>
              {dropData.description && (
                <p className="text-xs sm:text-sm text-neutral-300 mt-1.5 leading-relaxed">
                  {dropData.description}
                </p>
              )}
              <div className="flex items-center gap-2.5 flex-wrap mt-3 text-xs text-neutral-400">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold">
                  {dropData.remainingSlots ?? 0} {(dropData.remainingSlots ?? 0) === 1 ? 'slot' : 'slots'} remaining
                </span>
                {dropData.expiresAt && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-neutral-500" />
                    Expires {formatExpiry(dropData.expiresAt)}
                  </span>
                )}
              </div>
            </div>

            {/* Drag-and-Drop Zone */}
            <div className="p-5 sm:p-7 space-y-5">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleSelectedFiles(e.dataTransfer?.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-neutral-700 hover:border-emerald-500/60 bg-[#0a0a0a]/70'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleSelectedFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-3">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-white">
                  Drop files here or click to select
                </p>
                <p className="text-xs text-neutral-400 mt-1">
                  Up to 500 MB per file • Encrypted &amp; scanned automatically before delivery
                </p>
              </div>

              {dropNotice && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
                  {dropNotice}
                </div>
              )}

              {/* Upload Progress / Delivery List */}
              {items.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                      Uploads ({items.length})
                    </h2>
                    {globalSpeed && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium tabular-nums bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                        {globalSpeed}
                      </span>
                    )}
                  </div>
                  <div className="rounded-xl border border-neutral-800 bg-[#0d0d0f] divide-y divide-neutral-800/80 overflow-hidden max-h-72 overflow-y-auto">
                    {items.map((item) => (
                      <div key={item.id} className="px-4 py-3 space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <FileText className="w-4 h-4 text-neutral-400 shrink-0" />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs sm:text-sm font-medium text-neutral-100 truncate" title={item.name}>
                                {item.name}
                              </p>
                              <p className="text-[11px] text-neutral-400 tabular-nums truncate">
                                {item.status === 'uploading'
                                  ? `${formatBytes(item.uploadedBytes || 0)} / ${formatBytes(item.size)}${item.speed ? ` • ${item.speed}` : ''}`
                                  : (
                                    <>
                                      {formatBytes(item.size)}
                                      {item.error ? ` • ${item.error}` : ''}
                                    </>
                                  )}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {item.status === 'delivered' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Delivered &amp; Verified Safe</span>
                              </span>
                            )}
                            {item.status === 'blocked' && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-500/10 text-red-400 border border-red-500/20">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                <span>Threat Blocked</span>
                              </span>
                            )}
                            {item.status === 'error' && (
                              <button
                                type="button"
                                onClick={() => handleRetryItem(item.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 hover:bg-emerald-500/25 cursor-pointer"
                              >
                                <RotateCw className="w-3 h-3" />
                                <span>Retry</span>
                              </button>
                            )}
                            {['queued', 'hashing', 'uploading', 'scanning'].includes(item.status) && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-300 tabular-nums">
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                                <span>
                                  {item.status === 'scanning'
                                    ? 'Scanning...'
                                    : item.status === 'uploading'
                                    ? `${item.progress}%`
                                    : 'Preparing...'}
                                </span>
                              </span>
                            )}
                            {['delivered', 'blocked', 'error'].includes(item.status) && (
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id)}
                                className="p-1 rounded text-neutral-500 hover:text-neutral-200 cursor-pointer"
                                aria-label="Dismiss item"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {['hashing', 'uploading', 'scanning'].includes(item.status) && (
                          <div className="w-full h-1.5 rounded-full bg-neutral-800 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-150 ${
                                item.status === 'scanning' ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
