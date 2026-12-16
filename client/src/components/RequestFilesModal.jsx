import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import {
  X,
  FolderUp,
  Link2,
  Copy,
  Check,
  Trash2,
  Loader2,
  Lock,
  Clock,
  Folder,
  FileText,
} from 'lucide-react';
import { API_BASE_URL } from '../config';
import { useToast } from '../context/ToastContext';

const EXPIRY_PRESETS = [
  { label: '24 Hours', hours: 24 },
  { label: '7 Days', hours: 168 },
  { label: '30 Days', hours: 720 },
];

function getAuthHeaders() {
  try {
    const raw = localStorage.getItem('token') || sessionStorage.getItem('token');
    if (raw && raw !== 'null' && raw !== 'undefined' && raw !== 'cookie-session') {
      return { Authorization: `Bearer ${raw}` };
    }
  } catch {}
  return {};
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!n || n <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.max(0, Math.floor(Math.log(n) / Math.log(k))), sizes.length - 1);
  return `${(n / Math.pow(k, i)).toFixed(i === 0 ? 0 : i >= 2 ? 2 : 1)} ${sizes[i]}`;
}

function formatShortExpiry(dateVal) {
  if (!dateVal) return '';
  try {
    return new Date(dateVal).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function RequestFilesModal({ isOpen, onClose, initialFolder = null }) {
  const toast = useToast();
  const [folders, setFolders] = useState([]);
  const [dropRequests, setDropRequests] = useState([]);
  const [loading, setLoading] = useState(false);

  const [folderId, setFolderId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [pinInput, setPinInput] = useState('');
  const [maxFiles, setMaxFiles] = useState(50);

  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState(null);
  const [copiedToken, setCopiedToken] = useState(null);

  const loadModalData = useCallback(async () => {
    setLoading(true);
    try {
      const headers = getAuthHeaders();
      const [foldersRes, dropsRes] = await Promise.all([
        axios.get(`${API_BASE_URL}/api/folders?all=true`, { headers, withCredentials: true }),
        axios.get(`${API_BASE_URL}/api/drops`, { headers, withCredentials: true }),
      ]);

      const rawFolders = foldersRes.data?.folders || foldersRes.data || [];
      setFolders(Array.isArray(rawFolders) ? rawFolders : []);
      setDropRequests(Array.isArray(dropsRes.data?.dropRequests) ? dropsRes.data.dropRequests : []);
    } catch (err) {
      console.error('Failed to load file requests:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    setFolderId(initialFolder?._id ? String(initialFolder._id) : '');
    setTitle('');
    setDescription('');
    setExpiresInHours(168);
    setPinInput('');
    setMaxFiles(50);
    setCopiedToken(null);
    loadModalData();

    const handleEsc = (e) => {
      if (e.key === 'Escape' && !creating) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, initialFolder?._id, loadModalData, onClose, creating]);

  if (!isOpen) return null;

  const copyDropUrl = async (dropToken) => {
    const url = `${window.location.origin}/drop/${dropToken}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedToken(dropToken);
      setTimeout(() => setCopiedToken((curr) => (curr === dropToken ? null : curr)), 2000);
      return true;
    } catch {
      return false;
    }
  };

  const handleCreateDrop = async (e) => {
    e.preventDefault();
    if (creating) return;

    const trimmedPin = pinInput.trim();
    if (trimmedPin && !/^\d{4,6}$/.test(trimmedPin)) {
      toast?.error?.('PIN must be 4 to 6 digits');
      return;
    }

    const parsedMax = Math.max(1, Math.min(200, Math.round(Number(maxFiles) || 50)));
    setCreating(true);

    try {
      const res = await axios.post(
        `${API_BASE_URL}/api/drops`,
        {
          folderId: folderId || null,
          title: title.trim() || 'File Request',
          description: description.trim(),
          expiresInHours,
          pin: trimmedPin || undefined,
          maxFiles: parsedMax,
        },
        { headers: getAuthHeaders(), withCredentials: true }
      );

      const created = res.data?.dropRequest;
      if (created) {
        const matchedFolder = folders.find((f) => String(f._id) === String(created.folderId));
        setDropRequests((prev) => [
          { ...created, folderName: created.folderId ? matchedFolder?.name || 'Folder' : 'Home' },
          ...prev,
        ]);
        setTitle('');
        setDescription('');
        setPinInput('');
        const copied = await copyDropUrl(created.token);
        toast?.success?.(copied ? 'File Request link created & copied' : 'File Request link created');
      } else {
        await loadModalData();
      }
    } catch (err) {
      toast?.error?.(err.response?.data?.error || 'Failed to create file request link');
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeDrop = async (drop) => {
    if (!drop?._id || revokingId) return;
    setRevokingId(drop._id);
    try {
      await axios.delete(`${API_BASE_URL}/api/drops/${drop._id}`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      setDropRequests((prev) => prev.filter((item) => item._id !== drop._id));
      toast?.success?.('File request link revoked');
    } catch (err) {
      toast?.error?.(err.response?.data?.error || 'Failed to revoke file request');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !creating) onClose?.();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-5"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Request Files"
        className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#111113] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <FolderUp className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-neutral-100">
                Request Files
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                Generate a secure link for anyone to upload files directly into your vault
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            disabled={creating}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
            aria-label="Close request files modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-5 space-y-6">
          <form onSubmit={handleCreateDrop} className="space-y-4">
            {/* Target Folder */}
            <div>
              <label
                htmlFor="drop-folder-select"
                className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5"
              >
                Destination Folder
              </label>
              <select
                id="drop-folder-select"
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                disabled={creating}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
              >
                <option value="">Home (Vault Root)</option>
                {folders
                  .slice()
                  .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
                  .map((fol) => (
                    <option key={fol._id} value={String(fol._id)}>
                      {fol.name}
                    </option>
                  ))}
              </select>
            </div>

            {/* Request Title & Optional Note */}
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label
                  htmlFor="drop-title-input"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5"
                >
                  Request Title
                </label>
                <input
                  id="drop-title-input"
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="File Request (e.g., Tax Documents 2026)"
                  disabled={creating}
                  className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                />
              </div>

              <div>
                <label
                  htmlFor="drop-note-input"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5"
                >
                  Optional Note for Sender
                </label>
                <textarea
                  id="drop-note-input"
                  rows={2}
                  maxLength={300}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Instructions or notes shown on the upload page..."
                  disabled={creating}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500 resize-none"
                />
              </div>
            </div>

            {/* Expiry Presets */}
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5">
                Link Expires In
              </span>
              <div className="grid grid-cols-3 gap-2">
                {EXPIRY_PRESETS.map((preset) => (
                  <button
                    key={preset.hours}
                    type="button"
                    onClick={() => setExpiresInHours(preset.hours)}
                    className={`py-1.5 px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      expiresInHours === preset.hours
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40'
                        : 'bg-neutral-50 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-300 dark:hover:border-neutral-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional PIN & Max Files */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="drop-pin-create"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5"
                >
                  Optional PIN (4–6 digits)
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="drop-pin-create"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="No PIN"
                    disabled={creating}
                    className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="drop-maxfiles-input"
                  className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5"
                >
                  Max Files (1–200)
                </label>
                <input
                  id="drop-maxfiles-input"
                  type="number"
                  min={1}
                  max={200}
                  value={maxFiles}
                  onChange={(e) => setMaxFiles(e.target.value)}
                  disabled={creating}
                  className="w-full px-3 py-2 text-xs rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors cursor-pointer"
            >
              {creating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Creating File Request...</span>
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4" />
                  <span>Create &amp; Copy File Request Link</span>
                </>
              )}
            </button>
          </form>

          {/* Active File Requests */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Active File Requests
            </h4>

            {loading ? (
              <div className="flex items-center justify-center py-6 text-neutral-400 gap-2 text-xs">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading file requests...</span>
              </div>
            ) : dropRequests.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-6 px-4 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 text-center">
                <FolderUp className="w-5 h-5 text-neutral-400 dark:text-neutral-500 mb-1.5" />
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  No active file requests yet.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {dropRequests.map((req) => {
                  const isCopied = copiedToken === req.token;
                  const isRevoking = revokingId === req._id;
                  const fullUrl = `${window.location.origin}/drop/${req.token}`;

                  return (
                    <div
                      key={req._id}
                      className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800/80 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                            {req.title || 'File Request'}
                          </p>
                          <p className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 truncate" title={fullUrl}>
                            /drop/{req.token}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyDropUrl(req.token);
                              if (ok) toast?.success?.('Link copied to clipboard');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-neutral-200/70 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-300/70 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                          >
                            {isCopied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            <span>{isCopied ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRevokeDrop(req)}
                            disabled={isRevoking}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isRevoking ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                            <span>Revoke</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[10px] text-neutral-500 dark:text-neutral-400">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-200/60 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                          <Folder className="w-2.5 h-2.5 text-amber-500" />
                          {req.folderName || 'Home'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <FileText className="w-2.5 h-2.5" />
                          {req.receivedCount || 0}/{req.maxFiles} files ({formatBytes(req.receivedBytes)})
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" />
                          Exp {formatShortExpiry(req.expiresAt)}
                        </span>
                        {req.hasPin && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-semibold">
                            PIN
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
