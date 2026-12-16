import React, { useState, useEffect, useCallback, useRef } from 'react';
import axios from 'axios';
import {
  X,
  Share2,
  UserPlus,
  Trash2,
  Loader2,
  Users,
  Link2,
  Copy,
  Check,
  Lock,
  Eye,
  Download,
  Clock,
} from 'lucide-react';
import { API_BASE_URL } from '../config';
import { useToast } from '../context/ToastContext';

const EXPIRY_PRESETS = [
  { label: '24 Hours', hours: 24 },
  { label: '7 Days', hours: 168 },
  { label: '30 Days', hours: 720 },
];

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

function getAuthHeaders() {
  try {
    const raw = localStorage.getItem('token') || sessionStorage.getItem('token');
    if (raw && raw !== 'null' && raw !== 'undefined' && raw !== 'cookie-session') {
      return { Authorization: `Bearer ${raw}` };
    }
  } catch (_) {}
  return {};
}

export default function ShareModal({ isOpen, onClose, item, itemType = 'file' }) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('user'); // 'user' | 'public'
  const [recipientEmail, setRecipientEmail] = useState('');
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState(null);

  // Public link state (files only)
  const [publicLinks, setPublicLinks] = useState([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [pinInput, setPinInput] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [creatingLink, setCreatingLink] = useState(false);
  const [revokingLinkId, setRevokingLinkId] = useState(null);
  const [copiedToken, setCopiedToken] = useState(null);

  const itemId = item?._id || item?.id;
  const itemName = item?.originalName || item?.name || (itemType === 'folder' ? 'Folder' : 'File');
  const isFolderItem = itemType === 'folder';
  const targetKey = itemId ? `${itemType}:${itemId}` : null;

  const prevTargetKeyRef = useRef(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  const fetchShares = useCallback(async () => {
    if (!itemId) return;
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/shares/item/${itemType}/${itemId}`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      setShares(Array.isArray(res.data?.shares) ? res.data.shares : []);
    } catch (err) {
      console.error('Failed to load share recipients:', err);
      toastRef.current?.error?.(err.response?.data?.error || 'Failed to load recipients');
    } finally {
      setLoading(false);
    }
  }, [itemId, itemType]);

  const fetchPublicLinks = useCallback(async () => {
    if (!itemId) return;
    setLinksLoading(true);
    try {
      const endpoint = isFolderItem
        ? `${API_BASE_URL}/api/shares/folder/${itemId}`
        : `${API_BASE_URL}/api/shares/file/${itemId}`;
      const res = await axios.get(endpoint, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      setPublicLinks(Array.isArray(res.data?.shareLinks) ? res.data.shareLinks : []);
    } catch (err) {
      console.error('Failed to load public links:', err);
    } finally {
      setLinksLoading(false);
    }
  }, [itemId, isFolderItem]);

  useEffect(() => {
    if (!isOpen || !targetKey) {
      prevTargetKeyRef.current = null;
      setShares([]);
      setPublicLinks([]);
      setRecipientEmail('');
      setPinInput('');
      return;
    }

    // Reset active tab ONLY when opening for a new target (never after creating/revoking links or parent re-renders)
    if (prevTargetKeyRef.current !== targetKey) {
      prevTargetKeyRef.current = targetKey;
      setActiveTab('user');
      setRecipientEmail('');
      setPinInput('');
      setExpiresInHours(168);
      setAllowDownload(true);
      setCopiedToken(null);
      fetchShares();
      fetchPublicLinks();
    }
  }, [isOpen, targetKey, fetchShares, fetchPublicLinks]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose && onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !item) return null;

  const handleShareSubmit = async (e) => {
    e.preventDefault();
    const trimmedEmail = recipientEmail.trim().toLowerCase();
    if (!trimmedEmail || submitting) return;

    setSubmitting(true);
    try {
      const res = await axios.post(
        `${API_BASE_URL}/api/shares`,
        {
          itemType,
          itemId,
          recipientEmail: trimmedEmail,
        },
        {
          headers: getAuthHeaders(),
          withCredentials: true,
        }
      );

      const createdShare = res.data?.share;
      if (createdShare) {
        setShares((prev) => [createdShare, ...prev]);
      } else {
        await fetchShares();
      }
      setRecipientEmail('');
      toast?.success?.(`Shared with ${trimmedEmail}`);
    } catch (err) {
      toast?.error?.(err.response?.data?.error || 'Failed to share item');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (share) => {
    if (!share?._id || removingId) return;
    setRemovingId(share._id);
    try {
      await axios.delete(`${API_BASE_URL}/api/shares/${share._id}`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      setShares((prev) => prev.filter((s) => s._id !== share._id));
      toast?.success?.(`Removed access for ${share.recipientEmail || 'user'}`);
    } catch (err) {
      toast?.error?.(err.response?.data?.error || 'Failed to revoke access');
    } finally {
      setRemovingId(null);
    }
  };

  const copyShareUrl = async (shareToken) => {
    const shareUrl = `${window.location.origin}/s/${shareToken}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedToken(shareToken);
      setTimeout(() => setCopiedToken((curr) => (curr === shareToken ? null : curr)), 2000);
      return true;
    } catch {
      return false;
    }
  };

  const handleCreatePublicLink = async (e) => {
    e.preventDefault();
    if (!itemId || creatingLink) return;

    const trimmedPin = pinInput.trim();
    if (trimmedPin && !/^\d{4,6}$/.test(trimmedPin)) {
      toast?.error?.('PIN must be 4 to 6 digits');
      return;
    }

    setCreatingLink(true);
    try {
      const payload = {
        ...(isFolderItem ? { folderId: itemId } : { fileId: itemId }),
        expiresInHours,
        pin: trimmedPin || undefined,
        allowDownload,
      };
      const res = await axios.post(
        `${API_BASE_URL}/api/shares`,
        payload,
        {
          headers: getAuthHeaders(),
          withCredentials: true,
        }
      );

      const created = res.data?.shareLink;
      if (created) {
        setPublicLinks((prev) => [created, ...prev]);
        setPinInput('');
        const copied = await copyShareUrl(created.token);
        toast?.success?.(copied ? 'Public link created & copied to clipboard' : 'Public link created');
      } else {
        await fetchPublicLinks();
      }
    } catch (err) {
      toast?.error?.(err.response?.data?.error || 'Failed to create public share link');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleRevokePublicLink = async (link) => {
    if (!link?._id || revokingLinkId) return;
    setRevokingLinkId(link._id);
    try {
      await axios.delete(`${API_BASE_URL}/api/shares/${link._id}`, {
        headers: getAuthHeaders(),
        withCredentials: true,
      });
      setPublicLinks((prev) => prev.filter((itemLink) => itemLink._id !== link._id));
      toast?.success?.('Public share link revoked');
    } catch (err) {
      toast?.error?.(err.response?.data?.error || 'Failed to revoke link');
    } finally {
      setRevokingLinkId(null);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose && onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111113] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                Share &ldquo;{itemName}&rdquo;
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {activeTab === 'public'
                  ? 'Create an expiring external link powered by CloudGuard CDN'
                  : 'Grant read-only viewer access to another CloudGuard user'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onClose && onClose()}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer shrink-0"
            aria-label="Close share modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs (Files & Folders support both CloudGuard User & Public Link) */}
        <div className="flex items-center gap-1 px-5 pt-3 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/30">
          <button
            type="button"
            onClick={() => setActiveTab('user')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'user'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>CloudGuard User</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('public')}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'public'
                ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Public Link</span>
            {publicLinks.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                {publicLinks.length}
              </span>
            )}
          </button>
        </div>

        {/* Body */}
        {activeTab === 'user' ? (
          <div className="p-5 space-y-5">
            {/* Invite Form */}
            <form onSubmit={handleShareSubmit} className="flex items-center gap-2">
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="Enter recipient email address..."
                disabled={submitting}
                className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={submitting || !recipientEmail.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors cursor-pointer shrink-0"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>Share</span>
              </button>
            </form>

            {/* People with Access */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                People with access
              </h4>

              {loading ? (
                <div className="flex items-center justify-center py-6 text-neutral-400 gap-2 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading recipients...</span>
                </div>
              ) : shares.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-6 px-4 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 text-center">
                  <Users className="w-5 h-5 text-neutral-400 dark:text-neutral-500 mb-1.5" />
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Not shared with anyone yet.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto overscroll-y-contain pr-1">
                  {shares.map((share) => {
                    const displayName = share.recipientId?.name || share.recipientEmail;
                    const displayEmail = share.recipientId?.email || share.recipientEmail;
                    const isRemoving = removingId === share._id;

                    return (
                      <div
                        key={share._id}
                        className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800/80"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {displayName}
                          </p>
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            {displayEmail}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                            Viewer
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRevoke(share)}
                            disabled={isRemoving}
                            title="Remove access"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {isRemoving ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-5">
            {/* Create Public Link Form */}
            <form onSubmit={handleCreatePublicLink} className="space-y-3.5">
              {/* Expiry Presets */}
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5">
                  Link Expires In
                </label>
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

              {/* Optional PIN & Download Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="public-link-pin"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5"
                  >
                    Optional PIN (4–6 digits)
                  </label>
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="public-link-pin"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="No PIN"
                      disabled={creatingLink}
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1.5">
                    Permissions
                  </span>
                  <button
                    type="button"
                    onClick={() => setAllowDownload((v) => !v)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                      allowDownload
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {allowDownload ? <Download className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{allowDownload ? 'Allow Download' : 'View-Only'}</span>
                    </span>
                    <span
                      className={`w-2 h-2 rounded-full ${
                        allowDownload ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={creatingLink}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors cursor-pointer"
              >
                {creatingLink ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creating Link...</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    <span>Create &amp; Copy Public Link</span>
                  </>
                )}
              </button>
            </form>

            {/* Active Public Links List */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Active Public Links
              </h4>

              {linksLoading ? (
                <div className="flex items-center justify-center py-5 text-neutral-400 gap-2 text-xs">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading active links...</span>
                </div>
              ) : publicLinks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-5 px-4 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 text-center">
                  <Link2 className="w-5 h-5 text-neutral-400 dark:text-neutral-500 mb-1.5" />
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    No active public links for this {isFolderItem ? 'folder' : 'file'}.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto overscroll-y-contain pr-1">
                  {publicLinks.map((link) => {
                    const isRevoking = revokingLinkId === link._id;
                    const isCopied = copiedToken === link.token;
                    const fullUrl = `${window.location.origin}/s/${link.token}`;

                    return (
                      <div
                        key={link._id}
                        className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900/70 border border-neutral-200/80 dark:border-neutral-800/80 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-mono text-neutral-800 dark:text-neutral-200 truncate"
                            title={fullUrl}
                          >
                            /s/{link.token}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyShareUrl(link.token);
                                if (ok) toast?.success?.('Link copied to clipboard');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-neutral-200/70 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-300/70 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                            >
                              {isCopied ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>{isCopied ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRevokePublicLink(link)}
                              disabled={isRevoking}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isRevoking ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Trash2 className="w-3 h-3" />
                              )}
                              <span>Revoke</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap text-[10px] text-neutral-500 dark:text-neutral-400">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="w-3 h-3" />
                            {link.views || 0} {link.views === 1 ? 'view' : 'views'}
                          </span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Exp {formatShortExpiry(link.expiresAt)}
                          </span>
                          {link.hasPin && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-semibold">
                              PIN
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded-full border font-semibold ${
                              link.allowDownload
                                ? 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                            }`}
                          >
                            {link.allowDownload ? 'Downloadable' : 'View-Only'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
