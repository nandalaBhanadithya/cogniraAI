// src/App.jsx
import React, { useState, useEffect, Suspense, lazy, useCallback } from 'react';
import Navbar from './components/Navbar';
import StudentWorkspace from './components/StudentWorkspace';
import FloatingNotepad from './components/FloatingNotepad';
import AuthGateway from './components/AuthGateway';
import ProtectedRoute from './components/ProtectedRoute';
import PlaylistTheater from './components/PlaylistTheater';
import CertificateVerifier from './components/CertificateVerifier';
import { PaperCrushProvider } from './components/PaperCrushProvider';
import {
  getCurrentSession,
  getStoredToken,
  refreshCurrentAccount,
  storeSessionToken,
  signOut as authSignOut,
  touchLastActive,
  checkInactivityExpired,
  isAdminRole,
} from './services/authService';

const TeacherStudio = lazy(() => import('./components/TeacherStudio'));
const AdminOps = lazy(() => import('./components/AdminOps'));
import { 
  initialTestScorecard, 
  initialAdminKpis, 
  initialAdminSeminars, 
  initialHistoricalRecords 
} from './data/mockLmsData';
import { detectInitialAiTier, getAiQuotaStatus } from './services/aiClient';
import {
  getCachedSavedNotes,
  saveLinkedNote,
  getCachedQuizAttempts,
  getCachedFlashcards,
  DEFAULT_STUDENT_ID,
} from './services/dbClient';
import {
  listAssignedPlaylistsForStudent,
  listTeacherPlaylists,
  getStudentLessonProgress,
  listLearnerActivityLogs,
} from './services/playlistClient';
import {
  calculateStreakStats,
  getStoredActivityTimestamps,
} from './services/streakEngine';
import {
  listCourseAssignments,
  listNotifications,
  markNotificationsRead,
  deleteNotifications,
} from './services/assignmentService';
import { LEARNING_REVIEW_CHANGED } from './services/learningReviewService';
import {
  BROADCASTS_CHANGED,
  dismissBroadcastBanner,
  getBroadcastBanner,
  hydrateBroadcastsFromCloud,
  listBroadcastNotificationsForUser,
} from './services/governanceService';
import { initOfflineSyncListeners } from './services/offlineSyncQueue';
import { syncSupportThreads } from './services/supportService';

