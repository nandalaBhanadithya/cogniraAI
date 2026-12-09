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
  getQuizAttemptStatus,
  getQuizQuestionTimeSeconds,
  incrementQuizAttempt,
  recordCorrectlyAnsweredQuestions,
} from '../../services/quizSampler';
import { recordCourseExamResult } from '../../services/courseExamSampler';
import {
  DEFAULT_SCORE_BANDS,
  evaluateScoreBand,
  sanitizeQuizResultForRole,
} from '../../services/gatingEngine';
import { recordAssessmentBandOutcome, recordLearnerActivity } from '../../services/playlistClient';
import {
  DEFAULT_STUDENT_ID,
  getCachedQuizAttempts,
  saveFlashcards,
} from '../../services/dbClient';
import { hydrateLearningReview, LEARNING_REVIEW_CHANGED } from '../../services/learningReviewService';
import { getStoredToken } from '../../services/authService';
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

function persistAttemptSummary(record) {
  try {
    const existing = readStoredAttemptsMap();
    const matching = existing.findIndex((entry) => (entry.id || entry._id) === record.id);
    const next = matching >= 0
      ? existing.map((entry, index) => index === matching ? { ...entry, ...record } : entry)
      : [...existing, record];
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
  const assessmentId = lectureId && lectureId !== 'default-lecture' ? lectureId : materialId || lectureId || 'topic';
  const quizKey = `${courseId}::${assessmentId}`;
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
  const assessmentActivity = useRef(null);
  const questionStartedAt = useRef(Date.now());
  const [attemptsUsed, setAttemptsUsed] = useState(() =>
    isPreviewMode ? 0 : getQuizAttemptsUsed(userId, quizKey)
  );
  const [reviewReady, setReviewReady] = useState(() => isPreviewMode || !getStoredToken());
  const [attemptStatus, setAttemptStatus] = useState(() => getQuizAttemptStatus(userId, quizKey));
  useEffect(() => {
    if (isPreviewMode) return undefined;
    let active = true;
    const refresh = () => {
      if (!active) return;
      const next = getQuizAttemptStatus(userId, quizKey);
      setAttemptStatus((previous) => previous.used === next.used && previous.retryAt === next.retryAt &&
        previous.locked === next.locked && previous.weakTopics.join('|') === next.weakTopics.join('|') ? previous : next);
    };
    if (getStoredToken()) hydrateLearningReview({ studentId: userId, courseId, quizId: assessmentId }).catch(() => {}).finally(() => {
      if (active) { refresh(); setReviewReady(true); }
    });
    window.addEventListener(LEARNING_REVIEW_CHANGED, refresh);
    window.addEventListener('storage', refresh);
    const timer = window.setInterval(refresh, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener(LEARNING_REVIEW_CHANGED, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [userId, courseId, quizKey, assessmentId, isPreviewMode]);
  const [attemptStarted, setAttemptStarted] = useState(false);
  const [needsFullscreen, setNeedsFullscreen] = useState(
    () => !isPreviewMode && typeof document.documentElement.requestFullscreen === 'function'
  );
  const [fullscreenError, setFullscreenError] = useState('');
  const [questionDeadline, setQuestionDeadline] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const quizSurfaceRef = useRef(null);
  const fullscreenSurfaceRef = useRef(null);
  const attemptNumberRef = useRef(null);
  const attemptInitializedRef = useRef(false);
  const submissionInFlight = useRef(false);
  const [storedHistory, setStoredHistory] = useState(() => readStoredAttemptsMap());
  const startTimeRef = useRef(Date.now());
  const autoSubmittedRef = useRef(false);
  const handleSubmitRef = useRef(null);
  const exitDialogRef = useRef(null);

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
  const retryBlocked = !isPreviewMode && (attemptStatus.locked || Boolean(attemptStatus.retryAt));
  const attemptsExhausted = !isPreviewMode && !attemptStarted && (!reviewReady || retryBlocked) && !result;
  const retryDescription = attemptStatus.retryAt
    ? (attemptStatus.locked ? 'Four-day lockout. ' : 'One-hour cooldown. ') +
      'Available again ' + new Date(attemptStatus.retryAt).toLocaleString() + '.'
    : '';
  const canAnswer = isPreviewMode || attemptStarted;
  const remainingAttempts = Math.max(0, MAX_QUIZ_ATTEMPTS - attemptsUsed);

  function questionTime(questionIndex) {
    const question = cleanQuestions[questionIndex];
    return getQuizQuestionTimeSeconds(sanitizeStudyText(question?.question || question?.question_text || question?.text));
  }

  function startQuestion(questionIndex, startedAt = Date.now()) {
    questionStartedAt.current = startedAt;
    const deadline = startedAt + questionTime(questionIndex) * 1000;
    setQuestionDeadline(deadline);
    setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    setCurrentIdx(questionIndex);
  }

  async function enterFullscreen() {
    const surface = quizSurfaceRef.current;
    if (!surface) return false;
    setFullscreenError('');
    try {
      await surface.requestFullscreen();
      fullscreenSurfaceRef.current = surface;
      setNeedsFullscreen(false);
      return true;
    } catch {
      setFullscreenError('Fullscreen could not start. Use a browser that allows fullscreen and try again.');
      return false;
    }
  }

  useEffect(() => {
    if (isPreviewMode || typeof document.documentElement.requestFullscreen !== 'function') return undefined;
    const onFullscreenChange = () => {
      setNeedsFullscreen(document.fullscreenElement !== quizSurfaceRef.current);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (fullscreenSurfaceRef.current && document.fullscreenElement === fullscreenSurfaceRef.current) {
        document.exitFullscreen?.().catch(() => {});
      }
    };
  }, [isPreviewMode]);

  function startAttempt() {
    if (isPreviewMode) return true;
    if (!reviewReady) return false;
    const number = incrementQuizAttempt(userId, quizKey);
    if (number === null) {
      setAttemptStatus(getQuizAttemptStatus(userId, quizKey));
      setAttemptsUsed(getQuizAttemptsUsed(userId, quizKey));
      return false;
    }
    assessmentActivity.current = {
      attemptId: globalThis.crypto?.randomUUID?.() || `quiz-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      attemptNumber: number, switches: 0, focusLosses: 0, rushedAnswers: 0,
    };
    logAssessmentActivity('quiz_started');
    attemptNumberRef.current = number;
    setAttemptsUsed(number);
    setAttemptStarted(true);
    return true;
  }

  function logAssessmentActivity(eventType, extra = {}) {
    const attempt = assessmentActivity.current;
    if (isPreviewMode || !attempt) return;
    recordLearnerActivity({
      studentId: userId, courseId, lessonId: assessmentId, eventType,
      durationSeconds: extra.durationSeconds || 0,
      metadata: { ...attempt, title: cleanTopic, flagged: attempt.switches > 4, ...extra },
    });
  }

  useEffect(() => {
    if (isPreviewMode || !attemptStarted || result) return undefined;
    let away = false;
    const leave = (event) => {
      const attempt = assessmentActivity.current;
      if (!attempt || attempt.finished || submissionInFlight.current) return;
      if (event.type === 'blur' && !away) attempt.focusLosses += 1;
      if (away) return;
      away = true;
      attempt.switches += 1;
      logAssessmentActivity('quiz_departure');
    };
    const visible = () => {
      if (document.hidden) leave({ type: 'hidden' });
      else away = false;
    };
    const focus = () => { if (!document.hidden) away = false; };
    const abandon = () => {
      const attempt = assessmentActivity.current;
      if (!attempt || attempt.finished || submissionInFlight.current) return;
      logAssessmentActivity('quiz_abandoned', { durationSeconds: Math.round((Date.now() - startTimeRef.current) / 1000) });
      attempt.finished = true;
    };
    window.addEventListener('blur', leave);
    window.addEventListener('focus', focus);
    window.addEventListener('pagehide', abandon);
    document.addEventListener('visibilitychange', visible);
    return () => {
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pagehide', abandon);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [isPreviewMode, attemptStarted, result, userId, courseId, assessmentId, cleanTopic]);

  function confirmExit() {
    const attempt = assessmentActivity.current;
    if (attempt && !attempt.finished) {
      logAssessmentActivity('quiz_abandoned', { durationSeconds: Math.round((Date.now() - startTimeRef.current) / 1000) });
      attempt.finished = true;
    }
    onBack?.();
  }

  useEffect(() => {
    if (!reviewReady || retryBlocked || !cleanQuestions.length || needsFullscreen || attemptInitializedRef.current) return;
    attemptInitializedRef.current = true;
    startTimeRef.current = Date.now();
    if (startAttempt() && !isPreviewMode) startQuestion(0);
  }, [cleanQuestions.length, quizKey, userId, isPreviewMode, needsFullscreen, reviewReady, retryBlocked]);

  useEffect(() => {
    if (isPreviewMode || !attemptStarted || !questionDeadline || result || submitting) return undefined;
    const updateTimer = () => {
      const now = Date.now();
      if (questionDeadline > now) {
        setSecondsLeft(Math.ceil((questionDeadline - now) / 1000));
        return;
      }
      let nextIndex = currentIdx + 1;
      let nextStart = questionDeadline;
      while (nextIndex < cleanQuestions.length) {
        const nextEnd = nextStart + questionTime(nextIndex) * 1000;
        if (nextEnd > now) {
          startQuestion(nextIndex, nextStart);
          return;
        }
        nextIndex += 1;
        nextStart = nextEnd;
      }
      setSecondsLeft(0);
      handleSubmitRef.current?.();
    };
    const timer = setInterval(updateTimer, 250);
    document.addEventListener('visibilitychange', updateTimer);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', updateTimer);
    };
  }, [isPreviewMode, attemptStarted, questionDeadline, result, submitting, currentIdx, cleanQuestions]);

  useEffect(() => {
    if (isPreviewMode || !attemptStarted || result) return undefined;
    const warnBeforeLeaving = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [isPreviewMode, attemptStarted, result]);

  useEffect(() => {
    if (!confirmingExit) return;
    const dialog = exitDialogRef.current;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    };
  }, [confirmingExit]);

  const requestExit = () => {
    if (submissionInFlight.current) return;
    if (isPreviewMode || !attemptStarted) onBack?.();
    else setConfirmingExit(true);
  };

  useEffect(() => {
    if (!onBack || result || !attemptStarted) return undefined;
    const onEscape = (event) => {
      if (event.key !== 'Escape' || submissionInFlight.current) return;
      event.preventDefault();
      event.stopPropagation();
      setConfirmingExit((open) => !open);
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [onBack, result, attemptStarted]);

  useEffect(() => {
    if (result || !canAnswer || cleanQuestions.length === 0) return undefined;
    const timer = setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startTimeRef.current) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [result, canAnswer, cleanQuestions.length]);

  useEffect(() => {
    if (
      !isCourseExam ||
      result ||
      submitting ||
      !canAnswer ||
      cleanQuestions.length === 0 ||
      remainingSeconds > 0 ||
      autoSubmittedRef.current
    ) {
      return;
    }
    autoSubmittedRef.current = true;
    handleSubmitRef.current?.();
  }, [isCourseExam, result, submitting, canAnswer, cleanQuestions.length, remainingSeconds]);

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
    if (result || !canAnswer || confirmingExit || submissionInFlight.current ||
        (!isPreviewMode && (needsFullscreen || Date.now() >= questionDeadline))) return;
    if (feedbackMode === 'immediate' && lockedQuestions[qId]) return;

    const elapsed = Math.max(1, Math.round((Date.now() - questionStartedAt.current) / 1000));
    if (answers[qId] === undefined && elapsed < 3 && assessmentActivity.current) {
      assessmentActivity.current.rushedAnswers += 1;
    }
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
    if (cleanQuestions.length === 0 || submissionInFlight.current || !canAnswer) return;
    submissionInFlight.current = true;
    setSubmitting(true);
    setConfirmingSubmit(false);
    setConfirmingExit(false);

    const timeSpentSeconds = Math.max(
      1,
      Math.round((Date.now() - startTimeRef.current) / 1000)
    );

    const res = await recordQuizAttempt({
      userId,
      courseId,
      lectureId,
      materialId,
      topicTitle: cleanTopic,
      questions: cleanQuestions,
      answers,
      telemetry,
      review: { ...assessmentActivity.current, durationSeconds: timeSpentSeconds },
      isPreviewMode,
    }).catch(() => null);
    submissionInFlight.current = false;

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
    if (assessmentActivity.current) {
      logAssessmentActivity('quiz_submitted', { score: scorePercent, durationSeconds: timeSpentSeconds, weakTopics: weakTopics.map((topic) => topic.topic) });
      assessmentActivity.current.finished = true;
    }
    const scoreBand = evaluateScoreBand(scorePercent, scoreBands || DEFAULT_SCORE_BANDS);
    const missedTags = new Set(perQuestionResults.filter((row) => !row.isCorrect)
      .map((row) => sanitizeStudyText(row.conceptTag).toLowerCase()));
    const demonstratedConcepts = [...new Map(perQuestionResults
      .filter((row) => row.isCorrect)
      .map((row) => sanitizeStudyText(row.conceptTag))
      .filter((tag) => tag && !missedTags.has(tag.toLowerCase()))
      .map((tag) => [tag.toLowerCase(), tag])).values()];
    const completionTags = !isPreviewMode && scorePercent > 60 ? [...new Set([
      isCourseExam ? 'Course Exam Passed' : 'Quiz Passed',
      ...(scorePercent === 100 ? ['Perfect Score'] : scorePercent >= 90 ? ['High Score'] : []),
      ...demonstratedConcepts,
    ])] : [];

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
      completionTags,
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
      const attemptSummary = {
        id: res?.attemptId || `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
        completionTags,
        attemptNumber: attemptNumberRef.current,
        createdAt: new Date().toISOString(),
      };
      const nextHistory = persistAttemptSummary(attemptSummary);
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


    }

    onCompleted?.(enrichedResult);
  };
  handleSubmitRef.current = handleSubmit;

  const handleRetakeInternal = async () => {
    if (!isPreviewMode && needsFullscreen && !(await enterFullscreen())) return;
    if (!startAttempt()) {
      setAttemptsUsed(getQuizAttemptsUsed(userId, quizKey));
      return;
    }
    autoSubmittedRef.current = false;
    setAnswers({});
    setLockedQuestions({});
    setExpandedExplanations({});
    setFlashcardAddedIds({});
    setTelemetry({});
    if (isPreviewMode) setCurrentIdx(0);
    else startQuestion(0);
    setElapsedSeconds(0);
    setResult(null);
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

  const wrapperClass = (fullScreen || !isPreviewMode)
    ? 'fixed inset-0 z-50 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-4 sm:p-6'
    : 'flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-5';

  // Render QuizResultReport once completed
  if (result) {
    return (
      <div ref={quizSurfaceRef} data-testid="theater-fullview-quiz" className={wrapperClass}>
        {fullscreenError && <p role="alert" className="mx-auto max-w-3xl text-sm text-rose-600">{fullscreenError}</p>}
        <QuizResultReport
          quizTitle={cleanTopic}
          result={result}
          questions={result.sanitizedQuestions || cleanQuestions}
          answers={answers}
          attemptsUsed={isPreviewMode ? 0 : attemptStatus.used}
          maxAttempts={MAX_QUIZ_ATTEMPTS}
          previousAttempts={cohortStats.previousAttempts}
          classAveragePercent={cohortStats.classAveragePercent}
          peerPercentile={cohortStats.peerPercentile}
          isPreviewMode={isPreviewMode}
          lockAnswers={answersLockedForStudent}
          isTeacherOrAdmin={isPrivilegedRole}
          retryNotice={retryBlocked ? retryDescription : ''}
          onRetake={handleRetakeInternal}
          onContinue={() => onBack?.()}
        />
      </div>
    );
  }

  return (
    <div ref={quizSurfaceRef} data-testid="theater-fullview-quiz" className={wrapperClass}>
      <div className="max-w-3xl w-full mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-sm text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              {isPreviewMode
                ? 'Teacher Quiz Preview (No Telemetry Recorded)'
                : `Attempt ${attemptsUsed || 1} of ${MAX_QUIZ_ATTEMPTS}`}
            </p>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
              {cleanTopic}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {!isPreviewMode && attemptStarted && (
              <span data-testid="quiz-question-timer" aria-label="Time left for this question"
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${secondsLeft <= 10
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'}`}>
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Question time {formatTimer(secondsLeft)}
              </span>
            )}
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

            {isPreviewMode && onBack && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => onBack?.()}
                data-testid="quiz-back-to-preview"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
              >
                <span>← Back to Preview</span>
              </button>
            )}

            {onBack && (
              <button
                type="button"
                disabled={submitting}
                onClick={requestExit}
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
          <dialog ref={exitDialogRef} role="alertdialog" aria-modal="true" aria-labelledby="quiz-exit-title"
            aria-describedby="quiz-exit-description"
            className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md space-y-4 rounded-2xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-950/70 dark:bg-slate-900 dark:text-slate-100">
              <h3 id="quiz-exit-title" className="flex items-center gap-2 text-lg font-bold">
                <AlertTriangle className="h-5 w-5 text-amber-500" aria-hidden="true" />
                Limited quiz attempts
              </h3>
              <p id="quiz-exit-description" className="text-sm text-slate-600 dark:text-slate-300">
                You have up to {MAX_QUIZ_ATTEMPTS} attempts. Please use this one wisely.
                Leaving discards your answers and uses this attempt.
                {remainingAttempts === 0
                  ? ' This is your final attempt.'
                  : ` You?ll have ${remainingAttempts} ${remainingAttempts === 1 ? 'attempt' : 'attempts'} left.`}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" autoFocus onClick={() => setConfirmingExit(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold dark:border-slate-700">
                  Continue Quiz
                </button>
                <button type="button" onClick={confirmExit}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700">
                  Exit Quiz
                </button>
              </div>
          </dialog>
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
              {!reviewReady ? 'Checking quiz availability' : attemptStatus.locked ? 'Maximum 4 Attempts Reached' : 'Quiz cooldown'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {reviewReady && (retryDescription + ' Use this time to review weak topics and lesson materials.')}
            </p>
            {attemptStatus.weakTopics.length > 0 && <ul className="text-sm">
              {attemptStatus.weakTopics.map((topic) => <li key={topic}>{topic}</li>)}
            </ul>}
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                Review Lesson
              </button>
            )}
          </div>
        ) : needsFullscreen && cleanQuestions.length > 0 ? (
          <div className="space-y-4 rounded-2xl border border-slate-200 p-6 text-center dark:border-slate-700">
            <h3 className="text-lg font-bold">Fullscreen required</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {attemptStarted ? 'Return to fullscreen to continue. The timer is still running.'
                : 'Start in fullscreen. Each question has a time limit, with extra time for longer prompts.'}
            </p>
            {fullscreenError && <p role="alert" className="text-sm text-rose-600">{fullscreenError}</p>}
            <button type="button" onClick={enterFullscreen}
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-indigo-700">
              {attemptStarted ? 'Return to Fullscreen' : 'Start Quiz in Fullscreen'}
            </button>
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
                  disabled={!isPreviewMode || currentIdx === 0}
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
                      onClick={() => {
                        if (isPreviewMode) setCurrentIdx((i) => Math.min(cleanQuestions.length - 1, i + 1));
                        else if (!needsFullscreen && Date.now() < questionDeadline) startQuestion(currentIdx + 1);
                      }}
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
