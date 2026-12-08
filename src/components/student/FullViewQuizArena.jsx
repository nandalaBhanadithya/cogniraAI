import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  HelpCircle,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { sanitizeStudyText } from '../../utils/sanitizeStudyText';
import { recordQuizAttempt } from '../../services/quizTelemetryService';
import {
  MAX_QUIZ_ATTEMPTS,
  getQuizAttemptsUsed,
  incrementQuizAttempt,
  recordCorrectlyAnsweredQuestions,
} from '../../services/quizSampler';
import { issueOrEvaluateCourseCertificate } from '../../services/governanceService';
import { recordCourseExamResult } from '../../services/courseExamSampler';
import {
  DEFAULT_SCORE_BANDS,
  evaluateScoreBand,
  sanitizeQuizResultForRole,
} from '../../services/gatingEngine';
import { recordAssessmentBandOutcome } from '../../services/playlistClient';
import {
  DEFAULT_STUDENT_ID,
  getCachedQuizAttempts,
  saveFlashcards,
} from '../../services/dbClient';
import QuizResultReport from './QuizResultReport';

const ATTEMPTS_STORAGE_KEY = 'cognira_quiz_attempts';

function readStoredAttemptsMap() {
  try {
    const raw = localStorage.getItem(ATTEMPTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    // ignore
  }
  return [];
}

function persistAttemptSummary(record, prevCount = 0) {
  try {
    const existing = readStoredAttemptsMap();
    let next;
    if (existing.length > prevCount) {
      // Enrich the record just appended by recordQuizAttempt rather than creating a duplicate entry
      const last = existing[existing.length - 1];
      next = [...existing.slice(0, -1), { ...last, ...record }];
    } else {
      next = [...existing, record];
    }
    localStorage.setItem(ATTEMPTS_STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [record];
  }
}

function formatTimer(secs = 0) {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function FullViewQuizArena({
  userId = DEFAULT_STUDENT_ID,
  studentName = 'Student',
  courseId = 'general',
  lectureId = 'default-lecture',
  materialId = null,
  topicTitle = 'Topic Assessment',
  questions = [],
  mode = 'quiz', // 'quiz' | 'course_exam'
  timeLimitMinutes = 45,
  feedbackMode = 'immediate',
  fullScreen = true,
  isPreviewMode = false,
  lockAnswers = true,
  scoreBands = null,
  userRole = 'student',
  onBack,
  onRetake,
  onCompleted,
}) {
  // 100% unconditional top-level hooks
  const quizKey = `${courseId}::${lectureId || materialId || 'topic'}`;
  const [answers, setAnswers] = useState({});
  const [lockedQuestions, setLockedQuestions] = useState({});
  const [expandedExplanations, setExpandedExplanations] = useState({});
  const [flashcardAddedIds, setFlashcardAddedIds] = useState({});
  const [telemetry, setTelemetry] = useState({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [confirmingExit, setConfirmingExit] = useState(false);
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [unlockedCert, setUnlockedCert] = useState(null);
  const [attemptsUsed, setAttemptsUsed] = useState(() =>
    isPreviewMode ? 0 : getQuizAttemptsUsed(userId, quizKey)
  );
  const [storedHistory, setStoredHistory] = useState(() => readStoredAttemptsMap());
  const startTimeRef = useRef(Date.now());
  const autoSubmittedRef = useRef(false);
  const handleSubmitRef = useRef(null);

  const isPrivilegedRole = isPreviewMode || userRole === 'teacher' || userRole === 'admin';
  const answersLockedForStudent = Boolean(lockAnswers && !isPrivilegedRole);
  const isCourseExam = mode === 'course_exam';
  const totalCountdownSecs = Math.max(1, Math.round(Number(timeLimitMinutes || 45) * 60));
  const remainingSeconds = isCourseExam
    ? Math.max(0, totalCountdownSecs - elapsedSeconds)
    : 0;

  const cleanQuestions = useMemo(
    () => (Array.isArray(questions) ? questions : []),
    [questions]
  );
  const cleanTopic = sanitizeStudyText(topicTitle) || 'Topic Assessment';
  const activeQ = cleanQuestions[currentIdx] || null;
  const activeQId = activeQ ? activeQ.id || activeQ._id || `q-${currentIdx}` : '';
  const answeredCount = cleanQuestions.filter(
    (q, idx) => answers[q.id || q._id || `q-${idx}`] !== undefined
  ).length;
  const attemptsExhausted = !isPreviewMode && attemptsUsed >= MAX_QUIZ_ATTEMPTS && !result;

  useEffect(() => {
    if (result || attemptsExhausted || cleanQuestions.length === 0) return undefined;
    const timer = setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startTimeRef.current) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [result, attemptsExhausted, cleanQuestions.length]);

  useEffect(() => {
    if (
      !isCourseExam ||
      result ||
      submitting ||
      attemptsExhausted ||
      cleanQuestions.length === 0 ||
      remainingSeconds > 0 ||
      autoSubmittedRef.current
    ) {
      return;
    }
    autoSubmittedRef.current = true;
    handleSubmitRef.current?.();
  }, [isCourseExam, result, submitting, attemptsExhausted, cleanQuestions.length, remainingSeconds]);

  const cohortStats = useMemo(() => {
    const forQuiz = storedHistory.filter(
      (a) => a.quizKey === quizKey || (!a.quizKey && a.courseId === courseId)
    );
    const mine = forQuiz
      .filter((a) => a.userId === userId)
      .map((a, i) => ({
        id: a.id || `att-${i}`,
        attemptNumber: a.attemptNumber || i + 1,
        scorePercent: Number(a.scorePercent ?? a.score_percentage ?? 0),
      }));

    // Also inspect cached dbClient attempts for cohort context
    const dbAttempts = getCachedQuizAttempts();
    const cohortPool = [
      ...forQuiz.map((a) => Number(a.scorePercent ?? a.score_percentage ?? 0)),
      ...dbAttempts
        .filter((a) => !courseId || a.playlistId === courseId || a.courseId === courseId)
        .map((a) => Number(a.scorePercentage ?? a.score_percentage ?? 0)),
    ].filter((n) => Number.isFinite(n));

    const classAvg =
      cohortPool.length > 1
        ? Math.round(cohortPool.reduce((s, n) => s + n, 0) / cohortPool.length)
        : null;

    const latestScore = Number(result?.score_percentage ?? 0);
    const peerPct =
      cohortPool.length > 1
        ? Math.round(
            (cohortPool.filter((s) => s < latestScore).length / cohortPool.length) * 100
          )
        : null;

    return {
      previousAttempts: mine,
      classAveragePercent: classAvg,
      peerPercentile: peerPct,
    };
  }, [storedHistory, quizKey, courseId, userId, result]);

  const handleSelectOption = (qId, optionIndex) => {
    if (result || attemptsExhausted) return;
    if (feedbackMode === 'immediate' && lockedQuestions[qId]) return;

    const elapsed = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    setAnswers((prev) => ({ ...prev, [qId]: optionIndex }));
    if (feedbackMode === 'immediate') {
      setLockedQuestions((prev) => ({ ...prev, [qId]: true }));
    }
    setTelemetry((prev) => {
      const existing = prev[qId] || { option_switches: 0, time_spent_sec: elapsed };
      const hadPick = answers[qId] !== undefined && answers[qId] !== optionIndex;
      return {
        ...prev,
        [qId]: {
          time_spent_sec: elapsed,
          option_switches: hadPick
            ? (existing.option_switches || 0) + 1
            : existing.option_switches || 0,
        },
      };
    });
  };

  const handleAddMissedToFlashcards = async (q) => {
    const qId = q.id || q._id || activeQId;
    if (flashcardAddedIds[qId]) return;
    const correctIdx = Number(q.correctIndex ?? q.correct_index ?? 0);
    const correctText = (q.options || [])[correctIdx] || '';
    await saveFlashcards(materialId || lectureId || courseId || 'general', [
      {
        id: `fc-quiz-${qId}`,
        front: sanitizeStudyText(q.question || ''),
        back: `${sanitizeStudyText(correctText)}${
          q.explanation ? ` — ${sanitizeStudyText(q.explanation)}` : ''
        }`,
        conceptTag: sanitizeStudyText(q.conceptTag || cleanTopic),
        box: 1,
      },
    ]);
    setFlashcardAddedIds((prev) => ({ ...prev, [qId]: true }));
  };

  const handleSubmit = async () => {
    if (cleanQuestions.length === 0 || submitting || attemptsExhausted) return;
    setSubmitting(true);
    setConfirmingSubmit(false);

    const timeSpentSeconds = Math.max(
      1,
      Math.round((Date.now() - startTimeRef.current) / 1000)
    );

    const prevAttemptsCount = readStoredAttemptsMap().length;
    const res = await recordQuizAttempt({
      userId,
      courseId,
      lectureId,
      materialId,
      topicTitle: cleanTopic,
      questions: cleanQuestions,
      answers,
      telemetry,
      isPreviewMode,
    });

    const perQuestionResults = cleanQuestions.map((q, idx) => {
      const qId = q.id || q._id || `q-${idx}`;
      const picked = answers[qId];
      const corr = Number(q.correctIndex ?? q.correct_index ?? 0);
      const isSkipped = picked === undefined || picked === null;
      const isCorrect = !isSkipped && Number(picked) === corr;
      return {
        questionId: qId,
        pickedIndex: isSkipped ? null : Number(picked),
        correctIndex: corr,
        isSkipped,
        isCorrect,
        conceptTag: q.conceptTag || q.concept_tag || q.topic || '',
      };
    });

    const correctCount = perQuestionResults.filter((r) => r.isCorrect).length;
    const skippedCount = perQuestionResults.filter((r) => r.isSkipped).length;
    const incorrectCount = perQuestionResults.filter((r) => !r.isCorrect && !r.isSkipped).length;
    const scorePercent =
      res?.score_percentage ??
      (cleanQuestions.length > 0 ? Math.round((correctCount / cleanQuestions.length) * 100) : 0);
    const weakConcepts = Array.from(
      new Set(
        perQuestionResults
          .filter((r) => !r.isCorrect && r.conceptTag)
          .map((r) => r.conceptTag)
      )
    );
    const weakTopicCounts = perQuestionResults.reduce((acc, r) => {
      if (!r.isCorrect) {
        const tag = r.conceptTag || cleanTopic || 'General Concept';
        acc[tag] = (acc[tag] || 0) + 1;
      }
      return acc;
    }, {});
    const weakTopics = Object.entries(weakTopicCounts).map(([topic, missedCount]) => ({
      topic,
      missedCount,
    }));
    const scoreBand = evaluateScoreBand(scorePercent, scoreBands || DEFAULT_SCORE_BANDS);

    const rawResult = {
      ...(res || {}),
      score_percentage: scorePercent,
      correct_count: correctCount,
      incorrect_count: incorrectCount,
      skipped_count: skippedCount,
      total_questions: cleanQuestions.length,
      time_spent_seconds: timeSpentSeconds,
      perQuestionResults,
      weakConcepts,
      weak_topics: weakTopics,
      score_band: scoreBand,
    };

    const { result: sanitizedResult, questions: sanitizedQuestions } = sanitizeQuizResultForRole({
      result: rawResult,
      questions: cleanQuestions,
      role: isPrivilegedRole ? 'teacher' : 'student',
      lockAnswers,
    });
    const enrichedResult = {
      ...sanitizedResult,
      sanitizedQuestions,
    };

    setSubmitting(false);
    setResult(enrichedResult);

    if (!isPreviewMode) {
      if (lectureId) {
        recordAssessmentBandOutcome({
          itemId: lectureId,
          studentId: userId,
          scorePercent,
          scoreBand,
          weakTopics,
        });
      }
      const nextCount = incrementQuizAttempt(userId, quizKey);
      setAttemptsUsed(nextCount);

      const attemptSummary = {
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        quizKey,
        userId,
        courseId,
        lectureId,
        materialId,
        quizTitle: cleanTopic,
        scorePercent,
        correctCount,
        incorrectCount,
        skippedCount,
        timeSpentSeconds,
        perQuestionResults,
        weakConcepts,
        attemptNumber: nextCount,
        createdAt: new Date().toISOString(),
      };
      const nextHistory = persistAttemptSummary(attemptSummary, prevAttemptsCount);
      setStoredHistory(nextHistory);

      const correctIds = perQuestionResults.filter((r) => r.isCorrect).map((r) => r.questionId);
      recordCorrectlyAnsweredQuestions({ userId, courseId, questionIds: correctIds });

      if (isCourseExam) {
        recordCourseExamResult({
          studentId: userId,
          courseId,
          scorePercent,
          correctCount,
          totalQuestions: cleanQuestions.length,
          timeSpentSeconds,
        });
      }

      if (scorePercent >= 80 || res?.active_learning_completed || (isCourseExam && scorePercent > 60)) {
        const cert = issueOrEvaluateCourseCertificate({
          studentId: userId,
          studentName,
          courseId,
          courseTitle: cleanTopic,
          activeLearningPct: scorePercent,
          examPassed: scorePercent > 60,
        });
        if (cert) setUnlockedCert(cert);
      }
    }

    onCompleted?.(enrichedResult);
  };
  handleSubmitRef.current = handleSubmit;

  const handleRetakeInternal = () => {
    if (!isPreviewMode && attemptsUsed >= MAX_QUIZ_ATTEMPTS) return;
    autoSubmittedRef.current = false;
    setAnswers({});
    setLockedQuestions({});
    setExpandedExplanations({});
    setFlashcardAddedIds({});
    setTelemetry({});
    setCurrentIdx(0);
    setElapsedSeconds(0);
    setResult(null);
    setUnlockedCert(null);
    setConfirmingSubmit(false);
    setConfirmingExit(false);
    startTimeRef.current = Date.now();
    onRetake?.();
  };

  const progressPct =
    cleanQuestions.length > 0
      ? Math.round(((currentIdx + 1) / cleanQuestions.length) * 100)
      : 0;

  const isActiveLocked = Boolean(
    activeQ && (feedbackMode === 'immediate' ? lockedQuestions[activeQId] : false)
  );
  const activePicked = activeQ ? answers[activeQId] : undefined;
  const activeCorrectIdx = activeQ ? Number(activeQ.correctIndex ?? activeQ.correct_index ?? 0) : 0;
  const isActiveCorrect = activePicked !== undefined && Number(activePicked) === activeCorrectIdx;
  const explanationOpen = Boolean(activeQ && expandedExplanations[activeQId]);

  const wrapperClass = fullScreen
    ? 'fixed inset-0 z-50 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6'
    : 'flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-5';

  // Render QuizResultReport once completed
  if (result) {
    return (
      <div data-testid="theater-fullview-quiz" className={wrapperClass}>
        <QuizResultReport
          quizTitle={cleanTopic}
          result={result}
          questions={result.sanitizedQuestions || cleanQuestions}
          answers={answers}
          attemptsUsed={attemptsUsed}
          maxAttempts={MAX_QUIZ_ATTEMPTS}
          previousAttempts={cohortStats.previousAttempts}
          classAveragePercent={cohortStats.classAveragePercent}
          peerPercentile={cohortStats.peerPercentile}
          unlockedCert={unlockedCert}
          isPreviewMode={isPreviewMode}
          lockAnswers={answersLockedForStudent}
          isTeacherOrAdmin={isPrivilegedRole}
          onRetake={handleRetakeInternal}
          onContinue={() => onBack?.()}
        />
      </div>
    );
  }

  return (
    <div data-testid="theater-fullview-quiz" className={wrapperClass}>
      <div className="max-w-3xl w-full mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-sm text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              {isPreviewMode
                ? 'Teacher Quiz Preview (No Telemetry Recorded)'
                : `Assessment • Attempt ${Math.min(
                    MAX_QUIZ_ATTEMPTS,
                    attemptsUsed + 1
                  )} of ${MAX_QUIZ_ATTEMPTS}`}
            </p>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
              {cleanTopic}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <span
              data-testid={isCourseExam ? 'course-exam-countdown' : 'quiz-elapsed-timer'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono font-bold border ${
                isCourseExam && remainingSeconds < 60
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                  : isCourseExam && remainingSeconds < 300
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-indigo-500" />
              <span>{formatTimer(isCourseExam ? remainingSeconds : elapsedSeconds)}</span>
            </span>

            {isPreviewMode && (
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                Preview Mode
              </span>
            )}

            {onBack && (
              <button
                type="button"
                onClick={() => {
                  if (isPreviewMode || answeredCount === 0) {
                    onBack();
                  } else {
                    setConfirmingExit(true);
                  }
                }}
                aria-label="Exit quiz"
                className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Exit Confirmation */}
        {confirmingExit && (
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-bold text-amber-800 dark:text-amber-300">
              Exit this quiz attempt? Your current answers will not be saved.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmingExit(false)}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold cursor-pointer"
              >
                Stay
              </button>
              <button
                type="button"
                onClick={() => onBack?.()}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer"
              >
                Exit Quiz
              </button>
            </div>
          </div>
        )}

        {/* 4-Attempt Cap Gate */}
        {attemptsExhausted ? (
          <div
            role="alert"
            data-testid="quiz-attempt-limit-reached"
            className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 space-y-3 text-center"
          >
            <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
            <h3 className="text-base font-bold text-rose-700 dark:text-rose-300">
              Maximum 4 Attempts Reached
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              You have used all {MAX_QUIZ_ATTEMPTS} attempts for this assessment. Review your notes or flashcards before requesting an instructor reset.
            </p>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                Back to Lecture
              </button>
            )}
          </div>
        ) : cleanQuestions.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No questions available for this topic yet.
          </p>
        ) : (
          /* Single-Question Card Arena */
          <div className="space-y-6">
            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-400">
                <span data-testid="quiz-question-counter">
                  Question {currentIdx + 1} of {cleanQuestions.length}
                </span>
                <span>
                  {answeredCount}/{cleanQuestions.length} Answered
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {/* Active Question Card */}
            {activeQ && (
              <div
                data-testid="single-question-card"
                className="p-5 sm:p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4"
              >
                <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                  Q{currentIdx + 1}. {sanitizeStudyText(activeQ.question)}
                </p>

                <div className="space-y-2.5">
                  {(activeQ.options || []).map((opt, oIdx) => {
                    const isPicked = activePicked === oIdx;
                    const isCorrectOpt = oIdx === activeCorrectIdx;
                    const reveal = isActiveLocked && !answersLockedForStudent;

                    let cardCls =
                      'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-400/60';
                    let badgeCls =
                      'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';

                    if (reveal) {
                      if (isCorrectOpt) {
                        cardCls =
                          'bg-emerald-500/15 border-emerald-500 text-emerald-900 dark:text-emerald-100 font-bold';
                        badgeCls = 'bg-emerald-600 text-white';
                      } else if (isPicked && !isCorrectOpt) {
                        cardCls =
                          'bg-rose-500/15 border-rose-500 text-rose-900 dark:text-rose-100 font-bold';
                        badgeCls = 'bg-rose-600 text-white';
                      } else {
                        cardCls =
                          'bg-white/60 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400';
                      }
                    } else if (isPicked) {
                      cardCls =
                        'bg-indigo-600/15 border-indigo-500 text-slate-900 dark:text-white font-bold shadow-xs';
                      badgeCls = 'bg-indigo-600 text-white';
                    }

                    return (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={reveal}
                        onClick={() => handleSelectOption(activeQId, oIdx)}
                        className={`w-full text-left px-4 py-3.5 rounded-2xl border text-sm transition-all flex items-center justify-between gap-3 ${
                          reveal ? 'cursor-default' : 'cursor-pointer'
                        } ${cardCls}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-extrabold shrink-0 ${badgeCls}`}
                          >
                            {String.fromCharCode(65 + oIdx)}.
                          </span>
                          <span className="break-words">{sanitizeStudyText(opt)}</span>
                        </div>

                        {reveal && isCorrectOpt && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>✓ Correct Answer</span>
                          </span>
                        )}
                        {reveal && isPicked && !isCorrectOpt && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-700 dark:text-rose-300 shrink-0">
                            <XCircle className="w-4 h-4" />
                            <span>✗ Your Answer</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Immediate Reveal: View Explanation + Add to Flashcards */}
                {isActiveLocked && !answersLockedForStudent && (
                  <div className="pt-2 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedExplanations((prev) => ({
                            ...prev,
                            [activeQId]: !prev[activeQId],
                          }))
                        }
                        aria-expanded={explanationOpen}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer transition-colors"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                        <span>View Explanation</span>
                      </button>

                      {!isActiveCorrect && !isPreviewMode && (
                        <button
                          type="button"
                          disabled={Boolean(flashcardAddedIds[activeQId])}
                          onClick={() => handleAddMissedToFlashcards(activeQ)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-60 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold cursor-pointer"
                        >
                          {flashcardAddedIds[activeQId] ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Added to Flashcards</span>
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="w-3.5 h-3.5" />
                              <span>Add to Flashcards</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {explanationOpen && (
                      <div
                        data-testid="question-explanation-box"
                        className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-indigo-500/30 space-y-1.5 text-xs"
                      >
                        {(activeQ.conceptTag || activeQ.concept_tag) && (
                          <p className="font-extrabold text-indigo-600 dark:text-indigo-400">
                            Concept: {sanitizeStudyText(activeQ.conceptTag || activeQ.concept_tag)}
                          </p>
                        )}
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                          {sanitizeStudyText(
                            activeQ.explanation ||
                              `Option ${String.fromCharCode(65 + activeCorrectIdx)} is the verified answer.`
                          )}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Previous / Next / Finish Confirmation */}
            {confirmingSubmit ? (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                  Submit {answeredCount} of {cleanQuestions.length} answered questions?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmingSubmit(false)}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Review
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmit}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Confirm Submit</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>← Previous</span>
                </button>

                <div className="flex items-center gap-2">
                  {currentIdx < cleanQuestions.length - 1 && (
                    <button
                      type="button"
                      disabled={feedbackMode === 'immediate' && !isActiveLocked && !isPreviewMode}
                      onClick={() =>
                        setCurrentIdx((i) => Math.min(cleanQuestions.length - 1, i + 1))
                      }
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                    >
                      <span>Next Question →</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  )}
                  {(isPreviewMode || currentIdx === cleanQuestions.length - 1) && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        if (isPreviewMode || answeredCount === cleanQuestions.length) {
                          handleSubmit();
                        } else {
                          setConfirmingSubmit(true);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                    >
                      {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Finish &amp; View Report</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
