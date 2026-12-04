// src/services/courseExamSampler.js
// Stratified Proportional Final Course Exam Sampler, Config & Attempt Persistence

import { listTeacherPlaylists, normalizeCourseModules } from './playlistClient';
import { getQuestionBank, DEFAULT_STUDENT_ID } from './dbClient';

const COURSE_EXAM_CONFIG_KEY = 'cogniraai_course_exam_configs_v1';
const COURSE_EXAM_RESULTS_KEY = 'cogniraai_course_exam_results_v1';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage errors
  }
}

export function fisherYatesShuffle(arr = []) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function countCourseLectureVideos(courseId, storeOverride = null) {
  const store = storeOverride || listTeacherPlaylists();
  const courseItems = (store.items || []).filter(
    (it) => (it.playlist_id || it.playlistId) === courseId
  );
  const withVideo = courseItems.filter((it) => Boolean(it.video_url || it.embedUrl));
  return withVideo.length > 0 ? withVideo.length : courseItems.length;
}

export function getCourseExamConfig(courseId, storeOverride = null) {
  const store = storeOverride || listTeacherPlaylists();
  const playlist = (store.playlists || []).find((p) => (p.id || p._id) === courseId);
  const lectureVideoCount = countCourseLectureVideos(courseId, store);
  const defaultTarget = Math.max(1, lectureVideoCount * 2);

  const map = readJson(COURSE_EXAM_CONFIG_KEY, {});
  const saved = map[courseId] || {};

  return {
    courseId,
    title: saved.title || `${playlist?.title || 'Course'} — Final Comprehensive Exam`,
    targetCount: Number(saved.targetCount || defaultTarget),
    defaultTargetCount: defaultTarget,
    lectureVideoCount,
    timeLimitMinutes: Number(saved.timeLimitMinutes || 45),
    passingScorePercent: Number(saved.passingScorePercent || 60),
    useAggregated: saved.useAggregated !== false,
    customQuestions: Array.isArray(saved.customQuestions) ? saved.customQuestions : [],
    aiGeneratedQuestions: Array.isArray(saved.aiGeneratedQuestions) ? saved.aiGeneratedQuestions : [],
    updatedAt: saved.updatedAt || new Date().toISOString(),
  };
}

export function saveCourseExamConfig(courseId, updates = {}) {
  if (!courseId) return null;
  const map = readJson(COURSE_EXAM_CONFIG_KEY, {});
  const current = getCourseExamConfig(courseId);
  const next = {
    ...current,
    ...updates,
    courseId,
    updatedAt: new Date().toISOString(),
  };
  map[courseId] = next;
  writeJson(COURSE_EXAM_CONFIG_KEY, map);
  return next;
}

export function getCourseExamProgress(studentId = DEFAULT_STUDENT_ID, courseId) {
  if (!courseId) return { attempts: 0, bestScore: 0, passed: false, lastAttemptAt: null };
  const map = readJson(COURSE_EXAM_RESULTS_KEY, {});
  const key = `${studentId || DEFAULT_STUDENT_ID}::${courseId}`;
  return map[key] || { attempts: 0, bestScore: 0, passed: false, lastAttemptAt: null };
}

export function recordCourseExamResult({
  studentId = DEFAULT_STUDENT_ID,
  courseId,
  scorePercent = 0,
  correctCount = 0,
  totalQuestions = 0,
  timeSpentSeconds = 0,
}) {
  if (!courseId) return null;
  const map = readJson(COURSE_EXAM_RESULTS_KEY, {});
  const key = `${studentId || DEFAULT_STUDENT_ID}::${courseId}`;
  const prev = map[key] || { attempts: 0, bestScore: 0, passed: false };
  const score = Math.round(Number(scorePercent || 0));
  const bestScore = Math.max(Number(prev.bestScore || 0), score);
  const next = {
    studentId: studentId || DEFAULT_STUDENT_ID,
    courseId,
    attempts: Number(prev.attempts || 0) + 1,
    latestScore: score,
    bestScore,
    passed: bestScore > 60,
    correctCount,
    totalQuestions,
    timeSpentSeconds,
    lastAttemptAt: new Date().toISOString(),
  };
  map[key] = next;
  writeJson(COURSE_EXAM_RESULTS_KEY, map);
  return next;
}

export function aggregateCourseModuleQuestions(courseId, storeOverride = null) {
  const store = storeOverride || listTeacherPlaylists();
  const modules = normalizeCourseModules(courseId, store);
  const items = (store.items || []).filter(
    (it) => (it.playlist_id || it.playlistId) === courseId
  );

  const pool = [];
  const seenPdfIds = new Set();

  for (const mod of modules) {
    const modItems = items.filter((it) => it.moduleId === mod.id);
    const targetItems = modItems.length > 0 ? modItems : mod.lectures || [];

    for (const item of targetItems) {
      const lecMcqs = Array.isArray(item.mcqBank) && item.mcqBank.length > 0
        ? item.mcqBank
        : Array.isArray(item.cached_mcqs)
          ? item.cached_mcqs
          : [];

      for (const q of lecMcqs) {
        if (!q || !q.question) continue;
        pool.push({
          ...q,
          moduleId: mod.id,
          moduleTitle: mod.title,
          conceptTag: q.conceptTag || mod.title,
        });
      }

      const attachedPdfs = Array.isArray(item.attachedPdfs) ? item.attachedPdfs : [];
      for (const pdf of attachedPdfs) {
        if (!pdf?.id || seenPdfIds.has(pdf.id)) continue;
        seenPdfIds.add(pdf.id);
        const bank = getQuestionBank(pdf.id) || [];
        for (const q of bank) {
          if (!q || !q.question) continue;
          pool.push({
            ...q,
            moduleId: mod.id,
            moduleTitle: mod.title,
            conceptTag: q.conceptTag || mod.title,
          });
        }
      }
    }
  }

  // Fallback for items not linked to any module
  const coveredIds = new Set(modules.map((m) => m.id));
  for (const item of items) {
    if (item.moduleId && coveredIds.has(item.moduleId)) continue;
    const lecMcqs = Array.isArray(item.mcqBank) && item.mcqBank.length > 0
      ? item.mcqBank
      : Array.isArray(item.cached_mcqs)
        ? item.cached_mcqs
        : [];
    for (const q of lecMcqs) {
      if (!q || !q.question) continue;
      pool.push({
        ...q,
        moduleId: modules[0]?.id || 'general',
        moduleTitle: modules[0]?.title || 'Course Core',
        conceptTag: q.conceptTag || modules[0]?.title || 'Course Core',
      });
    }
  }

  return pool;
}

