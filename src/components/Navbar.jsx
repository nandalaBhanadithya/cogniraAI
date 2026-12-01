// src/components/Navbar.jsx
import React, { useState } from 'react';
import {
  GraduationCap,
  Presentation,
  ShieldCheck,
  Bell,
  Sun,
  Moon,
  Bot,
  Info,
  FileText,
} from 'lucide-react';

export default function Navbar({
  currentRole,
  onRoleChange,
  notepadOpen,
  onToggleNotepad,
  aiTier = { tier: 'cloud', label: 'Cloud AI: Ready' },
  aiQuota = { used: 0, limit: 25 },
  theme = 'light',
  onToggleTheme,
  dueReviewCount = 0,
}) {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [notifications, setNotifications] = useState([
    {
      id: 1,
      title: 'Study Suggestion Ready',
      desc: 'A short visual review on SQL Joins is ready in your workspace.',
      time: '5m ago',
      unread: true,
    },
    {
      id: 2,
      title: 'Seminar Reminders Sent',
      desc: '340 students notified for GenAI in Production.',
      time: '1h ago',
      unread: false,
    },
  ]);

  const markAllRead = () => {
    setNotifications(notifications.map((n) => ({ ...n, unread: false })));
  };

  const unreadCount = notifications.filter((n) => n.unread).length;

  return (
    <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Brand */}
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-xs">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <span className="font-extrabold text-lg tracking-tight text-slate-900 dark:text-slate-100">
                cognira<span className="text-indigo-600 dark:text-indigo-400">AI</span>
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium hidden sm:block">
                Learning Workspace
              </p>
            </div>
          </div>

          {/* Central Role Switcher Segmented Pill */}
          <div className="flex items-center">
            <div className="inline-flex p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => onRoleChange('student')}
                className={`flex items-center space-x-2 px-3.5 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  currentRole === 'student'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs border border-slate-200/70 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <GraduationCap className="w-4 h-4" />
                <span>Student</span>
              </button>

              <button
                type="button"
                onClick={() => onRoleChange('teacher')}
                className={`flex items-center space-x-2 px-3.5 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  currentRole === 'teacher'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs border border-slate-200/70 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Presentation className="w-4 h-4" />
                <span>Teacher</span>
              </button>

              <button
                type="button"
                onClick={() => onRoleChange('admin')}
                className={`flex items-center space-x-2 px-3.5 sm:px-4 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                  currentRole === 'admin'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-400 shadow-xs border border-slate-200/70 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Admin</span>
              </button>
            </div>
          </div>

          {/* Right Utility Cluster */}
          <div className="flex items-center space-x-2">
            {/* Quick Floating Notepad Toggle */}
            <button
              type="button"
              onClick={onToggleNotepad}
              title="Toggle Floating Notepad"
              className={`hidden md:inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                notepadOpen
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Notes</span>
            </button>

            {/* Notifications Button */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotifications(!showNotifications);
                  setShowProfileMenu(false);
                }}
                className="relative p-2 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {(unreadCount > 0 || dueReviewCount > 0) && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-indigo-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                    {dueReviewCount > 0 ? dueReviewCount : unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 py-2 z-50">
                  <div className="flex items-center justify-between px-4 py-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">Notifications</span>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="text-xs text-indigo-600 dark:text-indigo-400 font-medium cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.map((item) => (
                      <div
                        key={item.id}
                        className={`p-3.5 ${
                          item.unread ? 'bg-indigo-50/40 dark:bg-indigo-950/30' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </p>
                          <span className="text-[10px] text-slate-400">{item.time}</span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{item.desc}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Subtle Plain-Sight Theme Toggle (Sun / Moon) */}
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle color theme"
              className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* User Avatar Menu + Hidden System & AI Info Popover */}
            <div className="relative pl-1 border-l border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu(!showProfileMenu);
                  setShowNotifications(false);
                }}
                className="flex items-center space-x-2 p-1 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-slate-800 dark:bg-slate-700 flex items-center justify-center text-white text-xs font-bold">
                  {currentRole === 'student' ? 'AL' : currentRole === 'teacher' ? 'AT' : 'SJ'}
                </div>
                <div className="hidden lg:block text-left pr-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-none">
                    {currentRole === 'student'
                      ? 'Alex Liu'
                      : currentRole === 'teacher'
                      ? 'Dr. Aris Thorne'
                      : 'Sarah Jenkins'}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                    {currentRole === 'student'
                      ? 'Fall Cohort'
                      : currentRole === 'teacher'
                      ? 'Lecturer'
                      : 'Operations'}
                  </p>
                </div>
              </button>

              {showProfileMenu && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 p-4 z-50 space-y-3">
                  <div className="flex items-center space-x-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <Info className="w-4 h-4 text-slate-400" />
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      System & AI Info
                    </span>
                  </div>
                  <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                    <div className="flex items-center justify-between">
                      <span>AI Engine</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {aiTier.label}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Daily AI Usage</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {aiQuota.used} / {aiQuota.limit} today
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Persistence</span>
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        Synced & Cached
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
