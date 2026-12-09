// src/services/gatingEngine.js
// Deterministic gating & completion threshold engine for courses, modules, and sub-modules.
import { getCachedPdfPageProgress } from './theaterSync';
import { evaluateModuleUnlock } from './playlistClient';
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

export function getLessonDocument(lesson) {
  const assets = Array.isArray(lesson?.assets) ? lesson.assets : [];
  return lesson?.primary_document || lesson?.primaryDocument || assets.find((asset) =>
    ['pdf', 'ppt', 'pptx', 'docx', 'notes', 'txt'].includes(asset.type) &&
    (asset.url || asset.dataUrl || asset.text || asset.slides?.length || asset.pages?.length)) ||
    (lesson?.content_type === 'document' && lesson.attached_notes?.trim()
      ? { id: `notes-${lesson.id || lesson._id}`, type: 'notes', text: lesson.attached_notes }
      : null);
}

export function getLessonContentPresence(lesson, options = {}) {
  if (lesson?.kind === 'quiz' || lesson?.content_type === 'quiz') {
    return { hasVideo: false, hasDocument: false, hasQuiz: true };
  }
  const lid = lesson?.id || lesson?._id || '';
  const itemChunks = Array.isArray(options.itemChunks) ? options.itemChunks : [];
  const lecChunks = itemChunks.filter((c) => c.playlist_item_id === lid);
  const primaryDoc = getLessonDocument(lesson);

  const videoUrl = String(lesson?.video_url || lesson?.embedUrl || lesson?.videoUrl || '').trim();
  const hasVideoAsset =
    Array.isArray(lesson?.assets) &&
    lesson.assets.some(
      (a) => a?.type === 'video' && String(a?.url || a?.dataUrl || '').trim().length > 0
    );
  const hasVideo = lesson?.content_type !== 'document' && (Boolean(videoUrl) || hasVideoAsset);

  const hasPrimaryDoc = Boolean(
    primaryDoc &&
      (primaryDoc.dataUrl ||
        primaryDoc.url ||
        (Array.isArray(primaryDoc.pages) && primaryDoc.pages.length > 0) ||
        (Array.isArray(primaryDoc.slides) && primaryDoc.slides.length > 0) ||
        String(primaryDoc.text || '').trim().length > 0)
  );
  const hasAttachedPdf = Boolean(
    String(lesson?.attached_pdf_id || '').trim() ||
      (Array.isArray(lesson?.attachedPdfs) && lesson.attachedPdfs.length > 0)
  );
  const hasDocAssets =
    Array.isArray(lesson?.assets) &&
    lesson.assets.some(
      (a) =>
        ['pdf', 'ppt', 'docx'].includes(a?.type) &&
        (a?.dataUrl || a?.url || (Array.isArray(a?.slides) && a.slides.length > 0))
    );
  const hasDocument =
    hasPrimaryDoc || hasAttachedPdf || lecChunks.length > 0 || hasDocAssets;

  const mcqs =
    Array.isArray(lesson?.mcqBank) && lesson.mcqBank.length > 0
      ? lesson.mcqBank
      : Array.isArray(lesson?.cached_mcqs) && lesson.cached_mcqs.length > 0
      ? lesson.cached_mcqs
      : [];
  const hasQuiz = mcqs.length > 0 || Boolean(String(lesson?.quizTitle || '').trim());

  return { hasVideo, hasDocument, hasQuiz };
}

