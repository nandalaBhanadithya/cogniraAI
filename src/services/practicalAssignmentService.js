// src/services/practicalAssignmentService.js
// Hands-on Practical Assignments & 3-to-5 Criterion Rubric Grading
import { DEFAULT_STUDENT_ID, getCachedQuizAttempts } from './dbClient';
import { issueOrEvaluateCourseCertificate } from './governanceService';

const ASSIGNMENTS_KEY = 'cognira_practical_assignments_v1';
const SUBMISSIONS_KEY = 'cognira_assignment_submissions_v1';

let memAssignments = [];
let memSubmissions = [];

function readList(key, memFallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return memFallback;
}

function writeList(key, list) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function resetPracticalAssignmentsForTests() {
  memAssignments = [];
  memSubmissions = [];
  try {
    localStorage.removeItem(ASSIGNMENTS_KEY);
    localStorage.removeItem(SUBMISSIONS_KEY);
  } catch {
    // ignore
  }
}

export function createPracticalAssignment({
  courseId,
  moduleId = null,
  title,
  prompt,
  submissionMode = 'github_url', // 'github_url' | 'code_text' | 'file_upload'
  dueDate = '',
  passingScore = 60,
  attachmentName = '',
  attachmentDataOrUrl = '',
  rubric = [],
}) {
  const cleanTitle = String(title || '').trim();
  const cleanPrompt = String(prompt || '').trim();
  const validModes = ['github_url', 'code_text', 'file_upload'];
  const mode = validModes.includes(submissionMode) ? submissionMode : 'github_url';

  const normalizedRubric = (Array.isArray(rubric) ? rubric : [])
    .filter((r) => String(r?.criterion || '').trim())
    .slice(0, 5)
    .map((r, idx) => ({
      id: r.id || `crit-${Date.now()}-${idx}`,
      criterion: String(r.criterion).trim(),
      description: String(r.description || '').trim(),
      maxPoints: Math.max(1, Number(r.maxPoints || 10)),
    }));

  if (!cleanTitle || !cleanPrompt) {
    return { ok: false, error: 'Assignment title and prompt are required.' };
  }
  if (normalizedRubric.length < 3 || normalizedRubric.length > 5) {
    return { ok: false, error: 'Rubric must contain 3 to 5 grading criteria.' };
  }

  const safePassing = Math.max(0, Math.min(100, Number(passingScore ?? 60)));
  const record = {
    id: `asgn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    courseId,
    moduleId,
    title: cleanTitle,
    prompt: cleanPrompt,
    submissionMode: mode,
    dueDate,
    passingScore: Number.isFinite(safePassing) ? safePassing : 60,
    attachmentName: String(attachmentName || '').trim(),
    attachmentDataOrUrl: String(attachmentDataOrUrl || ''),
    rubric: normalizedRubric,
    totalMaxPoints: normalizedRubric.reduce((s, r) => s + r.maxPoints, 0),
    createdAt: new Date().toISOString(),
  };

  const current = readList(ASSIGNMENTS_KEY, memAssignments);
  const next = [record, ...current];
  memAssignments = next;
  writeList(ASSIGNMENTS_KEY, next);
  try {
    window.dispatchEvent(new CustomEvent('cognira:playlist-updated'));
  } catch {
    // ignore
  }
  return { ok: true, assignment: record };
}

export function updatePracticalAssignment({
  assignmentId,
  title,
  prompt,
  dueDate,
  passingScore,
  attachmentName,
  attachmentDataOrUrl,
}) {
  const current = readList(ASSIGNMENTS_KEY, memAssignments);
  let updated = null;
  const next = current.map((a) => {
    if (a.id !== assignmentId) return a;
    updated = {
      ...a,
      ...(title !== undefined ? { title: String(title).trim() || a.title } : {}),
      ...(prompt !== undefined ? { prompt: String(prompt).trim() || a.prompt } : {}),
      ...(dueDate !== undefined ? { dueDate } : {}),
      ...(passingScore !== undefined
        ? { passingScore: Math.max(0, Math.min(100, Number(passingScore) || 0)) }
        : {}),
      ...(attachmentName !== undefined ? { attachmentName: String(attachmentName || '') } : {}),
      ...(attachmentDataOrUrl !== undefined
        ? { attachmentDataOrUrl: String(attachmentDataOrUrl || '') }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    return updated;
  });
  memAssignments = next;
  writeList(ASSIGNMENTS_KEY, next);
  return { ok: Boolean(updated), assignment: updated };
}

export function listPracticalAssignments(courseId = null) {
  const all = readList(ASSIGNMENTS_KEY, memAssignments);
  memAssignments = all;
  return courseId ? all.filter((a) => a.courseId === courseId) : all;
}

export function listAssignmentSubmissions({ courseId = null, studentId = null } = {}) {
  const all = readList(SUBMISSIONS_KEY, memSubmissions);
  memSubmissions = all;
  return all.filter(
    (s) =>
      (!courseId || s.courseId === courseId) &&
      (!studentId || s.studentId === studentId)
  );
}

export function submitPracticalAssignment({
  assignmentId,
  courseId,
  moduleId = null,
  studentId = DEFAULT_STUDENT_ID,
  studentName = 'Student',
  submissionMode = 'github_url',
  content = '',
  fileName = '',
  fileDataOrUrl = '',
}) {
  const cleanContent = String(content || '').trim();
  if (!cleanContent && !fileName && !fileDataOrUrl) {
    return { ok: false, error: 'Please provide your submission URL, code, or file.' };
  }
  const all = readList(SUBMISSIONS_KEY, memSubmissions);
  const existingIdx = all.findIndex(
    (s) => s.assignmentId === assignmentId && s.studentId === studentId
  );

  const sub = {
    id: existingIdx >= 0 ? all[existingIdx].id : `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    assignmentId,
    courseId,
    moduleId,
    studentId,
    studentName,
    submissionMode,
    content: cleanContent,
    fileName,
    fileDataOrUrl: String(fileDataOrUrl || cleanContent || ''),
    status: 'submitted', // 'submitted' | 'graded'
    scoresByCriterion: {},
    totalEarned: 0,
    totalMax: 0,
    scorePct: null,
    score: null,
    feedback: '',
    submittedAt: new Date().toISOString(),
    gradedAt: null,
  };

  const next =
    existingIdx >= 0
      ? all.map((s, i) => (i === existingIdx ? sub : s))
      : [sub, ...all];
  memSubmissions = next;
  writeList(SUBMISSIONS_KEY, next);
  try {
    window.dispatchEvent(new CustomEvent('cognira:playlist-updated'));
  } catch {
    // ignore
  }
  return { ok: true, submission: sub };
}

