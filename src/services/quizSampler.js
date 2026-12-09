// src/services/quizSampler.js
import { getQuestionBank, DEFAULT_STUDENT_ID } from './dbClient';
import { listLearnerActivityLogs, listTeacherPlaylists } from './playlistClient';

export const MAX_QUIZ_ATTEMPTS = 4;

// Extra reading time is 10 seconds per started 50 words above 150.
export function getQuizQuestionTimeSeconds(questionText = '') {
  const wordCount = String(questionText || '').trim().split(/\s+/).filter(Boolean).length;
  return 40 + Math.ceil(Math.max(0, wordCount - 150) / 50) * 10;
}

const memoryAttemptCounts = new Map();
const HOUR = 3_600_000;
const LOCKOUT = 4 * 24 * HOUR;

export function computeQuestionsPerQuiz(availableCount, divisor = 4) {
  const safeDiv = divisor === 5 ? 5 : 4;
  const total = Math.max(0, Number(availableCount) || 0);
  if (total === 0) return 0;
  return Math.min(21, Math.max(1, Math.floor(total / safeDiv)));
}

function getAttemptCountKey(userId, quizKey) {
  return `cognira_quiz_attempts_${userId || DEFAULT_STUDENT_ID}_${quizKey || 'general'}`;
}

export function getQuizAttemptStatus(userId = DEFAULT_STUDENT_ID, quizKey = 'general', now = Date.now()) {
  const key = getAttemptCountKey(userId, quizKey);
  let saved = memoryAttemptCounts.get(key) || {};
  try {
    const raw = JSON.parse(localStorage.getItem(key));
    if (typeof raw === 'number') {
      saved = { used: raw, at: raw >= MAX_QUIZ_ATTEMPTS ? now : 0 };
      if (saved.at) localStorage.setItem(key, JSON.stringify(saved));
    }
    else saved = raw || {};
  } catch { /* Use in-memory fallback. */ }
  let weakTopics = [];
  const separator = quizKey.indexOf('::');
  if (separator >= 0) {
    const courseId = quizKey.slice(0, separator);
    const lessonId = quizKey.slice(separator + 2);
    const events = listLearnerActivityLogs({ studentId: userId, courseId })
      .filter((entry) => entry.lesson_id === lessonId && ['quiz_started', 'quiz_submitted', 'quiz_abandoned'].includes(entry.event_type))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const latest = events[0];
    weakTopics = events.find((entry) => entry.event_type === 'quiz_submitted')?.metadata?.weakTopics || [];
    const at = Date.parse(latest?.created_at);
    if (at >= (saved.at || 0) && latest.metadata?.attemptNumber) {
      saved = { used: latest.metadata.attemptNumber, at };
    }
  }
  const used = Math.min(MAX_QUIZ_ATTEMPTS, Math.max(0, Number(saved.used) || 0));
  const at = saved.at || 0;
  if (used === MAX_QUIZ_ATTEMPTS && at && now >= at + LOCKOUT) return { used: 0, retryAt: 0, locked: false, weakTopics };
  const locked = used === MAX_QUIZ_ATTEMPTS;
  const retryAt = at ? at + (locked ? LOCKOUT : HOUR) : 0;
  return { used, retryAt: retryAt > now ? retryAt : 0, locked, weakTopics };
}

export function getQuizAttemptsUsed(userId, quizKey) {
  return getQuizAttemptStatus(userId, quizKey).used;
}

export function canAttemptQuiz(userId, quizKey) {
  const { locked, retryAt } = getQuizAttemptStatus(userId, quizKey);
  return !locked && !retryAt;
}

export function incrementQuizAttempt(userId = DEFAULT_STUDENT_ID, quizKey = 'general') {
  const { used, retryAt, locked } = getQuizAttemptStatus(userId, quizKey);
  if (locked || retryAt) return null;
  const next = { used: used + 1, at: Date.now() };
  const key = getAttemptCountKey(userId, quizKey);
  memoryAttemptCounts.set(key, next);
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch { /* Use in-memory fallback. */ }
  return next.used;
}

