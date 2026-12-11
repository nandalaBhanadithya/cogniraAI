import SupportDesk from './SupportDesk';
import { CircleHelp as DoubtShortcutIcon, LifeBuoy as HelpShortcutIcon } from 'lucide-react';
import { hydrateLearningReview } from '../services/learningReviewService';
import { isCertificateSigned } from '../services/gatingEngine';
// src/components/StudentWorkspace.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Sparkles,
  Award,
  Layers,
  FileText,
  ShieldAlert,
  Maximize2,
  Minimize2,
  BookOpen,
  LayoutDashboard,
  Video,
  CheckCircle2,
  ListVideo,
  BarChart3,
  Megaphone,
  Compass,
  ChevronDown,
  Menu,
  X,
} from 'lucide-react';
import BroadcastMessagesPanel from './BroadcastMessagesPanel';
import CoursesAvailableView from './student/CoursesAvailableView';
import { executeAiAction } from '../services/aiClient';
import { listCertificatesForStudent } from '../services/governanceService';
import FullViewQuizArena from './student/FullViewQuizArena';
import {
  initHydrateFromDb,
  saveQuizAttempt,
  saveFlashcards,
  updateFlashcardSrs,
  simulateSrsTimeJump,
  drawUniqueTest,
  getQuestionBankCount,
  recordWeakQuestions,
  getCachedMaterials,
  hydrateCourseMaterials,
  getCachedQuizzesWithMaterials,
  getCachedQuizAttempts,
  getCachedFlashcards,
  DEFAULT_STUDENT_ID,
} from '../services/dbClient';
import {
  listAssignedPlaylistsForStudent,
  collectCourseLibraryMaterials,
  getStudentLessonProgress,
  hydratePlaylistsFromCloud,
  hydrateProgressFromCloud,
  normalizeCourseModules,
  getLastAccessedLesson,
} from '../services/playlistClient';
import {
  evaluateSubModuleLock,
  computeCourseProgress,
  computeModuleProgress,
  getLessonContentPresence,
  getLessonDocument,
  resolveContinueLearningTarget,
} from '../services/gatingEngine';
import { flushOfflineQueue } from '../services/offlineSyncQueue';
import { evaluateQuizTelemetry, stripQuizMetadata } from '../services/quizEngine';
import StudySideDrawer from './StudySideDrawer';
import {
  assignmentDueAt, hydratePracticalAssignments, listAssignmentSubmissions, listPracticalAssignments,
  PRACTICAL_ASSIGNMENTS_CHANGED,
} from '../services/practicalAssignmentService';
import StudentPlaylistView from './StudentPlaylistView';
import StudentHomeCourses from './student/StudentHomeCourses';
import StudentLearningAgenda from './student/StudentLearningAgenda';
import CohortStandingsCard from './student/CohortStandingsCard';
import ModuleMatrix from './student/ModuleMatrix';
import DashboardErrorBoundary from './student/DashboardErrorBoundary';
import QuizAnalytics from './student/QuizAnalytics';
import FlashcardsView from './student/FlashcardsView';
import PDFReferenceReader from './student/PDFReferenceReader';
import { listUserCertificates } from '../services/certificateService';
import { listUserModuleBadges } from '../services/badgeService';
import BadgeShowcase from './student/BadgeShowcase';
import { downloadCertificatePdf } from '../utils/certificatePdfGenerator';
import CourseCompletionModal from './CourseCompletionModal';
import { listCourseAssignments } from '../services/assignmentService';
import {
  calculateStreakStats,
  computeCohortMetrics,
  getStoredActivityTimestamps,
  recordActivityEvent,
} from '../services/streakEngine';
import { getCachedPdfPageProgress } from '../services/theaterSync';

