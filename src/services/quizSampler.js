// src/services/quizSampler.js
import { getQuestionBank, DEFAULT_STUDENT_ID } from './dbClient';
import { listTeacherPlaylists } from './playlistClient';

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

  const seenCorrect = new Set(getCorrectlyAnsweredIds(userId, courseId));
  let unseen = pool.filter((q) => !seenCorrect.has(q.id));
  if (unseen.length < Math.min(count, pool.length)) {
    // Reset cycle once pool is exhausted
    try {
      localStorage.removeItem(getCorrectStorageKey(userId, courseId));
    } catch {
      // ignore
    }
    unseen = pool;
  }

  return fisherYatesShuffle(unseen)
    .slice(0, count)
    .map(shuffleQuestionOptions);
}
