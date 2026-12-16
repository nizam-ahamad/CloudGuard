import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { Bell, Folder, FileText, CheckCheck } from 'lucide-react';
import { API_BASE_URL } from '../config';
import { useToast } from './ToastContext';

const NotificationContext = createContext(null);

function getNotificationRequestConfig() {
  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  const hasValidToken =
    token && token !== 'null' && token !== 'undefined' && token !== 'cookie-session';

  return {
    ...(hasValidToken ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    withCredentials: true,
  };
}

function isPublicOrAuthPath(pathname = '') {
  return (
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/auth') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/signup') ||
    pathname.startsWith('/reset-password')
  );
}

function hasActiveClientSession() {
  if (typeof window === 'undefined') return false;
  if (isPublicOrAuthPath(window.location.pathname)) return false;
  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  const hasValidToken = Boolean(
    token && token !== 'null' && token !== 'undefined' && token !== 'cookie-session'
  );
  return hasValidToken || localStorage.getItem('cg_session_active') === '1';
}

function formatRelativeTime(dateInput) {
  if (!dateInput) return '';
  const ts = new Date(dateInput).getTime();
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

export const NotificationProvider = ({ children }) => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const seenToastIdsRef = useRef(new Set());
  const toast = useToast();

  const clearNotifications = useCallback(() => {
    setNotifications([]);
    setUnreadCount(0);
    seenToastIdsRef.current.clear();
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!hasActiveClientSession()) {
      clearNotifications();
      return;
    }

    try {
      setIsLoading(true);
      const res = await axios.get(`${API_BASE_URL}/api/notifications`, getNotificationRequestConfig());

      const list = Array.isArray(res.data?.notifications) ? res.data.notifications : [];
      const count =
        typeof res.data?.unreadCount === 'number'
          ? res.data.unreadCount
          : list.filter((item) => !item.isRead).length;

      setNotifications(list);
      setUnreadCount(count);

      const freshUntoasted = list.filter(
        (n) => n && n.toastShown === false && !seenToastIdsRef.current.has(String(n._id))
      );

      if (freshUntoasted.length > 0) {
        freshUntoasted.forEach((n) => seenToastIdsRef.current.add(String(n._id)));

        axios
          .patch(`${API_BASE_URL}/api/notifications/mark-toasted`, {}, getNotificationRequestConfig())
          .catch(() => {});

        const first = freshUntoasted[0];
        const extra = freshUntoasted.length - 1;
        const message =
          extra === 0
            ? `${first.senderName} shared ${first.itemType} "${first.itemName}" with you`
            : `${first.senderName} shared "${first.itemName}" and ${extra} more item(s) with you`;

        toast?.info?.(message);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('cloudguard:shares-updated'));
        }
      }
    } catch (err) {
      if (err?.response?.status === 401) {
        clearNotifications();
      }
    } finally {
      setIsLoading(false);
    }
  }, [clearNotifications, toast]);

  const markAsRead = useCallback(async (notificationId) => {
    if (!notificationId) return;
    const idStr = String(notificationId);

    setNotifications((prev) => {
      const target = prev.find((n) => String(n._id) === idStr);
      if (target && !target.isRead) {
        setUnreadCount((c) => Math.max(0, c - 1));
      }
      return prev.map((n) =>
        String(n._id) === idStr ? { ...n, isRead: true, toastShown: true } : n
      );
    });

    if (!hasActiveClientSession()) return;
    try {
      await axios.patch(
        `${API_BASE_URL}/api/notifications/${idStr}/read`,
        {},
        getNotificationRequestConfig()
      );
    } catch (err) {
      console.warn('Failed to mark notification read:', err?.message || err);
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true, toastShown: true })));
    setUnreadCount(0);

    if (!hasActiveClientSession()) return;
    try {
      await axios.patch(
        `${API_BASE_URL}/api/notifications/read-all`,
        {},
        getNotificationRequestConfig()
      );
    } catch (err) {
      console.warn('Failed to mark all notifications read:', err?.message || err);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();

    const handleFocus = () => {
      fetchNotifications();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchNotifications();
      }
    };
    const handleAuthOrStorageChanged = () => {
      if (hasActiveClientSession()) {
        fetchNotifications();
      } else {
        clearNotifications();
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchNotifications();
      }
    }, 15000);

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('cloudguard:auth-changed', handleAuthOrStorageChanged);
    window.addEventListener('storage', handleAuthOrStorageChanged);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('cloudguard:auth-changed', handleAuthOrStorageChanged);
      window.removeEventListener('storage', handleAuthOrStorageChanged);
    };
  }, [fetchNotifications, clearNotifications]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        isLoading,
        fetchNotifications,
        refreshNotifications: fetchNotifications,
        clearNotifications,
        markAsRead,
        markAllAsRead,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  return (
    context || {
      notifications: [],
      unreadCount: 0,
      isLoading: false,
      fetchNotifications: async () => {},
      refreshNotifications: async () => {},
      clearNotifications: () => {},
      markAsRead: async () => {},
      markAllAsRead: async () => {},
    }
  );
};

