// src/components/Navbar.jsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  GraduationCap,
  Presentation,
  ShieldCheck,
  Bell,
  Bot,
  Info,
  FileText,
  Search,
  ChevronDown,
  X,
  LogOut,
  Lock,
  Sun,
  Moon,
  WifiOff,
  Trash2,
} from 'lucide-react';
import StreakBadge from './student/StreakBadge';
import CrushDeleteButton from './CrushDeleteButton';
import { getCachedMaterials } from '../services/dbClient';
import { getStudentCodeForUser } from '../services/authService';
import { listTeacherPlaylists } from '../services/playlistClient';
import {
  getOfflineSyncState,
  subscribeOfflineSync,
} from '../services/offlineSyncQueue';

const ROLE_META = {
  student: {
    label: 'Student',
    badgeSubtitle: 'Student • Fall Cohort',
    defaultName: 'Alex Liu',
    initials: 'AL',
    icon: GraduationCap,
  },
  teacher: {
    label: 'Teacher',
    badgeSubtitle: 'Teacher • Faculty Access',
    defaultName: 'Dr. Aris Thorne',
    initials: 'AT',
    icon: Presentation,
  },
  admin: {
    label: 'Admin',
    badgeSubtitle: 'Admin • System Access',
    defaultName: 'Sarah Jenkins',
    initials: 'SJ',
    icon: ShieldCheck,
  },
};

const EMPTY_NOTIFICATIONS = [];

function filterNotificationsForUser(list, userId, roleKey) {
  if (!Array.isArray(list)) return [];
  return list.filter((n) => {
    if (!n) return false;
    const nRole = n.targetRole || n.role;
    if (nRole && nRole !== 'all' && nRole !== roleKey) return false;
    if (!nRole && roleKey !== 'student') return false;
    const recip = n.recipientId || n.studentId;
    if (userId && recip && recip !== userId) return false;
    return true;
  });
}

