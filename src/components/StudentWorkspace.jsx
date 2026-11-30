// src/components/StudentWorkspace.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Sparkles,
  AlertTriangle,
  Award,
  Flame,
  Clock,
  Layers,
  Check,
  FileText,
  Activity,
  Loader2,
  BrainCircuit,
  ShieldAlert,
  Maximize2,
  BookOpen,
} from 'lucide-react';
import { executeAiAction } from '../services/aiClient';
import {
  listQuizzesWithMaterials,
  saveQuizAttempt,
  listQuizAttempts,
  saveFlashcards,
  listFlashcards,
  updateFlashcardMastery,
  getCachedQuizzesWithMaterials,
  getCachedQuizAttempts,
  getCachedFlashcards,
  DEFAULT_STUDENT_ID,
} from '../services/dbClient';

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
}) {
  const [activeTab, setActiveTab] = useState('chapters'); // 'chapters' | 'transcript'
  const [notificationToast, setNotificationToast] = useState(null);
  const [aiStudyTip, setAiStudyTip] = useState(null);
  const [isAnalyzingQuiz, setIsAnalyzingQuiz] = useState(false);

  // Persisted Quizzes, Attempts & Flashcards (Hydrate-First from localStorage)
  const [persistedQuizzes, setPersistedQuizzes] = useState(() => getCachedQuizzesWithMaterials());
  const [selectedQuizId, setSelectedQuizId] = useState(() => getCachedQuizzesWithMaterials()[0]?.id || null);
  const [pastAttempts, setPastAttempts] = useState(() => getCachedQuizAttempts(DEFAULT_STUDENT_ID));
  const [flashcards, setFlashcards] = useState(() => getCachedFlashcards(DEFAULT_STUDENT_ID));
  const [flippedCardIds, setFlippedCardIds] = useState({});
  const [submittedAttempt, setSubmittedAttempt] = useState(null);

  // Fullscreen Cheat-Resistant Exam State
  const [isExamOpen, setIsExamOpen] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [violationCount, setViolationCount] = useState(0);
  const [showViolationModal, setShowViolationModal] = useState(false);
  const [hasEnteredFullscreen, setHasEnteredFullscreen] = useState(false);

  // Silent background telemetry (invisible to student)
  const quizStartTimeRef = useRef(Date.now());
  const questionTimersRef = useRef({});
  const optionSwitchesRef = useRef({});
  const violationLockRef = useRef(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    Promise.all([
      listQuizzesWithMaterials(),
      listQuizAttempts(DEFAULT_STUDENT_ID),
      listFlashcards(DEFAULT_STUDENT_ID),
    ]).then(([qzRes, attRes, fcRes]) => {
      if (qzRes?.data?.length) {
        setPersistedQuizzes(qzRes.data);
        setSelectedQuizId((prev) => prev || qzRes.data[0].id);
      }
      if (attRes?.data) setPastAttempts(attRes.data);
      if (fcRes?.data) setFlashcards(fcRes.data);
    });
  }, []);

  const activeQuiz = persistedQuizzes.find((q) => q.id === selectedQuizId) || persistedQuizzes[0] || null;

  const progressPercent = activeVideo ? (currentVideoTime / activeVideo.duration) * 100 : 0;

  const handleScrubberClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, clickX / rect.width));
    onSeekTime(Math.round(ratio * activeVideo.duration));
  };

  const handleLoadRecommendation = (rec) => {
    const target = allVideos.find((v) => v.id === rec.targetVideoId);
    if (target) {
      onSelectVideo(target);
      onSeekTime(0);
      setNotificationToast(`Loaded "${target.title}"`);
      setTimeout(() => setNotificationToast(null), 3500);
    }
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

  // --- Submit Quiz (Manual or Auto-Submit on 2nd Violation) ---
  const finalizeQuizSubmission = useCallback(
    async (integrityFlag = null) => {
      if (isSubmittingRef.current || !activeQuiz) return;
      isSubmittingRef.current = true;

      const questions = activeQuiz.questions_json || [];
      let correctCount = 0;
      const telemetry = {};
      const missedDiagnoses = [];
      const newFlashcards = [];

      questions.forEach((q, idx) => {
        const selectedIdx = quizAnswers[q.id];
        const isCorrect = selectedIdx === q.correct_index;
        if (isCorrect) correctCount += 1;

        telemetry[q.id] = {
          selected_index: selectedIdx ?? null,
          correct_index: q.correct_index,
          is_correct: isCorrect,
          time_spent_sec: questionTimersRef.current[q.id] || q.metadata?.expected_time_sec || 40,
          option_switches: optionSwitchesRef.current[q.id] || 0,
        };

        if (!isCorrect) {
          const diagMsg =
            selectedIdx !== undefined && q.metadata?.distractor_diagnosis?.[String(selectedIdx)]
              ? q.metadata.distractor_diagnosis[String(selectedIdx)]
              : 'Needs a quick review of this concept.';
          missedDiagnoses.push({
            questionNum: idx + 1,
            conceptTag: q.metadata?.concept_tag || 'Core Concept',
            diagnosis: diagMsg,
            remediationHint: q.metadata?.remediation_hint || '',
          });
          newFlashcards.push({
            studentId: DEFAULT_STUDENT_ID,
            materialId: activeQuiz.material_id,
            conceptTag: q.metadata?.concept_tag || 'Review Concept',
            frontPrompt: q.question,
            backExplanation: `${q.options?.[q.correct_index] || ''} — ${
              q.metadata?.remediation_hint || diagMsg
            }`,
            masteryLevel: 1,
          });
        }
      });

      const scorePct = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
      const aiDiagnosis = {
        correctCount,
        totalQuestions: questions.length,
        missedDiagnoses,
        integrityFlag,
        summary: integrityFlag
          ? `Auto-submitted (${integrityFlag}). Scored ${scorePct}%.`
          : missedDiagnoses.length === 0
          ? 'Great work! All questions answered correctly.'
          : `Scored ${scorePct}%. Added ${newFlashcards.length} review card(s) to your deck.`,
      };

      const savedAtt = await saveQuizAttempt({
        studentId: DEFAULT_STUDENT_ID,
        quizId: activeQuiz.id,
        answersTelemetry: telemetry,
        scorePct,
        aiDiagnosis,
      });

      if (newFlashcards.length > 0) {
        const savedFc = await saveFlashcards(newFlashcards);
        if (savedFc?.data) {
          setFlashcards((prev) => [...savedFc.data, ...prev]);
        }
      }

      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }

      setIsExamOpen(false);
      setShowViolationModal(false);
      onExamStateChange?.(false);
      setSubmittedAttempt(savedAtt.data);
      setPastAttempts((prev) => [savedAtt.data, ...prev]);
      setNotificationToast(
        integrityFlag
          ? `Quiz auto-submitted (${integrityFlag}) — Score: ${scorePct}%`
          : `Quiz completed — Score: ${scorePct}%`
      );
      setTimeout(() => setNotificationToast(null), 4500);
      isSubmittingRef.current = false;
    },
    [activeQuiz, quizAnswers, onExamStateChange]
  );

  // --- Start Fullscreen Exam ---
  const handleStartExam = () => {
    setQuizAnswers({});
    setSubmittedAttempt(null);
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

  // --- Anti-Cheat Enforcement Listeners ---
  const registerViolation = useCallback(() => {
    if (!isExamOpen || isSubmittingRef.current || violationLockRef.current) return;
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
  }, [isExamOpen, finalizeQuizSubmission]);

  useEffect(() => {
    if (!isExamOpen) return;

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
  }, [isExamOpen, hasEnteredFullscreen, registerViolation]);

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

  const handleUpdateMastery = async (card, delta) => {
    const nextLevel = Math.max(1, Math.min(5, (card.mastery_level || 1) + delta));
    const res = await updateFlashcardMastery(card.id, nextLevel);
    if (res?.data) {
      setFlashcards((prev) => prev.map((c) => (c.id === card.id ? res.data : c)));
    }
  };

  // Helper for human-readable review labels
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

      {/* Calm Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mb-1">
            {studentProgress.courseName}
          </p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            {activeVideo?.title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            {activeVideo?.instructor}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNotepad}
          className="flex items-center space-x-2 px-4 py-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-semibold text-xs sm:text-sm border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer shrink-0"
        >
          <FileText className="w-4 h-4" />
          <span>Open Study Notepad</span>
        </button>
      </div>

      {/* Main Grid: Video Player + Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Video Player (8 cols) */}
        <div className="lg:col-span-8 space-y-4">
          <div
            id="cogniar-video-player"
            className="relative rounded-3xl overflow-hidden bg-slate-950 border border-slate-800 shadow-lg aspect-video flex flex-col justify-between group"
          >
            <div className="absolute inset-0 bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 flex items-center justify-center p-8 select-none">
              <div className="w-full max-w-lg p-6 rounded-2xl bg-slate-900/80 border border-slate-800 text-left relative">
                <div className="flex items-center justify-between pb-3 border-b border-slate-800 text-xs text-slate-400">
                  <span>{activeVideo?.code}</span>
                  <span className="font-mono text-indigo-300">{formatTime(currentVideoTime)}</span>
                </div>
                <div className="py-4 space-y-2 font-mono text-xs text-slate-300">
                  <div className="text-emerald-400">// Vectorized backward pass</div>
                  <div className="text-slate-400">grad_input = np.dot(upstream_grad, W.T)</div>
                  <div className="text-slate-400">grad_weight = np.dot(X.T, upstream_grad)</div>
                  <div className="mt-3 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] text-indigo-200">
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

            <div className="relative z-10 p-4 flex items-center justify-between bg-gradient-to-b from-slate-950/80 to-transparent">
              <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white/10 text-white backdrop-blur-md">
                {activeVideo?.level}
              </span>
              {activeVideo?.id !== 'vid-1' && (
                <button
                  type="button"
                  onClick={() => {
                    const mainVid = allVideos.find((v) => v.id === 'vid-1');
                    if (mainVid) {
                      onSelectVideo(mainVid);
                      onSeekTime(522);
                    }
                  }}
                  className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1 rounded-lg font-semibold cursor-pointer"
                >
                  Back to Module 4
                </button>
              )}
            </div>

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
              </div>
            </div>
          </div>

          {/* Chapters & Transcript */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800">
            <div className="flex items-center space-x-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => setActiveTab('chapters')}
                className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  activeTab === 'chapters'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Chapters</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('transcript')}
                className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  activeTab === 'transcript'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Transcript</span>
              </button>
            </div>

            <div className="pt-4">
              {activeTab === 'chapters' && (
                <div className="space-y-2">
                  {activeVideo?.chapters?.map((chap, idx) => {
                    const isCurrent =
                      currentVideoTime >= chap.time &&
                      (idx === activeVideo.chapters.length - 1 ||
                        currentVideoTime < activeVideo.chapters[idx + 1].time);
                    return (
                      <div
                        key={chap.id}
                        onClick={() => onSeekTime(chap.time)}
                        className={`flex items-center justify-between p-3 rounded-2xl cursor-pointer transition-colors ${
                          isCurrent
                            ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center space-x-3">
                          <span className="font-mono text-xs font-semibold text-slate-400">
                            {chap.formatted}
                          </span>
                          <p className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200">
                            {chap.title}
                          </p>
                        </div>
                        <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                          Jump
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeTab === 'transcript' && (
                <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                  {activeVideo?.transcriptPreview}
                </pre>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Progress Tracker (4 cols) */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                  Your Progress
                </h3>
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
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {studentProgress.completedModules} of {studentProgress.totalModules} modules completed
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Quizzes</span>
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                  {studentProgress.quizMastery}
                </span>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">Average</span>
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 block">
                  {studentProgress.averageScore}
                </span>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                Milestones
              </span>
              {studentProgress.milestones.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs bg-slate-50/50 dark:bg-slate-800/30"
                >
                  <div className="flex items-center space-x-2.5">
                    {m.unlocked ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Award className="w-4 h-4 text-slate-400" />
                    )}
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {m.name}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">{m.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Calm Review & Recommendations Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
            Recent Quiz Check-Ins
          </h3>
          <div className="space-y-3">
            {diagnosticScorecard.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-center justify-between gap-3"
              >
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    {item.score < 60 ? getHumanReviewLabel(item.topic) : item.topic}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.quizTitle}
                  </p>
                </div>
                <span
                  className={`text-sm font-bold ${
                    item.score < 60
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {item.score}%
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              Recommended Short Reviews
            </h3>
            <button
              type="button"
              onClick={handleGenerateAiStudyTip}
              disabled={isAnalyzingQuiz}
              className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 font-semibold text-xs transition-colors cursor-pointer"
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

          <div className="space-y-3">
            {aiRecommendations.map((rec) => (
              <div
                key={rec.id}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <span className="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                    Quick Review • {rec.duration}
                  </span>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {rec.title}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{rec.reason}</p>
                </div>

                <button
                  type="button"
                  onClick={() => handleLoadRecommendation(rec)}
                  className="shrink-0 inline-flex items-center justify-center space-x-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Load in Player</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Assessment Launcher & Flashcard Deck */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Quiz Launcher Card (7 cols) */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center space-x-2.5">
              <BrainCircuit className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <div>
                <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                  Course Assessments
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Launches in distraction-free full-screen mode
                </p>
              </div>
            </div>

            {persistedQuizzes.length > 0 && (
              <select
                value={selectedQuizId || ''}
                onChange={(e) => {
                  setSelectedQuizId(e.target.value);
                  setSubmittedAttempt(null);
                }}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none max-w-[260px]"
              >
                {persistedQuizzes.map((qz) => (
                  <option key={qz.id} value={qz.id}>
                    {qz.courses_materials?.title || 'Assessment'} ({qz.questions_json?.length || 0} Qs)
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeQuiz ? (
            <div className="space-y-4">
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {activeQuiz.courses_materials?.title || 'Course Assessment'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeQuiz.questions_json?.length || 6} application questions • Focus-protected exam
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleStartExam}
                  className="inline-flex items-center justify-center space-x-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm cursor-pointer shrink-0"
                >
                  <Maximize2 className="w-4 h-4" />
                  <span>Start Quiz</span>
                </button>
              </div>

              {submittedAttempt && (
                <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3 bg-white dark:bg-slate-900">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Latest Score: {submittedAttempt.score_pct}%
                    </span>
                    {submittedAttempt.ai_diagnosis_json?.integrityFlag && (
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                        {submittedAttempt.ai_diagnosis_json.integrityFlag}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {submittedAttempt.ai_diagnosis_json?.summary}
                  </p>
                  {submittedAttempt.ai_diagnosis_json?.missedDiagnoses?.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {submittedAttempt.ai_diagnosis_json.missedDiagnoses.map((m, i) => (
                        <div key={i} className="text-xs text-slate-700 dark:text-slate-300">
                          <span className="font-semibold">Q{m.questionNum} ({m.conceptTag}):</span>{' '}
                          {m.remediationHint || m.diagnosis}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No assessments available yet.</p>
          )}
        </div>

        {/* Spaced-Repetition Flashcard Deck (5 cols) */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center space-x-2">
              <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                Review Flashcards ({flashcards.length})
              </h3>
            </div>
            <span className="text-xs text-slate-400">{pastAttempts.length} attempts</span>
          </div>

          <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
            {flashcards.map((card) => {
              const isFlipped = Boolean(flippedCardIds[card.id]);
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
                      Mastery {card.mastery_level}/5
                    </span>
                  </div>

                  <div
                    onClick={() =>
                      setFlippedCardIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                    }
                    className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-relaxed">
                      {isFlipped ? card.back_explanation : card.front_prompt}
                    </p>
                    <p className="text-[10px] text-indigo-600 dark:text-indigo-400 mt-2">
                      {isFlipped ? 'Click to see question' : 'Click to reveal answer'}
                    </p>
                  </div>

                  <div className="flex items-center justify-end space-x-2">
                    <button
                      type="button"
                      onClick={() => handleUpdateMastery(card, -1)}
                      className="px-2.5 py-1 rounded-lg bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                    >
                      Review Again
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdateMastery(card, 1)}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Got It
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cheat-Resistant Distraction-Free Fullscreen Exam Overlay */}
      {isExamOpen && activeQuiz && (
        <div
          onCopy={(e) => e.preventDefault()}
          onCut={(e) => e.preventDefault()}
          onPaste={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 overflow-y-auto select-none"
        >
          <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  Focus-Protected Assessment
                </p>
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {activeQuiz.courses_materials?.title || 'Course Assessment'}
                </h2>
              </div>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {Object.keys(quizAnswers).length} / {(activeQuiz.questions_json || []).length} answered
              </span>
            </div>

            <div className="space-y-5">
              {(activeQuiz.questions_json || []).map((q, qIdx) => {
                const selected = quizAnswers[q.id];
                return (
                  <div
                    key={q.id}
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
                            onClick={() => handleSelectOption(q.id, optIdx)}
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
    </div>
  );
}