function getLessonPdfStats(lesson, lp = {}, options = {}) {
  const lid = lesson?.id || lesson?._id || '';
  const itemChunks = Array.isArray(options.itemChunks) ? options.itemChunks : [];
  const materials = Array.isArray(options.materials) ? options.materials : [];
  const pdfProgressById = options.pdfProgressById || {};
  const studentId = options.studentId || '';
  const primaryDoc = getLessonDocument(lesson);

  const lecChunks = itemChunks.filter((c) => c.playlist_item_id === lid);
  const pdfId =
    primaryDoc?.id ||
    lesson?.attached_pdf_id ||
    lesson?.attachedPdfs?.[0]?.id ||
    lecChunks[0]?.document_id ||
    `pdf-${lid}`;

  const totalHint = Math.max(
    1,
    Number(
      primaryDoc?.pageCount ||
        primaryDoc?.pages?.length ||
        primaryDoc?.slides?.length ||
        lecChunks.length ||
        materials.find((material) => (material.id || material._id) === pdfId)?.pageCount ||
        1
    )
  );
  const prog = pdfProgressById[pdfId] || getCachedPdfPageProgress(pdfId, totalHint, studentId);
  const totalPages = Math.max(1, Number(prog?.totalPages || totalHint));
  const readPages = Array.isArray(prog?.readPages) ? prog.readPages.map(Number) : [];
  const readCount = readPages.length;
  const pdfDone =
    Boolean(lp.pdf_completed) ||
    (totalPages > 0 && (readPages.includes(totalPages) || readCount >= totalPages));
  const pdfScore = pdfDone ? 100 : Math.min(99, Math.round((readCount / totalPages) * 100));
  return { pdfDone, pdfScore };
}

export function isSubModuleComplete(lesson, progressMap = {}, options = {}) {
  if (!lesson) return false;
  const lid = lesson.id || lesson._id;
  const lp = (lid && progressMap[lid]) || {};
  const { hasVideo, hasDocument, hasQuiz } = getLessonContentPresence(lesson, options);
  const videoDone = Boolean(
    lp.video_completed || Number(lp.watch_percentage ?? lp.watched_pct ?? 0) >= 90
  );
  const bandAction = lp.score_band?.action;
  const quizDone = Boolean(lp.active_learning_completed) && bandAction !== 'lock';
  const { pdfDone } = hasDocument ? getLessonPdfStats(lesson, lp, options) : { pdfDone: true };

  if (!hasVideo && !hasDocument && !hasQuiz) {
    return Boolean(lesson.document_removed || lp.video_completed || lp.active_learning_completed || lp.pdf_completed);
  }
  return Boolean(
    (!hasVideo || videoDone) &&
      (!hasDocument || pdfDone) &&
      (!hasQuiz || quizDone)
  );
}