export default function App() {
  // Strict RBAC Session & URL Route State
  const [token, setToken] = useState(() => getStoredToken());
  const [session, setSession] = useState(() => getCurrentSession());
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState('');
  const [accountSyncWarning, setAccountSyncWarning] = useState('');
  const [currentPath, setCurrentPath] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname || '/' : '/'
  );

  const navigate = useCallback((nextPath) => {
    const normalized = nextPath || '/';
    if (typeof window !== 'undefined' && window.location.pathname !== normalized) {
      window.history.pushState({}, '', normalized);
    }
    setCurrentPath(normalized);
  }, []);

  useEffect(() => {
    return initOfflineSyncListeners();
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const refresh = async () => {
      const result = await refreshCurrentAccount();
      if (!active || getStoredToken() !== token) return;
      if (result?.invalidSession) {
        authSignOut();
        setToken('');
        setSession(null);
        setSessionExpiredMessage(result.error);
        navigate('/');
        return;
      }
      if (result?.user) setSession((current) => ({ ...current, ...result.user, sub: result.user.id }));
      if (result?.token && result.token !== token) {
        storeSessionToken(result.token);
        setToken(result.token);
      }
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
      setAccountSyncWarning(!result?.ok && (!local || result?.error)
        ? result?.error || 'Account sync is unavailable. Your current session is still active.'
        : '');
      void syncSupportThreads();
    };
    void refresh();
    window.addEventListener('online', refresh);
    return () => { active = false; window.removeEventListener('online', refresh); };
  }, [token, navigate]);

  // Usage-based auto-logout (60h inactivity) & throttled activity tracking
  useEffect(() => {
    if (!session) return;
    const checkExpiry = () => {
      const res = checkInactivityExpired();
      if (res.expired) {
        setToken('');
        setSession(null);
        setSessionExpiredMessage(res.message);
        navigate('/');
      }
    };
    checkExpiry();

    let lastPing = 0;
    const handleActivity = () => {
      const now = Date.now();
      if (now - lastPing > 30_000) {
        lastPing = now;
        touchLastActive(now);
      }
    };
    window.addEventListener('click', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('mousemove', handleActivity, { passive: true });
    const intervalId = setInterval(checkExpiry, 60_000);

    return () => {
      window.removeEventListener('click', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('mousemove', handleActivity);
      clearInterval(intervalId);
    };
  }, [session, navigate]);

  useEffect(() => {
    const onPopState = () => {
      setCurrentPath(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleAuthSuccess = (user, nextToken) => {
    setSessionExpiredMessage('');
    setToken(nextToken);
    setSession(getCurrentSession() || user);
    navigate(isAdminRole(user.role) ? '/admin' : `/${user.role}`);
  };

  const handleSignOut = () => {
    authSignOut();
    setToken('');
    setSession(null);
    navigate('/');
  };

  // Theme & Exam State
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('cognira_theme') || localStorage.getItem('cogniraai_theme') || 'dark';
    } catch {
      return 'dark';
    }
  });
  const [isExamActive, setIsExamActive] = useState(false);
  const [videoFullscreenHostEl, setVideoFullscreenHostEl] = useState(null);
  const [savedNotes, setSavedNotes] = useState(() => getCachedSavedNotes(DEFAULT_STUDENT_ID));
  const [activeOriginContext, setActiveOriginContext] = useState(null);
  const [dueReviewCount, setDueReviewCount] = useState(0);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [courseOptions, setCourseOptions] = useState(() => {
    try {
      const res = listAssignedPlaylistsForStudent(session?.sub || DEFAULT_STUDENT_ID);
      return Array.isArray(res?.playlists) ? res.playlists : [];
    } catch {
      return [];
    }
  });
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [theaterPlaylistId, setTheaterPlaylistId] = useState(null);
  const [theaterLaunchOptions, setTheaterLaunchOptions] = useState(null);
  const [workspaceHeaderHeight, setWorkspaceHeaderHeight] = useState(57);
  const [serverNotifications, setServerNotifications] = useState([]);
  const [broadcastTick, setBroadcastTick] = useState(0);
  const [requestedView, setRequestedView] = useState(null);
  const [navToast, setNavToast] = useState('');

  useEffect(() => {
    if (!navToast) return undefined;
    const timer = setTimeout(() => setNavToast(''), 4000);
    return () => clearTimeout(timer);
  }, [navToast]);

  useEffect(() => {
    setServerNotifications([]);
    if (!session?.sub || !session?.role) return;
    let active = true;

    const refreshEnrolledCourses = () => {
      if (!active || session.role !== 'student') return;
      const next = listAssignedPlaylistsForStudent(session.sub)?.playlists || [];
      setCourseOptions((previous) => previous.length === next.length &&
        previous.every((course, index) => (course.id || course._id) === (next[index].id || next[index]._id) &&
          course.title === next[index].title) ? previous : next);
      setSelectedCourseId((previous) =>
        previous && next.some((course) => (course.id || course._id) === previous) ? previous : '');
    };
    window.addEventListener('cognira-playlist-updated', refreshEnrolledCourses);

    if (session.role === 'student') {
      listCourseAssignments({ studentId: session.sub })
        .then((asgs) => {
          if (!active || !Array.isArray(asgs)) return;
          const allCourses = listTeacherPlaylists()?.playlists || [];
          const assignedIds = new Set(asgs.map((a) => a.courseId));
          const syncedCourses = allCourses.filter((c) => assignedIds.has(c.id || c._id));
          if (asgs.length > 0 || syncedCourses.length > 0) {
            setCourseOptions(syncedCourses);
            setSelectedCourseId((prev) =>
              syncedCourses.some((c) => (c?.id || c?._id) === prev)
                ? prev
                : ''
            );
          }
        })
        .catch(() => {});
    }

    listNotifications(session.sub, session.role)
      .then((notifs) => {
        if (active && Array.isArray(notifs)) setServerNotifications(notifs);
      })
      .catch(() => {});

    hydrateBroadcastsFromCloud(session.sub).catch(() => {});
    const onBroadcastUpdate = () => setBroadcastTick((t) => t + 1);
    window.addEventListener(BROADCASTS_CHANGED, onBroadcastUpdate);

    return () => {
      active = false;
      window.removeEventListener('cognira-playlist-updated', refreshEnrolledCourses);
      window.removeEventListener(BROADCASTS_CHANGED, onBroadcastUpdate);
    };
  }, [session?.sub, session?.role]);

  const handleSaveNoteToDrawer = async (notePayload) => {
    const res = await saveLinkedNote({
      studentId: DEFAULT_STUDENT_ID,
      ...notePayload,
    });
    if (res?.data) {
      setSavedNotes((prev) => [res.data, ...prev]);
    }
  };
  const [aiTier, setAiTier] = useState({ tier: 'cloud', label: 'Cloud AI: Ready' });
  const [aiQuota, setAiQuota] = useState(() => getAiQuotaStatus());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('cognira_theme', theme);
      localStorage.setItem('cogniraai_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  useEffect(() => {
    detectInitialAiTier().then((res) => setAiTier(res));
  }, []);

  const handleAiStateUpdate = ({ tier, tierLabel, quota }) => {
    if (tier && tierLabel) {
      setAiTier({ tier, label: tierLabel });
    }
    if (quota) {
      setAiQuota(quota);
    }
  };

  // Video Player Reactive State (no dummy hardcoded defaults for new students)
  const [videos, setVideos] = useState([]);
  const [activeVideo, setActiveVideo] = useState(null);
  const [currentVideoTime, setCurrentVideoTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  // Floating Glassmorphic Notepad State (minimized to origin trigger by default outside fullscreen)
  const [notepadOpen, setNotepadOpen] = useState(false);
  const [notepadOrigin, setNotepadOrigin] = useState({ originId: 'navbar-notes', originRect: null });
  const [hasActiveNoteDraft, setHasActiveNoteDraft] = useState(false);

  const handleToggleNotepadFromOrigin = (originId = 'navbar-notes', originRect = null) => {
    if (notepadOpen && notepadOrigin.originId === originId) {
      setNotepadOpen(false);
      return;
    }
    setNotepadOrigin({ originId, originRect: originRect || null });
    setNotepadOpen(true);
  };

  const handleSelectNotification = (item) => {
    if (item?.type === 'broadcast' || item?.broadcastId) {
      if (session?.role === 'teacher') {
        navigate('/teacher');
        setRequestedView({ tab: 'broadcasts', nonce: Date.now() });
        setNavToast('Opened Broadcast Messages.');
        return;
      }
      if (session?.role === 'student') {
        navigate('/student');
        setRequestedView({ tab: 'broadcasts', nonce: Date.now() });
        setNavToast('Opened Broadcast Messages.');
        return;
      }
    }
    const target = item?.target;
    if (session?.role === 'teacher') {
      navigate('/teacher');
      setNavToast(
        target?.type === 'enrollment_requests'
          ? 'Opened Teacher Enrollment Requests.'
          : 'Opened Teacher Course Roster.'
      );
      return;
    }
    if (session?.role === 'admin') {
      navigate('/admin');
      setNavToast('Opened Admin Pending Approvals Queue.');
      return;
    }
    if (!target || !target.type) {
      navigate('/student');
      setRequestedView({ tab: 'overview', nonce: Date.now() });
      setNavToast(`Opened "${item?.title || 'Notification'}" in Dashboard Overview.`);
      return;
    }
    if (target.courseId) {
      setSelectedCourseId(target.courseId);
    }
    if (target.type === 'course') {
      if (target.courseId) setTheaterPlaylistId(target.courseId);
      navigate('/student/theater');
      return;
    }
    if (target.type === 'quiz') {
      navigate('/student');
      setRequestedView({ tab: 'assessments', nonce: Date.now() });
      return;
    }
    if (target.type === 'pdf') {
      navigate('/student');
      setRequestedView({ tab: 'study', studyMode: 'pdf', nonce: Date.now() });
      return;
    }
    if (target.type === 'flashcards') {
      navigate('/student');
      setRequestedView({ tab: 'flashcards', nonce: Date.now() });
      return;
    }
    navigate('/student');
    setRequestedView({ tab: 'overview', nonce: Date.now() });
  };

  // Progress & Diagnostics (strictly zero-state until real student activity exists)
  const [studentProgress, setStudentProgress] = useState({
    courseName: '',
    completionPercentage: 0,
    totalModules: 0,
    completedModules: 0,
    averageScore: '0%',
    streakDays: 0,
  });

  useEffect(() => {
    if (!session?.sub || session.role !== 'student') return;
    const recomputeStreak = () => {
      const sid = session.sub;
      const stats = calculateStreakStats({
        quizAttempts: getCachedQuizAttempts(sid),
        videoProgress: getStudentLessonProgress(sid),
        flashcardReviews: getCachedFlashcards(sid),
        activityTimestamps: [
          ...getStoredActivityTimestamps(sid),
          ...listLearnerActivityLogs({ studentId: sid })
            .filter((entry) => ['video_watch', 'pdf_read', 'quiz_submitted', 'assignment_submit'].includes(entry.event_type))
            .map((entry) => entry.created_at || entry.createdAt),
        ],
      });
      setStudentProgress((prev) => ({
        ...prev,
        streakDays: stats.currentStreak,
        longestStreak: stats.longestStreak,
        streakActiveDates: stats.activeDates,
        consistency30dPct: stats.consistency30dPct,
      }));
    };
    recomputeStreak();
    const events = ['cognira-activity-updated', LEARNING_REVIEW_CHANGED, 'cognira-playlist-updated', 'storage', 'focus'];
    events.forEach((event) => window.addEventListener(event, recomputeStreak));
    return () => events.forEach((event) => window.removeEventListener(event, recomputeStreak));
  }, [session?.sub, session?.role]);
  const [diagnosticScorecard, setDiagnosticScorecard] = useState(initialTestScorecard);
  const [aiRecommendations, setAiRecommendations] = useState([]);

  // Teacher Studio State

  // Admin Ops State
  const [adminKpis, setAdminKpis] = useState(initialAdminKpis);
  const [adminSeminars, setAdminSeminars] = useState(initialAdminSeminars);
  const [historicalRecords, setHistoricalRecords] = useState(initialHistoricalRecords);

  // Video playback simulation timer
  useEffect(() => {
    let interval = null;
    if (isPlaying) {
      interval = setInterval(() => {
        setCurrentVideoTime((prev) => {
          if (activeVideo && prev >= activeVideo.duration) {
            setIsPlaying(false);
            return activeVideo.duration;
          }
          return prev + 1;
        });
      }, 1000 / playbackSpeed);
    }
    return () => clearInterval(interval);
  }, [isPlaying, playbackSpeed, activeVideo]);

  // Format seconds to mm:ss
  const formatTime = (totalSeconds) => {
    if (isNaN(totalSeconds) || totalSeconds < 0) return '00:00';
    const mins = Math.floor(totalSeconds / 60);
    const secs = Math.floor(totalSeconds % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Video selection handler
  const handleSelectVideo = (video) => {
    setActiveVideo(video);
    setCurrentVideoTime(video.currentTime || 0);
  };

  // Seek time handler
  const handleSeekTime = (seconds) => {
    const bounded = Math.max(0, Math.min(activeVideo?.duration || 840, seconds));
    setCurrentVideoTime(bounded);
  };

  // Play/Pause toggle
  const handleTogglePlay = () => {
    setIsPlaying(!isPlaying);
  };

  // Admin Seminar Reminders Trigger
  const handleTriggerSeminarReminders = (seminarId) => {
    setAdminSeminars((prev) =>
      prev.map((s) =>
        s.id === seminarId
          ? {
              ...s,
              remindersDispatched: true,
              dispatchedDetails: {
                email: s.enrolledCount,
                whatsapp: Math.floor(s.enrolledCount * 0.935),
                timestamp: 'Just now'
              }
            }
          : s
      )
    );
  };

  // Admin Clone Historical Seminar
  const handleCloneHistoricalSeminar = (record) => {
    const clonedSeminar = {
      id: `sem-${Date.now()}`,
      title: `${record.title} (Encore Session)`,
      datetime: 'Dec 12, 2026 — 4:00 PM EST',
      speaker: record.speakers,
      cohort: 'Executive Fast-Track 2026',
      enrolledCount: record.inviteCount,
      status: 'Scheduled',
      remindersDispatched: false,
      dispatchedDetails: null,
      format: 'Live Interactive Masterclass'
    };
    setAdminSeminars((prev) => [clonedSeminar, ...prev]);
  };

  // Teacher Schedule New Class
  // Teacher Notification Trigger
  // Teacher Upload Lecture
  // Public Unauthenticated Certificate Verification Route (/verify/:certificateId, ?verify=, #verify=)
  const publicVerifyId = (() => {
    if (currentPath === '/verify' || currentPath.startsWith('/verify/')) {
      return decodeURIComponent(currentPath.replace(/^\/verify\/?/, '').split(/[?#]/)[0] || '');
    }
    if (typeof window !== 'undefined') {
      const qs = new URLSearchParams(window.location.search || '').get('verify');
      if (qs !== null) return qs;
      const hash = window.location.hash || '';
      if (hash.startsWith('#verify=')) return decodeURIComponent(hash.slice('#verify='.length));
      if (hash.startsWith('#/verify/')) return decodeURIComponent(hash.slice('#/verify/'.length));
    }
    return null;
  })();

  if (publicVerifyId !== null) {
    return (
      <CertificateVerifier
        certificateId={publicVerifyId}
        onNavigate={navigate}
        onBackToLogin={() => navigate('/')}
      />
    );
  }

  // Unauthenticated or Auth Gateway Route
  if (!session) {
    return (
      <AuthGateway
        onAuthSuccess={handleAuthSuccess}
        sessionExpiredMessage={sessionExpiredMessage}
        onClearSessionMessage={() => setSessionExpiredMessage('')}
      />
    );
  }

  const activeRole = session.role;
  const defaultRolePath = isAdminRole(activeRole) ? '/admin' : `/${activeRole}`;
  const resolvedPath =
    currentPath === '/' || currentPath === '/login' ? defaultRolePath : currentPath;
  const isTheaterRoute = resolvedPath.startsWith('/student/theater');
  const isStudentRoute = resolvedPath.startsWith('/student') && !isTheaterRoute;
  const isTeacherRoute = resolvedPath.startsWith('/teacher');
  const isAdminRoute = resolvedPath.startsWith('/admin');

  if (isTheaterRoute) {
    return (
      <PaperCrushProvider>
        <ProtectedRoute allowedRoles={['student']} token={token} onRedirect={navigate}>
          <PlaylistTheater
            playlistId={theaterPlaylistId || selectedCourseId}
            initialItemId={theaterLaunchOptions?.itemId || null}
            initialActionType={theaterLaunchOptions?.actionType || null}
            initialPdfPage={theaterLaunchOptions?.pageNumber || 1}
            initialAssignmentId={theaterLaunchOptions?.assignmentId || null}
            studentId={session.sub}
            theme={theme}
            onBackToDashboard={() => {
              setTheaterLaunchOptions(null);
              navigate('/student');
            }}
          />
        </ProtectedRoute>
      </PaperCrushProvider>
    );
  }

  return (
    <PaperCrushProvider>
    <div className="min-h-screen bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col font-sans selection:bg-indigo-600 selection:text-white transition-colors">
      
      {/* Global Unified Top Bar with Locked User Role & Sign Out */}
      {!isExamActive && (
        <Navbar
          onHeightChange={activeRole === 'student' ? setWorkspaceHeaderHeight : undefined}
          currentRole={activeRole}
          user={session}
          onSignOut={handleSignOut}
          notepadOpen={notepadOpen}
          notepadOriginId={notepadOrigin.originId}
          hasActiveNoteDraft={hasActiveNoteDraft}
          onToggleNotepad={handleToggleNotepadFromOrigin}
          onSelectNotification={handleSelectNotification}
          aiTier={aiTier}
          aiQuota={aiQuota}
          courseOptions={courseOptions}
          selectedCourseId={selectedCourseId}
          onSelectCourse={setSelectedCourseId}
          searchQuery={globalSearchQuery}
          onSearchChange={setGlobalSearchQuery}
          streakDays={studentProgress?.streakDays ?? 0}
          streakActiveDates={studentProgress?.streakActiveDates}
          longestStreak={studentProgress?.longestStreak}
          streakConsistency={studentProgress?.consistency30dPct}
          theme={theme}
          onToggleTheme={toggleTheme}
          serverNotifications={(() => {
            void broadcastTick;
            const bcNotifs = listBroadcastNotificationsForUser(session?.sub);
            const seen = new Set(serverNotifications.map((n) => n.id));
            return [...serverNotifications, ...bcNotifs.filter((n) => !seen.has(n.id))];
          })()}
          onMarkNotificationsRead={(notifId) => {
            if (!session?.sub) return;
            markNotificationsRead(session.sub, session.role, notifId);
            setServerNotifications((prev) =>
              prev.map((n) => (!notifId || n.id === notifId ? { ...n, read: true } : n))
            );
          }}
          onDeleteNotification={(notifId) => {
            if (!session?.sub) return;
            deleteNotifications(session.sub, session.role, notifId);
            setServerNotifications((prev) => prev.filter((n) => n.id !== notifId));
          }}
          onClearReadNotifications={() => {
            if (!session?.sub) return;
            deleteNotifications(session.sub, session.role, null);
            setServerNotifications((prev) => prev.filter((n) => !n.read));
          }}
          onSelectSearchResult={(res) => {
            if (res.courseId) {
              setSelectedCourseId(res.courseId);
              setTheaterPlaylistId(res.courseId);
            }
            if (res.type === 'PDF') {
              navigate('/student');
              setRequestedView({ tab: 'study', studyMode: 'pdf', nonce: Date.now() });
              return;
            }
            if (activeRole === 'student' && (res.type === 'Lecture' || res.type === 'Module' || res.type === 'Course')) {
              navigate('/student/theater');
              return;
            }
            setNavToast(`Jumped to ${res.type}: "${res.title}"`);
          }}
        />
      )}

      {/* Main workspace */}
      <main className="w-full min-w-0 flex-1">
        {accountSyncWarning && <p role="status" className="mx-4 mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {accountSyncWarning}
        </p>}
        {(() => {
          void broadcastTick;
          const banner = getBroadcastBanner(session?.sub);
          if (!banner?.active || !banner?.message) return null;
          const toneCls =
            banner.tone === 'warning'
              ? 'bg-amber-500/15 border-amber-500/30 text-amber-800 dark:text-amber-200'
              : banner.tone === 'success'
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
              : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-800 dark:text-indigo-200';
          return (
            <div
              role="status"
              data-testid="top-broadcast-banner"
              className={`w-full border-b px-4 py-2 text-xs font-semibold flex items-center justify-center gap-3 ${toneCls}`}
            >
              <span className="text-center">{banner.message}</span>
              <button
                type="button"
                data-testid="dismiss-broadcast-banner"
                aria-label="Dismiss broadcast banner"
                onClick={() => {
                  dismissBroadcastBanner(banner.id, session?.sub);
                  setBroadcastTick((t) => t + 1);
                  setNavToast('Broadcast dismissed and saved in Notifications.');
                  setTimeout(() => setNavToast(null), 3500);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-current/25 hover:bg-black/5 dark:hover:bg-white/10 text-[11px] font-bold cursor-pointer shrink-0"
              >
                <span>Dismiss</span>
              </button>
            </div>
          );
        })()}
        {navToast && (
          <div
            role="status"
            className="fixed bottom-5 right-5 z-[100] max-w-[min(24rem,calc(100vw-2.5rem))] w-auto break-words bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-indigo-500/40 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-xl"
          >
            {navToast}
          </div>
        )}
        
        {/* Role 1: Student Workspace */}
        {isStudentRoute && (
          <ProtectedRoute allowedRoles={['student']} token={token} onRedirect={navigate}>
            <StudentWorkspace
              headerHeight={workspaceHeaderHeight}
              activeVideo={activeVideo}
              allVideos={videos}
              onSelectVideo={handleSelectVideo}
              currentVideoTime={currentVideoTime}
              onSeekTime={handleSeekTime}
              isPlaying={isPlaying}
              onTogglePlay={handleTogglePlay}
              playbackSpeed={playbackSpeed}
              onChangePlaybackSpeed={setPlaybackSpeed}
              formatTime={formatTime}
              studentProgress={studentProgress}
              diagnosticScorecard={diagnosticScorecard}
              aiRecommendations={aiRecommendations}
              onOpenNotepad={() => setNotepadOpen(true)}
              studentId={session.sub}
              studentName={session.name}
              studentEmail={session.email}
              requestedView={requestedView}
              unreadAnnouncements={listBroadcastNotificationsForUser(session.sub).filter((item) => !item.read).length}
              onLaunchTheater={(plId, launchOpts = null) => {
                if (plId) {
                  setTheaterPlaylistId(plId);
                }
                setTheaterLaunchOptions(launchOpts || null);
                navigate('/student/theater');
              }}
              onAiStateUpdate={handleAiStateUpdate}
              onExamStateChange={setIsExamActive}
              onVideoFullscreenHostChange={setVideoFullscreenHostEl}
              savedNotes={savedNotes}
              onSavedNotesHydrated={setSavedNotes}
              onOriginContextChange={setActiveOriginContext}
              onDueReviewCountChange={setDueReviewCount}
              searchQuery={globalSearchQuery}
              selectedPlaylistId={selectedCourseId}
            />
          </ProtectedRoute>
        )}

        {/* Role 2: Teacher Studio */}
        {isTeacherRoute && (
          <ProtectedRoute allowedRoles={['teacher']} token={token} onRedirect={navigate}>
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
              <Suspense fallback={<div className="p-6 text-slate-400">Loading workspace...</div>}>
                <TeacherStudio
                  userRole={activeRole}
                  onAiStateUpdate={handleAiStateUpdate}
                />
              </Suspense>
            </div>
          </ProtectedRoute>
        )}

        {/* Role 3: Admin & Co-Admin User Governance Console */}
        {isAdminRoute && (
          <ProtectedRoute allowedRoles={['admin', 'co_admin']} token={token} onRedirect={navigate}>
            <Suspense fallback={<div className="p-6 text-slate-400">Loading workspace...</div>}>
              <AdminOps />
            </Suspense>
          </ProtectedRoute>
        )}

        {!isStudentRoute && !isTeacherRoute && !isAdminRoute && (
          <ProtectedRoute allowedRoles={[activeRole]} token={token} onRedirect={navigate}>
            {null}
          </ProtectedRoute>
        )}

      </main>

      {/* Signature Feature: Origin-Anchored Notepad (Bubble in Fullscreen Video Mode only) */}
      {!isExamActive && (
        <FloatingNotepad
          isOpen={notepadOpen}
          onClose={() => setNotepadOpen(false)}
          onRequestOpen={() => setNotepadOpen(true)}
          currentVideoTime={currentVideoTime}
          formatTime={formatTime}
          onJumpToTime={handleSeekTime}
          activeVideoTitle={activeVideo?.title}
          activeOriginContext={activeOriginContext}
          originRect={notepadOrigin.originRect}
          originId={notepadOrigin.originId}
          onDraftStateChange={setHasActiveNoteDraft}
          onSaveNoteToDrawer={handleSaveNoteToDrawer}
          onAiStateUpdate={handleAiStateUpdate}
          theme={theme}
          fullscreenHostEl={videoFullscreenHostEl}
          userId={session?.sub || DEFAULT_STUDENT_ID}
          courseId={selectedCourseId || 'general'}
          lectureId={activeVideo?.id || activeOriginContext?.materialId || 'general'}
        />
      )}

      {/* Subtle Footer */}
      {!isExamActive && (
        <footer className="border-t border-slate-800/80 bg-[#090d16] py-4 text-center text-xs text-slate-400">
          <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
            <span className="font-medium text-slate-300">cogniraAI Learning Workspace</span>
            <span className="text-slate-500">Calm, distraction-free study environment</span>
          </div>
        </footer>
      )}

    </div>
    </PaperCrushProvider>
  );
}