export function fisherYatesShuffle(list = []) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function shuffleQuestionOptions(question) {
  if (!question || !Array.isArray(question.options) || question.options.length < 2) {
    return question;
  }
  const origCorrectIdx = Number(question.correctIndex ?? question.correct_index ?? 0);
  const tagged = question.options.map((text, idx) => ({
    text,
    isCorrect: idx === origCorrectIdx,
  }));
  const shuffled = fisherYatesShuffle(tagged);
  const nextCorrectIdx = Math.max(
    0,
    shuffled.findIndex((item) => item.isCorrect)
  );
  return {
    ...question,
    options: shuffled.map((item) => item.text),
    correctIndex: nextCorrectIdx,
    correct_index: nextCorrectIdx,
  };
}

function getCorrectStorageKey(userId, courseId) {
  return `cognira_correct_qids_${userId || DEFAULT_STUDENT_ID}_${courseId || 'general'}`;
}

export function getCorrectlyAnsweredIds(userId, courseId) {
  try {
    const raw = localStorage.getItem(getCorrectStorageKey(userId, courseId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function recordCorrectlyAnsweredQuestions({
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  questionIds = [],
}) {
  if (!Array.isArray(questionIds) || questionIds.length === 0) return;
  try {
    const existing = getCorrectlyAnsweredIds(userId, courseId);
    const merged = Array.from(new Set([...existing, ...questionIds.filter(Boolean)]));
    localStorage.setItem(getCorrectStorageKey(userId, courseId), JSON.stringify(merged));
  } catch {
    // ignore storage errors
  }
}

/**
 * Scope-aware Fisher-Yates quiz sampler:
 * Queries { courseId, lectureId } -> falls back to { courseId, moduleId } -> { courseId } / materialId.
 * Filters out questionIds answered correctly by { userId, courseId } until exhausted, then reshuffles full pool.
 */
export function sampleQuizQuestions({
  userId = DEFAULT_STUDENT_ID,
  courseId = null,
  moduleId = null,
  lectureId = null,
  materialId = null,
  count = 6,
  useDynamicCount = false,
  divisor = 4,
  poolOverride = null,
}) {
  let pool = Array.isArray(poolOverride) ? [...poolOverride] : [];

  if (pool.length === 0) {
    const store = listTeacherPlaylists();
    const allLectureMcqs = (store.items || []).flatMap((it) =>
      (it.cached_mcqs || []).map((q) => ({
        ...q,
        courseId: q.courseId || it.playlist_id || it.playlistId,
        moduleId: q.moduleId || it.moduleId,
        lectureId: q.lectureId || it.id || it._id,
      }))
    );
    const bankMcqs = materialId ? getQuestionBank(materialId) : [];
    const combined = [...bankMcqs, ...allLectureMcqs];

    if (lectureId) {
      pool = combined.filter(
        (q) => q.lectureId === lectureId && (!courseId || !q.courseId || q.courseId === courseId)
      );
    }
    if (pool.length < count && moduleId) {
      pool = combined.filter(
        (q) => q.moduleId === moduleId && (!courseId || !q.courseId || q.courseId === courseId)
      );
    }
    if (pool.length < count && courseId) {
      pool = combined.filter((q) => q.courseId === courseId);
    }
    if (pool.length < count && bankMcqs.length > 0) {
      pool = bankMcqs;
    }
  }

  if (pool.length === 0) return [];

  const targetCount = useDynamicCount
    ? computeQuestionsPerQuiz(pool.length, divisor)
    : count;

  const seenCorrect = new Set(getCorrectlyAnsweredIds(userId, courseId));
  let unseen = pool.filter((q) => !seenCorrect.has(q.id));
  if (unseen.length < Math.min(targetCount, pool.length)) {
    // Reset cycle once pool is exhausted
    try {
      localStorage.removeItem(getCorrectStorageKey(userId, courseId));
    } catch {
      // ignore
    }
    unseen = pool;
  }

  return fisherYatesShuffle(unseen)
    .slice(0, targetCount)
    .map(shuffleQuestionOptions);
}
