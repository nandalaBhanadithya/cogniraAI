// src/services/practicalAssignmentService.js
// Hands-on Practical Assignments & 3-to-5 Criterion Rubric Grading
import { DEFAULT_STUDENT_ID, getCachedQuizAttempts } from './dbClient';
import { getCurrentSession, getStoredToken } from './authService';
import { getStudentAliasIds } from './apiClient';

const ASSIGNMENTS_KEY = 'cognira_practical_assignments_v1';
const ASSIGNMENT_SYNC_KEY = 'cognira_assignment_synced_v1';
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

export const PRACTICAL_ASSIGNMENTS_CHANGED = 'cognira:practical-assignments-updated';

function emitAssignmentChange() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PRACTICAL_ASSIGNMENTS_CHANGED));
  window.dispatchEvent(new CustomEvent('cognira:playlist-updated'));
}

export function assignmentDueAt(assignment) {
  const date = assignment?.due_at || assignment?.dueDate;
  if (!date) return null;
  const timestamp = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T23:59:59.999` : date);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function mergeRecords(key, cached, records, timestamp) {
  const old = readList(key, cached);
  const byId = new Map(old.map((record) => [record.id, record]));
  for (const record of records) {
    const existing = byId.get(record.id);
    if (!existing || timestamp(record) >= timestamp(existing)) byId.set(record.id, { ...existing, ...record });
  }
  const next = [...byId.values()];
  if (JSON.stringify(old) !== JSON.stringify(next)) writeList(key, next);
  return next;
}

async function assignmentRequest(action, record, query) {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const response = await fetch('/api/db-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, record, query }),
      signal: AbortSignal.timeout(8000),
    });
    return await response.json();
  } catch {
    return null;
  }
}

const assignmentTime = (record) => record.updatedAt || record.createdAt || '';

function confirmSync(assignment) {
  const confirmed = readList(ASSIGNMENT_SYNC_KEY, []);
  const version = assignmentTime(assignment);
  if (confirmed.some((record) => record.id === assignment.id && record.version >= version)) return;
  writeList(ASSIGNMENT_SYNC_KEY, [...confirmed.filter((record) => record.id !== assignment.id),
    { id: assignment.id, version }]);
}

export function isPracticalAssignmentSynced(assignment) {
  return readList(ASSIGNMENT_SYNC_KEY, []).some((record) => record.id === assignment.id &&
    record.version === assignmentTime(assignment));
}

async function syncAssignment(assignment) {
  const response = await assignmentRequest(assignment.deletedAt ? 'delete_practical_assignment' : 'save_practical_assignment', assignment);
  if (response?.ok) {
    confirmSync(assignment);
    emitAssignmentChange();
  }
  return response;
}

export async function hydratePracticalAssignments({ publishLocal = false } = {}) {
  const data = await assignmentRequest('list_practical_assignments', undefined, { catalogOnly: publishLocal });
  if (!data?.ok || !Array.isArray(data.assignments) || !Array.isArray(data.submissions)) return;
  data.assignments.forEach(confirmSync);
  const session = getCurrentSession();
  if (publishLocal) {
    const remote = new Map(data.assignments.map((entry) => [entry.id, entry]));
    const pending = readList(ASSIGNMENTS_KEY, memAssignments).filter((entry) =>
      !isPracticalAssignmentSynced(entry) && !remote.get(entry.id)?.deletedAt &&
      (!remote.has(entry.id) || assignmentTime(entry) > assignmentTime(remote.get(entry.id))));
    await Promise.all([...pending.map(syncAssignment), ...listAssignmentSubmissions()
      .filter((entry) => entry.gradePending).map(syncGrade)]);
  } else if (session) {
    const remote = new Map(data.submissions.map((entry) => [entry.id, entry]));
    await Promise.all(listAssignmentSubmissions({ studentId: session.sub })
      .filter((entry) => entry.status === 'submitted' && !data.assignments.some((assignment) => assignment.id === entry.assignmentId && assignment.deletedAt) &&
        (!remote.has(entry.id) || submissionTime(entry) > submissionTime(remote.get(entry.id))))
      .map((entry) => assignmentRequest('submit_practical_assignment', entry)));
  }
  memAssignments = mergeRecords(ASSIGNMENTS_KEY, memAssignments, data.assignments, assignmentTime);
  memSubmissions = mergeRecords(SUBMISSIONS_KEY, memSubmissions, data.submissions, submissionTime);
  emitAssignmentChange();
}

const submissionTime = (record) => record.gradedAt || record.submittedAt || '';
export const PRACTICAL_ASSIGNMENT_PAGE_SIZE = 25;

const openedSubmissionDetails = new Map();
const queueCacheKey = () => 'cognira_assignment_queue_' + (getCurrentSession()?.sub || 'local');

function cacheSubmissionRows(rows) {
  const key = queueCacheKey();
  const unique = new Map([...rows, ...readList(key, [])].reverse().map((record) => [record.id, record]));
  writeList(key, [...unique.values()].reverse().slice(0, 250));
}

export function listLocalAssignmentPage({ kind, courseId, assignmentId, search, status, page = 1 }) {
  const assignments = listPracticalAssignments(courseId);
  const byId = new Map(assignments.map((assignment) => [assignment.id, assignment]));
  const cached = readList(queueCacheKey(), []);
  const bySubmission = new Map(cached.map((entry) => [entry.id, entry]));
  listAssignmentSubmissions({ courseId }).forEach((entry) => {
    const existing = bySubmission.get(entry.id);
    if (!existing || submissionTime(entry) >= submissionTime(existing)) bySubmission.set(entry.id, entry);
  });
  const all = [...bySubmission.values()].filter((entry) => byId.has(entry.assignmentId));
  const counts = new Map();
  let graded = 0;
  all.forEach((entry) => {
    counts.set(entry.assignmentId, (counts.get(entry.assignmentId) || 0) + 1);
    if (entry.status === 'graded') graded += 1;
  });
  const metrics = { published: assignments.length, graded, review: all.length - graded,
    overdue: assignments.filter((entry) => (assignmentDueAt(entry) ?? Infinity) < Date.now()).length };
  const lowerSearch = (search || '').trim().toLowerCase();
  const filtered = kind === 'submissions'
    ? all.filter((entry) => {
        const due = assignmentDueAt(byId.get(entry.assignmentId));
        const late = due !== null && Date.parse(entry.submittedAt) > due;
        return (!assignmentId || entry.assignmentId === assignmentId) &&
          (!lowerSearch || [entry.studentName, entry.studentId, entry.studentEmail].some((field) => field?.toLowerCase().includes(lowerSearch))) &&
          (status === 'review' ? entry.status !== 'graded' : status === 'graded' ? entry.status === 'graded' : status === 'late' ? late : true);
      }).sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)) || a.id.localeCompare(b.id))
    : assignments.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || a.id.localeCompare(b.id));
  const limit = PRACTICAL_ASSIGNMENT_PAGE_SIZE;
  const rows = filtered.slice((page - 1) * limit, page * limit).map((entry) => {
    if (kind !== 'submissions') return { ...entry, submissionCount: counts.get(entry.id) || 0 };
    const assignment = byId.get(entry.assignmentId);
    return { ...entry, assignmentTitle: assignment.title, late: Date.parse(entry.submittedAt) > (assignmentDueAt(assignment) ?? Infinity) };
  });
  return { rows, total: filtered.length, metrics };
}

export async function fetchPracticalAssignmentPage(query) {
  const remote = await assignmentRequest('page_practical_assignments', undefined, query);
  if (!remote?.ok) return { ...listLocalAssignmentPage(query), local: true };
  const deleted = new Set(readList(ASSIGNMENTS_KEY, memAssignments).filter((entry) => entry.deletedAt).map((entry) => entry.id));
  const pending = new Map(listAssignmentSubmissions().filter((entry) => entry.gradePending).map((entry) => [entry.id, entry]));
  if (query.kind === 'submissions') {
    cacheSubmissionRows(remote.rows);
    remote.rows = remote.rows.filter((entry) => !deleted.has(entry.assignmentId) && !(query.status === 'review' && pending.has(entry.id)))
      .map((entry) => pending.has(entry.id) ? { ...entry, status: 'graded', scorePct: pending.get(entry.id).scorePct } : entry);
  } else {
    remote.rows = remote.rows.filter((entry) => !deleted.has(entry.id));
  }
  return remote;
}

export async function fetchPracticalAssignmentDetail(kind, id) {
  const remote = await assignmentRequest('get_practical_assignment_detail', undefined, { kind, id });
  if (remote?.ok) {
    if (kind === 'assignment') {
      confirmSync(remote.detail);
      memAssignments = mergeRecords(ASSIGNMENTS_KEY, memAssignments, [remote.detail], assignmentTime);
    } else {
      if (remote.assignment) {
        confirmSync(remote.assignment);
        memAssignments = mergeRecords(ASSIGNMENTS_KEY, memAssignments, [remote.assignment], assignmentTime);
      }
      const key = queueCacheKey() + ':' + id;
      openedSubmissionDetails.delete(key);
      openedSubmissionDetails.set(key, remote.detail);
      if (openedSubmissionDetails.size > 3) openedSubmissionDetails.delete(openedSubmissionDetails.keys().next().value);
    }
  }
  if (kind === 'assignment') return { detail: listPracticalAssignments().find((entry) => entry.id === id) };
  const stored = listAssignmentSubmissions().find((entry) => entry.id === id);
  const opened = openedSubmissionDetails.get(queueCacheKey() + ':' + id);
  const detail = stored && (!opened || submissionTime(stored) >= submissionTime(opened))
    ? { ...opened, ...stored } : opened;
  return { detail, assignment: listPracticalAssignments().find((entry) => entry.id === detail?.assignmentId) };
}

export function deletePracticalAssignment(assignment) {
  const now = new Date().toISOString();
  const deleted = { id: assignment.id, courseId: assignment.courseId, deletedAt: now, updatedAt: now };
  memAssignments = mergeRecords(ASSIGNMENTS_KEY, memAssignments, [deleted], assignmentTime);
  emitAssignmentChange();
  return syncAssignment(deleted);
}

async function syncGrade(submission) {
  const { id, scoresByCriterion, totalEarned, totalMax, scorePct, score, feedback } = submission;
  const response = await assignmentRequest('grade_practical_assignment', { id, scoresByCriterion, totalEarned, totalMax, scorePct, score, feedback });
  if (response?.ok) {
    memSubmissions = readList(SUBMISSIONS_KEY, memSubmissions).map((entry) => entry.id === id && entry.gradedAt === submission.gradedAt
      ? { ...entry, gradePending: false } : entry);
    writeList(SUBMISSIONS_KEY, memSubmissions);
  }
  return response;
}

export function resetPracticalAssignmentsForTests() {
  memAssignments = [];
  memSubmissions = [];
  openedSubmissionDetails.clear();
  try {
    localStorage.removeItem(ASSIGNMENTS_KEY);
    localStorage.removeItem(SUBMISSIONS_KEY);
    localStorage.removeItem(ASSIGNMENT_SYNC_KEY);
    localStorage.removeItem(queueCacheKey());
  } catch {
    // ignore
  }
}

export function createPracticalAssignment({
  courseId,
  moduleId = null,
  submoduleId = null,
  title,
  prompt,
  submissionMode = 'github_url', // 'github_url' | 'code_text' | 'file_upload'
  dueDate = '',
  due_at = '',
  dueInHours = null,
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

  if (!courseId) return { ok: false, error: 'Select a course for this assignment.' };
  const createdAt = new Date();
  const deadline = [24, 72].includes(dueInHours)
    ? createdAt.getTime() + dueInHours * 3_600_000
    : assignmentDueAt({ due_at, dueDate });
  if ((due_at || dueDate) && deadline === null) return { ok: false, error: 'Enter a valid deadline.' };
  const safePassing = Math.max(0, Math.min(100, Number(passingScore ?? 60)));
  const record = {
    id: `asgn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    courseId,
    course_id: courseId,
    moduleId,
    module_id: moduleId,
    submoduleId,
    submodule_id: submoduleId,
    title: cleanTitle,
    prompt: cleanPrompt,
    submissionMode: mode,
    dueDate,
    dueInHours: [24, 72].includes(dueInHours) ? dueInHours : null,
    due_at: deadline === null ? null : new Date(deadline).toISOString(),
    passingScore: Number.isFinite(safePassing) ? safePassing : 60,
    attachmentName: String(attachmentName || '').trim(),
    attachmentDataOrUrl: String(attachmentDataOrUrl || ''),
    rubric: normalizedRubric,
    totalMaxPoints: normalizedRubric.reduce((s, r) => s + r.maxPoints, 0),
    createdAt: createdAt.toISOString(),
  };

  const current = readList(ASSIGNMENTS_KEY, memAssignments);
  const next = [record, ...current];
  memAssignments = next;
  writeList(ASSIGNMENTS_KEY, next);
  emitAssignmentChange();
  const sync = syncAssignment(record);
  return { ok: true, assignment: record, sync };
}

