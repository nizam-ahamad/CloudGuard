import React from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { Settings, Folder, Clock, Image, Smartphone } from 'lucide-react';
import { SidebarUpgradeCard } from './TrialBanner';
import { isInstalledAppEnvironment } from '../utils/appInstallDetect';

export default function Sidebar({ user, isCollapsed = false, onClose, setShowSettings, setActiveTab, setCurrentFolder }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const isSettingsActive = 
    location.pathname === '/dashboard' && searchParams.get('view') === 'settings';

  const handleOpenSettings = () => {
    if (typeof setShowSettings === 'function') {
      setShowSettings(true);
    }
    if (typeof onClose === 'function') {
      onClose();
    }
    navigate('/dashboard?view=settings');
  };

  const handleNavClick = (tab) => {
    if (typeof setShowSettings === 'function') {
      setShowSettings(false);
    }
    if (typeof onClose === 'function') {
      onClose();
    }

    if (tab === 'files') {
      if (typeof setCurrentFolder === 'function') {
        setCurrentFolder(null);
      }
      if (typeof setActiveTab === 'function') {
        setActiveTab('files');
      }
      navigate('/dashboard');
    } else if (tab === 'recent') {
      if (typeof setActiveTab === 'function') {
        setActiveTab('recent');
      }
      navigate('/dashboard?tab=recent');
    } else if (tab === 'photos') {
      navigate('/dashboard/photos');
    } else if (tab === 'bin') {
      navigate('/dashboard?view=bin');
    }
  };

  const isFilesActive = 
    location.pathname === '/dashboard' && !searchParams.get('view') && searchParams.get('tab') !== 'recent' && searchParams.get('tab') !== 'bin';
  const isRecentActive = 
    location.pathname === '/dashboard' && !searchParams.get('view') && searchParams.get('tab') === 'recent';
  const isBinActive = 
    location.pathname === '/dashboard' && (searchParams.get('view') === 'bin' || searchParams.get('tab') === 'bin');
  const isPhotosActive = 
    location.pathname === '/dashboard/photos';

  return (
    <aside className="w-full flex flex-col h-full">
      <nav className="flex flex-col space-y-1">
        {/* My Files Button */}
        <button
          type="button"
          onClick={() => handleNavClick('files')}
          className={`group relative w-full flex items-center h-12 rounded-full font-bold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
            isFilesActive
              ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
              : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
          }`}
        >
          <div className="min-w-[3rem] flex justify-center items-center">
            <span className="material-symbols-outlined shrink-0" data-weight={isFilesActive ? 'fill' : ''}>
              folder_open
            </span>
          </div>
          <span
            className={`font-semibold font-body-md text-body-md overflow-hidden whitespace-nowrap transition-all duration-300 ${
              isCollapsed ? 'w-0 opacity-0' : 'w-32 opacity-100'
            }`}
          >
            My Files
          </span>
          {isCollapsed && (
            <div className="absolute left-full ml-4 px-3 py-1 bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 text-neutral-800 dark:text-[#e3e3e3] rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
              My Files
            </div>
          )}
        </button>

        {/* Photos Button */}
        <button
          type="button"
          onClick={() => handleNavClick('photos')}
          className={`group relative w-full flex items-center h-12 rounded-full font-bold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
            isPhotosActive
              ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
              : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
          }`}
        >
          <div className="min-w-[3rem] flex justify-center items-center">
            <span className="material-symbols-outlined shrink-0" data-weight={isPhotosActive ? 'fill' : ''}>
              photo_library
            </span>
          </div>
          <span
            className={`font-semibold font-body-md text-body-md overflow-hidden whitespace-nowrap transition-all duration-300 ${
              isCollapsed ? 'w-0 opacity-0' : 'w-32 opacity-100'
            }`}
          >
            Photos
          </span>
          {isCollapsed && (
            <div className="absolute left-full ml-4 px-3 py-1 bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 text-neutral-800 dark:text-[#e3e3e3] rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
              Photos
            </div>
          )}
        </button>

        {/* Recent Button */}
        <button
          type="button"
          onClick={() => handleNavClick('recent')}
          className={`group relative w-full flex items-center h-12 rounded-full font-bold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
            isRecentActive
              ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
              : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
          }`}
        >
          <div className="min-w-[3rem] flex justify-center items-center">
            <span className="material-symbols-outlined shrink-0" data-weight={isRecentActive ? 'fill' : ''}>
              history
            </span>
          </div>
          <span
            className={`font-semibold font-body-md text-body-md overflow-hidden whitespace-nowrap transition-all duration-300 ${
              isCollapsed ? 'w-0 opacity-0' : 'w-32 opacity-100'
            }`}
          >
            Recent
          </span>
          {isCollapsed && (
            <div className="absolute left-full ml-4 px-3 py-1 bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 text-neutral-800 dark:text-[#e3e3e3] rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
              Recent
            </div>
          )}
        </button>

        {/* Bin Button */}
        <button
          type="button"
          onClick={() => handleNavClick('bin')}
          className={`group relative w-full flex items-center h-12 rounded-full font-bold cursor-pointer active:opacity-80 transition-colors duration-200 text-left ${
            isBinActive
              ? 'text-secondary bg-surface-container-low dark:bg-[#282a2c] dark:text-[#e3e3e3]'
              : 'text-on-surface-variant dark:text-[#c4c7c5] hover:text-on-surface hover:bg-surface-container-high dark:hover:bg-[#333538] dark:hover:text-[#e3e3e3]'
          }`}
        >
          <div className="min-w-[3rem] flex justify-center items-center">
            <span className="material-symbols-outlined shrink-0" data-weight={isBinActive ? 'fill' : ''}>
              delete
            </span>
          </div>
          <span
            className={`font-semibold font-body-md text-body-md overflow-hidden whitespace-nowrap transition-all duration-300 ${
              isCollapsed ? 'w-0 opacity-0' : 'w-32 opacity-100'
            }`}
          >
            Bin
          </span>
          {isCollapsed && (
            <div className="absolute left-full ml-4 px-3 py-1 bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 text-neutral-800 dark:text-[#e3e3e3] rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
              Bin
            </div>
          )}
        </button>
      </nav>

      {/* Persistent Sidebar Upgrade Card for Free/Trial users */}
      <SidebarUpgradeCard user={user} isCollapsed={isCollapsed} />

      {/* Bottom Settings Button in Sidebar */}
      <div className="mt-auto pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-1">
        {!isInstalledAppEnvironment() && (
          <button
            type="button"
            onClick={() => {
              if (typeof onClose === 'function') onClose();
              navigate('/download');
            }}
            className="group relative flex items-center w-full h-12 rounded-full font-medium transition-colors cursor-pointer text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800/60 hover:text-neutral-900 dark:hover:text-white"
          >
            <div className="min-w-[3rem] flex justify-center items-center">
              <Smartphone className="w-4 h-4 shrink-0" />
            </div>
            <span
              className={`font-semibold font-body-md text-body-md overflow-hidden whitespace-nowrap transition-all duration-300 ${
                isCollapsed ? 'w-0 opacity-0' : 'opacity-100'
              }`}
            >
              Get Mobile App
            </span>
            {!isCollapsed && (
              <span className="hidden md:inline-flex ml-auto mr-3 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                APK / iOS
              </span>
            )}
          </button>
        )}
        <button
          type="button"
          onClick={handleOpenSettings}
          className={`group relative flex items-center w-full h-12 rounded-full font-medium transition-colors cursor-pointer ${
            isSettingsActive
              ? 'bg-surface-container-low dark:bg-[#282a2c] text-neutral-900 dark:text-white font-semibold'
              : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800/60 hover:text-neutral-900 dark:hover:text-white'
          }`}
        >
          <div className="min-w-[3rem] flex justify-center items-center">
            <span className="material-symbols-outlined shrink-0" data-weight={isSettingsActive ? 'fill' : ''}>settings</span>
          </div>
          <span
            className={`font-semibold font-body-md text-body-md overflow-hidden whitespace-nowrap transition-all duration-300 ${
              isCollapsed ? 'w-0 opacity-0' : 'w-32 opacity-100'
            }`}
          >
            Settings
          </span>
          {isCollapsed && (
            <div className="absolute left-full ml-4 px-3 py-1 bg-white dark:bg-[#1e1f20] border border-neutral-200 dark:border-zinc-800 text-neutral-800 dark:text-[#e3e3e3] rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-50">
              Settings
            </div>
          )}
        </button>
      </div>
    </aside>
  );
}
