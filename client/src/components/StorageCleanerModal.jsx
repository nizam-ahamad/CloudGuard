import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import {
  Sparkles,
  Copy,
  HardDrive,
  Trash2,
  RefreshCw,
  Folder,
  X,
  Check,
  Loader2,
  CheckCircle2,
  FileText,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { API_BASE_URL } from '../config';

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!n || n <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.max(0, Math.floor(Math.log(n) / Math.log(k))), sizes.length - 1);
  return `${(n / Math.pow(k, i)).toFixed(i === 0 ? 0 : i >= 2 ? 2 : 1)} ${sizes[i]}`;
}

function formatDate(dateVal) {
  if (!dateVal) return 'Unknown date';
  try {
    return new Date(dateVal).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return 'Unknown date';
  }
}

function getAuthHeaders(tok) {
  if (tok && tok !== 'null' && tok !== 'undefined' && tok !== 'cookie-session') {
    return { Authorization: `Bearer ${tok}` };
  }
  return {};
}

function StorageCleanerModal({ isOpen, onClose, token: propToken, onCleaned }) {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('duplicates'); // 'duplicates' | 'largest'
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [cleanerData, setCleanerData] = useState({
    totalReclaimableBytes: 0,
    duplicateGroups: [],
    largestFiles: [],
  });
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [isMovingBatch, setIsMovingBatch] = useState(false);
  const [movingSingleId, setMovingSingleId] = useState(null);

  const onCloseRef = useRef(onClose);
  const onCleanedRef = useRef(onCleaned);
  const tokenRef = useRef(propToken);
  const busyRef = useRef(false);

  onCloseRef.current = onClose;
  onCleanedRef.current = onCleaned;
  tokenRef.current = propToken;
  busyRef.current = isMovingBatch || Boolean(movingSingleId);

  const getToken = () =>
    tokenRef.current ||
    (typeof window !== 'undefined'
      ? localStorage.getItem('token') || sessionStorage.getItem('token')
      : null);

  const applyPreselectedDuplicates = useCallback((groups = []) => {
    const nextSelected = new Set();
    for (const group of groups) {
      const copies = group.copies || [];
      // Keep index 0 (oldest original) unchecked; pre-select newer duplicates (1..n-1)
      for (let i = 1; i < copies.length; i += 1) {
        if (copies[i]?._id) nextSelected.add(String(copies[i]._id));
      }
    }
    setSelectedIds(nextSelected);
  }, []);

  const fetchCleaner = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      const token = getToken();
      const res = await axios.get(`${API_BASE_URL}/api/files/cleaner`, {
        headers: getAuthHeaders(token),
        withCredentials: true,
      });

      if (res.data?.success) {
        const nextData = {
          totalReclaimableBytes: Number(res.data.totalReclaimableBytes) || 0,
          duplicateGroups: res.data.duplicateGroups || [],
          largestFiles: res.data.largestFiles || [],
        };
        setCleanerData(nextData);
        applyPreselectedDuplicates(nextData.duplicateGroups);
      }
    } catch (err) {
      console.error('[StorageCleaner] Failed to scan:', err);
      setErrorMsg(err.response?.data?.error || 'Failed to analyze vault storage');
    } finally {
      setLoading(false);
    }
  }, [applyPreselectedDuplicates]);

  // Fetch strictly once on open (isOpen: false -> true)
  useEffect(() => {
    if (!isOpen) return;
    fetchCleaner();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Bind Escape close handler without tying it to fetchCleaner
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleEsc = (e) => {
      if (e.key === 'Escape' && !busyRef.current) {
        onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen]);

  const selectedDuplicateBytes = useMemo(() => {
    let total = 0;
    for (const group of cleanerData.duplicateGroups) {
      for (const copy of group.copies || []) {
        if (selectedIds.has(String(copy._id))) {
          total += Number(copy.size) || 0;
        }
      }
    }
    return total;
  }, [cleanerData.duplicateGroups, selectedIds]);

  const totalNonOriginalCount = useMemo(() => {
    let count = 0;
    for (const group of cleanerData.duplicateGroups) {
      count += Math.max(0, (group.copies?.length || 0) - 1);
    }
    return count;
  }, [cleanerData.duplicateGroups]);

  const toggleCopySelection = (fileId) => {
    const idStr = String(fileId);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(idStr)) {
        next.delete(idStr);
      } else {
        next.add(idStr);
      }
      return next;
    });
  };

  const handleMoveSelectedDuplicates = async () => {
    const fileIds = Array.from(selectedIds);
    if (fileIds.length === 0) return;

    try {
      setIsMovingBatch(true);
      const token = getToken();
      await axios.post(
        `${API_BASE_URL}/api/files/delete-batch`,
        { fileIds },
        {
          headers: getAuthHeaders(token),
          withCredentials: true,
        }
      );

      toast?.success?.(`Moved ${fileIds.length} duplicate${fileIds.length === 1 ? '' : 's'} to Bin`);
      onCleanedRef.current?.();
      await fetchCleaner();
    } catch (err) {
      console.error('[StorageCleaner] Batch move to Bin failed:', err);
      toast?.error?.(err.response?.data?.error || 'Failed to move duplicates to Bin');
    } finally {
      setIsMovingBatch(false);
    }
  };

  const handleMoveSingleLargest = async (file) => {
    if (!file?._id) return;
    const idStr = String(file._id);

    try {
      setMovingSingleId(idStr);
      const token = getToken();
      await axios.post(
        `${API_BASE_URL}/api/files/delete-batch`,
        { fileIds: [idStr] },
        {
          headers: getAuthHeaders(token),
          withCredentials: true,
        }
      );

      toast?.success?.(`Moved "${file.originalName || file.name}" to Bin`);
      setCleanerData((prev) => ({
        ...prev,
        largestFiles: prev.largestFiles.filter((f) => String(f._id) !== idStr),
      }));
      onCleanedRef.current?.();
      await fetchCleaner();
    } catch (err) {
      console.error('[StorageCleaner] Move single file to Bin failed:', err);
      toast?.error?.(err.response?.data?.error || 'Failed to move file to Bin');
    } finally {
      setMovingSingleId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-sm select-none animate-in fade-in duration-150"
      onClick={() => !isMovingBatch && !movingSingleId && onCloseRef.current?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Smart Storage Cleaner"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
      >
        {/* Summary Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-[#0a0a0a] shrink-0">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white leading-tight">
                Smart Storage Cleaner
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 leading-snug break-words">
                {loading
                  ? 'Scanning vault for exact duplicates and large files...'
                  : cleanerData.duplicateGroups.length > 0
                  ? `${formatBytes(cleanerData.totalReclaimableBytes)} recoverable across ${cleanerData.duplicateGroups.length} duplicate ${
                      cleanerData.duplicateGroups.length === 1 ? 'group' : 'groups'
                    }`
                  : 'No duplicate files detected • Review your largest files below'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={fetchCleaner}
              disabled={loading || isMovingBatch}
              title="Rescan vault"
              aria-label="Rescan vault"
              className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onCloseRef.current?.()}
              disabled={isMovingBatch || Boolean(movingSingleId)}
              title="Close"
              aria-label="Close cleaner"
              className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs & Selection Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] shrink-0 sm:px-6">
          <div className="grid grid-cols-2 sm:flex sm:items-center sm:gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('duplicates')}
              className={`flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-4 py-3 whitespace-nowrap text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'duplicates'
                  ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                  : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              <Copy className="w-3.5 h-3.5 shrink-0" />
              <span>Exact Duplicates</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 shrink-0">
                {cleanerData.duplicateGroups.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('largest')}
              className={`flex items-center justify-center sm:justify-start gap-1.5 px-2.5 sm:px-4 py-3 whitespace-nowrap text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'largest'
                  ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                  : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span>Largest Files</span>
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 shrink-0">
                {cleanerData.largestFiles.length}
              </span>
            </button>
          </div>

          {activeTab === 'duplicates' && cleanerData.duplicateGroups.length > 0 && (
            <div className="flex items-center justify-between sm:justify-end px-4 sm:px-0 py-2 sm:py-0 border-t sm:border-t-0 border-neutral-200/80 dark:border-neutral-800/80 bg-neutral-50/70 dark:bg-neutral-900/50 sm:bg-transparent shrink-0">
              <span className="sm:hidden text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                {selectedIds.size} selected
              </span>
              <button
                type="button"
                onClick={() =>
                  selectedIds.size >= totalNonOriginalCount
                    ? setSelectedIds(new Set())
                    : applyPreselectedDuplicates(cleanerData.duplicateGroups)
                }
                className="whitespace-nowrap shrink-0 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 hover:underline cursor-pointer"
              >
                {selectedIds.size >= totalNonOriginalCount ? 'Deselect All' : 'Select Duplicates'}
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-4 sm:p-6 space-y-4 bg-neutral-50/50 dark:bg-[#0a0a0a]">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-neutral-500 dark:text-neutral-400">
              <Loader2 className="w-7 h-7 animate-spin text-emerald-500" />
              <span className="text-xs sm:text-sm font-medium">Analyzing vault metadata...</span>
            </div>
          ) : errorMsg ? (
            <div className="py-14 flex flex-col items-center justify-center text-center gap-3">
              <p className="text-sm text-red-500 font-medium">{errorMsg}</p>
              <button
                type="button"
                onClick={fetchCleaner}
                className="px-4 py-2 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs font-semibold cursor-pointer"
              >
                Retry Scan
              </button>
            </div>
          ) : activeTab === 'duplicates' ? (
            cleanerData.duplicateGroups.length === 0 ? (
              <div className="py-14 flex flex-col items-center justify-center text-center gap-2.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-neutral-900 dark:text-white">
                  Zero exact duplicates found
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm leading-relaxed">
                  Every SHA-256 verified file in your active vault is unique. Check the Largest Files tab to review big items.
                </p>
              </div>
            ) : (
              cleanerData.duplicateGroups.map((group) => (
                <div
                  key={`${group.matchType || 'sha256'}-${group.sha256 || group.normalizedName || group.fileName}-${group.size}`}
                  className="rounded-xl bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 overflow-hidden shadow-xs"
                >
                  {/* Group Card Header */}
                  <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-neutral-100 dark:border-neutral-800/80 bg-neutral-50/70 dark:bg-neutral-900/40">
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-white truncate"
                        title={group.fileName}
                      >
                        {group.fileName}
                      </p>
                      <div className="flex items-center gap-2 flex-wrap mt-0.5">
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {formatBytes(group.size)} per file • {group.count} copies
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${
                            group.matchType === 'name_size'
                              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                              : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          }`}
                        >
                          {group.matchType === 'name_size' ? 'Exact Name & Size' : 'SHA-256 Verified'}
                        </span>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                      Save {formatBytes(group.reclaimableBytes)}
                    </span>
                  </div>

                  {/* Copies List (Oldest = Original Keep) */}
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                    {(group.copies || []).map((copy, idx) => {
                      const isOriginal = idx === 0;
                      const idStr = String(copy._id);
                      const isChecked = selectedIds.has(idStr);

                      return (
                        <div
                          key={idStr}
                          onClick={() => toggleCopySelection(idStr)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleCopySelection(idStr);
                            }
                          }}
                          className={`flex items-center justify-between gap-3 px-4 py-2.5 cursor-pointer transition-colors ${
                            isChecked
                              ? 'bg-emerald-500/5 dark:bg-emerald-500/10'
                              : 'hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span
                              className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                isChecked
                                  ? 'bg-emerald-500 border-emerald-500 text-white'
                                  : 'border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900'
                              }`}
                            >
                              {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate max-w-[240px] sm:max-w-[340px]"
                                  title={copy.originalName}
                                >
                                  {copy.originalName}
                                </span>
                                {isOriginal && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 shrink-0">
                                    Original (Keep)
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] text-neutral-500 dark:text-neutral-400">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800/90 text-neutral-700 dark:text-neutral-300 border border-neutral-200/80 dark:border-neutral-700/70 max-w-full truncate">
                                  <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                                  <span className="truncate">{copy.folderPath || copy.folderName || 'Home'}</span>
                                </span>
                                <span>• Uploaded {formatDate(copy.uploadedAt)}</span>
                              </div>
                            </div>
                          </div>

                          <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 shrink-0">
                            {formatBytes(copy.size)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )
          ) : cleanerData.largestFiles.length === 0 ? (
            <div className="py-14 flex flex-col items-center justify-center text-center gap-2 text-neutral-500 dark:text-neutral-400">
              <FileText className="w-8 h-8 opacity-50" />
              <p className="text-sm font-medium">No active files found in your vault.</p>
            </div>
          ) : (
            <div className="rounded-xl bg-white dark:bg-[#141414] border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800/80 overflow-hidden">
              {cleanerData.largestFiles.map((file, idx) => {
                const idStr = String(file._id);
                const isBusy = movingSingleId === idStr;

                return (
                  <div
                    key={idStr}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="w-6 text-center text-xs font-mono font-semibold text-neutral-400 dark:text-neutral-500 shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-xs sm:text-sm font-medium text-neutral-900 dark:text-white truncate"
                          title={file.originalName || file.name}
                        >
                          {file.originalName || file.name}
                        </p>
                        <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] text-neutral-500 dark:text-neutral-400">
                          <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                            {formatBytes(file.size)}
                          </span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800/90 text-neutral-700 dark:text-neutral-300 border border-neutral-200/80 dark:border-neutral-700/70 max-w-[220px] truncate">
                            <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                            <span className="truncate">{file.folderPath || file.folderName || 'Home'}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy || isMovingBatch}
                      onClick={() => handleMoveSingleLargest(file)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span className="hidden xs:inline sm:inline">Move to Bin</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-6 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] shrink-0">
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Items moved to Bin stay recoverable for 30 days before permanent deletion.
          </p>

          {activeTab === 'duplicates' && cleanerData.duplicateGroups.length > 0 && (
            <button
              type="button"
              disabled={selectedIds.size === 0 || isMovingBatch}
              onClick={handleMoveSelectedDuplicates}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isMovingBatch ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Moving to Bin...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>Move Selected to Bin (Free {formatBytes(selectedDuplicateBytes)})</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const MemoizedStorageCleanerModal = React.memo(
  StorageCleanerModal,
  (prev, next) => prev.isOpen === next.isOpen
);

export default MemoizedStorageCleanerModal;