export function updatePracticalAssignment({
  assignmentId,
  title,
  prompt,
  dueDate,
  due_at,
  dueInHours,
  passingScore,
  attachmentName,
  attachmentDataOrUrl,
  submissionMode,
  rubric,
}) {
  if ((title !== undefined && !String(title).trim()) || (prompt !== undefined && !String(prompt).trim())) {
    return { ok: false, error: 'Assignment title and prompt are required.' };
  }
  if (due_at && assignmentDueAt({ due_at }) === null) return { ok: false, error: 'Enter a valid deadline.' };
  if (rubric && (rubric.length < 3 || rubric.length > 5 || rubric.some((row) => !row.criterion.trim()))) {
    return { ok: false, error: 'Enter 3 to 5 grading criteria.' };
  }
  const current = readList(ASSIGNMENTS_KEY, memAssignments);
  let updated = null;
  const next = current.map((a) => {
    if (a.id !== assignmentId) return a;
    updated = {
      ...a,
      ...(title !== undefined ? { title: String(title).trim() || a.title } : {}),
      ...(prompt !== undefined ? { prompt: String(prompt).trim() || a.prompt } : {}),
      ...(dueDate !== undefined ? { dueDate } : {}),
      ...(dueInHours !== undefined ? { dueInHours } : {}),
      ...(due_at !== undefined || dueDate !== undefined
        ? { due_at: assignmentDueAt({ due_at, dueDate }) === null
          ? null : new Date(assignmentDueAt({ due_at, dueDate })).toISOString() }
        : {}),
      ...(passingScore !== undefined
        ? { passingScore: Math.max(0, Math.min(100, Number(passingScore) || 0)) }
        : {}),
      ...(attachmentName !== undefined ? { attachmentName: String(attachmentName || '') } : {}),
      ...(attachmentDataOrUrl !== undefined
        ? { attachmentDataOrUrl: String(attachmentDataOrUrl || '') }
        : {}),
      ...(submissionMode !== undefined ? { submissionMode } : {}),
      ...(rubric ? { rubric, totalMaxPoints: rubric.reduce((total, row) => total + Number(row.maxPoints), 0) } : {}),
      updatedAt: new Date().toISOString(),
    };
    return updated;
  });
  memAssignments = next;
  writeList(ASSIGNMENTS_KEY, next);
  if (updated) {
    emitAssignmentChange();
    return { ok: true, assignment: updated, sync: syncAssignment(updated) };
  }
  return { ok: Boolean(updated), assignment: updated };
}