export function computeSubModuleCompletionPct(lesson, progressMap = {}, options = {}) {
  if (!lesson) return 0;
  const lid = lesson.id || lesson._id;
  const lp = (lid && progressMap[lid]) || {};
  const { hasVideo, hasDocument, hasQuiz } = getLessonContentPresence(lesson, options);

  const scores = [];
  if (hasVideo) {
    const videoDone = Boolean(
      lp.video_completed || Number(lp.watch_percentage ?? lp.watched_pct ?? 0) >= 90
    );
    scores.push(
      videoDone ? 100 : Math.min(99, Math.round(Number(lp.watch_percentage ?? lp.watched_pct ?? 0)))
    );
  }
  if (hasDocument) {
    const { pdfScore } = getLessonPdfStats(lesson, lp, options);
    scores.push(pdfScore);
  }
  if (hasQuiz) {
    const bandAction = lp.score_band?.action;
    scores.push(lp.active_learning_completed && bandAction !== 'lock' ? 100 : 0);
  }
  if (scores.length === 0) return lesson.document_removed ? 100 : 0;
  return Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length);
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
  attempts = [],
}) {
  if (isPreviewMode || !lesson) {
    return { isLocked: false, lockReason: '' };
  }

  const moduleIndex = module ? allModules.findIndex((entry) =>
    String(entry.id || entry._id) === String(module.id || module._id)) : -1;
  const previous = allModules[moduleIndex - 1];
  const moduleGate = evaluateModuleUnlock({ module, prevModule: previous, prevModuleItems: previous?.lectures || [],
    progressMap, attempts });
  if (!moduleGate.unlocked) return { isLocked: true, lockReason: moduleGate.reason };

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
      const lecMatch = allLectures.find(
        (l) =>
          String(l.id || l._id) === String(pid) ||
          (l.code && String(l.code).trim() === String(pid).trim())
      );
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

export function evaluateCourseCertificateEligibility({
  course = null,
  modules = [],
  progressMap = {},
  options = {},
}) {
  const courseStats = computeCourseProgress(course, modules, progressMap, options);
  const allModulesPassed = (Array.isArray(modules) ? modules : []).every((mod) =>
    computeModuleProgress(mod, mod?.lectures || [], progressMap, {
      ...options,
      course,
    }).isCompleted
  );
  const hasLockedScoreBand = (Array.isArray(modules) ? modules : []).some((mod) =>
    (mod?.lectures || []).some((lec) => {
      const lid = lec?.id || lec?._id;
      const lp = (lid && progressMap[lid]) || {};
      return lp.score_band?.action === 'lock';
    })
  );
  const eligible = Boolean(
    courseStats.isCompleted && allModulesPassed && !hasLockedScoreBand
  );
  return {
    eligible,
    courseProgressPct: courseStats.progressPct,
    requiredPct: courseStats.requiredCompletionPercentage,
    allModulesPassed,
    hasLockedScoreBand,
  };
}

export function resolveContinueLearningTarget({
  course = null,
  modules = [],
  allLectures = [],
  progressMap = {},
  lastAccessedId = '',
  options = {},
} = {}) {
  const ordered = [];
  const mods = Array.isArray(modules) ? modules : [];
  if (mods.length > 0) {
    mods.forEach((mod) => {
      const lecs = Array.isArray(mod?.lectures) ? mod.lectures : [];
      lecs.forEach((lec, lecIdx) => {
        ordered.push({ lesson: lec, module: mod, lessonIndex: lecIdx, moduleLectures: lecs });
      });
    });
  } else {
    (Array.isArray(allLectures) ? allLectures : []).forEach((lec, idx, arr) => {
      ordered.push({ lesson: lec, module: null, lessonIndex: idx, moduleLectures: arr });
    });
  }

  if (ordered.length === 0) {
    return {
      status: 'empty',
      allCompleted: false,
      lesson: null,
      module: null,
      ctaLabel: 'Start First Module',
      actionType: 'video',
      lastPositionSeconds: 0,
      lastReadPage: 1,
    };
  }

  const courseStats = computeCourseProgress(course, mods, progressMap, options);
  const flatLectures = ordered.map((o) => o.lesson);
  const lockMap = {};
  const moduleProgress = new Map(mods.map((module) => [
    module, computeModuleProgress(module, module.lectures || [], progressMap, options).progressPct,
  ]));
  ordered.forEach((entry) => {
    const lid = entry.lesson?.id || entry.lesson?._id;
    if (!lid) return;
    const modPct = moduleProgress.get(entry.module) ?? courseStats.progressPct;
    lockMap[lid] = evaluateSubModuleLock({
      lesson: entry.lesson,
      lessonIndex: entry.lessonIndex,
      module: entry.module,
      moduleLectures: entry.moduleLectures,
      allModules: mods,
      allLectures: flatLectures,
      progressMap,
      courseProgressPct: courseStats.progressPct,
      moduleProgressPct: modPct,
      ...options,
      course,
    });
  });

  const buildResumeAction = (entry) => {
    const lec = entry.lesson;
    const lid = lec?.id || lec?._id;
    const lp = (lid && progressMap[lid]) || {};
    const { hasVideo, hasDocument, hasQuiz } = getLessonContentPresence(lec, options);
    const videoDone = Boolean(
      lp.video_completed || Number(lp.watch_percentage ?? lp.watched_pct ?? 0) >= 90
    );
    const { pdfDone, pdfId, lastPage } = hasDocument
      ? (() => {
          const stats = getLessonPdfStats(lec, lp, options);
          const primaryDoc = getLessonDocument(lec);
          const lecChunks = (options.itemChunks || []).filter((c) => c.playlist_item_id === lid);
          const pid =
            primaryDoc?.id ||
            lec?.attached_pdf_id ||
            lec?.attachedPdfs?.[0]?.id ||
            lecChunks[0]?.document_id ||
            `pdf-${lid}`;
          const prog = options.pdfProgressById?.[pid] || getCachedPdfPageProgress(pid, 1, options.studentId || '');
          return {
            ...stats,
            pdfId: pid,
            lastPage: Math.max(1, Number(prog?.lastPage || 1)),
          };
        })()
      : { pdfDone: true, pdfId: '', lastPage: 1 };
    const bandAction = lp.score_band?.action;
    const quizDone = Boolean(lp.active_learning_completed) && bandAction !== 'lock';

    if (hasVideo && !videoDone) {
      return {
        status: 'in_progress',
        allCompleted: false,
        lesson: lec,
        module: entry.module,
        ctaLabel: 'Resume Video',
        actionType: 'video',
        lastPositionSeconds: Math.max(0, Number(lp.last_position_seconds || 0)),
        lastReadPage: lastPage,
        pdfId,
      };
    }
    if (hasDocument && !pdfDone) {
      return {
        status: 'in_progress',
        allCompleted: false,
        lesson: lec,
        module: entry.module,
        ctaLabel: 'Resume Reading',
        actionType: 'reading',
        lastPositionSeconds: 0,
        lastReadPage: lastPage,
        pdfId,
      };
    }
    if (hasQuiz && !quizDone) {
      return {
        status: 'in_progress',
        allCompleted: false,
        lesson: lec,
        module: entry.module,
        ctaLabel: 'Take Quiz',
        actionType: 'quiz',
        lastPositionSeconds: 0,
        lastReadPage: lastPage,
        pdfId,
      };
    }
    return {
      status: 'in_progress',
      allCompleted: false,
      lesson: lec,
      module: entry.module,
      ctaLabel: 'Submit Assignment',
      actionType: 'assignment',
      lastPositionSeconds: 0,
      lastReadPage: lastPage,
      pdfId,
    };
  };

  if (lastAccessedId) {
    const lastEntry = ordered.find(
      (o) => String(o.lesson?.id || o.lesson?._id) === String(lastAccessedId)
    );
    if (lastEntry) {
      const lid = lastEntry.lesson?.id || lastEntry.lesson?._id;
      if (!lockMap[lid]?.isLocked && !isSubModuleComplete(lastEntry.lesson, progressMap, options)) {
        return buildResumeAction(lastEntry);
      }
    }
  }

  const nextEntry = ordered.find((o) => {
    const lid = o.lesson?.id || o.lesson?._id;
    return !lockMap[lid]?.isLocked && !isSubModuleComplete(o.lesson, progressMap, options);
  });

  if (nextEntry) {
    return buildResumeAction(nextEntry);
  }

  if (ordered.some(({ lesson }) => !isSubModuleComplete(lesson, progressMap, options))) {
    return { status: 'locked', allCompleted: false, lesson: null, ctaLabel: 'Open course', actionType: 'video' };
  }

  const last = ordered[ordered.length - 1];
  return {
    status: 'completed',
    allCompleted: true,
    lesson: last.lesson,
    module: last.module,
    ctaLabel: 'Course Completed',
    actionType: 'certificate',
    lastPositionSeconds: 0,
    lastReadPage: 1,
  };
}

export function isCertificateSigned(certificate) {
  return Boolean(certificate?.signed_at && Number.isFinite(Date.parse(certificate.signed_at)) &&
    ['issued', 'published'].includes(certificate.status));
}

export function isCertificatePendingSignoff(certificate) {
  return Boolean(certificate && certificate.status !== 'revoked' && !isCertificateSigned(certificate));
}
