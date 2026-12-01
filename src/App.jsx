// src/App.jsx
import React, { useState, useEffect, Suspense, lazy } from 'react';
import Navbar from './components/Navbar';
import StudentWorkspace from './components/StudentWorkspace';
import FloatingNotepad from './components/FloatingNotepad';

const TeacherStudio = lazy(() => import('./components/TeacherStudio'));
const AdminOps = lazy(() => import('./components/AdminOps'));
import { 
  initialVideos, 
  initialStudentProgress, 
  initialTestScorecard, 
  initialAiRecommendations, 
  initialScheduledClasses, 
  initialTeacherUploads, 
  initialAdminKpis, 
  initialAdminSeminars, 
  initialHistoricalRecords 
} from './data/mockLmsData';
import { detectInitialAiTier, getAiQuotaStatus } from './services/aiClient';
import { getCachedSavedNotes, saveLinkedNote, DEFAULT_STUDENT_ID } from './services/dbClient';

export default function App() {
  // Navigation, Theme & Exam State
  const [currentRole, setCurrentRole] = useState('student'); // 'student' | 'teacher' | 'admin'
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('cogniraai_theme') || 'light';
    } catch {
      return 'light';
    }
  });
  const [isExamActive, setIsExamActive] = useState(false);
  const [videoFullscreenHostEl, setVideoFullscreenHostEl] = useState(null);
  const [savedNotes, setSavedNotes] = useState(() => getCachedSavedNotes(DEFAULT_STUDENT_ID));
  const [activeOriginContext, setActiveOriginContext] = useState(null);
  const [dueReviewCount, setDueReviewCount] = useState(0);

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

  // Video Player Reactive State
  const [videos, setVideos] = useState(initialVideos);
  const [activeVideo, setActiveVideo] = useState(initialVideos[0]);
  const [currentVideoTime, setCurrentVideoTime] = useState(522); // 08:42 default
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  // Floating Glassmorphic Notepad State
  const [notepadOpen, setNotepadOpen] = useState(true);

  // Progress & Diagnostics
  const [studentProgress, setStudentProgress] = useState(initialStudentProgress);
  const [diagnosticScorecard, setDiagnosticScorecard] = useState(initialTestScorecard);
  const [aiRecommendations, setAiRecommendations] = useState(initialAiRecommendations);

  // Teacher Studio State
  const [scheduledClasses, setScheduledClasses] = useState(initialScheduledClasses);
  const [teacherUploads, setTeacherUploads] = useState(initialTeacherUploads);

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
  const handleScheduleClass = (newClass) => {
    setScheduledClasses((prev) => [newClass, ...prev]);
  };

  // Teacher Notification Trigger
  const handleTriggerClassNotification = (classId) => {
    setScheduledClasses((prev) =>
      prev.map((c) =>
        c.id === classId ? { ...c, autoReminders: true, status: 'Notified & Confirmed' } : c
      )
    );
  };

  // Teacher Upload Lecture
  const handleUploadLecture = (newLecture) => {
    setTeacherUploads((prev) => [
      {
        id: newLecture.id,
        filename: newLecture.filename,
        size: newLecture.size,
        duration: newLecture.duration,
        status: newLecture.status,
        dateUploaded: newLecture.dateUploaded,
        aiGeneratedChapters: newLecture.chapters?.length || 4,
        aiGeneratedQuizzes: newLecture.quizzes?.length || 2,
        transcriptSnippets: 'AI parsed lecture transcript ready for student semantic search...',
        tags: ['New Lecture', 'AI Processed']
      },
      ...prev
    ]);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans selection:bg-indigo-600 selection:text-white transition-colors">
      
      {/* Global Navigation with Segmented Role Switcher */}
      {!isExamActive && (
        <Navbar
          currentRole={currentRole}
          onRoleChange={setCurrentRole}
          notepadOpen={notepadOpen}
          onToggleNotepad={() => setNotepadOpen(!notepadOpen)}
          aiTier={aiTier}
          aiQuota={aiQuota}
          theme={theme}
          onToggleTheme={toggleTheme}
          dueReviewCount={dueReviewCount}
        />
      )}

      {/* Main Workspace Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        
        {/* Role 1: Student Workspace */}
        {currentRole === 'student' && (
          <StudentWorkspace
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
            onAiStateUpdate={handleAiStateUpdate}
            onExamStateChange={setIsExamActive}
            onVideoFullscreenHostChange={setVideoFullscreenHostEl}
            savedNotes={savedNotes}
            onSavedNotesHydrated={setSavedNotes}
            onOriginContextChange={setActiveOriginContext}
            onDueReviewCountChange={setDueReviewCount}
          />
        )}

        {/* Role 2: Teacher Studio */}
        {currentRole === 'teacher' && (
          <Suspense fallback={<div className="p-6 text-slate-500 dark:text-slate-400">Loading workspace...</div>}>
            <TeacherStudio
              userRole={currentRole}
              scheduledClasses={scheduledClasses}
              onScheduleClass={handleScheduleClass}
              onTriggerNotification={handleTriggerClassNotification}
              teacherUploads={teacherUploads}
              onUploadLecture={handleUploadLecture}
              onAiStateUpdate={handleAiStateUpdate}
            />
          </Suspense>
        )}

        {/* Role 3: Admin & Ops */}
        {currentRole === 'admin' && (
          <Suspense fallback={<div className="p-6 text-slate-500 dark:text-slate-400">Loading workspace...</div>}>
            <AdminOps
              adminKpis={adminKpis}
              adminSeminars={adminSeminars}
              onTriggerSeminarReminders={handleTriggerSeminarReminders}
              historicalRecords={historicalRecords}
              onCloneHistoricalSeminar={handleCloneHistoricalSeminar}
              onAiStateUpdate={handleAiStateUpdate}
            />
          </Suspense>
        )}

      </main>

      {/* Signature Feature: Adaptive-Contrast Floating Notepad (hidden during Fullscreen Exam) */}
      {!isExamActive && (
        <FloatingNotepad
          isOpen={notepadOpen}
          onClose={() => setNotepadOpen(false)}
          currentVideoTime={currentVideoTime}
          formatTime={formatTime}
          onJumpToTime={handleSeekTime}
          activeVideoTitle={activeVideo?.title}
          activeOriginContext={activeOriginContext}
          onSaveNoteToDrawer={handleSaveNoteToDrawer}
          onAiStateUpdate={handleAiStateUpdate}
          theme={theme}
          fullscreenHostEl={videoFullscreenHostEl}
        />
      )}

      {/* Subtle Footer */}
      {!isExamActive && (
        <footer className="border-t border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-slate-900/70 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
          <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
            <span className="font-medium text-slate-600 dark:text-slate-300">cogniraAI Learning Workspace</span>
            <span className="text-slate-400 dark:text-slate-500">Calm, distraction-free study environment</span>
          </div>
        </footer>
      )}

    </div>
  );
}