export function listPracticalAssignments(courseId = null) {
  const all = readList(ASSIGNMENTS_KEY, memAssignments).map((record) => ({
    ...record,
    courseId: record.courseId ?? record.course_id,
    moduleId: record.moduleId ?? record.module_id ?? null,
    submoduleId: record.submoduleId ?? record.submodule_id ?? null,
  }));
  memAssignments = all;
  return all.filter((a) => !a.deletedAt && (!courseId || a.courseId === courseId));
}

export function listAssignmentSubmissions({ courseId = null, studentId = null } = {}) {
  const all = readList(SUBMISSIONS_KEY, memSubmissions);
  memSubmissions = all;
  const studentIds = studentId ? getStudentAliasIds(studentId) : null;
  return all.filter(
    (s) =>
      (!courseId || s.courseId === courseId) &&
      (!studentIds || studentIds.has(s.studentId))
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
  const assignment = listPracticalAssignments().find((entry) => entry.id === assignmentId);
  if (!assignment) return { ok: false, error: 'Assignment unavailable.' };
  const deadline = assignmentDueAt(assignment);
  if (deadline !== null && Date.now() >= deadline) return { ok: false, error: 'The submission deadline has passed.' };
  const cleanContent = String(content || '').trim();
  if (!cleanContent && !fileName && !fileDataOrUrl) {
    return { ok: false, error: 'Please provide your submission URL, code, or file.' };
  }
  const all = readList(SUBMISSIONS_KEY, memSubmissions);
  const existingIdx = all.findIndex(
    (s) => s.assignmentId === assignmentId && getStudentAliasIds(studentId).has(s.studentId)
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
  emitAssignmentChange();
  const sync = assignmentRequest('submit_practical_assignment', sub);
  return { ok: true, submission: sub, sync };
}

export function gradeAssignmentSubmission({
  submissionId,
  sourceSubmission,
  scoresByCriterion = {},
  score = null,
  feedback = '',
  gradedBy = getCurrentSession()?.name || 'Instructor',
}) {
  const submissions = readList(SUBMISSIONS_KEY, memSubmissions);
  const stored = submissions.find((entry) => entry.id === submissionId);
  const target = stored || (sourceSubmission?.id === submissionId ? sourceSubmission : null);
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
    gradePending: true,
  };

  const { content, fileDataOrUrl, ...summary } = updated;
  const next = stored
    ? submissions.map((entry) => entry.id === submissionId ? updated : entry)
    : [summary, ...submissions];
  memSubmissions = next;
  writeList(SUBMISSIONS_KEY, next);
  emitAssignmentChange();
  const sync = syncGrade(updated);

  return { ok: true, submission: updated, sync };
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