export function gradeAssignmentSubmission({
  submissionId,
  scoresByCriterion = {},
  score = null,
  feedback = '',
  gradedBy = 'Dr. Aris Thorne',
}) {
  const submissions = readList(SUBMISSIONS_KEY, memSubmissions);
  const target = submissions.find((s) => s.id === submissionId);
  if (!target) return { ok: false, error: 'Submission not found.' };

  const assignment = listPracticalAssignments().find((a) => a.id === target.assignmentId);
  const rubric = assignment?.rubric || [];

  let totalEarned = 0;
  let totalMax = 0;
  const clampedScores = {};

  for (const crit of rubric) {
    const maxP = Math.max(1, Number(crit.maxPoints || 10));
    const raw = Number(scoresByCriterion[crit.id] ?? 0);
    const earned = Math.min(maxP, Math.max(0, Number.isNaN(raw) ? 0 : raw));
    clampedScores[crit.id] = earned;
    totalEarned += earned;
    totalMax += maxP;
  }

  const computedPct = totalMax > 0 ? Math.round((totalEarned / totalMax) * 100) : 0;
  const scorePct =
    score !== null && score !== undefined && Number.isFinite(Number(score))
      ? Math.max(0, Math.min(100, Math.round(Number(score))))
      : computedPct;

  const updated = {
    ...target,
    status: 'graded',
    scoresByCriterion: clampedScores,
    totalEarned,
    totalMax,
    scorePct,
    score: scorePct,
    feedback: String(feedback || '').trim(),
    gradedBy,
    gradedAt: new Date().toISOString(),
  };

  const next = submissions.map((s) => (s.id === submissionId ? updated : s));
  memSubmissions = next;
  writeList(SUBMISSIONS_KEY, next);
  try {
    window.dispatchEvent(new CustomEvent('cognira:playlist-updated'));
  } catch {
    // ignore
  }

  // Feed into active learning & certificate unlock if >=80%
  if (scorePct >= 80) {
    issueOrEvaluateCourseCertificate({
      studentId: target.studentId,
      studentName: target.studentName,
      courseId: target.courseId,
      courseTitle: assignment?.title || 'Practical Assignment',
      activeLearningPct: scorePct,
      examPassed: true,
    });
  }

  return { ok: true, submission: updated };
}

export function isModuleAssignmentComplete({ courseId, moduleId, studentId = DEFAULT_STUDENT_ID }) {
  const modAssignments = listPracticalAssignments(courseId).filter(
    (a) => !moduleId || String(a.moduleId || '') === String(moduleId)
  );
  if (modAssignments.length === 0) return { hasAssignments: false, isComplete: true, completedCount: 0, totalCount: 0 };
  const subs = listAssignmentSubmissions({ courseId, studentId });
  let completedCount = 0;
  for (const asgn of modAssignments) {
    const sub = subs.find((s) => s.assignmentId === asgn.id);
    if (!sub) continue;
    const passing = Number(asgn.passingScore ?? 60);
    if (sub.status === 'submitted') {
      completedCount += 1;
    } else if (sub.status === 'graded' && Number(sub.scorePct ?? sub.score ?? 0) >= passing) {
      completedCount += 1;
    }
  }
  return {
    hasAssignments: true,
    isComplete: completedCount >= modAssignments.length,
    completedCount,
    totalCount: modAssignments.length,
  };
}

export function computeStudentCombinedRating(studentId = DEFAULT_STUDENT_ID, courseId = null) {
  const quizScores = (getCachedQuizAttempts(studentId) || [])
    .filter((a) => !courseId || a.playlistId === courseId || a.courseId === courseId)
    .map((a) => Number(a?.scorePercentage ?? a?.score_percentage ?? a?.score_pct ?? NaN))
    .filter((n) => !Number.isNaN(n));

  const gradedSubs = listAssignmentSubmissions({ courseId, studentId })
    .filter((s) => s.status === 'graded' && s.scorePct !== null)
    .map((s) => Number(s.scorePct));

  const all = [...quizScores, ...gradedSubs];
  if (all.length === 0) return null;
  const avgPct = Math.round(all.reduce((s, x) => s + x, 0) / all.length);
  return {
    avgPct,
    ratingOutOfTen: Number((avgPct / 10).toFixed(1)),
    sampleCount: all.length,
  };
}