export const NotificationFeedList = ({ onNavigateToShared, onItemClick }) => {
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const unreadNotifications = notifications.filter((n) => !n.isRead);

  if (unreadNotifications.length === 0) return null;

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-neutral-100 dark:border-zinc-800 bg-neutral-50/70 dark:bg-[#18191b]">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-700 dark:text-zinc-200">
            Notifications
          </span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              {unreadCount}
            </span>
          )}
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              markAllAsRead();
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      <div className="max-h-60 overflow-y-auto overscroll-y-contain divide-y divide-neutral-100 dark:divide-zinc-800/70">
        {unreadNotifications.map((n) => {
          const isFolder = n.itemType === 'folder';
          return (
            <button
              key={n._id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                markAsRead(n._id);
                if (typeof onNavigateToShared === 'function') {
                  onNavigateToShared(n);
                }
                if (typeof onItemClick === 'function') {
                  onItemClick(n);
                }
              }}
              className="w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 hover:bg-neutral-50 dark:hover:bg-zinc-800/60 transition-colors cursor-pointer bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06]"
            >
              <div className="w-7 h-7 rounded-lg bg-neutral-100 dark:bg-zinc-800 flex items-center justify-center shrink-0 mt-0.5">
                {isFolder ? (
                  <Folder className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs text-neutral-800 dark:text-zinc-200 leading-snug break-words">
                  <span className="font-semibold text-neutral-900 dark:text-white">{n.senderName}</span>{' '}
                  shared {n.itemType}{' '}
                  <span className="font-medium text-neutral-900 dark:text-white">"{n.itemName}"</span>
                </p>
                <p className="text-[10px] text-neutral-400 dark:text-zinc-500 mt-0.5">
                  {formatRelativeTime(n.createdAt)}
                </p>
              </div>

              <span
                className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1.5"
                aria-label="Unread"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const DesktopHeaderNotificationButton = ({ onNavigateToShared }) => {
  const { unreadCount } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (unreadCount === 0) {
      setIsOpen(false);
    }
  }, [unreadCount]);

  useEffect(() => {
    const handleClose = () => setIsOpen(false);
    window.addEventListener('cloudguard:upload-tray-opened', handleClose);
    window.addEventListener('cloudguard:download-tray-opened', handleClose);
    window.addEventListener('cloudguard:user-menu-opened', handleClose);
    window.addEventListener('cloudguard:close-all-trays', handleClose);
    return () => {
      window.removeEventListener('cloudguard:upload-tray-opened', handleClose);
      window.removeEventListener('cloudguard:download-tray-opened', handleClose);
      window.removeEventListener('cloudguard:user-menu-opened', handleClose);
      window.removeEventListener('cloudguard:close-all-trays', handleClose);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  if (unreadCount === 0) return null;

  const toggleOpen = (e) => {
    e.stopPropagation();
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        window.dispatchEvent(new CustomEvent('cloudguard:notification-tray-opened'));
      }
      return next;
    });
  };

  return (
    <div ref={containerRef} className="hidden sm:inline-block relative">
      <button
        type="button"
        onClick={toggleOpen}
        title="Notifications"
        aria-label="Notifications"
        className="relative p-1.5 sm:p-2 rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white shadow-sm">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-full mt-2 w-80 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden z-50 select-none"
        >
          <NotificationFeedList
            onNavigateToShared={onNavigateToShared}
            onItemClick={() => setIsOpen(false)}
          />
        </div>
      )}
    </div>
  );
};
