// src/services/gatingEngine.js
// Deterministic gating & completion threshold engine for courses, modules, and sub-modules.
import { getCachedPdfPageProgress } from './theaterSync';
import { isModuleAssignmentComplete } from './practicalAssignmentService';

export function clampPct(val, fallback = 100) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export const DEFAULT_SCORE_BANDS = [
  {
    id: 'remedial',
    minPct: 0,
    maxPct: 49,
    title: 'Remedial Focus Path',
    guidance: 'Review weak topics and retake this assessment before advancing.',
    action: 'lock',
  },
  {
    id: 'standard',
    minPct: 50,
    maxPct: 69,
    title: 'Standard Review',
    guidance: 'Review missed concepts to strengthen understanding before advancing.',
    action: 'lock',
  },
  {
    id: 'targeted',
    minPct: 70,
    maxPct: 89,
    title: 'Targeted Revision Path',
    guidance: 'Next module unlocked. Review highlighted weak topics for mastery.',
    action: 'unlock_with_revision',
  },
  {
    id: 'mastery',
    minPct: 90,
    maxPct: 100,
    title: 'High Mastery Path',
    guidance: 'High mastery achieved! Next module and bonus challenges unlocked.',
    action: 'unlock',
  },
];

export function normalizeScoreBands(bands) {
  if (!Array.isArray(bands) || bands.length === 0) {
    return DEFAULT_SCORE_BANDS.map((b) => ({ ...b }));
  }
  const cleaned = bands
    .filter((b) => b && typeof b === 'object')
    .map((b, idx) => {
      const action = ['lock', 'unlock_with_revision', 'unlock'].includes(b.action)
        ? b.action
        : 'lock';
      return {
        id: String(b.id || `band-${idx}`),
        minPct: clampPct(b.minPct ?? b.min_pct, 0),
        maxPct: clampPct(b.maxPct ?? b.max_pct, 100),
        title: String(b.title || `Band ${idx + 1}`).trim(),
        guidance: String(b.guidance || '').trim(),
        action,
      };
    })
    .sort((a, b) => a.minPct - b.minPct);
  return cleaned.length > 0 ? cleaned : DEFAULT_SCORE_BANDS.map((b) => ({ ...b }));
}

export function evaluateScoreBand(scorePct, bands = DEFAULT_SCORE_BANDS) {
  const score = clampPct(scorePct, 0);
  const list = normalizeScoreBands(bands);
  const matched =
    list.find((b) => score >= b.minPct && score <= b.maxPct) ||
    list[list.length - 1];
  return {
    ...matched,
    scorePct: score,
    unlocksNext: matched.action !== 'lock',
  };
}

export function resolveLockAnswers({ course = null, lesson = null } = {}) {
  if (lesson && lesson.lock_answers !== undefined && lesson.lock_answers !== null) {
    return Boolean(lesson.lock_answers);
  }
  if (lesson && lesson.lockAnswers !== undefined && lesson.lockAnswers !== null) {
    return Boolean(lesson.lockAnswers);
  }
  if (course && course.lock_answers !== undefined && course.lock_answers !== null) {
    return Boolean(course.lock_answers);
  }
  if (course && course.lockAnswers !== undefined && course.lockAnswers !== null) {
    return Boolean(course.lockAnswers);
  }
  return true;
}

export function resolveScoreBands({ course = null, lesson = null } = {}) {
  const lessonBands = lesson?.score_bands ?? lesson?.scoreBands;
  if (Array.isArray(lessonBands) && lessonBands.length > 0) {
    return normalizeScoreBands(lessonBands);
  }
  const courseBands = course?.score_bands ?? course?.scoreBands;
  if (Array.isArray(courseBands) && courseBands.length > 0) {
    return normalizeScoreBands(courseBands);
  }
  return DEFAULT_SCORE_BANDS.map((b) => ({ ...b }));
}

