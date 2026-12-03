// src/components/Navbar.jsx
import React, { useState, useEffect, useRef } from 'react';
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
} from 'lucide-react';
import StreakBadge from './student/StreakBadge';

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
    if (nRole && nRole !== roleKey) return false;
    if (!nRole && roleKey !== 'student') return false;
    const recip = n.recipientId || n.studentId;
    if (userId && recip && recip !== userId) return false;
    return true;
  });
}

export default function Navbar({
  currentRole = 'student',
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
  theme = 'dark',
  onToggleTheme,
  serverNotifications = EMPTY_NOTIFICATIONS,
  onMarkNotificationsRead,
}) {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const activeRoleKey = user?.role ?? currentRole ?? 'student';
  const activeUserId = user?.sub ?? user?.id ?? null;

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

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    onMarkNotificationsRead?.(null);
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

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setShowProfileMenu(false);
        setShowNotifications(false);
        setMobileSearchOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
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
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const safeCourses = Array.isArray(courseOptions) ? courseOptions.filter(Boolean) : [];

  return (
    <header className="fixed top-0 inset-x-0 z-40 bg-white/95 dark:bg-[#090d16]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 text-slate-900 dark:text-slate-100 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="flex items-center justify-between h-14 gap-3">
          {/* Left: Brand Mark + Course Context Switcher */}
          <div className="flex items-center gap-3 min-w-0">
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
                <div className="relative hidden sm:block">
                  <select
                    aria-label="Active Course Context"
                    value={selectedCourseId || safeCourses[0]?.id || safeCourses[0]?._id || ''}
                    onChange={(e) => onSelectCourse?.(e.target.value)}
                    className="appearance-none bg-slate-100 dark:bg-slate-900/90 hover:bg-slate-200/70 dark:hover:bg-slate-800/90 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold rounded-xl pl-3 pr-7 py-1.5 focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                  >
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

          {/* Center: Global Command Search (Desktop) */}
          <div className="flex-1 max-w-md hidden md:flex items-center">
            <div className="relative w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder="Search modules, PDFs..."
                aria-label="Global command search"
                className="w-full pl-9 pr-14 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 transition-colors"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                ⌘K
              </kbd>
            </div>
          </div>

          {/* Right: Streak Pill, Notes Trigger, Notification Bell, Locked Profile */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileSearchOpen((prev) => !prev)}
              aria-label="Toggle search"
              className="md:hidden p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              {mobileSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
            </button>

            {activeRoleKey === 'student' && (
              <StreakBadge streakDays={streakDays} className="hidden sm:inline-flex" />
            )}

            {activeRoleKey === 'student' && (
              <button
                type="button"
                onClick={(e) =>
                  onToggleNotepad?.('navbar-notes', e.currentTarget.getBoundingClientRect())
                }
                title="Toggle Study Notes"
                aria-expanded={notepadOpen && notepadOriginId === 'navbar-notes'}
                className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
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
            <div className="relative" ref={notificationsRef}>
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
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden z-50">
                  <div className="sticky top-0 z-10 bg-white dark:bg-slate-900 flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
                    </span>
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
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleNotificationClick(item)}
                          className={`w-full text-left p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer ${
                            isUnread ? 'bg-indigo-50/70 dark:bg-indigo-500/10' : 'bg-transparent'
                          }`}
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
                            className={`text-xs mt-1 ${
                              isUnread
                                ? 'text-slate-700 dark:text-slate-300'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {item.desc}
                          </p>
                        </button>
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
                <div className="hidden lg:block text-left">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-none">
                    {displayName}
                  </p>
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
                  className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-3 z-50 space-y-3"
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
        {mobileSearchOpen && (
          <div className="md:hidden pb-3 pt-1 flex flex-col gap-2 border-t border-slate-200 dark:border-slate-800/70">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange?.(e.target.value)}
                placeholder="Search modules, PDFs..."
                aria-label="Mobile global search"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
              />
            </div>
            {activeRoleKey === 'student' && safeCourses.length > 0 && (
              <select
                aria-label="Mobile Active Course Context"
                value={selectedCourseId || safeCourses[0]?.id || safeCourses[0]?._id || ''}
                onChange={(e) => onSelectCourse?.(e.target.value)}
                className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500"
              >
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