/**
 * Stratified Proportional Course Exam Sampler:
 * - Default targetCount = Math.max(1, lectureVideoCount * 2) (15 videos -> 30 MCQs)
 * - Deduplicates by normalized question text
 * - Samples proportionally across every Main Module / Topic with Fisher-Yates shuffle
 */
export function buildProportionalCourseExam(course, options = {}) {
  const courseId = typeof course === 'string' ? course : course?.id || course?._id;
  if (!courseId) {
    return {
      questions: [],
      targetCount: 0,
      totalAvailable: 0,
      lectureVideoCount: 0,
      moduleBreakdown: [],
    };
  }

  const store = options.storeOverride || listTeacherPlaylists();
  const modules = normalizeCourseModules(courseId, store);
  const config = getCourseExamConfig(courseId, store);
  const lectureVideoCount =
    options.lectureVideoCount !== undefined
      ? Number(options.lectureVideoCount)
      : config.lectureVideoCount;

  const targetCount = Math.max(
    1,
    Number(
      options.targetCount !== undefined
        ? options.targetCount
        : config.targetCount || lectureVideoCount * 2
    )
  );

  const aggregated =
    options.useAggregated === false
      ? []
      : aggregateCourseModuleQuestions(courseId, store);
  const aiQuestions = Array.isArray(options.aiGeneratedQuestions)
    ? options.aiGeneratedQuestions
    : config.aiGeneratedQuestions;
  const customQuestions = Array.isArray(options.customQuestions)
    ? options.customQuestions
    : config.customQuestions;
  const extraPool = Array.isArray(options.extraPool) ? options.extraPool : [];

  const combined = [...aggregated, ...aiQuestions, ...customQuestions, ...extraPool];

  // Deduplicate by normalized question text
  const dedupedMap = new Map();
  for (const q of combined) {
    if (!q || !q.question) continue;
    const key = String(q.question).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!dedupedMap.has(key)) {
      dedupedMap.set(key, {
        ...q,
        id: q.id || `exam-q-${dedupedMap.size + 1}`,
      });
    }
  }
  const dedupedPool = Array.from(dedupedMap.values());

  // Build module buckets
  const bucketOrder = modules.length > 0
    ? modules.map((m) => ({ id: m.id, title: m.title }))
    : [{ id: 'general', title: 'Course Core' }];
  const buckets = new Map(bucketOrder.map((m) => [m.id, []]));

  for (const q of dedupedPool) {
    let targetModId = q.moduleId;
    if (!targetModId || !buckets.has(targetModId)) {
      // Match by moduleTitle / conceptTag if available
      const tagLower = String(q.moduleTitle || q.conceptTag || '').toLowerCase();
      const matched = bucketOrder.find(
        (m) => tagLower && m.title.toLowerCase().includes(tagLower)
      );
      targetModId = matched ? matched.id : bucketOrder[0].id;
    }
    buckets.get(targetModId).push(q);
  }

  // Stratified proportional allocation
  const numBuckets = bucketOrder.length;
  const baseQuota = Math.floor(targetCount / numBuckets);
  const remainder = targetCount % numBuckets;

  const selected = [];
  const selectedIds = new Set();
  const breakdownCounts = new Map(bucketOrder.map((m) => [m.id, 0]));

  bucketOrder.forEach((mod, idx) => {
    const quota = baseQuota + (idx < remainder ? 1 : 0);
    const shuffled = fisherYatesShuffle(buckets.get(mod.id) || []);
    const take = shuffled.slice(0, quota);
    for (const q of take) {
      selected.push(q);
      selectedIds.add(q.id);
      breakdownCounts.set(mod.id, (breakdownCounts.get(mod.id) || 0) + 1);
    }
  });

  // Top up if any module bucket had fewer items than its quota
  if (selected.length < Math.min(targetCount, dedupedPool.length)) {
    const remainingPool = fisherYatesShuffle(
      dedupedPool.filter((q) => !selectedIds.has(q.id))
    );
    for (const q of remainingPool) {
      if (selected.length >= targetCount) break;
      selected.push(q);
      selectedIds.add(q.id);
      const bId = buckets.has(q.moduleId) ? q.moduleId : bucketOrder[0].id;
      breakdownCounts.set(bId, (breakdownCounts.get(bId) || 0) + 1);
    }
  }

  const finalQuestions = fisherYatesShuffle(selected);
  const moduleBreakdown = bucketOrder.map((m, idx) => ({
    moduleId: m.id,
    moduleNumber: idx + 1,
    moduleTitle: m.title,
    availableCount: (buckets.get(m.id) || []).length,
    selectedCount: breakdownCounts.get(m.id) || 0,
  }));

  return {
    questions: finalQuestions,
    targetCount,
    totalAvailable: dedupedPool.length,
    lectureVideoCount,
    moduleBreakdown,
  };
}