export function sanitizeQuizResultForRole({
  result = null,
  questions = [],
  role = 'student',
  lockAnswers = true,
} = {}) {
  const isPrivileged = role === 'teacher' || role === 'admin' || !lockAnswers;
  if (isPrivileged) {
    return { result, questions };
  }
  const safeQuestions = (Array.isArray(questions) ? questions : []).map((q) => {
    if (!q || typeof q !== 'object') return q;
    const {
      correctAnswer: _ca,
      correctIndex: _ci,
      correct_index: _cix,
      explanation: _exp,
      ...rest
    } = q;
    return rest;
  });
  if (!result || typeof result !== 'object') {
    return { result, questions: safeQuestions };
  }
  const safePerQ = Array.isArray(result.perQuestionResults)
    ? result.perQuestionResults.map((r) => {
        const {
          correctIndex: _ci,
          correctAnswer: _ca,
          explanation: _exp,
          ...rest
        } = r || {};
        return rest;
      })
    : undefined;
  return {
    result: {
      ...result,
      answers_locked: true,
      ...(safePerQ ? { perQuestionResults: safePerQ } : {}),
    },
    questions: safeQuestions,
  };
}

function getLessonPdfStats(lesson, lp = {}, options = {}) {
  const lid = lesson?.id || lesson?._id || '';
  const itemChunks = Array.isArray(options.itemChunks) ? options.itemChunks : [];
  const materials = Array.isArray(options.materials) ? options.materials : [];
  const pdfProgressById = options.pdfProgressById || {};
  const studentId = options.studentId || '';

  const lecChunks = itemChunks.filter((c) => c.playlist_item_id === lid);
  const pdfId =
    lesson?.attached_pdf_id ||
    lesson?.attachedPdfs?.[0]?.id ||
    lecChunks[0]?.document_id ||
    materials[0]?._id ||
    materials[0]?.id ||
    `pdf-${lid}`;

  const totalHint = Math.max(
    1,
    lecChunks.length || materials[0]?.pageCount || 4,
    3
  );
  const prog = pdfProgressById[pdfId] || getCachedPdfPageProgress(pdfId, totalHint, studentId);
  const totalPages = Math.max(1, Number(prog?.totalPages || totalHint));
  const readCount = Array.isArray(prog?.readPages) ? prog.readPages.length : 0;
  const pdfDone = Boolean(lp.pdf_completed) || (totalPages > 0 && readCount >= totalPages);
  const pdfScore = pdfDone ? 100 : Math.min(99, Math.round((readCount / totalPages) * 100));
  return { pdfDone, pdfScore };
}

export function isSubModuleComplete(lesson, progressMap = {}, options = {}) {
  if (!lesson) return false;
  const lid = lesson.id || lesson._id;
  const lp = (lid && progressMap[lid]) || {};
  const videoDone = Boolean(
    lp.video_completed || Number(lp.watch_percentage ?? lp.watched_pct ?? 0) >= 90
  );
  const bandAction = lp.score_band?.action;
  const quizDone = Boolean(lp.active_learning_completed) && bandAction !== 'lock';
  const { pdfDone } = getLessonPdfStats(lesson, lp, options);
  return Boolean(videoDone && pdfDone && quizDone);
}

export function computeSubModuleCompletionPct(lesson, progressMap = {}, options = {}) {
  if (!lesson) return 0;
  const lid = lesson.id || lesson._id;
  const lp = (lid && progressMap[lid]) || {};
  const videoDone = Boolean(
    lp.video_completed || Number(lp.watch_percentage ?? lp.watched_pct ?? 0) >= 90
  );
  const videoScore = videoDone
    ? 100
    : Math.min(99, Math.round(Number(lp.watch_percentage ?? lp.watched_pct ?? 0)));
  const quizScore = lp.active_learning_completed ? 100 : 0;
  const { pdfScore } = getLessonPdfStats(lesson, lp, options);
  return Math.round((videoScore + pdfScore + quizScore) / 3);
}

export function computeModuleProgress(module, lectures = [], progressMap = {}, options = {}) {
  const required = clampPct(
    module?.required_completion_percentage ?? module?.requiredCompletionPercentage,
    100
  );
  const list = Array.isArray(lectures) ? lectures : [];
  const asgnStatus = isModuleAssignmentComplete({
    courseId: module?.courseId || module?.playlist_id || options?.course?.id || '',
    moduleId: module?.id || module?._id || '',
    studentId: options?.studentId || '',
  });
  if (list.length === 0 && !asgnStatus.hasAssignments) {
    return {
      progressPct: 0,
      requiredCompletionPercentage: required,
      isCompleted: required === 0,
    };
  }
  const lecSum = list.reduce(
    (acc, lec) => acc + computeSubModuleCompletionPct(lec, progressMap, options),
    0
  );
  const totalUnits = list.length + (asgnStatus.hasAssignments ? asgnStatus.totalCount : 0);
  const asgnPctSum = asgnStatus.hasAssignments ? asgnStatus.completedCount * 100 : 0;
  const progressPct = totalUnits > 0 ? Math.round((lecSum + asgnPctSum) / totalUnits) : 0;
  return {
    progressPct,
    requiredCompletionPercentage: required,
    isCompleted: progressPct >= required && asgnStatus.isComplete,
  };
}