export default function Navbar({
  currentRole = 'student',
  onHeightChange,
  onSignOut,
  notepadOpen = false,
  notepadOriginId = null,
  hasActiveNoteDraft = false,
  onToggleNotepad,
  onSelectNotification,
  aiTier = { tier: 'cloud', label: 'Cloud AI: Ready' },
  aiQuota = { used: 0, limit: 25 },
  user = null,
  courseOptions = [],
  selectedCourseId = '',
  onSelectCourse,
  searchQuery = '',
  onSearchChange,
  streakDays = 0,
  streakActiveDates,
  longestStreak,
  streakConsistency,
  theme = 'dark',
  onToggleTheme,
  serverNotifications = EMPTY_NOTIFICATIONS,
  onMarkNotificationsRead,
  onDeleteNotification,
  onClearReadNotifications,
  onSelectSearchResult,
}) {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [syncState, setSyncState] = useState(() => getOfflineSyncState());
  const activeRoleKey = user?.role ?? currentRole ?? 'student';
  const activeUserId = user?.sub ?? user?.id ?? null;
  const showGlobalSearch = activeRoleKey === 'student' || activeRoleKey === 'teacher';

  useEffect(() => {
    setSyncState(getOfflineSyncState());
    return subscribeOfflineSync((next) => setSyncState(next));
  }, []);

  const [notifications, setNotifications] = useState(() =>
    filterNotificationsForUser(serverNotifications, activeUserId, activeRoleKey)
  );
  const lastNotifSyncKeyRef = useRef('');

  useEffect(() => {
    const filtered = filterNotificationsForUser(
      serverNotifications,
      activeUserId,
      activeRoleKey
    );
    const syncKey = `${activeUserId || ''}::${activeRoleKey}::${filtered
      .map((n) => `${n.id}:${Boolean(n.read)}`)
      .join('|')}`;
    if (syncKey === lastNotifSyncKeyRef.current) return;
    lastNotifSyncKeyRef.current = syncKey;
    setNotifications(filtered);
  }, [serverNotifications, activeUserId, activeRoleKey]);

  const profileMenuRef = useRef(null);
  const notificationsRef = useRef(null);
  const searchInputRef = useRef(null);

  const activeRoleMeta = ROLE_META[activeRoleKey] || ROLE_META.student;
  const RoleIcon = activeRoleMeta.icon;

  const displayName = user?.name ?? activeRoleMeta.defaultName ?? 'User';
  const displayInitials =
    user?.initials ??
    (displayName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || activeRoleMeta.initials);
  const displaySubtitle = activeRoleMeta.badgeSubtitle;
  const studentCode =
    activeRoleKey === 'student'
      ? user?.studentCode || getStudentCodeForUser(activeUserId) || ''
      : '';

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    onMarkNotificationsRead?.(null);
  };

  const handleDeleteNotificationItem = (notifId) => {
    setNotifications((prev) => prev.filter((n) => n.id !== notifId));
    onDeleteNotification?.(notifId);
  };

  const handleClearReadNotifications = () => {
    setNotifications((prev) => prev.filter((n) => !n.read));
    onClearReadNotifications?.();
  };

  const handleNotificationClick = (item) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
    );
    onMarkNotificationsRead?.(item.id);
    setShowNotifications(false);
    onSelectNotification?.(item);
  };

  const unreadCount = notifications.filter((n) => !n.read).length;
  const readCount = notifications.filter((n) => n.read).length;

  const searchContainerRef = useRef(null);
  const liveSearchResults = useMemo(() => {
    const q = String(searchQuery || '').trim().toLowerCase();
    if (!q) return [];
    const results = [];
    const seen = new Set();
    const safeCourseList = Array.isArray(courseOptions) ? courseOptions.filter(Boolean) : [];
    const storeSnapshot = listTeacherPlaylists();
    const playlists =
      safeCourseList.length > 0
        ? safeCourseList
        : Array.isArray(storeSnapshot?.playlists)
        ? storeSnapshot.playlists
        : [];
    const storeItems = Array.isArray(storeSnapshot?.items) ? storeSnapshot.items : [];

    for (const course of playlists) {
      const cid = course.id || course._id;
      const cTitle = course.title || 'Course';
      if (cTitle.toLowerCase().includes(q) && !seen.has(`course:${cid}`)) {
        seen.add(`course:${cid}`);
        results.push({ id: `course:${cid}`, type: 'Course', title: cTitle, subtitle: 'Enrolled Course', courseId: cid });
      }
      for (const mod of course.modules || []) {
        const mTitle = `${mod.number ? `${mod.number} ` : ''}${mod.title || 'Module'}`.trim();
        if (mTitle.toLowerCase().includes(q) && !seen.has(`mod:${cid}:${mod.id}`)) {
          seen.add(`mod:${cid}:${mod.id}`);
          results.push({ id: `mod:${cid}:${mod.id}`, type: 'Module', title: mTitle, subtitle: cTitle, courseId: cid, moduleId: mod.id });
        }
      }
      const courseItems =
        Array.isArray(course.items) && course.items.length > 0
          ? course.items
          : storeItems.filter((it) => (it.playlist_id || it.playlistId) === cid);
      for (const item of courseItems) {
        const lTitle = `${item.code ? `${item.code} • ` : ''}${item.title || 'Lecture'}`;
        if (lTitle.toLowerCase().includes(q) && !seen.has(`lec:${cid}:${item.id}`)) {
          seen.add(`lec:${cid}:${item.id}`);
          results.push({ id: `lec:${cid}:${item.id}`, type: 'Lecture', title: lTitle, subtitle: cTitle, courseId: cid, lectureId: item.id });
        }
        for (const pdf of item.attachedPdfs || []) {
          const pTitle = pdf.title || 'Lecture PDF';
          if (pTitle.toLowerCase().includes(q) && !seen.has(`pdf:${pdf.id || pTitle}`)) {
            seen.add(`pdf:${pdf.id || pTitle}`);
            results.push({ id: `pdf:${pdf.id || pTitle}`, type: 'PDF', title: pTitle, subtitle: `${cTitle} • ${item.title || 'Lecture'}`, courseId: cid, pdfId: pdf.id });
          }
        }
      }
    }

    for (const mat of getCachedMaterials()) {
      const matId = mat._id || mat.id;
      const matTitle = mat.title || 'Reference PDF';
      if (matTitle.toLowerCase().includes(q) && !seen.has(`pdf:${matId}`)) {
        seen.add(`pdf:${matId}`);
        results.push({ id: `pdf:${matId}`, type: 'PDF', title: matTitle, subtitle: mat.subject || 'Course PDF', pdfId: matId });
      }
    }
    return results.slice(0, 8);
  }, [searchQuery, courseOptions]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowProfileMenu(false);
        setShowNotifications(false);
        setMobileSearchOpen(false);
        setSearchFocused(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (!showGlobalSearch) return;
        e.preventDefault();
        setSearchFocused(true);
        searchInputRef.current?.focus();
      }
    };

    const handleClickOutside = (e) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setShowProfileMenu(false);
      }
      if (notificationsRef.current && !notificationsRef.current.contains(e.target)) {
        setShowNotifications(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setSearchFocused(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [showGlobalSearch]);

  const headerRef = useRef(null);
  useEffect(() => {
    const header = headerRef.current;
    if (!header || !onHeightChange) return undefined;
    const measure = () => onHeightChange(header.offsetHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    return () => observer.disconnect();
  }, [onHeightChange, mobileSearchOpen]);

  const safeCourses = Array.isArray(courseOptions) ? courseOptions.filter(Boolean) : [];

  return (
    <header ref={headerRef} className="sticky top-0 z-40 shrink-0 bg-white/95 dark:bg-[#090d16]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-7xl mx-auto px-2 sm:px-6">
        <div className="flex items-center justify-between h-14 gap-1.5 sm:gap-3">
          {/* Left: Brand Mark + Course Context Switcher */}
          <div className="flex items-center gap-1.5 min-w-0 sm:gap-2">
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="w-8 h-8 rounded-xl bg-indigo-500 flex items-center justify-center text-white shadow-sm shadow-indigo-500/20">
                <Bot className="w-4 h-4" />
              </div>
              <span className="font-extrabold text-base sm:text-lg tracking-tight text-slate-900 dark:text-slate-100">
                cognira<span className="text-indigo-500 dark:text-indigo-400">AI</span>
              </span>
            </div>

            {activeRoleKey === 'student' && safeCourses.length > 0 && (
              <>
                <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
                <div className="relative hidden min-w-0 sm:block">
                  <select
                    aria-label="Active Course Context"
                    value={selectedCourseId || ''}
                    onChange={(e) => onSelectCourse?.(e.target.value)}
                    className="w-full max-w-40 truncate appearance-none bg-slate-100 dark:bg-slate-900/90 hover:bg-slate-200/70 dark:hover:bg-slate-800/90 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold rounded-xl pl-3 pr-7 py-1.5 focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                  >
                    <option value="">All Courses</option>
                    {safeCourses.map((course) => (
                      <option key={course.id || course._id} value={course.id || course._id}>
                        {course.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                </div>
              </>
            )}
          </div>

          {/* Center: Global Command Search (Desktop — Student & Teacher only) */}
          {showGlobalSearch ? (
            <div className="flex-1 min-w-0 max-w-md hidden md:flex items-center" ref={searchContainerRef}>
            <div className="relative w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchFocused(true);
                  onSearchChange?.(e.target.value);
                }}
                placeholder="Search modules, PDFs..."
                aria-label="Global command search"
                className="w-full pl-9 pr-14 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 transition-colors"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    onSearchChange?.('');
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                  ⌘K
                </kbd>
              )}

              {searchFocused && searchQuery.trim() && (
                <div
                  data-testid="global-search-dropdown"
                  className="absolute left-0 right-0 mt-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden z-50"
                >
                  {liveSearchResults.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      No matching courses, modules, lectures, or PDFs.
                    </div>
                  ) : (
                    <div className="max-h-[min(18rem,55dvh)] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
                      {liveSearchResults.map((res) => (
                        <button
                          key={res.id}
                          type="button"
                          onClick={() => {
                            setSearchFocused(false);
                            onSelectSearchResult?.(res);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {res.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {res.subtitle}
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold shrink-0">
                            {res.type}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          ) : (
            <div className="flex-1 hidden md:block" />
          )}

          {/* Right: Streak Pill, Notes Trigger, Notification Bell, Locked Profile */}
          <div className="flex items-center gap-1 shrink-0 sm:gap-2">
            {showGlobalSearch && (
              <button
                type="button"
                onClick={() => setMobileSearchOpen((prev) => !prev)}
                aria-label="Toggle search"
                className="md:hidden p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
              >
                {mobileSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
              </button>
            )}

            {!syncState.isOnline && (
              <span
                data-testid="navbar-offline-icon"
                title={
                  syncState.queuedCount > 0
                    ? `Offline — ${syncState.queuedCount} change(s) saved locally and will sync silently when online`
                    : 'Offline — changes saved locally'
                }
                aria-label="Offline mode"
                className="hidden sm:inline-flex items-center justify-center p-1.5 rounded-lg text-amber-500 dark:text-amber-400"
              >
                <WifiOff className="w-3.5 h-3.5" />
              </span>
            )}

            {activeRoleKey === 'student' && (
              <StreakBadge streakDays={streakDays} activeDates={streakActiveDates || []}
                longestStreak={longestStreak} consistency30dPct={streakConsistency}
                className="hidden sm:inline-flex" />
            )}

            {activeRoleKey === 'student' && (
              <button
                type="button"
                onClick={(e) =>
                  onToggleNotepad?.('navbar-notes', e.currentTarget.getBoundingClientRect())
                }
                title="Toggle Study Notes"
                aria-expanded={notepadOpen && notepadOriginId === 'navbar-notes'}
                className={`relative inline-flex items-center gap-1.5 px-2 py-1.5 sm:px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                  notepadOpen
                    ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-300'
                    : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Notes</span>
                {!notepadOpen && hasActiveNoteDraft && notepadOriginId === 'navbar-notes' && (
                  <span aria-label="Active note draft" className="w-2 h-2 rounded-full bg-indigo-500 dark:bg-indigo-400" />
                )}
              </button>
            )}

            {/* Notification Bell with Sticky Header & Scrollable List */}
            <div className="sm:relative" ref={notificationsRef}>
              <button
                type="button"
                onClick={() => {
                  setShowNotifications((prev) => !prev);
                  setShowProfileMenu(false);
                }}
                aria-label="Notifications"
                aria-expanded={showNotifications}
                className="relative p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span
                    data-testid="notification-unread-badge"
                    className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-indigo-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-[#090d16]"
                  >
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 max-sm:inset-x-2 max-sm:top-full max-sm:w-auto max-sm:max-w-none max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50">
                  <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 gap-2">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
                    </span>
                    <div className="flex items-center gap-3">
                      {readCount > 0 && (
                        <button
                          type="button"
                          onClick={handleClearReadNotifications}
                          className="text-xs font-medium text-rose-500 hover:text-rose-400 cursor-pointer"
                        >
                          Clear Read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={markAllRead}
                        disabled={unreadCount === 0}
                        className={`text-xs font-medium transition-colors ${
                          unreadCount === 0
                            ? 'text-slate-400 dark:text-slate-500 opacity-50 cursor-not-allowed'
                            : 'text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 cursor-pointer'
                        }`}
                      >
                        Mark all read
                      </button>
                    </div>
                  </div>
                  <div
                    data-testid="notifications-scroll-list"
                    className="max-h-72 overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800/80"
                  >
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        No new notifications
                      </div>
                    ) : (
                      notifications.map((item) => {
                      const isUnread = !item.read;
                      return (
                        <div
                          key={item.id}
                          data-crush-source
                          className={`flex items-start justify-between gap-2 p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                            isUnread ? 'bg-indigo-50/70 dark:bg-indigo-500/10' : 'bg-transparent'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleNotificationClick(item)}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {isUnread && (
                                  <span
                                    aria-label="Unread notification"
                                    className="w-2 h-2 rounded-full bg-indigo-500 dark:bg-indigo-400 shrink-0"
                                  />
                                )}
                                <p
                                  className={`text-xs font-semibold truncate ${
                                    isUnread
                                      ? 'text-slate-900 dark:text-slate-100'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {item.title}
                                </p>
                              </div>
                              <span className="text-[10px] text-slate-400 shrink-0">{item.time}</span>
                            </div>
                            <p
                              className={`text-xs mt-1 break-words ${
                                isUnread
                                  ? 'text-slate-700 dark:text-slate-300'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {item.desc}
                            </p>
                          </button>
                          {!isUnread && (
                            <CrushDeleteButton
                              previewTitle={item.title}
                              aria-label={`Delete notification ${item.title}`}
                              onDelete={(e) => {
                                e.stopPropagation();
                                handleDeleteNotificationItem(item.id);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </CrushDeleteButton>
                          )}
                        </div>
                      );
                    })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Locked User Profile & Appearance / Sign Out Menu (z-50) */}
            <div className="relative pl-2 border-l border-slate-200 dark:border-slate-800" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu((prev) => !prev);
                  setShowNotifications(false);
                }}
                aria-expanded={showProfileMenu}
                aria-haspopup="menu"
                aria-label="User profile menu"
                className="flex items-center gap-2.5 p-1 pr-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-indigo-500/15 dark:bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-700 dark:text-indigo-300 text-xs font-bold shrink-0">
                  {displayInitials}
                </div>
                <div className="hidden min-w-0 max-w-40 xl:block text-left">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100 leading-none">
                      {displayName}
                    </p>
                    {studentCode && (
                      <span
                        data-testid="navbar-student-code"
                        className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 leading-none"
                      >
                        {studentCode}
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                    {displaySubtitle}
                  </p>
                </div>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 hidden sm:block transition-transform ${
                    showProfileMenu ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showProfileMenu && (
                <div
                  role="menu"
                  aria-label="Account profile menu"
                  className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-5rem)] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-3 z-50 space-y-3"
                >
                  {/* Identity */}
                  <div className="flex items-center gap-2.5 px-2 py-1">
                    <div className="w-9 h-9 rounded-full bg-indigo-500/15 dark:bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-700 dark:text-indigo-300 text-xs font-bold shrink-0">
                      {displayInitials}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {displayName}
                      </p>
                      {studentCode && (
                        <p className="text-[10px] font-mono font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                          ID: {studentCode}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {user?.email ?? displaySubtitle}
                      </p>
                    </div>
                  </div>

                  {/* Authenticated Role Badge */}
                  <div className="px-2.5 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                      <RoleIcon className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                      <span>{activeRoleMeta.label} Role</span>
                    </div>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 text-[10px] font-semibold text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                      <Lock className="w-2.5 h-2.5 text-indigo-500 dark:text-indigo-400" />
                      <span>Verified</span>
                    </span>
                  </div>

                  {/* Appearance Toggle (Between Role Badge and System & AI Info) */}
                  <div className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Appearance
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleTheme?.()}
                      aria-label="Toggle Appearance Theme"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-indigo-500 transition-colors cursor-pointer"
                    >
                      {theme === 'dark' ? (
                        <>
                          <Moon className="w-3.5 h-3.5 text-indigo-400" />
                          <span>Dark</span>
                        </>
                      ) : (
                        <>
                          <Sun className="w-3.5 h-3.5 text-amber-500" />
                          <span>Light</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* System & AI Info */}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 px-2 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300 pb-0.5">
                      <Info className="w-3.5 h-3.5 text-slate-400" />
                      <span>System &amp; AI Info</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>AI Engine</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {aiTier?.label ?? 'Cloud AI: Ready'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Daily AI Usage</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {aiQuota?.used ?? 0} / {aiQuota?.limit ?? 25} today
                      </span>
                    </div>
                  </div>

                  {/* Sign Out */}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowProfileMenu(false);
                        onSignOut?.();
                      }}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Collapsible Mobile Search + Course Bar */}
        {showGlobalSearch && mobileSearchOpen && (
          <div className="md:hidden pb-3 pt-1 flex flex-col gap-2 border-t border-slate-200 dark:border-slate-800/70">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder="Search modules, PDFs..."
                aria-label="Mobile global search"
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear mobile search"
                  onClick={() => onSearchChange?.('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {activeRoleKey === 'student' && safeCourses.length > 0 && (
              <select
                aria-label="Mobile Active Course Context"
                value={selectedCourseId || ''}
                onChange={(e) => onSelectCourse?.(e.target.value)}
                className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500"
              >
                <option value="">All Courses</option>
                    {safeCourses.map((course) => (
                  <option key={course.id || course._id} value={course.id || course._id}>
                    {course.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