export default function StudentWorkspace({
  activeVideo,
  allVideos,
  onSelectVideo,
  currentVideoTime,
  onSeekTime,
  isPlaying,
  onTogglePlay,
  playbackSpeed,
  onChangePlaybackSpeed,
  formatTime,
  studentProgress,
  diagnosticScorecard,
  aiRecommendations,
  onOpenNotepad,
  onAiStateUpdate,
  onExamStateChange,
  onVideoFullscreenHostChange,
  savedNotes = [],
  onSavedNotesHydrated,
  onOriginContextChange,
  onDueReviewCountChange,
  onLaunchTheater,
  studentId = DEFAULT_STUDENT_ID,
  studentName = 'Student',
  studentEmail = '',
  requestedView = null,
  unreadAnnouncements = 0,
  headerHeight = 57,
  searchQuery: externalSearchQuery,
  selectedPlaylistId: externalSelectedPlaylistId,
}) {
  // 4-Tab Student Sub-Navigation: 'overview' | 'study' | 'assessments' | 'revision'
  const [studentTab, setStudentTab] = useState('overview');
  const [assignmentCourseId, setAssignmentCourseId] = useState('');
  const [assignmentView, setAssignmentView] = useState(false);
  const [assignmentNow, setAssignmentNow] = useState(Date.now);
  const [, refreshAssignmentView] = useState(0);
  useEffect(() => {
    const refresh = () => { refreshAssignmentView((version) => version + 1); };
    const sync = () => { void hydratePracticalAssignments(); };
    sync();
    const timer = setInterval(() => setAssignmentNow(Date.now()), 30_000);
    window.addEventListener(PRACTICAL_ASSIGNMENTS_CHANGED, refresh);
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    return () => {
      window.removeEventListener('online', sync);
      clearInterval(timer);
      window.removeEventListener(PRACTICAL_ASSIGNMENTS_CHANGED, refresh);
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', sync);
    };
  }, [studentId]);
  const [studyMode, setStudyMode] = useState('video'); // 'video' | 'pdf'
  const [activeMediaTab, setActiveMediaTab] = useState('chapters'); // 'chapters' | 'transcript'
  const [notificationToast, setNotificationToast] = useState(null);
  const [aiStudyTip, setAiStudyTip] = useState(null);
  const [isAnalyzingQuiz, setIsAnalyzingQuiz] = useState(false);

  // Hydrate-First Persisted Data
  const [materials, setMaterials] = useState(() => getCachedMaterials());
  const [selectedMaterialId, setSelectedMaterialId] = useState(() => getCachedMaterials()[0]?.id || null);
  const [persistedQuizzes, setPersistedQuizzes] = useState(() => getCachedQuizzesWithMaterials());
  const [selectedQuizId, setSelectedQuizId] = useState(() => getCachedQuizzesWithMaterials()[0]?.id || null);
  const [pastAttempts, setPastAttempts] = useState(() =>
    getCachedQuizAttempts(studentId || DEFAULT_STUDENT_ID)
  );
  const [flashcards, setFlashcards] = useState(() => getCachedFlashcards(DEFAULT_STUDENT_ID));
  const [flippedCardIds, setFlippedCardIds] = useState({});

  // Right-Side Study Drawer State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState('notes'); // 'notes' | 'cheatsheets'
  const [drawerMaterialId, setDrawerMaterialId] = useState(null);
  const [drawerPage, setDrawerPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [enrolledMenuOpen, setEnrolledMenuOpen] = useState(false);
  const enrolledTrigger = useRef(null);
  const [courseDetailId, setCourseDetailId] = useState('');
  const [courseSection, setCourseSection] = useState('Lessons');
  const [libraryTab, setLibraryTab] = useState('notes');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavTrigger = useRef(null);
  const closeMobileNavigation = () => {
    setMobileNavOpen(false);
    mobileNavTrigger.current?.focus();
  };
  const [previewCertificate, setPreviewCertificate] = useState(null);
  const [, refreshCertificates] = useState(0);
  useEffect(() => {
    const refresh = () => refreshCertificates((count) => count + 1);
    const sync = () => { void hydrateLearningReview(); };
    window.addEventListener('cognira-certificates-updated', refresh);
    window.addEventListener('focus', sync);
    sync();
    return () => {
      window.removeEventListener('cognira-certificates-updated', refresh);
      window.removeEventListener('focus', sync);
    };
  }, [studentId, studentTab === 'certificates']);
  const [badgeRefreshTick, setBadgeRefreshTick] = useState(0);
  const [assignedPlaylistData, setAssignedPlaylistData] = useState({ playlists: [], modules: [], items: [], itemChunks: [] });
  const [selectedPlaylistId, setSelectedPlaylistId] = useState('');
  const [lessonProgress, setLessonProgress] = useState({});

  // Fullscreen Video Theater Mode State
  const videoStageRef = useRef(null);
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);

  // Fullscreen Cheat-Resistant Exam State
  const [isExamOpen, setIsExamOpen] = useState(false);
  const [examStage, setExamStage] = useState('questions'); // 'questions' | 'report'
  const [activeExamQuestions, setActiveExamQuestions] = useState([]);
  const [examBankRecycled, setExamBankRecycled] = useState(false);
  const [activeExamReport, setActiveExamReport] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [violationCount, setViolationCount] = useState(0);
  const [showViolationModal, setShowViolationModal] = useState(false);
  const [hasEnteredFullscreen, setHasEnteredFullscreen] = useState(false);

  // Silent background telemetry
  const quizStartTimeRef = useRef(Date.now());
  const questionTimersRef = useRef({});
  const optionSwitchesRef = useRef({});
  const violationLockRef = useRef(false);
  const [workspaceSyncWarning, setWorkspaceSyncWarning] = useState('');
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    const activeSid = studentId || DEFAULT_STUDENT_ID;
    initHydrateFromDb(activeSid).then((res) => {
      if (res.materials?.length) {
        setMaterials(res.materials);
        setSelectedMaterialId((prev) => prev || res.materials[0].id);
      }
      if (res.quizzes?.length) {
        setPersistedQuizzes(res.quizzes);
        setSelectedQuizId((prev) => prev || res.quizzes[0].id);
      }
      if (Array.isArray(res.attempts)) setPastAttempts(res.attempts);
      if (Array.isArray(res.flashcards)) setFlashcards(res.flashcards);
      if (res.savedNotes && onSavedNotesHydrated) onSavedNotesHydrated(res.savedNotes);
    });

    let active = true;
    const showCachedWorkspace = () => {
      const refreshed = listAssignedPlaylistsForStudent(activeSid);
      const courses = refreshed?.playlists || [];
      setAssignedPlaylistData({ playlists: courses, modules: refreshed?.modules || [], items: refreshed?.items || [], itemChunks: refreshed?.itemChunks || [] });
      setSelectedPlaylistId((previous) => courses.some((course) => (course.id || course._id) === previous)
        ? previous : courses[0]?.id || courses[0]?._id || '');
      setLessonProgress(getStudentLessonProgress(activeSid));
    };
    showCachedWorkspace();
    const refresh = async () => {
      const checks = await Promise.allSettled([
        hydratePlaylistsFromCloud(activeSid, { force: true, requireRemote: true }),
        hydrateProgressFromCloud(activeSid, { force: true, requireRemote: true }),
      ]);
      if (!active) return;
      if (checks[0].status === 'rejected') {
        await listCourseAssignments({ studentId: activeSid }).catch(() => []);
        if (!active) return;
      }
      showCachedWorkspace();
      const unavailable = checks.map((result, index) => result.status === 'rejected' ? ['Courses', 'Progress'][index] : '').filter(Boolean);
      setWorkspaceSyncWarning(unavailable.length ? `${unavailable.join(' and ')} could not sync. Showing data saved on this device.` : '');
    };
    void refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [studentId, onSavedNotesHydrated]);

  useEffect(() => {
    if (!requestedView?.tab) return;
    setStudentTab(requestedView.tab);
    if (requestedView.studyMode) setStudyMode(requestedView.studyMode);
  }, [requestedView]);

  const activeMaterial =
    materials.find((m) => (m._id || m.id) === selectedMaterialId) || materials[0] || null;
  const activeQuiz =
    persistedQuizzes.find((q) => (q._id || q.id) === selectedQuizId) || persistedQuizzes[0] || null;

  // Keep FloatingNotepad origin context synced with active Video or PDF
  useEffect(() => {
    if (!onOriginContextChange) return;
    if (studyMode === 'pdf' && activeMaterial) {
      onOriginContextChange({
        sourceType: 'pdf',
        materialId: activeMaterial._id || activeMaterial.id,
        title: activeMaterial.title,
        startTimestamp: null,
        startPage: drawerPage || 1,
      });
    } else if (activeVideo) {
      onOriginContextChange({
        sourceType: 'video',
        materialId: activeVideo.id,
        title: activeVideo.title,
        startTimestamp: currentVideoTime,
        startPage: null,
      });
    }
  }, [studyMode, activeMaterial, activeVideo, currentVideoTime, drawerPage, onOriginContextChange]);

  // 4-7-30 Spaced Repetition Filtering
  const nowMs = Date.now();
  const dueFlashcards = flashcards.filter(
    (c) => (c.srsStage ?? 0) === 0 || new Date(c.nextReviewAt || 0).getTime() <= nowMs
  );
  const maturedDueCount = dueFlashcards.filter((c) => (c.srsStage ?? 0) > 0).length;
  const hiddenScheduledCount = Math.max(0, flashcards.length - dueFlashcards.length);

  useEffect(() => {
    onDueReviewCountChange?.(dueFlashcards.length);
  }, [dueFlashcards.length, onDueReviewCountChange]);

  // Computed Strictly Course-Scoped Bento Dashboard Telemetry
  const effectiveSearchQuery =
    externalSearchQuery !== undefined ? externalSearchQuery : searchQuery;
  const effectivePlaylistId =
    externalSelectedPlaylistId !== undefined && externalSelectedPlaylistId !== ''
      ? externalSelectedPlaylistId
      : selectedPlaylistId;
  const assignedPlaylists = assignedPlaylistData?.playlists ?? [];
  const enrolledCourseKey = assignedPlaylists.map((course) => course.id || course._id).filter(Boolean).sort().join('|');
  useEffect(() => {
    if (!enrolledCourseKey) return undefined;
    let active = true;
    const refresh = async () => {
      await hydrateCourseMaterials(enrolledCourseKey.split('|'));
      if (active) setMaterials(getCachedMaterials());
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, [enrolledCourseKey, studentId]);

  const homeCourseId = assignedPlaylists.some((course) => String(course.id || course._id) === String(externalSelectedPlaylistId))
    ? String(externalSelectedPlaylistId) : '';
  const enrolledTitles = new Map(assignedPlaylists.flatMap((course) =>
    [course.id, course._id].filter(Boolean).map((id) => [String(id), course.title])));
  const practicalAssignments = listPracticalAssignments().filter((entry) => enrolledTitles.has(String(entry.courseId)));
  const submissionsByAssignment = new Map(listAssignmentSubmissions({ studentId: studentId || DEFAULT_STUDENT_ID })
    .map((submission) => [submission.assignmentId, submission]));
  const assignmentBadges = practicalAssignments.reduce((counts, entry) => {
    const due = assignmentDueAt(entry);
    const pending = !submissionsByAssignment.has(entry.id) && (due === null || due > assignmentNow);
    counts[entry.courseId] = (counts[entry.courseId] || 0) + Number(pending);
    return counts;
  }, {});
  const selectedPlaylist =
    assignedPlaylists.find((p) => (p?.id || p?._id) === effectivePlaylistId) ||
    assignedPlaylists[0] ||
    null;
  const activePlaylistId = selectedPlaylist?.id || selectedPlaylist?._id || '';
  const playlistItems = (assignedPlaylistData?.items ?? []).filter(
    (it) => !activePlaylistId || (it?.playlist_id || it?.playlistId) === activePlaylistId
  );
  const playlistItemIds = new Set(playlistItems.map((it) => it?.id || it?._id));
  const linkedDocIds = new Set(
    (assignedPlaylistData?.itemChunks ?? [])
      .filter((ch) => playlistItemIds.has(ch?.playlist_item_id))
      .map((ch) => ch?.document_id)
      .filter(Boolean)
  );
  const getProgressForItem = (itemId) => lessonProgress?.[itemId] || null;

  const courseScopedMaterials = (materials || []).filter((mat) => {
    if (!activePlaylistId) return true;
    const matId = mat?._id || mat?.id;
    if (mat?.playlistId || mat?.courseId) {
      return (mat.playlistId || mat.courseId) === activePlaylistId;
    }
    if (linkedDocIds.size > 0) {
      return linkedDocIds.has(matId);
    }
    const titleLower = String(mat?.title || '').toLowerCase();
    const courseLower = String(selectedPlaylist?.title || '').toLowerCase();
    return courseLower ? titleLower.includes(courseLower) : false;
  });
  const courseScopedMaterialIds = new Set(courseScopedMaterials.map((m) => m?._id || m?.id));

  const courseScopedAttempts = (pastAttempts || []).filter((att) => {
    if (!activePlaylistId) return true;
    if (att?.playlistId) return att.playlistId === activePlaylistId;
    return att?.materialId ? courseScopedMaterialIds.has(att.materialId) : false;
  });

  const [activityTick, setActivityTick] = useState(0);

  useEffect(() => {
    const sid = studentId || DEFAULT_STUDENT_ID;
    const onActivity = () => setActivityTick((t) => t + 1);
    const onTelemetrySync = () => {
      setPastAttempts(getCachedQuizAttempts(sid));
      setFlashcards(getCachedFlashcards(sid));
      setLessonProgress(getStudentLessonProgress(sid));
      setActivityTick((t) => t + 1);
    };
    const onMaterialsSync = () => {
      setMaterials(getCachedMaterials());
      setActivityTick((t) => t + 1);
    };
    const onPlaylistSync = () => {
      try {
        const playlistRes = listAssignedPlaylistsForStudent(sid);
        const playlistsList = Array.isArray(playlistRes?.playlists) ? playlistRes.playlists : [];
        const itemsList = Array.isArray(playlistRes?.items) ? playlistRes.items : [];
        const chunksList = Array.isArray(playlistRes?.itemChunks) ? playlistRes.itemChunks : [];
        setAssignedPlaylistData({ playlists: playlistsList, modules: playlistRes?.modules || [], items: itemsList, itemChunks: chunksList });
        setLessonProgress(getStudentLessonProgress(sid));
      } catch {
        // ignore
      }
      setActivityTick((t) => t + 1);
    };
    window.addEventListener('cognira-activity-updated', onActivity);
    window.addEventListener('cognira-pdf-progress-updated', onActivity);
    window.addEventListener('cognira-materials-updated', onMaterialsSync);
    window.addEventListener('cognira-quiz-telemetry-updated', onTelemetrySync);
    window.addEventListener('cognira-playlist-updated', onPlaylistSync);
    return () => {
      window.removeEventListener('cognira-activity-updated', onActivity);
      window.removeEventListener('cognira-pdf-progress-updated', onActivity);
      window.removeEventListener('cognira-materials-updated', onMaterialsSync);
      window.removeEventListener('cognira-quiz-telemetry-updated', onTelemetrySync);
      window.removeEventListener('cognira-playlist-updated', onPlaylistSync);
    };
    const onBadgeUpdated = () => setBadgeRefreshTick((t) => t + 1);
    const onOnline = async () => {
      const sid = studentId || DEFAULT_STUDENT_ID;
      await flushOfflineQueue().catch(() => null);
      await hydrateProgressFromCloud(sid, { force: true }).catch(() => null);
      setLessonProgress(getStudentLessonProgress(sid));
    };
    window.addEventListener('cognira-module-badge-updated', onBadgeUpdated);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('cognira-module-badge-updated', onBadgeUpdated);
      window.removeEventListener('online', onOnline);
    };
  }, [studentId]);

  const realStreakStats = calculateStreakStats({
    quizAttempts: pastAttempts,
    videoProgress: lessonProgress,
    flashcardReviews: flashcards,
    activityTimestamps: getStoredActivityTimestamps(studentId || DEFAULT_STUDENT_ID),
    storedLongestStreak: studentProgress?.longestStreak ?? 0,
  });
  const computedStreakDays = realStreakStats.currentStreak;

  const recommendedVideo = (aiRecommendations || []).find((rec) =>
    rec?.title && rec.targetVideoId && (allVideos || []).some((video) => video.id === rec.targetVideoId));
  const weakAttempt = courseScopedAttempts.find((attempt) =>
    attempt?.weakTopics?.length && courseScopedMaterials.some((mat) =>
      (mat._id || mat.id) === attempt.materialId));
  const recommendation = recommendedVideo ? {
    title: recommendedVideo.title,
    reason: recommendedVideo.reason || 'Suggested for your study plan',
    isAi: true,
    action: 'Watch', onOpen: () => handleLoadRecommendation(recommendedVideo),
  } : weakAttempt ? {
    title: weakAttempt.weakTopics[0],
    reason: 'Review a topic from a previous quiz',
    action: 'Read material', onOpen: () => handleOpenPdfModule(courseScopedMaterials.find((mat) =>
      (mat._id || mat.id) === weakAttempt.materialId)),
  } : null;

  const homeCourses = (['overview', 'playlists', 'library'].includes(studentTab) || drawerOpen) ? assignedPlaylists.map((course) => {
    const id = String(course.id || course._id);
    const courseIds = new Set([course.id, course._id].filter(Boolean).map(String));
    const sid = studentId || DEFAULT_STUDENT_ID;
    const modules = normalizeCourseModules(id, assignedPlaylistData);
    const lessons = modules.flatMap((module) => module.lectures || []);
    const lessonIds = new Set(lessons.map((lesson) => lesson.id || lesson._id));
    const itemChunks = (assignedPlaylistData.itemChunks || []).filter((chunk) => lessonIds.has(chunk.playlist_item_id));
    const linkedIds = new Set([
      ...itemChunks.map((chunk) => chunk.document_id),
      ...lessons.flatMap((lesson) => [
        lesson.attached_pdf_id, (lesson.primary_document || lesson.primaryDocument)?.id,
        ...(lesson.attachedPdfs || []).map((attachment) => attachment.id),
        ...(lesson.assets || []).map((asset) => asset.id),
      ]),
    ].filter(Boolean));
    const references = (materials || []).filter((material) =>
      linkedIds.has(material.id || material._id) ||
      courseIds.has(String(material.playlistId || material.courseId || material.course_id || material.playlist_id || '')));
    const referenceIds = new Set(references.map((material) => material.id || material._id));
    const context = { course, itemChunks, materials: references, studentId: sid, attempts: pastAttempts };
    const completion = computeCourseProgress(course, modules, lessonProgress, context);
    const target = resolveContinueLearningTarget({
      course, modules, allLectures: lessons, progressMap: lessonProgress,
      lastAccessedId: getLastAccessedLesson(sid, id), options: context,
    });
    const courseQuizzes = (persistedQuizzes || []).filter((quiz) =>
      courseIds.has(String(quiz.linkedCourseId || quiz.courseId || quiz.course_id || quiz.playlistId || '')) ||
      referenceIds.has(quiz.materialId || quiz.material_id));
    const linkedQuizIds = new Map(courseQuizzes.map((quiz) => [
      quiz.id || quiz._id, quiz.linkedLectureId || quiz.lectureId || quiz.id || quiz._id,
    ]));
    const passed = new Map();
    for (const attempt of pastAttempts || []) {
      const attemptId = attempt.quizId || attempt.lectureId || attempt.quiz_id || attempt.materialId;
      const quizId = linkedQuizIds.get(attemptId) || attemptId;
      if (!quizId) continue;
      const scope = attempt.playlistId || attempt.courseId || attempt.course_id;
      if (!courseIds.has(String(scope || '')) && !lessonIds.has(quizId) && !linkedQuizIds.has(attemptId) &&
        !referenceIds.has(attempt.materialId)) continue;
      const score = Number(attempt.scorePercentage ?? attempt.score_percentage ?? attempt.scorePct);
      if (Number.isFinite(score)) passed.set(quizId, Math.max(passed.get(quizId) ?? 0, score));
    }
    const quizIds = new Set([
      ...lessons.filter((lesson) => getLessonContentPresence(lesson, context).hasQuiz).map((lesson) => lesson.id || lesson._id),
      ...linkedQuizIds.values(),
      ...passed.keys(),
    ].filter(Boolean));

    const rows = modules.flatMap((module) => {
      const moduleLectures = module.lectures || [];
      const moduleProgressPct = computeModuleProgress(module, moduleLectures, lessonProgress, context).progressPct;
      return moduleLectures.flatMap((lesson, index) => {
        const lessonId = lesson.id || lesson._id;
        const progress = getProgressForItem(lessonId);
        const { hasVideo, hasDocument, hasQuiz } = getLessonContentPresence(lesson, context);
        if (!lessonId || (!hasVideo && !hasDocument && !hasQuiz)) return [];
        const lock = evaluateSubModuleLock({
          lesson, lessonIndex: index, module, moduleLectures, allModules: modules, allLectures: lessons,
          progressMap: lessonProgress, courseProgressPct: completion.progressPct, moduleProgressPct, ...context,
        });
        const doc = getLessonDocument(lesson);
        const pdfId = doc?.id || lesson.attached_pdf_id || lesson.attachedPdfs?.[0]?.id ||
          itemChunks.find((chunk) => chunk.playlist_item_id === lessonId)?.document_id || `doc-${lessonId}`;
        const preferred = (target.lesson?.id || target.lesson?._id) === lessonId;
        const lessonAction = preferred && ['reading', 'video', 'quiz'].includes(target.actionType)
          ? target.actionType : hasVideo ? 'video' : hasDocument ? 'reading' : 'quiz';
        const reading = lessonAction === 'reading';
        const pdf = reading ? getCachedPdfPageProgress(pdfId, doc?.pageCount || doc?.pages?.length || 1, sid) : null;
        const storedScore = progress?.best_quiz_score == null ? null : Number(progress.best_quiz_score);
        const attemptScore = passed.get(lessonId);
        const score = attemptScore === undefined ? storedScore : Math.max(storedScore ?? 0, attemptScore);
        return [{
          id: lessonId, courseId: id, code: lesson.code, title: lesson.title || 'Untitled lesson',
          subtitle: module.title, moduleId: module.id, type: 'playlist',
          lessonAction,
          launchLabel: reading ? (doc && (doc.type || 'pdf') !== 'pdf' ? 'Read Notes' : 'Open PDF') :
            lessonAction === 'video' ? Number(progress?.last_position_seconds) > 0 && !progress?.video_completed ? 'Resume Video' : 'Launch Lecture' : 'Start Quiz',
          preferred,
          gateContext: context,
          passivePct: pdf ? Math.min(100, Math.round(100 * pdf.readPages.length / Math.max(1, pdf.totalPages))) :
            progress?.video_completed ? 100 : Number(progress?.watch_percentage ?? progress?.watched_pct ?? progress?.passive_pct ?? 0),
          activePct: score, notesCount: savedNotes.filter((note) => note?.materialId === lessonId || note?.sourceTitle === lesson.title).length,
          isReadingOnly: reading, hasDocument,
          documentLabel: doc && (doc.type || 'pdf') !== 'pdf' ? 'Read Notes' : 'Open PDF',
          documentLastPage: getCachedPdfPageProgress(pdfId, doc?.pageCount || doc?.pages?.length || 1, sid)?.lastPage || 1,
          lastPage: pdf?.lastPage || (preferred ? target.lastReadPage : 1) || 1, ...lock,
        }];
      });
    });
    const referenceRows = references.filter((ref) => !linkedIds.has(ref.id || ref._id)).map((ref, index) => {
      const refId = ref.id || ref._id;
      const pdf = getCachedPdfPageProgress(refId, ref.pageCount || 1, sid);
      const total = Math.max(1, pdf.totalPages || ref.pageCount || 1);
      const scores = (pastAttempts || []).filter((attempt) => attempt.materialId === refId &&
        (!(attempt.playlistId || attempt.courseId) || courseIds.has(String(attempt.playlistId || attempt.courseId))))
        .map((attempt) => Number(attempt.scorePercentage ?? attempt.score_percentage ?? attempt.scorePct)).filter(Number.isFinite);
      return {
        id: refId, courseId: id, code: `PDF ${index + 1}`, title: ref.title || 'Course PDF', subtitle: `${total} pages`,
        passivePct: Math.min(100, Math.round(100 * pdf.readPages.length / total)), activePct: scores.length ? Math.max(...scores) : null,
        notesCount: savedNotes.filter((note) => note.materialId === refId || note.sourceTitle === ref.title).length,
        readPagesCount: pdf.readPages.length, totalPages: total, lastPage: pdf.lastPage || 1, type: 'pdf', launchLabel: 'Open PDF',
      };
    });
    const assignmentCounts = { pending: 0, submitted: 0, graded: 0, overdue: 0 };
    const courseAssignments = practicalAssignments.filter((assignment) => courseIds.has(String(assignment.courseId)));
    for (const assignment of courseAssignments) {
      const submission = submissionsByAssignment.get(assignment.id);
      if (submission?.status === 'graded') assignmentCounts.graded += 1;
      else if (submission) assignmentCounts.submitted += 1;
      else if ((assignmentDueAt(assignment) ?? Infinity) <= assignmentNow) assignmentCounts.overdue += 1;
      else assignmentCounts.pending += 1;
    }
    const assignmentTarget = courseAssignments.find((assignment) => !submissionsByAssignment.has(assignment.id) &&
      (assignmentDueAt(assignment) ?? Infinity) > assignmentNow &&
      (target.status !== 'in_progress' || !assignment.moduleId || assignment.moduleId === target.module?.id));
    const query = studentTab === 'library' || drawerOpen ? '' : (effectiveSearchQuery || '').trim().toLowerCase();
    const completionPct = lessons.length ? completion.progressPct : referenceRows.length
      ? Math.round(referenceRows.reduce((sum, row) => sum + row.passivePct, 0) / referenceRows.length) : 0;
    return {
      id, title: course.title, completionPct, assignmentCounts, target, assignmentTarget, referenceTarget: referenceRows[0], gateContext: context,
      masteryPct: quizIds.size ? Math.round(100 * [...quizIds].filter((quizId) => (
        Math.max(Number(lessonProgress[quizId]?.best_quiz_score) || 0, passed.get(quizId) || 0) > 60
      )).length / quizIds.size) : null,
      rows: [...rows, ...referenceRows].filter((row) => !query ||
        [course.title, row.title, row.subtitle, row.code].some((value) => String(value || '').toLowerCase().includes(query))),
    };
  }) : [];

  const libraryMaterials = studentTab === 'library' || drawerOpen
    ? collectCourseLibraryMaterials(assignedPlaylistData, materials).map((material) => {
      const lesson = homeCourses.find((course) => course.id === material.courseId)?.rows
        .find((row) => row.id === material.lectureId);
      return lesson?.isLocked ? { ...material, lockReason: lesson.lockReason || 'Complete the prerequisite lesson.' } : material;
    }) : [];

  function canLaunchCourseLesson(row) {
    const context = row.gateContext;
    if (!context) return false;
    const fresh = listAssignedPlaylistsForStudent(context.studentId);
    const store = fresh?.playlists?.some((course) => String(course.id || course._id) === row.courseId)
      ? fresh : assignedPlaylistData;
    const modules = normalizeCourseModules(row.courseId, store);
    const module = modules.find((entry) => entry.lectures?.some((lesson) => (lesson.id || lesson._id) === row.id));
    const index = module?.lectures.findIndex((lesson) => (lesson.id || lesson._id) === row.id) ?? -1;
    if (index < 0) return false;
    const progressMap = { ...lessonProgress, ...getStudentLessonProgress(context.studentId) };
    const options = { ...context, itemChunks: store.itemChunks || context.itemChunks,
      attempts: getCachedQuizAttempts(context.studentId) };
    return !evaluateSubModuleLock({
      ...options, lesson: module.lectures[index], lessonIndex: index, module, moduleLectures: module.lectures,
      allModules: modules, allLectures: modules.flatMap((entry) => entry.lectures), progressMap,
      courseProgressPct: computeCourseProgress(context.course, modules, progressMap, options).progressPct,
      moduleProgressPct: computeModuleProgress(module, module.lectures, progressMap, options).progressPct,
    }).isLocked;
  }

  const visibleHomeCourses = homeCourseId ? homeCourses.filter((course) => course.id === homeCourseId) : homeCourses;

  function openDashboardAssignment(courseId, assignmentId) {
    if (onLaunchTheater) {
      onLaunchTheater(courseId, { actionType: 'assignment', assignmentId });
    } else {
      setAssignmentCourseId(courseId);
      setAssignmentView(true);
      setStudentTab('assessments');
    }
  }

  function resumeDashboardCourse(course, prioritizeAssignment = true) {
    const { target, assignmentTarget, referenceTarget } = course;
    if (prioritizeAssignment && assignmentTarget && (target.actionType === 'assignment' || target.status !== 'in_progress')) {
      openDashboardAssignment(course.id, assignmentTarget.id);
    } else if (target.status === 'empty' && referenceTarget) {
      setDrawerMaterialId(referenceTarget.id);
      setDrawerPage(referenceTarget.lastPage);
      setDrawerTab('cheatsheets');
      setDrawerOpen(true);
    } else if (target.status === 'in_progress' && ['video', 'reading', 'quiz'].includes(target.actionType)) {
      const itemId = target.lesson?.id || target.lesson?._id;
      if (!canLaunchCourseLesson({ id: itemId, courseId: course.id, gateContext: course.gateContext })) return;
      onLaunchTheater?.(course.id, { itemId, actionType: target.actionType, pageNumber: target.lastReadPage });
    } else onLaunchTheater?.(course.id);
  }

  const progressPercent = activeVideo ? (currentVideoTime / activeVideo.duration) * 100 : 0;

  // --- Video Fullscreen Theater Toggle ---
  const handleToggleVideoFullscreen = async () => {
    const stageEl = videoStageRef.current;
    if (!stageEl) return;

    if (document.fullscreenElement === stageEl) {
      await document.exitFullscreen?.().catch(() => {});
      setIsVideoFullscreen(false);
      onVideoFullscreenHostChange?.(null);
      return;
    }

    if (isVideoFullscreen) {
      // CSS fallback exit
      setIsVideoFullscreen(false);
      onVideoFullscreenHostChange?.(null);
      return;
    }

    try {
      if (stageEl.requestFullscreen) {
        await stageEl.requestFullscreen();
        setIsVideoFullscreen(true);
        onVideoFullscreenHostChange?.(stageEl);
      } else {
        setIsVideoFullscreen(true);
      }
    } catch {
      // Graceful CSS fixed inset-0 z-40 fallback
      setIsVideoFullscreen(true);
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      const stageEl = videoStageRef.current;
      if (document.fullscreenElement && stageEl && document.fullscreenElement === stageEl) {
        setIsVideoFullscreen(true);
        onVideoFullscreenHostChange?.(stageEl);
      } else if (!document.fullscreenElement && !isExamOpen) {
        setIsVideoFullscreen(false);
        onVideoFullscreenHostChange?.(null);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, [isExamOpen, onVideoFullscreenHostChange]);

  const handleLoadRecommendation = (rec) => {
    const target = allVideos.find((v) => v.id === rec.targetVideoId);
    if (target) {
      onSelectVideo(target);
      onSeekTime(0);
      setStudyMode('video');
      setStudentTab('study');
      setNotificationToast(`Loaded "${target.title}"`);
      setTimeout(() => setNotificationToast(null), 3500);
    }
  };

  const handleOpenPdfModule = (mat) => {
    setSelectedMaterialId(mat._id || mat.id);
    setStudyMode('pdf');
    setStudentTab('study');
  };

  const handleOpenVideoModule = (vid) => {
    onSelectVideo(vid);
    setStudyMode('video');
    setStudentTab('study');
  };

  const handleGenerateAiStudyTip = async () => {
    setIsAnalyzingQuiz(true);
    const weakTest = diagnosticScorecard.find((t) => t.score < 60) || diagnosticScorecard[0];
    const result = await executeAiAction('student_recommend', {
      topic: weakTest?.topic || 'Neural Network Optimization',
      query: `${weakTest?.quizTitle}: ${weakTest?.diagnosticDetail || ''}`,
    });
    setIsAnalyzingQuiz(false);

    if (result?.quota && onAiStateUpdate) {
      onAiStateUpdate({
        tier: result.tier,
        tierLabel: result.tierLabel,
        quota: result.quota,
      });
    }

    if (!result?.blocked && result?.studyTip) {
      setAiStudyTip(result.studyTip);
    }
  };

  // --- Submit Quiz & Transition In-Fullscreen to Results & Improvement Report ---
  const finalizeQuizSubmission = useCallback(
    async (integrityFlag = null) => {
      if (isSubmittingRef.current || !activeQuiz) return;
      isSubmittingRef.current = true;

      const questions =
        activeExamQuestions.length > 0
          ? activeExamQuestions
          : activeQuiz.questions_json || activeQuiz.questions || [];
      const telemetry = {};
      questions.forEach((q) => {
        const qId = q._id || q.id;
        telemetry[qId] = {
          selected_index: quizAnswers[qId] ?? null,
          time_spent_sec: questionTimersRef.current[qId] || q.expectedTimeSec || q.metadata?.expected_time_sec || 40,
          option_switches: optionSwitchesRef.current[qId] || 0,
        };
      });

      const evaluation = evaluateQuizTelemetry({
        questions,
        answers: quizAnswers,
        telemetry,
      });

      const newFlashcards = evaluation.missedDiagnoses.map((m) => {
        const matchedQ = questions.find((q) => (q._id || q.id) === m.questionId);
        const correctIdx = matchedQ?.correctIndex ?? matchedQ?.correct_index ?? 0;
        return {
          studentId: DEFAULT_STUDENT_ID,
          materialId: activeQuiz.materialId || activeQuiz.material_id,
          sourceSection: m.subtopic || m.conceptTag || 'Core Concept',
          pageRef: m.pageRef || 'Pages 1–3',
          conceptTag: m.conceptTag || 'Review Concept',
          frontPrompt: matchedQ?.question || m.conceptTag,
          backExplanation: `${matchedQ?.options?.[correctIdx] || ''} — ${
            m.remediationHint || m.diagnosis
          }`,
          masteryLevel: 1,
        };
      });

      const analysisReport = {
        quizTitle: activeQuiz.courses_materials?.title || activeQuiz.title || 'Assessment',
        correctCount: evaluation.correctCount,
        totalQuestions: evaluation.totalQuestions,
        integrityStatus: integrityFlag ? integrityFlag : 'Verified Clean',
        behavioralCounts: evaluation.behavioralCounts,
        missedDiagnoses: evaluation.missedDiagnoses,
        summary: integrityFlag
          ? `Auto-submitted (${integrityFlag}). Scored ${evaluation.scorePct}%.`
          : evaluation.missedDiagnoses.length === 0
          ? 'Solid Mastery across all 6 questions!'
          : `Scored ${evaluation.scorePct}%. Added ${newFlashcards.length} spaced-repetition flashcard(s).`,
      };

      const savedAtt = await saveQuizAttempt({
        studentId: DEFAULT_STUDENT_ID,
        quizId: activeQuiz._id || activeQuiz.id,
        materialId: activeQuiz.materialId || activeQuiz.material_id,
        answersTelemetry: telemetry,
        scorePct: evaluation.scorePct,
        aiDiagnosis: analysisReport,
      });
      recordActivityEvent(studentId || DEFAULT_STUDENT_ID);

      if (evaluation.weakQuestionIds.length > 0) {
        await recordWeakQuestions(DEFAULT_STUDENT_ID, evaluation.weakQuestionIds);
      }

      if (newFlashcards.length > 0) {
        const savedFc = await saveFlashcards(newFlashcards);
        if (savedFc?.data) {
          setFlashcards((prev) => [...savedFc.data, ...prev]);
        }
      }

      // Keep browser fullscreen active and transition directly to In-Fullscreen Report!
      setShowViolationModal(false);
      setActiveExamReport({ ...savedAtt.data, scorePct: evaluation.scorePct, analysisReport });
      setExamStage('report');
      setPastAttempts((prev) => [savedAtt.data, ...prev]);
      isSubmittingRef.current = false;
    },
    [activeQuiz, activeExamQuestions, quizAnswers, studentId]
  );

  // --- Start Fullscreen Exam (Draws 6 Unique Stratified Questions) ---
  const handleStartExam = async (quizObj) => {
    const targetQuiz = quizObj || activeQuiz;
    if (!targetQuiz) return;
    setSelectedQuizId(targetQuiz._id || targetQuiz.id);

    const matId = targetQuiz.materialId || targetQuiz.material_id;
    const drawRes = await drawUniqueTest({
      studentId: DEFAULT_STUDENT_ID,
      materialId: matId,
    });

    const drawnQuestions =
      drawRes?.selectedQuestions?.length > 0
        ? drawRes.selectedQuestions
        : (targetQuiz.questions_json || targetQuiz.questions || []).slice(0, 6);

    setActiveExamQuestions(drawnQuestions);
    setExamBankRecycled(Boolean(drawRes?.bankRecycled));
    setQuizAnswers({});
    setActiveExamReport(null);
    setExamStage('questions');
    setViolationCount(0);
    setShowViolationModal(false);
    setHasEnteredFullscreen(false);
    quizStartTimeRef.current = Date.now();
    questionTimersRef.current = {};
    optionSwitchesRef.current = {};
    isSubmittingRef.current = false;
    violationLockRef.current = false;

    setIsExamOpen(true);
    onExamStateChange?.(true);

    if (document.documentElement.requestFullscreen) {
      document.documentElement
        .requestFullscreen()
        .then(() => setHasEnteredFullscreen(true))
        .catch(() => {});
    }
  };

  const handleExitExamToRevision = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    setIsExamOpen(false);
    setShowViolationModal(false);
    onExamStateChange?.(false);
    setStudentTab('revision');
  };

  // --- Anti-Cheat Enforcement Listeners (active only during questions stage) ---
  const registerViolation = useCallback(() => {
    if (!isExamOpen || examStage !== 'questions' || isSubmittingRef.current || violationLockRef.current) {
      return;
    }
    violationLockRef.current = true;
    setTimeout(() => {
      violationLockRef.current = false;
    }, 600);

    setViolationCount((prev) => {
      const next = prev + 1;
      if (next >= 2) {
        finalizeQuizSubmission('Flagged: Tab/Fullscreen Exit');
      } else {
        setShowViolationModal(true);
      }
      return next;
    });
  }, [isExamOpen, examStage, finalizeQuizSubmission]);

  useEffect(() => {
    if (!isExamOpen || examStage !== 'questions') return;

    const handleVisibility = () => {
      if (document.hidden) registerViolation();
    };
    const handleBlur = () => {
      registerViolation();
    };
    const handleFullscreenChange = () => {
      if (document.fullscreenElement) {
        setHasEnteredFullscreen(true);
      } else if (hasEnteredFullscreen) {
        registerViolation();
      }
    };
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'f'].includes(e.key.toLowerCase())) {
        e.preventDefault();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isExamOpen, examStage, hasEnteredFullscreen, registerViolation]);

  const handleReturnToFullscreen = () => {
    setShowViolationModal(false);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const handleSelectOption = (qId, optIdx) => {
    setQuizAnswers((prev) => {
      if (prev[qId] !== undefined && prev[qId] !== optIdx) {
        optionSwitchesRef.current[qId] = (optionSwitchesRef.current[qId] || 0) + 1;
      }
      return { ...prev, [qId]: optIdx };
    });
    questionTimersRef.current[qId] = Math.max(
      4,
      Math.round((Date.now() - quizStartTimeRef.current) / 1000)
    );
  };

  const handleFlashcardSrs = async (card, outcome) => {
    const res = await updateFlashcardSrs(card.id, outcome);
    if (res?.data) {
      setFlashcards((prev) => prev.map((c) => (c.id === card.id ? res.data : c)));
      recordActivityEvent(studentId || DEFAULT_STUDENT_ID);
      if (outcome === 'got_it') {
        const days = res.data.srsStage === 1 ? 4 : res.data.srsStage === 2 ? 7 : 30;
        setNotificationToast(`Scheduled "${card.concept_tag}" for review in +${days} days`);
        setTimeout(() => setNotificationToast(null), 4000);
      }
    }
  };

  const handleSimulateTimeJump = (days) => {
    const updated = simulateSrsTimeJump(days, DEFAULT_STUDENT_ID);
    setFlashcards(updated);
    setNotificationToast(`Simulated +${days} days — matured flashcards are now due for review.`);
    setTimeout(() => setNotificationToast(null), 4000);
  };

  const handleOpenSourcePdfFromFlashcard = (card) => {
    const targetMatId = card.materialId || materials[0]?._id || materials[0]?.id;
    const pageMatch = String(card.pageRef || '1').match(/\d+/);
    const targetPage = pageMatch ? Number(pageMatch[0]) : 1;
    setDrawerMaterialId(targetMatId);
    setDrawerPage(targetPage);
    setDrawerTab('cheatsheets');
    setDrawerOpen(true);
  };

  const handleJumpToSource = ({ sourceType, materialId, timestampSeconds, pageNumber }) => {
    if (sourceType === 'pdf') {
      const targetMat = materials.find((m) => (m._id || m.id) === materialId) || materials[0];
      if (targetMat) setSelectedMaterialId(targetMat._id || targetMat.id);
      setDrawerMaterialId(materialId || targetMat?._id || targetMat?.id);
      setDrawerPage(pageNumber || 1);
      setStudyMode('pdf');
      setStudentTab('study');
      setDrawerOpen(false);
    } else {
      const targetVid = allVideos.find((v) => v.id === materialId) || allVideos[0];
      if (targetVid) onSelectVideo(targetVid);
      onSeekTime(timestampSeconds || 0);
      setStudyMode('video');
      setStudentTab('study');
      setDrawerOpen(false);
    }
  };

  const isDistractionFreeMode = isExamOpen || (studentTab === 'assessments' && !assignmentView) || (studentTab === 'study' && studyMode === 'pdf');
  const prefersReducedMotion = useReducedMotion();
  const hoverCoursesGroupTimerRef = useRef(null);
  const [supportMode, setSupportMode] = useState(null);
  const [supportSnapshot, setSupportSnapshot] = useState(null);
  const detailCourse = homeCourses.find((course) => course.id === courseDetailId);
  const personalBestScore = computeCohortMetrics({ studentId, attempts: pastAttempts }).personalBest;
  const sidebarGroups = [
    ['Learn', 'text-indigo-700 dark:text-indigo-300', [
      { id: 'overview', label: 'Home', icon: LayoutDashboard },
      { id: 'playlists', label: 'My Courses', icon: ListVideo },
      { id: 'courses_available', label: 'Browse Courses', icon: Compass },
      { id: 'assessments', label: 'Assignments', icon: FileText },
    ]],
    ['Study', 'text-teal-700 dark:text-teal-300', [
      { id: 'library', label: 'Study Library', icon: BookOpen },
      { id: 'analytics', label: 'Quiz Results', icon: BarChart3 },
    ]],
    ['Updates', 'text-violet-700 dark:text-violet-300', [
      { id: 'broadcasts', label: 'Announcements', icon: Megaphone },
      { id: 'certificates', label: 'Certificates', icon: Award },
    ]],
  ];

  function openAssignments() {
    setDrawerOpen(false);
    setAssignmentCourseId('');
    setAssignmentView(true);
    setStudentTab('assessments');
  }

  function navigate(tab) {
    setDrawerOpen(false);
    setMobileNavOpen(false);
    setEnrolledMenuOpen(false);
    if (tab === 'assessments') openAssignments();
    else {
      if (tab === 'playlists') setCourseDetailId('');
      setStudentTab(tab);
    }
  }

  function openCourseDetails(id) {
    setDrawerOpen(false);
    setMobileNavOpen(false);
    setEnrolledMenuOpen(false);
    setCourseDetailId(String(id));
    setCourseSection('Lessons');
    setStudentTab('playlists');
  }

  function launchProgressRow(row) {
    if (row.isLocked) return;
    if (row.type === 'playlist') {
      if (!canLaunchCourseLesson(row)) return;
      onLaunchTheater?.(row.courseId, { itemId: row.id, pageNumber: row.lastPage, actionType: row.lessonAction });
    } else {
      setDrawerMaterialId(row.id);
      setDrawerPage(row.lastPage || 1);
      setDrawerTab('cheatsheets');
      setDrawerOpen(true);
    }
  }

  const sectionControl = 'rounded-lg px-3 py-2 text-sm font-semibold aria-pressed:bg-indigo-100 aria-pressed:text-indigo-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-slate-800 dark:aria-pressed:bg-indigo-950 dark:aria-pressed:text-indigo-200';

  function renderAssignments(courseId = '') {
    return (
      <section aria-label="Course assignments" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900 dark:text-slate-100">Assignments</h2>
          {!courseId && <select aria-label="Filter assignments by course" value={assignmentCourseId}
            onChange={(event) => setAssignmentCourseId(event.target.value)}
            className="rounded-xl border border-slate-200 bg-transparent px-3 py-2 text-xs dark:border-slate-700">
            <option value="">All enrolled courses</option>
            {[...enrolledTitles].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </select>}
        </div>
        {(() => {
          const filterId = courseId || assignmentCourseId;
          const visible = practicalAssignments.filter((entry) => !filterId || String(entry.courseId) === filterId);
          if (!visible.length) return <p className="text-sm text-slate-500">No assignments for this course yet.</p>;
          return visible.map((entry) => {
            const submission = submissionsByAssignment.get(entry.id);
            const due = assignmentDueAt(entry);
            const overdue = due !== null && due <= assignmentNow;
            const minutesLeft = due === null ? 0 : Math.max(1, Math.ceil((due - assignmentNow) / 60_000));
            const timeLeft = minutesLeft >= 60 ? `${Math.floor(minutesLeft / 60)}h ${minutesLeft % 60}m` : `${minutesLeft}m`;
            const status = submission?.status === 'graded' ? 'Graded' : submission ? 'Submitted' : 'Pending';
            return (
              <article key={entry.id} className="space-y-2 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">{enrolledTitles.get(String(entry.courseId))}{entry.moduleId ? '' : ' / Course-wide'}</p>
                    <h3 className="font-bold">{entry.title}</h3>
                  </div>
                  <span className="rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">{status}</span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300">{entry.prompt}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {due === null ? 'No deadline' : <>Due <time dateTime={new Date(due).toISOString()}>{new Date(due).toLocaleString()}</time>
                    {!submission && (overdue ? ' / Deadline passed' : ` / ${timeLeft} left`)}</>}
                </p>
                {submission?.status === 'graded' && submission.feedback?.trim() && <p className="whitespace-pre-wrap break-words text-sm">{submission.feedback}</p>}
                {submission?.status === 'graded' && submission.scorePct != null && (
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">Score {submission.scorePct}%</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white"
                    onClick={() => onLaunchTheater?.(entry.courseId, { actionType: 'assignment', assignmentId: entry.id })}>
                    {submission || overdue ? 'View Assignment' : 'Open & Submit'}
                  </button>
                  {entry.attachmentDataOrUrl && /^(https?:|data:)/i.test(entry.attachmentDataOrUrl) && (
                    <a className="rounded-lg border border-indigo-300 px-3 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300"
                      href={entry.attachmentDataOrUrl} download={entry.attachmentName || 'assignment-brief'}>Download Brief</a>
                  )}
                </div>
              </article>
            );
          });
        })()}
      </section>
    );
  }

  const supportContext = {
    courseId: detailCourse?.id || activePlaylistId,
    courseTitle: detailCourse?.title || selectedPlaylist?.title,
    ...(studentTab === 'study' && studyMode === 'pdf' ? { page: drawerPage } :
      studentTab === 'study' && activeVideo ? {
        lectureId: activeVideo.id || activeVideo._id, lectureTitle: activeVideo.title, timestamp: currentVideoTime,
      } : {}),
    surface: 'Student workspace',
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-[calc(100vh-3.5rem)] bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex animate-in fade-in duration-200 transition-colors">
      {/* Toast Alert */}
      {notificationToast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[100] max-w-sm w-auto break-words bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-4 py-3 rounded-2xl shadow-xl flex items-center space-x-3 border border-slate-200 dark:border-slate-700"
        >
          <Sparkles className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
          <span className="text-xs font-semibold break-words">{notificationToast}</span>
        </div>
      )}

      {!isDistractionFreeMode && (
        <>
          <button ref={mobileNavTrigger} type="button" aria-expanded={mobileNavOpen} aria-controls="student-workspace-nav"
            onClick={() => mobileNavOpen ? closeMobileNavigation() : setMobileNavOpen(true)}
            className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-full bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-900/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 md:hidden">
            {mobileNavOpen ? <X className="size-4" aria-hidden="true" /> : <Menu className="size-4" aria-hidden="true" />}
            {mobileNavOpen ? 'Close menu' : 'Menu'}
          </button>
          {mobileNavOpen && <div aria-hidden="true" onClick={closeMobileNavigation}
            className="fixed inset-x-0 bottom-0 z-20 bg-slate-950/35 md:hidden"
            style={{ top: headerHeight }} />}
          <aside id="student-workspace-nav" aria-label="Student Workspace Sidebar"
            style={{ '--student-header-height': headerHeight + 'px' }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              if (mobileNavOpen) closeMobileNavigation();
              else if (enrolledMenuOpen) enrolledTrigger.current?.focus();
              setEnrolledMenuOpen(false);
            }}
            className={(mobileNavOpen ? 'flex' : 'hidden md:flex') + ' fixed bottom-16 left-3 top-[calc(var(--student-header-height)+0.5rem)] z-30 w-[min(17rem,calc(100vw-1.5rem))] flex-col overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 dark:border-slate-800 dark:bg-[#0d111d] md:sticky md:bottom-auto md:left-auto md:top-[var(--student-header-height)] md:h-[calc(100dvh-var(--student-header-height))] md:w-60 md:shrink-0 md:self-start md:rounded-none md:border-y-0 md:border-l-0 md:shadow-none'}>
            <nav aria-label="Student navigation" className="flex-1 space-y-4 p-3 sm:p-4">
              {sidebarGroups.map(([group, accent, items]) => (
                <div key={group} className="space-y-1">
                  <p className={'px-2.5 pb-1 text-[11px] font-bold uppercase tracking-wider ' + accent}>{group}</p>
                  {items.map(({ id, label, icon: Icon }) => {
                    const current = drawerOpen ? id === 'library' : studentTab === id || (id === 'library' && studentTab === 'flashcards');
                    const hasCourses = id === 'playlists' && assignedPlaylists.length > 0;
                    return (
                      <div
                        key={id}
                        onMouseEnter={() => {
                          if (!hasCourses) return;
                          if (hoverCoursesGroupTimerRef.current) clearTimeout(hoverCoursesGroupTimerRef.current);
                          setEnrolledMenuOpen(true);
                        }}
                        onMouseLeave={() => {
                          if (!hasCourses) return;
                          if (hoverCoursesGroupTimerRef.current) clearTimeout(hoverCoursesGroupTimerRef.current);
                          hoverCoursesGroupTimerRef.current = setTimeout(() => {
                            setEnrolledMenuOpen(false);
                          }, 180);
                        }}
                      >
                        <div className={'relative flex items-center rounded-xl border transition-colors duration-150 ' + (current
                          ? 'border-indigo-200 text-indigo-950 dark:border-indigo-900 dark:text-indigo-100'
                          : 'border-transparent text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70')}>
                          {current && (
                            <motion.span
                              layoutId="student-nav-pill"
                              aria-hidden="true"
                              transition={prefersReducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 460, damping: 34 }}
                              className="absolute inset-0 rounded-xl bg-indigo-50 dark:bg-indigo-950/80 z-0"
                            />
                          )}
                          <button type="button" aria-current={current ? 'page' : undefined} onClick={() => navigate(id)}
                            className="relative z-10 flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-indigo-500">
                            <Icon className={'size-4 shrink-0 ' + accent} aria-hidden="true" />
                            <span className="min-w-0 flex-1">{label}</span>
                            {id === 'broadcasts' && unreadAnnouncements > 0 && <span aria-label={unreadAnnouncements + ' unread'}
                              className="rounded-full bg-violet-100 px-1.5 text-xs tabular-nums text-violet-950 dark:bg-violet-900 dark:text-violet-100">{unreadAnnouncements}</span>}
                          </button>
                          {hasCourses && <button type="button" ref={enrolledTrigger} aria-label="Quick course links" aria-expanded={enrolledMenuOpen}
                            aria-controls="enrolled-course-links" onClick={() => setEnrolledMenuOpen(!enrolledMenuOpen)}
                            className="relative z-10 mr-0.5 grid size-9 shrink-0 place-items-center rounded-lg transition-colors duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-indigo-100/70 focus-visible:outline-2 focus-visible:outline-indigo-500 motion-reduce:transition-none dark:hover:bg-indigo-900/70">
                            <ChevronDown className={'size-4 transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ' + (enrolledMenuOpen ? 'rotate-180' : '')} aria-hidden="true" />
                          </button>}
                        </div>
                        <AnimatePresence initial={false}>
                          {hasCourses && enrolledMenuOpen && (
                            <motion.ul
                              id="enrolled-course-links"
                              initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
                              className="pt-1.5 pb-1 ml-4 space-y-1 border-l border-indigo-200 pl-2 dark:border-indigo-800"
                            >
                              {assignedPlaylists.map((course) => {
                                const courseId = String(course.id || course._id);
                                const active = studentTab === 'playlists' && !drawerOpen && courseDetailId === courseId;

                                return (
                                  <li key={courseId}>
                                    <button
                                      type="button"
                                      aria-current={active ? 'location' : undefined}
                                      onClick={() => openCourseDetails(courseId)}
                                      className="group flex min-h-9 w-full items-center gap-2 break-words rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-all duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-indigo-50/90 hover:text-indigo-950 focus-visible:outline-2 focus-visible:outline-indigo-500 aria-[current=location]:bg-indigo-100 aria-[current=location]:text-indigo-900 motion-reduce:transition-none dark:text-slate-300 dark:hover:bg-indigo-950/80 dark:hover:text-indigo-100 dark:aria-[current=location]:bg-indigo-900 dark:aria-[current=location]:text-indigo-100"
                                    >
                                      <span
                                        className={`size-1.5 shrink-0 rounded-full transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-125 motion-reduce:transition-none ${
                                          active ? 'bg-indigo-600 dark:bg-indigo-300' : 'bg-indigo-400'
                                        }`}
                                        aria-hidden="true"
                                      />
                                      <span className="min-w-0 flex-1">{course.title}</span>
                                    </button>
                                  </li>
                                );
                              })}
                            </motion.ul>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="space-y-1 border-t border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-950/35 sm:p-4">
              {[
                { id: 'doubt', label: 'Ask or Report', icon: DoubtShortcutIcon },
                { id: 'technical', label: 'Technical Support', icon: HelpShortcutIcon },
              ].map(({ id, label, icon: Icon }) => (
                <button key={id} type="button"
                  onClick={() => { setMobileNavOpen(false); setSupportSnapshot(supportContext); setSupportMode(id); }}
                  className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm font-semibold text-slate-700 transition-all duration-150 hover:bg-white active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800">
                  <Icon className="size-4 shrink-0 text-indigo-500" aria-hidden="true" />{label}
                </button>
              ))}
            </div>
          </aside>
        </>
      )}

      <AnimatePresence>
        {supportMode && <SupportDesk mode={supportMode} context={supportSnapshot || supportContext} courses={assignedPlaylists} onClose={() => setSupportMode(null)} />}
      </AnimatePresence>

      {/* Main Content Container */}
      <motion.div
        key={drawerOpen ? `drawer-${drawerTab}` : studentTab}
        initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="flex-1 min-w-0 max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-20 md:pb-10 space-y-6"
      >
        {workspaceSyncWarning && <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">{workspaceSyncWarning}</p>}

        {drawerOpen && !isExamOpen ? (
        <StudySideDrawer
          isOpen={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          activeTab={drawerTab}
          savedNotes={savedNotes}
          materials={libraryMaterials}
          initialMaterialId={drawerMaterialId}
          initialPage={drawerPage}
          onJumpToSource={handleJumpToSource}
          formatTime={formatTime}
          studentId={studentId || DEFAULT_STUDENT_ID}
        />
        ) : <>
        {studentTab === 'overview' && (
          <DashboardErrorBoundary fallbackTitle="Student Home could not load">
            <div className="space-y-5">
              <h1 className="text-2xl font-extrabold tracking-tight">Home</h1>
              {assignedPlaylists.length === 0 ? (
                <CoursesAvailableView studentId={studentId} summary onBrowse={() => navigate('courses_available')} />
              ) : (
                <StudentHomeCourses courses={visibleHomeCourses}
                  onResume={resumeDashboardCourse}
                  onCertificate={(courseId) => {
                    const cert = listUserCertificates(studentId || DEFAULT_STUDENT_ID)
                      .find((item) => (item.course_id || item.courseId) === courseId);
                    if (isCertificateSigned(cert)) setPreviewCertificate(cert);
                    else setStudentTab('certificates');
                  }}
                  onAssignments={(courseId) => {
                    setAssignmentCourseId(courseId);
                    setAssignmentView(true);
                    setStudentTab('assessments');
                  }} />
              )}
              {visibleHomeCourses.length > 0 && (
                <StudentLearningAgenda courses={visibleHomeCourses} assignments={practicalAssignments}
                  submissions={submissionsByAssignment} dueReviewCount={dueFlashcards.length} now={assignmentNow}
                  onAssignment={openDashboardAssignment} onAllAssignments={openAssignments}
                  onResume={(course) => resumeDashboardCourse(course, false)}
                  onReview={() => { setLibraryTab('flashcards'); setStudentTab('library'); }}
                  recommendation={recommendation} />
              )}
            </div>
          </DashboardErrorBoundary>
        )}

      {studentTab === 'playlists' && (detailCourse ? (
        <section aria-label={detailCourse.title} className="space-y-4">
          <header className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <button type="button" className="text-sm font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
              onClick={() => setCourseDetailId('')}>Back to My Courses</button>
            <h1 className="break-words text-2xl font-extrabold tracking-tight">{detailCourse.title}</h1>
            <div role="group" aria-label="Course sections" className="flex flex-wrap gap-1">
              {['Lessons', 'Resources', 'Assignments', 'Progress'].map((section) => (
                <button type="button" key={section} className={sectionControl} aria-pressed={courseSection === section}
                  onClick={() => setCourseSection(section)}>{section}</button>
              ))}
            </div>
          </header>
          {['Lessons', 'Resources'].includes(courseSection) && (
            <ModuleMatrix key={detailCourse.id + courseSection} courseGroups={[detailCourse]} view={courseSection}
              onLaunchModule={launchProgressRow} onOpenNotes={() => {
                setDrawerTab('notes');
                setDrawerOpen(true);
              }} />
          )}
          {courseSection === 'Assignments' && renderAssignments(detailCourse.id)}
          {courseSection === 'Progress' && (
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-bold">Your Progress</h2>
              <dl className="grid grid-cols-2 gap-4">
                <div><dt className="text-sm text-slate-600 dark:text-slate-300">Course completion</dt>
                  <dd className="text-xl font-bold">{detailCourse.completionPct}%</dd>
                  <progress aria-label="Course completion" className="h-2 w-full accent-indigo-600" max="100" value={detailCourse.completionPct} />
                </div>
                <div><dt className="text-sm text-slate-600 dark:text-slate-300">Quiz mastery</dt>
                  <dd className="text-xl font-bold">{detailCourse.masteryPct == null ? 'No quizzes' : detailCourse.masteryPct + '%'}</dd>
                </div>
              </dl>
            </section>
          )}
        </section>
      ) : (
        <div className="space-y-5">
          <StudentPlaylistView studentId={studentId} onLaunchCourse={(plId) => onLaunchTheater?.(plId)}
            courses={homeCourses} onOpenCourse={openCourseDetails} onBrowse={() => navigate('courses_available')}
            assignmentBadges={assignmentBadges} onOpenAssignments={(courseId) => {
              openCourseDetails(courseId);
              setCourseSection('Assignments');
            }} />
          {homeCourses.length > 0 && (
            <CohortStandingsCard key={activityTick} streakDays={computedStreakDays} title="Cohort Rankings"
              longestStreak={realStreakStats.longestStreak} consistency30dPct={realStreakStats.consistency30dPct}
              personalBestScore={personalBestScore} />
          )}
        </div>
      ))}

      {studentTab === 'library' && (
        <section aria-label="Study Library" className="space-y-4">
          <h1 className="text-2xl font-extrabold tracking-tight">Study Library</h1>
          <div role="group" aria-label="Study Library sections" className="flex flex-wrap gap-1">
            {[
              ['notes', 'My Notes'], ['cheatsheets', 'Course Materials'], ['flashcards', 'Flashcards'],
            ].map(([id, label]) => <button type="button" key={id} className={sectionControl} aria-pressed={libraryTab === id}
              onClick={() => setLibraryTab(id)}>{label}</button>)}
          </div>
          {libraryTab === 'flashcards' ? (
            <FlashcardsView dueFlashcards={dueFlashcards} hiddenScheduledCount={hiddenScheduledCount} maturedDueCount={maturedDueCount}
              onSimulateTimeJump={handleSimulateTimeJump} onReviewDecision={handleFlashcardSrs} />
          ) : (
            <StudySideDrawer isOpen activeTab={libraryTab} savedNotes={savedNotes} materials={libraryMaterials}
              onJumpToSource={handleJumpToSource} formatTime={formatTime} studentId={studentId || DEFAULT_STUDENT_ID} />
          )}
        </section>
      )}

      {studentTab === 'courses_available' && (
        <CoursesAvailableView
          studentId={studentId}
          studentName={studentName}
          studentEmail={studentEmail}
          onLaunchCourse={(plId) => onLaunchTheater?.(plId)}
        />
      )}

      {/* TAB 2: STUDY & VIDEOS (Video Theater Mode + PDF Highlighted Concept Index Reader) */}
      {studentTab === 'study' && (
        <div className="space-y-6">
          {/* Study Mode Switcher */}
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setStudyMode('video')}
              className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                studyMode === 'video'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              Video Lecture Player
            </button>
            <button
              type="button"
              onClick={() => setStudyMode('pdf')}
              className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                studyMode === 'pdf'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              PDF Concept Index Reader
            </button>
          </div>

          {studyMode === 'video' ? (
            <div className="space-y-6">
              {/* Fullscreen Video Theater Container */}
              <div
                ref={videoStageRef}
                id="cogniraai-video-player"
                className={
                  isVideoFullscreen
                    ? 'fixed inset-0 z-40 bg-slate-950 flex flex-col justify-between'
                    : 'relative rounded-3xl overflow-hidden bg-slate-950 border border-slate-800 shadow-lg aspect-video flex flex-col justify-between group'
                }
              >
                <div className="flex-1 relative bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 flex items-center justify-center p-8 select-none">
                  <div className="w-full max-w-xl p-6 rounded-2xl bg-slate-900/80 border border-slate-800 text-left relative">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-800 text-xs text-slate-400">
                      <span>{activeVideo?.title}</span>
                      <span className="font-mono text-indigo-300">
                        {formatTime(currentVideoTime)}
                      </span>
                    </div>
                    <div className="py-5 space-y-2 font-mono text-xs sm:text-sm text-slate-300">
                      <div className="text-emerald-400">// Vectorized backward pass</div>
                      <div className="text-slate-400">grad_input = np.dot(upstream_grad, W.T)</div>
                      <div className="text-slate-400">grad_weight = np.dot(X.T, upstream_grad)</div>
                      <div className="mt-3 p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs text-indigo-200">
                        {activeVideo?.chapters?.find((c) => currentVideoTime >= c.time)?.title ||
                          'Optimization Dynamics'}
                      </div>
                    </div>
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-950/30 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={onTogglePlay}
                        className="w-16 h-16 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow-xl cursor-pointer"
                      >
                        {isPlaying ? <Pause className="w-7 h-7" /> : <Play className="w-7 h-7 ml-1" />}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Video Controls Bar */}
                <div className="relative z-10 p-4 bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent space-y-2">
                  <div className="relative h-2 bg-slate-700/80 rounded-full pointer-events-none select-none flex items-center">
                    <div
                      className="h-full bg-indigo-500 rounded-full relative"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-white text-xs pt-1">
                    <div className="flex items-center space-x-3">
                      <button
                        type="button"
                        onClick={onTogglePlay}
                        className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                      >
                        {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                      </button>
                      <span className="font-mono text-xs text-slate-200">
                        {formatTime(currentVideoTime)} / {formatTime(activeVideo?.duration || 0)}
                      </span>
                    </div>

                    <div className="flex items-center space-x-2">
                      <div className="flex items-center space-x-1 bg-white/10 p-0.5 rounded-lg">
                        {[1, 1.25, 1.5, 2].map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => onChangePlaybackSpeed(spd)}
                            className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono cursor-pointer ${
                              playbackSpeed === spd ? 'bg-indigo-600 text-white' : 'text-slate-300'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>

                      {/* Fullscreen Theater Toggle Button */}
                      <button
                        type="button"
                        onClick={handleToggleVideoFullscreen}
                        title={isVideoFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen Video'}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                      >
                        {isVideoFullscreen ? (
                          <Minimize2 className="w-4 h-4" />
                        ) : (
                          <Maximize2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Video Chapters & Transcript */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800">
                <div className="flex items-center space-x-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <button
                    type="button"
                    onClick={() => setActiveMediaTab('chapters')}
                    className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                      activeMediaTab === 'chapters'
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Video Timestamps</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveMediaTab('transcript')}
                    className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                      activeMediaTab === 'transcript'
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Transcript</span>
                  </button>
                </div>

                <div className="pt-4 space-y-2">
                  {activeMediaTab === 'chapters' ? (
                    activeVideo?.chapters?.map((chap) => (
                      <div
                        key={chap.id}
                        onClick={() => onSeekTime(chap.time)}
                        className="flex items-center justify-between p-3 rounded-2xl hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                      >
                        <div className="flex items-center space-x-3">
                          <span className="font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                            {chap.formatted}
                          </span>
                          <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {chap.title}
                          </span>
                        </div>
                        <span className="text-xs text-slate-400">Jump</span>
                      </div>
                    ))
                  ) : (
                    <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl">
                      {activeVideo?.transcriptPreview}
                    </pre>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <PDFReferenceReader
              pdfId={activeMaterial?._id || activeMaterial?.id || 'pdf-ref'}
              title={activeMaterial?.title || 'Course Reference PDF'}
              pdfUrl={activeMaterial?.pdfUrl || activeMaterial?.fileUrl || ''}
              totalPages={activeMaterial?.pageCount || activeMaterial?.topicIndex?.length || 4}
              conceptIndex={activeMaterial?.topicIndex || []}
              userId={studentId || DEFAULT_STUDENT_ID}
              courseId={activePlaylistId || 'general'}
              onReportIssue={(page) => {
                setSupportSnapshot({
                  ...supportContext, lectureId: activeMaterial?.lectureId, lectureTitle: activeMaterial?.title,
                  timestamp: undefined, page, surface: 'Reference reader',
                });
                setSupportMode('inconsistency');
              }}
              onBack={() => {
                setStudyMode('video');
                setStudentTab('overview');
              }}
            />
          )}
        </div>
      )}

      {/* TAB 3: ASSESSMENTS */}
      {studentTab === 'assessments' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setStudentTab('playlists')}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold dark:border-slate-700">Back to Courses</button>
            <button type="button" aria-pressed={!assignmentView} onClick={() => setAssignmentView(false)}
              className="rounded-xl px-3 py-2 text-xs font-bold aria-pressed:bg-indigo-100 dark:aria-pressed:bg-indigo-950">Quizzes</button>
            <button type="button" aria-pressed={assignmentView} onClick={() => setAssignmentView(true)}
              className="rounded-xl px-3 py-2 text-xs font-bold aria-pressed:bg-indigo-100 dark:aria-pressed:bg-indigo-950">Assignments</button>
          </div>
          {assignmentView ? (
            renderAssignments()
          ) : <>
          <div>
            <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
              Course Assessments & Micro-Drills
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Each assessment launches in distraction-free fullscreen mode with an instant improvement report on completion.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {persistedQuizzes.map((qz) => {
              const matId = qz.materialId || qz.material_id;
              const bankCount = getQuestionBankCount(matId) || (qz.questions_json || qz.questions || []).length;
              return (
                <div
                  key={qz._id || qz.id}
                  className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <span className="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                      6 Unique Questions / Test • {bankCount} in Bank
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {qz.courses_materials?.title || qz.title || 'Course Assessment'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Topic-spread sampling across PDF sections
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleStartExam(qz)}
                    className="inline-flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Launch Fullscreen Exam</span>
                  </button>
                </div>
              );
            })}
          </div>
          </>}
        </div>
      )}

      {/* TAB 4: REVISION, QUIZ ANALYTICS & FLASHCARDS */}
      {(studentTab === 'revision' || studentTab === 'analytics' || studentTab === 'flashcards') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Visual Quiz Analytics: Progression Graph, Telemetry Pie Chart & Focus Regions */}
          {(studentTab === 'revision' || studentTab === 'analytics') && (
            <div className={studentTab === 'analytics' ? 'lg:col-span-12' : 'lg:col-span-7'}>
              <QuizAnalytics
                attempts={courseScopedAttempts}
                allAttempts={pastAttempts}
                activeCourseTitle={selectedPlaylist?.title || ''}
                studentId={studentId || DEFAULT_STUDENT_ID}
                onPracticeDrill={() => {
                  if (activeQuiz) handleStartExam(activeQuiz);
                  else setStudentTab('assessments');
                }}
                onReviewFlashcards={() => { setLibraryTab('flashcards'); setStudentTab('library'); }}
              />
            </div>
          )}

          {/* 4-7-30 Spaced-Repetition Flashcard Deck (3-col grid + 3D flip popup) */}
          {(studentTab === 'revision' || studentTab === 'flashcards') && (
            <div className={studentTab === 'flashcards' ? 'lg:col-span-12' : 'lg:col-span-5'}>
              <FlashcardsView
                dueFlashcards={dueFlashcards}
                hiddenScheduledCount={hiddenScheduledCount}
                maturedDueCount={maturedDueCount}
                onSimulateTimeJump={handleSimulateTimeJump}
                onReviewDecision={handleFlashcardSrs}
              />
            </div>
          )}
        </div>
      )}

      {studentTab === 'broadcasts' && (
        <div className="max-w-5xl mx-auto">
          <BroadcastMessagesPanel userId={studentId || DEFAULT_STUDENT_ID} />
        </div>
      )}

      {/* TAB 5: CERTIFICATES & MODULE BADGES */}
      {studentTab === 'certificates' && (() => {
        void badgeRefreshTick;
        const myCerts = listUserCertificates(studentId || DEFAULT_STUDENT_ID);
        const myBadges = listUserModuleBadges(studentId || DEFAULT_STUDENT_ID);
        const allMods = Array.isArray(assignedPlaylistData?.modules) ? assignedPlaylistData.modules : [];
        const upcomingModules = (Array.isArray(assignedPlaylists) ? assignedPlaylists : []).flatMap((pl) => {
          const cid = pl.id || pl._id;
          const mods =
            Array.isArray(pl.modules) && pl.modules.length > 0
              ? pl.modules
              : allMods.filter((m) => (m.playlistId || m.playlist_id || m.courseId) === cid);
          return mods.map((m) => ({
            courseId: cid,
            courseTitle: pl.title || 'Course',
            moduleId: m.id || m._id,
            moduleTitle: m.title || 'Module',
          }));
        });
        return (
          <div data-testid="student-certificates-view" className="space-y-6">
            <BadgeShowcase badges={myBadges} upcomingModules={upcomingModules} />
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2">
                <Award className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  My Course Certificates ({myCerts.length})
                </h2>
              </div>
              {myCerts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                  Complete 100% of Passive (Videos &amp; PDFs) and 100% of Active (Quizzes ≥80% &amp; Assignments) requirements to unlock your official certificate.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {myCerts.map((cert) => {
                    const isIssued = isCertificateSigned(cert);
                    return (
                      <div
                        key={cert.id}
                        className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                              {cert.course_name || cert.courseTitle}
                            </p>
                            {isIssued && <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              ID: {cert.certificate_number || cert.verificationId}
                            </p>}
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              isIssued
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                                : cert.status === 'revoked'
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30'
                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {isIssued
                              ? 'Verified'
                              : cert.status === 'revoked'
                              ? 'Revoked'
                              : 'Pending Teacher Sign-Off'}
                          </span>
                        </div>
                        {isIssued && <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewCertificate(cert)}
                            className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                          >
                            View Certificate
                          </button>
                          {isIssued && (
                            <button
                              type="button"
                              onClick={() => downloadCertificatePdf(cert, null, studentId)}
                              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                            >
                              Download PDF
                            </button>
                          )}
                        </div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}
        </>}
      </motion.div>

      {previewCertificate && (() => {
        const current = listUserCertificates(studentId || DEFAULT_STUDENT_ID).find((cert) => cert.id === previewCertificate.id);
        return <CourseCompletionModal isOpen={isCertificateSigned(current)} certificate={current}
          initialView="preview" userId={studentId || DEFAULT_STUDENT_ID}
          onClose={() => setPreviewCertificate(null)} />;
      })()}

      {/* Universal Full-Screen Quiz Arena + Quiz Result Report */}
      {isExamOpen && activeQuiz && (
        <FullViewQuizArena
          userId={studentId || DEFAULT_STUDENT_ID}
          courseId={activeQuiz.linkedCourseId || activeQuiz.courseId || 'general'}
          lectureId={activeQuiz._id || activeQuiz.id}
          materialId={activeQuiz.materialId || activeQuiz.material_id || null}
          topicTitle={activeQuiz.courses_materials?.title || activeQuiz.title || 'Course Assessment'}
          questions={activeExamQuestions}
          fullScreen={true}
          isPreviewMode={false}
          onBack={handleExitExamToRevision}
          onRetake={() => handleStartExam(activeQuiz)}
          onCompleted={() => {
            setPastAttempts(getCachedQuizAttempts(studentId || DEFAULT_STUDENT_ID));
            setFlashcards(getCachedFlashcards(studentId || DEFAULT_STUDENT_ID));
          }}
        />
      )}

    </div>
    </MotionConfig>
  );
}