export function computeCourseProgress(course, modulesWithLectures = [], progressMap = {}, options = {}) {
  const required = clampPct(
    course?.required_completion_percentage ?? course?.requiredCompletionPercentage,
    100
  );
  const allLectures = (Array.isArray(modulesWithLectures) ? modulesWithLectures : []).flatMap(
    (m) => (Array.isArray(m?.lectures) ? m.lectures : [])
  );
  if (allLectures.length === 0) {
    return {
      progressPct: 0,
      requiredCompletionPercentage: required,
      isCompleted: required === 0,
    };
  }
  const sum = allLectures.reduce(
    (acc, lec) => acc + computeSubModuleCompletionPct(lec, progressMap, options),
    0
  );
  const progressPct = Math.round(sum / allLectures.length);
  return {
    progressPct,
    requiredCompletionPercentage: required,
    isCompleted: progressPct >= required,
  };
}

export function evaluateSubModuleLock({
  lesson,
  lessonIndex = 0,
  module = null,
  moduleLectures = [],
  allModules = [],
  allLectures = [],
  progressMap = {},
  courseProgressPct = 0,
  moduleProgressPct = 0,
  pdfProgressById = {},
  itemChunks = [],
  materials = [],
  studentId = '',
  course = null,
  isPreviewMode = false,
}) {
  if (isPreviewMode || !lesson) {
    return { isLocked: false, lockReason: '' };
  }

  const rawMode = String(lesson.lock_mode || lesson.lockMode || '').toLowerCase();
  if (rawMode === 'unlocked') {
    return { isLocked: false, lockReason: '' };
  }
  const lockMode = !rawMode || rawMode === 'none' ? 'sequential' : rawMode;
  const ctx = { pdfProgressById, itemChunks, materials, studentId, course };

  if (lockMode === 'sequential') {
    if (lessonIndex > 0) {
      const prev = moduleLectures[lessonIndex - 1];
      if (prev && !isSubModuleComplete(prev, progressMap, ctx)) {
        const label = prev.code ? `${prev.code} ${prev.title}` : prev.title || 'previous lesson';
        return {
          isLocked: true,
          lockReason: `Complete "${label}" first`,
        };
      }
    }
    return { isLocked: false, lockReason: '' };
  }

  if (lockMode === 'prerequisite') {
    const prereqs = Array.isArray(lesson.prerequisite_ids)
      ? lesson.prerequisite_ids
      : Array.isArray(lesson.prerequisiteIds)
      ? lesson.prerequisiteIds
      : [];

    for (const pid of prereqs) {
      const modMatch = allModules.find((m) => String(m.id || m._id) === String(pid));
      if (modMatch) {
        const modStats = computeModuleProgress(modMatch, modMatch.lectures || [], progressMap, ctx);
        if (!modStats.isCompleted) {
          return {
            isLocked: true,
            lockReason: `Complete ${modMatch.title || `Module ${modMatch.number || ''}`} first`,
          };
        }
        continue;
      }
      const lecMatch = allLectures.find((l) => String(l.id || l._id) === String(pid));
      if (lecMatch && !isSubModuleComplete(lecMatch, progressMap, ctx)) {
        const label = lecMatch.code
          ? `${lecMatch.code} ${lecMatch.title}`
          : lecMatch.title || 'prerequisite lesson';
        return {
          isLocked: true,
          lockReason: `Complete "${label}" first`,
        };
      }
    }
    return { isLocked: false, lockReason: '' };
  }

  if (lockMode === 'progress_threshold') {
    const req = clampPct(
      lesson.required_progress_percentage ?? lesson.requiredProgressPercentage,
      0
    );
    const scope = String(lesson.progress_scope || lesson.progressScope || 'module').toLowerCase();
    const currentPct = scope === 'course' ? Number(courseProgressPct || 0) : Number(moduleProgressPct || 0);
    if (currentPct < req) {
      return {
        isLocked: true,
        lockReason: `Reach ${req}% ${scope === 'course' ? 'course' : 'module'} progress to unlock`,
      };
    }
    return { isLocked: false, lockReason: '' };
  }

  return { isLocked: false, lockReason: '' };
}
