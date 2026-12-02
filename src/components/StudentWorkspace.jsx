// src/components/StudentWorkspace.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Sparkles,
  Award,
  Flame,
  Layers,
  Check,
  FileText,
  Activity,
  Loader2,
  BrainCircuit,
  ShieldAlert,
  Maximize2,
  Minimize2,
  BookOpen,
  LayoutDashboard,
  Video,
  ClipboardCheck,
  CheckCircle2,
  ArrowRight,
  BellRing,
  FastForward,
  ExternalLink,
  ListVideo,
} from 'lucide-react';
import { executeAiAction } from '../services/aiClient';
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
  getCachedQuizzesWithMaterials,
  getCachedQuizAttempts,
  getCachedFlashcards,
  DEFAULT_STUDENT_ID,
} from '../services/dbClient';
import { evaluateQuizTelemetry } from '../services/quizEngine';
import StudySideDrawer from './StudySideDrawer';
import StudentPlaylistView from './StudentPlaylistView';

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
}) {
  // 4-Tab Student Sub-Navigation: 'overview' | 'study' | 'assessments' | 'revision'
  const [studentTab, setStudentTab] = useState('overview');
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
  const [pastAttempts, setPastAttempts] = useState(() => getCachedQuizAttempts(DEFAULT_STUDENT_ID));
  const [flashcards, setFlashcards] = useState(() => getCachedFlashcards(DEFAULT_STUDENT_ID));
  const [flippedCardIds, setFlippedCardIds] = useState({});

  // Right-Side Study Drawer State
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState('notes'); // 'notes' | 'cheatsheets'
  const [drawerMaterialId, setDrawerMaterialId] = useState(null);
  const [drawerPage, setDrawerPage] = useState(1);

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
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    initHydrateFromDb(DEFAULT_STUDENT_ID).then((res) => {
      if (res.materials?.length) {
        setMaterials(res.materials);
        setSelectedMaterialId((prev) => prev || res.materials[0].id);
      }
      if (res.quizzes?.length) {
        setPersistedQuizzes(res.quizzes);
        setSelectedQuizId((prev) => prev || res.quizzes[0].id);
      }
      if (res.attempts) setPastAttempts(res.attempts);
      if (res.flashcards) setFlashcards(res.flashcards);
      if (res.savedNotes && onSavedNotesHydrated) onSavedNotesHydrated(res.savedNotes);
    });
  }, []);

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

  const progressPercent = activeVideo ? (currentVideoTime / activeVideo.duration) * 100 : 0;

  const handleScrubberClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    onSeekTime(Math.round(ratio * activeVideo.duration));
  };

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
    [activeQuiz, activeExamQuestions, quizAnswers]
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
      if (outcome === 'got_it') {
        const days = res.data.srsStage === 1 ? 4 : res.data.srsStage === 2 ? 7 : 30;
        setNotificationToast(`Scheduled "${card.concept_tag}" for review in +${days} days`);
        setTimeout(() => setNotificationToast(null), 3000);
      }
    }
  };

  const handleSimulateTimeJump = (days) => {
    const updated = simulateSrsTimeJump(days, DEFAULT_STUDENT_ID);
    setFlashcards(updated);
    setNotificationToast(`Simulated +${days} days — matured flashcards are now due for review.`);
    setTimeout(() => setNotificationToast(null), 3500);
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

  const getHumanReviewLabel = (topic) => {
    if (topic.toLowerCase().includes('sql')) return 'Needs a quick review: SQL Joins';
    if (topic.toLowerCase().includes('backprop')) return 'Needs a quick review: Backpropagation';
    return `Review recommended: ${topic}`;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Toast Alert */}
      {notificationToast && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 dark:bg-slate-800 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center space-x-3 border border-slate-700">
          <Sparkles className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-semibold">{notificationToast}</span>
        </div>
      )}

      {/* Calm 4-Tab Student Sub-Navigation Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-2 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'overview', label: 'Overview', icon: LayoutDashboard },
            { id: 'playlists', label: 'Playlists', icon: ListVideo },
            { id: 'study', label: 'Study & Videos', icon: Video },
            { id: 'assessments', label: 'Assessments', icon: ClipboardCheck },
            { id: 'revision', label: 'Revision & Reports', icon: BookOpen },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = studentTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStudentTab(tab.id)}
                className={`flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenNotepad}
          className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-semibold text-xs border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Study Notepad</span>
        </button>
      </div>

      {/* TAB 1: OVERVIEW */}
      {studentTab === 'overview' && (
        <div className="space-y-6">
          {/* Course Progress + Next Recommended Action */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                    {studentProgress.courseName}
                  </h2>
                </div>
                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                  <span>{studentProgress.streakDays}d streak</span>
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-600 dark:text-slate-400">Course Completion</span>
                  <span className="text-indigo-600 dark:text-indigo-400 text-base font-bold">
                    {studentProgress.completionPercentage}%
                  </span>
                </div>
                <div className="h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 rounded-full"
                    style={{ width: `${studentProgress.completionPercentage}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {studentProgress.completedModules} of {studentProgress.totalModules} modules • Average{' '}
                  {studentProgress.averageScore}
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  Next Recommended Study Action
                </h2>
                <button
                  type="button"
                  onClick={handleGenerateAiStudyTip}
                  disabled={isAnalyzingQuiz}
                  className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 font-semibold text-xs cursor-pointer"
                >
                  {isAnalyzingQuiz ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                  )}
                  <span>{isAnalyzingQuiz ? 'Thinking...' : 'Get Study Tip'}</span>
                </button>
              </div>

              {aiStudyTip && (
                <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-slate-700 dark:text-slate-200">
                  {aiStudyTip}
                </div>
              )}

              {aiRecommendations.slice(0, 1).map((rec) => (
                <div
                  key={rec.id}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <span className="inline-block text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      Quick Review • {rec.duration}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {rec.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{rec.reason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLoadRecommendation(rec)}
                    className="shrink-0 inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>Watch Now</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Available PDF & Video Modules */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
              Course Materials & Video Lessons
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {materials.map((mat) => (
                <div
                  key={mat._id || mat.id}
                  className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                      PDF Reading • {mat.pageCount || 10} pages
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {mat.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {mat.topicIndex?.length || 3} concept sections
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenPdfModule(mat)}
                    className="shrink-0 inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-indigo-400 cursor-pointer"
                  >
                    <span>Read Index</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}

              {allVideos.slice(0, 2).map((vid) => (
                <div
                  key={vid.id}
                  className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      Video Lecture • {formatTime(vid.duration)}
                    </span>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {vid.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{vid.instructor}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenVideoModule(vid)}
                    className="shrink-0 inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>Open Video</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1.5: ASSIGNED PLAYLISTS */}
      {studentTab === 'playlists' && <StudentPlaylistView />}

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
                  <div
                    onClick={handleScrubberClick}
                    className="relative h-2 bg-slate-700/80 hover:h-3 rounded-full cursor-pointer transition-all flex items-center"
                  >
                    <div
                      className="h-full bg-indigo-500 rounded-full relative"
                      style={{ width: `${progressPercent}%` }}
                    >
                      <span className="absolute right-0 top-1/2 -translate-y-1/2 w-3.5 h-3.5 bg-white rounded-full shadow-md" />
                    </div>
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
                      <button
                        type="button"
                        onClick={() => onSeekTime(Math.max(0, currentVideoTime - 10))}
                        className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onSeekTime(Math.min(activeVideo.duration, currentVideoTime + 10))}
                        className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 cursor-pointer"
                      >
                        <RotateCw className="w-4 h-4" />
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
            /* PDF Highlighted Concept Index Reader (Page Refs + Excerpts, NO fake timestamps) */
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    Document Concept Index • {activeMaterial?.pageCount || 12} Pages
                  </span>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {activeMaterial?.title || 'Course PDF'}
                  </h2>
                </div>
                {materials.length > 1 && (
                  <select
                    value={selectedMaterialId || ''}
                    onChange={(e) => setSelectedMaterialId(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    {materials.map((m) => (
                      <option key={m._id || m.id} value={m._id || m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-4">
                {(activeMaterial?.topicIndex || []).map((sec, idx) => (
                  <div
                    key={idx}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {sec.sectionTitle}
                      </h3>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                        {sec.pageRef} • {sec.importance}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 bg-amber-50/70 dark:bg-amber-950/30 border-l-4 border-amber-400 pl-3 py-2 rounded-r-xl">
                      {sec.highlightSnippet}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {(sec.keyConcepts || []).map((c, cIdx) => (
                        <span
                          key={cIdx}
                          className="text-[11px] font-medium px-2.5 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ASSESSMENTS */}
      {studentTab === 'assessments' && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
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
        </div>
      )}

      {/* TAB 4: REVISION & REPORTS */}
      {studentTab === 'revision' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Past AI Quiz Analysis Reports & Improvement Plans (7 cols) */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
            <h2 className="font-bold text-base text-slate-900 dark:text-slate-100">
              Quiz Analysis Reports & Weak Topic Plans
            </h2>

            {pastAttempts.length === 0 ? (
              <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center space-y-2">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  No quiz attempts recorded yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Launch a 6-question assessment in the Assessments tab to generate your behavioural analysis and improvement plan.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {pastAttempts.map((att) => (
                  <div
                    key={att.id}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {att.ai_diagnosis_json?.quizTitle || 'Assessment Attempt'}
                      </h3>
                      <span className="text-sm font-extrabold text-indigo-600 dark:text-indigo-400">
                        {att.score_pct}%
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {att.ai_diagnosis_json?.summary}
                    </p>
                    {att.ai_diagnosis_json?.missedDiagnoses?.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700">
                        {att.ai_diagnosis_json.missedDiagnoses.map((m, idx) => (
                          <p key={idx} className="text-xs text-slate-700 dark:text-slate-300">
                            <span className="font-semibold">{m.conceptTag}:</span>{' '}
                            {m.remediationHint || m.diagnosis}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4-7-30 Spaced-Repetition Flashcard Deck (5 cols) */}
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center space-x-2">
                <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  Due Flashcards ({dueFlashcards.length})
                </h2>
              </div>
              {hiddenScheduledCount > 0 && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {hiddenScheduledCount} scheduled (4/7/30d)
                </span>
              )}
            </div>

            {/* Simulate Time Jump Demo Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-[11px]">
              <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center space-x-1">
                <FastForward className="w-3.5 h-3.5 text-indigo-500" />
                <span>Simulate Time Jump:</span>
              </span>
              <div className="flex items-center space-x-1">
                {[4, 7, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleSimulateTimeJump(d)}
                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-indigo-600 dark:text-indigo-400 hover:border-indigo-400 cursor-pointer"
                  >
                    +{d}d
                  </button>
                ))}
              </div>
            </div>

            {/* Revision Due Notification Banner */}
            {maturedDueCount > 0 && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center space-x-2 text-xs text-amber-900 dark:text-amber-200 font-semibold">
                <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  {maturedDueCount} spaced-repetition card(s) matured for review today!
                </span>
              </div>
            )}

            <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
              {dueFlashcards.length === 0 ? (
                <div className="text-center py-8 space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    All caught up! {hiddenScheduledCount} card(s) scheduled on the 4-7-30 day cycle.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Use Simulate Time Jump (+4d / +7d / +30d) above to test matured reviews.
                  </p>
                </div>
              ) : (
                dueFlashcards.map((card) => {
                  const isFlipped = Boolean(flippedCardIds[card.id]);
                  const stageLabel =
                    card.srsStage === 0
                      ? 'New'
                      : card.srsStage === 1
                      ? '4d Review'
                      : card.srsStage === 2
                      ? '7d Review'
                      : '30d Mastered';

                  return (
                    <div
                      key={card.id}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                          {card.concept_tag}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {stageLabel}
                        </span>
                      </div>

                      <div
                        onClick={() =>
                          setFlippedCardIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                        }
                        className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer space-y-2"
                      >
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                          {isFlipped ? card.back_explanation : card.front_prompt}
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[10px] text-indigo-600 dark:text-indigo-400">
                            {isFlipped ? 'Click to see question' : 'Click to reveal answer'}
                          </span>
                          {isFlipped && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenSourcePdfFromFlashcard(card);
                              }}
                              className="inline-flex items-center space-x-1 px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 cursor-pointer"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>View Source PDF ({card.pageRef || 'Page 1'})</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-end space-x-2">
                        <button
                          type="button"
                          onClick={() => handleFlashcardSrs(card, 'need_review')}
                          className="px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                        >
                          Need Review
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFlashcardSrs(card, 'got_it')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Got It
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cheat-Resistant Distraction-Free Fullscreen Exam Overlay (Questions + In-Fullscreen Results Report) */}
      {isExamOpen && activeQuiz && (
        <div
          onCopy={(e) => e.preventDefault()}
          onCut={(e) => e.preventDefault()}
          onPaste={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 overflow-y-auto select-none"
        >
          {examStage === 'questions' ? (
            <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex items-center space-x-2">
                    <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                      Focus-Protected 6-Question Assessment
                    </p>
                    {examBankRecycled && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                        Full Bank Completed — Reviewing Priority Weak Concepts
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
                    {activeQuiz.courses_materials?.title || activeQuiz.title || 'Course Assessment'}
                  </h2>
                </div>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {Object.keys(quizAnswers).length} / {activeExamQuestions.length} answered
                </span>
              </div>

              <div className="space-y-5">
                {activeExamQuestions.map((q, qIdx) => {
                  const qId = q._id || q.id;
                  const selected = quizAnswers[qId];
                  return (
                    <div
                      key={qId}
                      className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
                    >
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-relaxed">
                        <span className="text-indigo-600 dark:text-indigo-400 mr-2">Q{qIdx + 1}.</span>
                        {q.question}
                      </p>

                      <div className="space-y-2">
                        {(q.options || []).map((opt, optIdx) => {
                          const isPicked = selected === optIdx;
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() => handleSelectOption(qId, optIdx)}
                              className={`w-full text-left px-4 py-3 rounded-2xl border text-xs sm:text-sm transition-all cursor-pointer ${
                                isPicked
                                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-950 dark:text-indigo-100 font-semibold'
                                  : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-300'
                              }`}
                            >
                              <span className="font-mono font-bold mr-2.5">
                                {String.fromCharCode(65 + optIdx)}.
                              </span>
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 pb-10">
                <button
                  type="button"
                  onClick={() => finalizeQuizSubmission(null)}
                  className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md cursor-pointer"
                >
                  Submit Assessment
                </button>
              </div>
            </div>
          ) : (
            /* In-Fullscreen Performance & Improvement Report */
            activeExamReport && (
              <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6">
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200 dark:border-slate-800 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        Performance & Improvement Report
                      </p>
                      <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100">
                        {activeExamReport.analysisReport?.quizTitle}
                      </h2>
                    </div>

                    <span
                      className={`inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                        activeExamReport.analysisReport?.integrityStatus === 'Verified Clean'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{activeExamReport.analysisReport?.integrityStatus}</span>
                    </span>
                  </div>

                  {/* Overall Score & Accuracy */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                      <span className="text-xs text-slate-500 dark:text-slate-400">Overall Score</span>
                      <p className="text-3xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1">
                        {activeExamReport.scorePct}%
                      </p>
                    </div>
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800">
                      <span className="text-xs text-slate-500 dark:text-slate-400">Accuracy</span>
                      <p className="text-3xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">
                        {activeExamReport.analysisReport?.correctCount} /{' '}
                        {activeExamReport.analysisReport?.totalQuestions}
                      </p>
                    </div>
                  </div>

                  {/* Behavioural Insight Summary */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Behavioural Insight Summary
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                        <span className="font-semibold text-emerald-800 dark:text-emerald-300 block">
                          Solid Mastery
                        </span>
                        <span className="text-lg font-extrabold text-emerald-900 dark:text-emerald-200">
                          {activeExamReport.analysisReport?.behavioralCounts?.solidMastery || 0}
                        </span>
                      </div>
                      <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                        <span className="font-semibold text-amber-800 dark:text-amber-300 block">
                          Conceptual Confusion
                        </span>
                        <span className="text-lg font-extrabold text-amber-900 dark:text-amber-200">
                          {activeExamReport.analysisReport?.behavioralCounts?.conceptualConfusion || 0}
                        </span>
                      </div>
                      <div className="p-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                        <span className="font-semibold text-rose-800 dark:text-rose-300 block">
                          Rushed Guess
                        </span>
                        <span className="text-lg font-extrabold text-rose-900 dark:text-rose-200">
                          {activeExamReport.analysisReport?.behavioralCounts?.rushedGuess || 0}
                        </span>
                      </div>
                      <div className="p-3 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        <span className="font-semibold text-slate-700 dark:text-slate-300 block">
                          Lucky Guess
                        </span>
                        <span className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                          {activeExamReport.analysisReport?.behavioralCounts?.luckyGuess || 0}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Priority Areas of Improvement */}
                  {activeExamReport.analysisReport?.missedDiagnoses?.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        Priority Areas of Improvement
                      </h3>
                      <div className="space-y-2.5">
                        {activeExamReport.analysisReport.missedDiagnoses.map((m, idx) => (
                          <div
                            key={idx}
                            className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                          >
                            <p className="font-bold text-slate-900 dark:text-slate-100">
                              Q{m.questionNum} • {m.conceptTag}
                            </p>
                            <p className="text-rose-700 dark:text-rose-300">{m.diagnosis}</p>
                            {m.remediationHint && (
                              <p className="text-indigo-700 dark:text-indigo-300 font-medium">
                                Tip: {m.remediationHint}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Exit Fullscreen Actions */}
                  <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={handleExitExamToRevision}
                      className="w-full sm:w-auto flex-1 py-3 px-4 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm cursor-pointer"
                    >
                      Practice Flashcards for Weak Topics
                    </button>
                    <button
                      type="button"
                      onClick={handleExitExamToRevision}
                      className="w-full sm:w-auto py-3 px-5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs sm:text-sm cursor-pointer"
                    >
                      Exit Fullscreen to Revision Hub
                    </button>
                  </div>
                </div>
              </div>
            )
          )}

          {/* 1st Violation Warning Modal */}
          {showViolationModal && (
            <div className="fixed inset-0 z-[60] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 border border-rose-300 dark:border-rose-800 shadow-2xl space-y-4">
                <div className="flex items-center space-x-3 text-rose-600 dark:text-rose-400">
                  <ShieldAlert className="w-6 h-6 shrink-0" />
                  <h3 className="font-extrabold text-base">Focus Alert ({violationCount}/2)</h3>
                </div>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  Focus Alert (1/2): Leaving the exam screen is logged. One more violation will auto-submit your quiz.
                </p>
                <button
                  type="button"
                  onClick={handleReturnToFullscreen}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm cursor-pointer"
                >
                  Return to Fullscreen
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Right-Side Slide-In Study Drawer (Saved Notes + Annotated Lecture Cheatsheets) */}
      {!isExamOpen && (
        <StudySideDrawer
          isOpen={drawerOpen}
          onOpen={() => setDrawerOpen(true)}
          onClose={() => setDrawerOpen(false)}
          activeTab={drawerTab}
          onTabChange={setDrawerTab}
          savedNotes={savedNotes}
          materials={materials}
          initialMaterialId={drawerMaterialId}
          initialPage={drawerPage}
          onJumpToSource={handleJumpToSource}
          formatTime={formatTime}
        />
      )}
    </div>
  );
}
