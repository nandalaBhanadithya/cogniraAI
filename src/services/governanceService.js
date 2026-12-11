import { listSupportThreads, saveSupportChange } from './supportService.js';
// src/services/governanceService.js
// Certificates (cohort/universal + stamps), Doubt Chat Governance, Teacher Matrix & Broadcast Banner
import { appendAdminAuditLog, getCurrentSession, getStoredToken } from './authService';
import { sendEmail } from './emailService';
import { dedupeDoubts, cleanStoredDoubtKeys } from './dbClient';

const CERT_TEMPLATES_KEY = 'cogniraai_cert_templates';
const CERTIFICATES_KEY = 'cogniraai_certificates';
const DOUBT_POLICY_KEY = 'cogniraai_doubt_policies';
const DOUBT_MESSAGES_KEY = 'cogniraai_doubt_messages';
const DOUBT_THREADS_KEY = 'cogniraai_doubt_threads';
const COURSE_MUTED_STUDENTS_KEY = 'cogniraai_course_muted_students';
const TEACHER_MATRIX_KEY = 'cogniraai_teacher_course_matrix';
const BROADCAST_BANNER_KEY = 'cogniraai_broadcast_banner';
const BROADCAST_HISTORY_KEY = 'cogniraai_broadcast_history';
const DISMISSED_BROADCASTS_KEY = 'cogniraai_dismissed_broadcasts';
export const BROADCASTS_CHANGED = 'cognira-broadcasts-updated';
const ADMIN_ALERTS_KEY = 'cogniraai_admin_alerts';
const LECTURE_FAQS_KEY = 'cogniraai_lecture_faqs';

let mem = {
  templates: {},
  certificates: [],
  doubtPolicies: {},
  doubtMessages: [],
  doubtThreads: [],
  mutedStudents: {},
  teacherMatrix: [],
  broadcast: null,
  broadcastHistory: [],
  dismissedBroadcasts: {},
  adminAlerts: [],
};

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return fallback;
}

function writeStore(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore
  }
}

export function resetGovernanceStoreForTests() {
  mem = {
    templates: {},
    certificates: [],
    doubtPolicies: {},
    doubtMessages: [],
    doubtThreads: [],
    mutedStudents: {},
    teacherMatrix: [],
    broadcast: null,
    broadcastHistory: [],
    dismissedBroadcasts: {},
    adminAlerts: [],
  };
  [
    CERT_TEMPLATES_KEY,
    CERTIFICATES_KEY,
    DOUBT_POLICY_KEY,
    DOUBT_MESSAGES_KEY,
    DOUBT_THREADS_KEY,
    COURSE_MUTED_STUDENTS_KEY,
    TEACHER_MATRIX_KEY,
    BROADCAST_BANNER_KEY,
    BROADCAST_HISTORY_KEY,
    DISMISSED_BROADCASTS_KEY,
    ADMIN_ALERTS_KEY,
    LECTURE_FAQS_KEY,
  ].forEach((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // ignore
    }
  });
}

// ==========================================
// 1. CERTIFICATES & INSTITUTIONAL STAMPS
// ==========================================
export function listCertificateTemplates() {
  const data = readStore(CERT_TEMPLATES_KEY, mem.templates);
  mem.templates = data || {};
  return mem.templates;
}

export function getCertificateTemplate(courseId) {
  const all = listCertificateTemplates();
  return (
    all[courseId] || {
      courseId,
      courseTitle: 'Course Completion',
      mode: 'cohort', // 'cohort' | 'universal'
      stampDataUrl: '',
      issuerName: 'cogniraAI Academic Board',
      updatedAt: new Date().toISOString(),
    }
  );
}

export function saveCertificateTemplate({
  courseId,
  courseTitle,
  mode = 'cohort',
  stampDataUrl = '',
  issuerName = 'cogniraAI Academic Board',
}) {
  const all = { ...listCertificateTemplates() };
  const tpl = {
    ...all[courseId],
    courseId,
    courseTitle: courseTitle || all[courseId]?.courseTitle || courseId,
    mode: mode === 'universal' ? 'universal' : 'cohort',
    approvalMode: mode === 'universal' ? 'universal' : 'cohort',
    stampDataUrl: stampDataUrl || all[courseId]?.stampDataUrl || '',
    stampUrl: stampDataUrl || all[courseId]?.stampUrl || all[courseId]?.stampDataUrl || '',
    issuerName: issuerName || 'cogniraAI Academic Board',
    updatedAt: new Date().toISOString(),
  };
  all[courseId] = tpl;
  mem.templates = all;
  writeStore(CERT_TEMPLATES_KEY, all);

  const session = getCurrentSession();
  appendAdminAuditLog({
    actorId: session?.sub,
    actorName: session?.name,
    actorRole: session?.role,
    action: 'UPDATE_CERTIFICATE_TEMPLATE',
    targetType: 'certificate_template',
    targetId: courseId,
    details: `Set ${tpl.courseTitle} certificate mode to "${tpl.mode}"${
      tpl.stampDataUrl ? ' with official stamp' : ''
    }.`,
  });

  return tpl;
}

export function listAllCertificates() {
  const list = readStore(CERTIFICATES_KEY, mem.certificates);
  mem.certificates = Array.isArray(list) ? list : [];
  return mem.certificates;
}

export function listCertificatesForStudent(studentId) {
  return listAllCertificates().filter((c) => c.studentId === studentId);
}

export function findCertificateByIdOrCode(certificateId) {
  const clean = String(certificateId || '').trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  return (
    listAllCertificates().find(
      (c) =>
        String(c.id || '').toLowerCase() === lower ||
        String(c.verificationId || '').toLowerCase() === lower
    ) || null
  );
}

export function revokeCertificate(certId) {
  const session = getCurrentSession();
  const all = listAllCertificates();
  const target = all.find((c) => c.id === certId);
  const next = all.map((c) =>
    c.id === certId ? { ...c, status: 'revoked', revokedAt: new Date().toISOString() } : c
  );
  mem.certificates = next;
  writeStore(CERTIFICATES_KEY, next);
  if (target) {
    appendAdminAuditLog({
      actorId: session?.sub,
      actorName: session?.name,
      actorRole: session?.role,
      action: 'REVOKE_CERTIFICATE',
      targetType: 'certificate',
      targetId: certId,
      details: `Revoked certificate ${target.verificationId} for ${target.studentName}.`,
    });
  }
  return next.find((c) => c.id === certId) || null;
}

export function issueOrEvaluateCourseCertificate({
  studentId,
  studentName,
  courseId,
  courseTitle,
  activeLearningPct = 0,
  examPassed = false,
}) {
  const eligible = Boolean(examPassed) || Number(activeLearningPct) >= 80;
  if (!eligible) return null;

  const all = listAllCertificates();
  const existing = all.find(
    (c) => c.studentId === studentId && c.courseId === courseId
  );
  if (existing) return existing;

  const tpl = getCertificateTemplate(courseId);
  const status = 'pending_teacher_signoff';

  const cert = {
    id: `cert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    verificationId: `CERT-${new Date().getFullYear()}-${String(Math.floor(100000 + Math.random() * 900000))}`,
    studentId,
    studentName: studentName || 'Student',
    courseId,
    courseTitle: courseTitle || tpl.courseTitle || 'Course',
    mode: tpl.mode,
    stampDataUrl: tpl.stampDataUrl || '',
    issuerName: tpl.issuerName || 'cogniraAI Academic Board',
    activeLearningPct: Math.round(Number(activeLearningPct) || 0),
    status,
    signed_at: null,
    completion_date: new Date().toISOString(),
    teacherSignature: '',
    signedByTeacherId: '',
    issuedAt: new Date().toISOString(),
    publishedAt: null,
  };

  const next = [cert, ...all];
  mem.certificates = next;
  writeStore(CERTIFICATES_KEY, next);
  return cert;
}

export function teacherSignCertificate({ certId }) {
  const session = getCurrentSession();
  if (!session || !['teacher', 'admin', 'co_admin'].includes(session.role)) return null;
  const all = listAllCertificates();
  const now = new Date().toISOString();
  const target = all.find((certificate) => certificate.id === certId);
  if (!target || target.status === 'revoked') return null;
  const oldCode = target.certificate_id || target.verificationId;
  const code = /^CERT-\d{4}-\d{6}$/.test(oldCode || '') ? oldCode
    : `CERT-${now.slice(0, 4)}-${Math.floor(100000 + Math.random() * 900000)}`;
  const next = all.map((c) =>
    c.id === certId && c.status !== 'revoked' && !c.signed_at
      ? {
          ...c, certificate_id: code, certificate_number: code, verificationId: code, status: 'published', signed_at: now, issued_at: now, publishedAt: now, updated_at: now,
          teacherSignature: session.name || 'Course Instructor', signedByTeacherId: session.sub,
        }
      : c
  );
  mem.certificates = next;
  writeStore(CERTIFICATES_KEY, next);
  return next.find((c) => c.id === certId) || null;
}

export function adminPublishCertificate(certId) {
  const role = getCurrentSession()?.role;
  return role === 'admin' || role === 'co_admin' ? teacherSignCertificate({ certId }) : null;
}

export function adminBulkPublishCertificates(certIds = []) {
  const session = getCurrentSession();
  const idSet = new Set(certIds);
  const all = listAllCertificates();
  const now = new Date().toISOString();
  let count = 0;
  const next = all.map((c) => {
    if (idSet.has(c.id) && c.status !== 'published') {
      count++;
      return {
        ...c,
        status: 'published',
        publishedAt: now,
        validatedByAdmin: session?.name || 'Admin',
      };
    }
    return c;
  });
  mem.certificates = next;
  writeStore(CERTIFICATES_KEY, next);

  appendAdminAuditLog({
    actorId: session?.sub,
    actorName: session?.name,
    actorRole: session?.role,
    action: 'BULK_PUBLISH_CERTIFICATES',
    targetType: 'certificate',
    targetId: `${count}_certs`,
    details: `Bulk validated and published ${count} certificates.`,
  });
  return next;
}

// ==========================================
// 2. DOUBT CHAT & TWO-TIER AVAILABILITY
// ==========================================
export function listAllDoubtPolicies() {
  const map = readStore(DOUBT_POLICY_KEY, mem.doubtPolicies);
  mem.doubtPolicies = map || {};
  return mem.doubtPolicies;
}

export function getCourseDoubtPolicy(courseId) {
  const all = listAllDoubtPolicies();
  return (
    all[courseId] || {
      courseId,
      courseTitle: courseId,
      status: 'enabled', // 'enabled' | 'paused_temp' | 'pending_permanent_disable' | 'permanently_disabled'
      reason: '',
      updatedBy: '',
      updatedAt: null,
    }
  );
}

function saveDoubtPolicy(courseId, policy) {
  const all = { ...listAllDoubtPolicies(), [courseId]: policy };
  mem.doubtPolicies = all;
  writeStore(DOUBT_POLICY_KEY, all);
  return policy;
}

export function listAdminAlerts() {
  const list = readStore(ADMIN_ALERTS_KEY, mem.adminAlerts);
  mem.adminAlerts = Array.isArray(list) ? list : [];
  return mem.adminAlerts;
}

function pushAdminAlert(alert) {
  const current = listAdminAlerts();
  const next = [
    {
      id: `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      ...alert,
    },
    ...current,
  ];
  mem.adminAlerts = next;
  writeStore(ADMIN_ALERTS_KEY, next);
  return next;
}

export async function setTeacherTemporaryDoubtPause({
  courseId,
  courseTitle = '',
  teacherName = 'Instructor',
  paused,
}) {
  const prev = getCourseDoubtPolicy(courseId);

  // If previously permanently disabled and turned back ON -> notify Admins & log audit
  if (prev.status === 'permanently_disabled' && !paused) {
    const updated = saveDoubtPolicy(courseId, {
      ...prev,
      courseTitle: courseTitle || prev.courseTitle || courseId,
      status: 'enabled',
      updatedBy: teacherName,
      updatedAt: new Date().toISOString(),
    });
    pushAdminAlert({
      type: 'doubt_chat_reenabled',
      courseId,
      message: `${teacherName} re-enabled Doubt Chat on permanently locked course "${updated.courseTitle}".`,
    });
    appendAdminAuditLog({
      actorId: teacherName,
      actorName: teacherName,
      actorRole: 'teacher',
      action: 'REENABLE_LOCKED_DOUBT_CHAT',
      targetType: 'doubt_chat',
      targetId: courseId,
      details: `Doubt chat re-enabled after permanent lock by ${teacherName}. Admins notified.`,
    });
    await sendEmail({
      to: 'admin@cognira.ai',
      subject: `Doubt Chat Re-enabled: ${updated.courseTitle}`,
      body: `${teacherName} re-enabled Doubt Chat for ${updated.courseTitle} after it was permanently disabled.`,
      category: 'admin_alert',
    });
    return updated;
  }

  return saveDoubtPolicy(courseId, {
    ...prev,
    courseTitle: courseTitle || prev.courseTitle || courseId,
    status: paused ? 'paused_temp' : 'enabled',
    updatedBy: teacherName,
    updatedAt: new Date().toISOString(),
  });
}

export function requestPermanentDoubtDisable({
  courseId,
  courseTitle = '',
  teacherId = 'teacher',
  teacherName = 'Instructor',
  reason = 'Course Q&A concluded',
}) {
  const prev = getCourseDoubtPolicy(courseId);
  return saveDoubtPolicy(courseId, {
    ...prev,
    courseTitle: courseTitle || prev.courseTitle || courseId,
    status: 'pending_permanent_disable',
    reason,
    requestedById: teacherId,
    requestedByName: teacherName,
    updatedAt: new Date().toISOString(),
  });
}

export function adminApprovePermanentDoubtDisable({ courseId, approved = true }) {
  const session = getCurrentSession();
  const prev = getCourseDoubtPolicy(courseId);
  const nextStatus = approved ? 'permanently_disabled' : 'enabled';
  const updated = saveDoubtPolicy(courseId, {
    ...prev,
    status: nextStatus,
    approvedBy: session?.name || 'Admin',
    updatedAt: new Date().toISOString(),
  });

  appendAdminAuditLog({
    actorId: session?.sub,
    actorName: session?.name,
    actorRole: session?.role,
    action: approved ? 'APPROVE_DOUBT_PERMANENT_LOCK' : 'REJECT_DOUBT_PERMANENT_LOCK',
    targetType: 'doubt_chat',
    targetId: courseId,
    details: `${approved ? 'Approved' : 'Rejected'} permanent disable of Doubt Chat for ${
      prev.courseTitle || courseId
    }.`,
  });
  return updated;
}

function readMutedStudentsMap() {
  const raw = readStore(COURSE_MUTED_STUDENTS_KEY, mem.mutedStudents);
  const map = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  mem.mutedStudents = map;
  return map;
}

function writeMutedStudentsMap(map) {
  mem.mutedStudents = map;
  writeStore(COURSE_MUTED_STUDENTS_KEY, map);
}

export function listMutedStudentsForCourse(courseId) {
  if (!courseId) return [];
  const map = readMutedStudentsMap();
  const list = map[courseId];
  return Array.isArray(list) ? list : [];
}

export function isStudentMutedInCourse({ courseId, studentId }) {
  if (!courseId || !studentId) return false;
  return listMutedStudentsForCourse(courseId).some((m) => m.studentId === studentId);
}

export function muteStudentInCourse({
  courseId,
  studentId,
  studentCode = '',
  studentName = 'Student',
  mutedBy = 'Instructor',
  reason = 'Spam or excessive posting in Doubt Chat',
}) {
  if (!courseId || !studentId) return { ok: false, error: 'Missing courseId or studentId.' };
  const map = { ...readMutedStudentsMap() };
  const current = Array.isArray(map[courseId]) ? map[courseId] : [];
  const filtered = current.filter((m) => m.studentId !== studentId);
  const record = {
    studentId,
    studentCode,
    studentName,
    mutedBy,
    reason,
    mutedAt: new Date().toISOString(),
  };
  map[courseId] = [record, ...filtered];
  writeMutedStudentsMap(map);

  const session = getCurrentSession();
  appendAdminAuditLog({
    actorId: session?.sub || mutedBy,
    actorName: session?.name || mutedBy,
    actorRole: session?.role || 'teacher',
    action: 'MUTE_DOUBT_STUDENT',
    targetType: 'student',
    targetId: studentId,
    details: `Muted ${studentName}${studentCode ? ` (${studentCode})` : ''} in course ${courseId}: ${reason}`,
  });

  return { ok: true, record, mutedList: map[courseId] };
}

export function unmuteStudentInCourse({ courseId, studentId, unmutedBy = 'Instructor' }) {
  if (!courseId || !studentId) return { ok: false, error: 'Missing courseId or studentId.' };
  const map = { ...readMutedStudentsMap() };
  const current = Array.isArray(map[courseId]) ? map[courseId] : [];
  map[courseId] = current.filter((m) => m.studentId !== studentId);
  writeMutedStudentsMap(map);

  const session = getCurrentSession();
  appendAdminAuditLog({
    actorId: session?.sub || unmutedBy,
    actorName: session?.name || unmutedBy,
    actorRole: session?.role || 'teacher',
    action: 'UNMUTE_DOUBT_STUDENT',
    targetType: 'student',
    targetId: studentId,
    details: `Unmuted student ${studentId} in course ${courseId}.`,
  });

  return { ok: true, mutedList: map[courseId] };
}

export function reportDoubtSpamToAdmin({
  courseId,
  courseTitle = '',
  studentId,
  studentCode = '',
  studentName = 'Student',
  teacherId = 'teacher',
  teacherName = 'Instructor',
  reason = 'Repeated spam / flooding in Doubt Chat',
  recentMessages = [],
}) {
  const session = getCurrentSession();
  const label = `${studentName}${studentCode ? ` (${studentCode})` : ''}`;
  const details = `Instructor ${teacherName} reported ${label} for doubt spam in ${courseTitle || courseId}. Reason: ${reason}${
    recentMessages.length > 0 ? ` | Sample: "${String(recentMessages[0]).slice(0, 80)}"` : ''
  }`;

  appendAdminAuditLog({
    actorId: session?.sub || teacherId,
    actorName: session?.name || teacherName,
    actorRole: session?.role || 'teacher',
    action: 'DOUBT_SPAM_REPORTED',
    targetType: 'student',
    targetId: studentId,
    details,
  });

  pushAdminAlert({
    type: 'doubt_spam_reported',
    courseId,
    courseTitle: courseTitle || courseId,
    studentId,
    studentCode,
    studentName,
    reportedBy: teacherName,
    reason,
    message: details,
  });

  return { ok: true };
}

function emitDoubtsUpdatedEvent(courseId) {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent('cognira:doubts-updated', { detail: { courseId } }));
  } catch {
    // ignore
  }
}

export function listDoubtMessages({ courseId, studentId = null }) {
  cleanStoredDoubtKeys(['cognira_doubts', 'cognira_course_doubts']);
  const raw = readStore(DOUBT_MESSAGES_KEY, mem.doubtMessages);
  const arr = Array.isArray(raw) ? raw : [];
  const cleaned = dedupeDoubts(arr);
  if (cleaned.length !== arr.length) {
    writeStore(DOUBT_MESSAGES_KEY, cleaned);
  }
  mem.doubtMessages = cleaned;
  const messages = new Map(mem.doubtMessages.map((message) => [message.id, message]));
  for (const thread of listSupportThreads()) {
    if (thread.kind === 'technical' || thread.courseId !== courseId) continue;
    const base = { ...thread, threadId: thread.id };
    const id = thread.id.replace(/^thread-/, '');
    if (!messages.has(id)) messages.set(id, { ...base, id, senderRole: 'student', text: thread.questionText });
    for (const reply of thread.replies || []) {
      if (![...messages.values()].some((entry) => entry.threadId === thread.id && entry.senderRole === reply.senderRole && entry.text === reply.text)) {
        messages.set(reply.id, { ...base, ...reply });
      }
    }
  }
  return [...messages.values()].filter((message) => message.courseId === courseId && (!studentId || message.studentId === studentId));
}

export function getStudentDoubtActivity({ courseId, studentId, windowMs = 10 * 60 * 1000 }) {
  if (!courseId || !studentId) {
    return { countLast10Min: 0, hasDuplicates: false, isHighActivity: false };
  }
  const now = Date.now();
  const studentMsgs = listDoubtMessages({ courseId, studentId }).filter(
    (m) => m.senderRole === 'student' && now - new Date(m.createdAt).getTime() <= windowMs
  );
  const seen = new Set();
  let hasDuplicates = false;
  for (const m of studentMsgs) {
    const norm = String(m.text || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    if (seen.has(norm)) {
      hasDuplicates = true;
      break;
    }
    seen.add(norm);
  }
  const countLast10Min = studentMsgs.length;
  return {
    countLast10Min,
    hasDuplicates,
    isHighActivity: countLast10Min >= 3 || hasDuplicates,
  };
}

function readDoubtThreadsStore() {
  cleanStoredDoubtKeys(['cognira_doubts', 'cognira_course_doubts']);
  const raw = readStore(DOUBT_THREADS_KEY, mem.doubtThreads);
  const arr = Array.isArray(raw) ? raw : [];
  const cleaned = dedupeDoubts(arr);
  if (cleaned.length !== arr.length) {
    writeStore(DOUBT_THREADS_KEY, cleaned);
  }
  const merged = new Map(cleaned.map((thread) => [thread.id, thread]));
  for (const thread of listSupportThreads()) if (thread.kind !== 'technical') merged.set(thread.id, thread);
  mem.doubtThreads = [...merged.values()];
  return mem.doubtThreads;
}

function writeDoubtThreadsStore(next) {
  const cleaned = dedupeDoubts(Array.isArray(next) ? next : []);
  mem.doubtThreads = cleaned;
  writeStore(DOUBT_THREADS_KEY, cleaned);
  return cleaned;
}

export function listDoubtThreads({ courseId, studentId = null }) {
  const threads = readDoubtThreadsStore();
  // Reconcile any legacy student messages in DOUBT_MESSAGES_KEY that lack a thread record
  const msgs = listDoubtMessages({ courseId, studentId });
  const knownThreadIds = new Set(threads.map((t) => t.id));
  const missingStudentMsgs = msgs.filter(
    (m) => m.senderRole === 'student' && (!m.threadId || !knownThreadIds.has(m.threadId))
  );
  let allThreads = threads;
  if (missingStudentMsgs.length > 0) {
    const synthesized = missingStudentMsgs.map((m) => ({
      id: m.threadId || `thread-${m.id}`,
      courseId: m.courseId,
      lectureId: m.lectureId || '',
      lectureTitle: m.lectureTitle || 'General Course',
      studentId: m.studentId,
      studentCode: m.studentCode || '',
      studentName: m.studentName || 'Student',
      questionText: m.text,
      status: 'open',
      replies: [],
      createdAt: m.createdAt,
      updatedAt: m.createdAt,
    }));
    const merged = dedupeDoubts([...synthesized, ...threads]);
    if (merged.length !== threads.length) {
      allThreads = writeDoubtThreadsStore(merged);
    } else {
      allThreads = merged;
    }
  }
  return allThreads
    .filter((t) => t.courseId === courseId && (!studentId || t.studentId === studentId))
    .sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
}

export function replyToDoubtThread({ threadId, courseId, senderName = 'Instructor', text }) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return { ok: false, error: 'Reply cannot be empty.' };
  const threads = readDoubtThreadsStore();
  const target = threads.find((t) => t.id === threadId && (!courseId || t.courseId === courseId));
  if (!target) return { ok: false, error: 'Doubt thread not found.' };

  const reply = {
    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    senderRole: 'teacher',
    senderName: senderName || 'Instructor',
    text: cleanText,
    createdAt: new Date().toISOString(),
  };

  const updatedThread = {
    ...target,
    status: target.status === 'resolved' ? 'resolved' : 'answered',
    replies: [...(Array.isArray(target.replies) ? target.replies : []), reply],
    updatedAt: reply.createdAt,
  };

  const nextThreads = threads.map((t) => (t.id === target.id ? updatedThread : t));
  writeDoubtThreadsStore(nextThreads);

  // Keep flat DOUBT_MESSAGES_KEY in sync for student theater
  const msg = {
    id: `dbt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    courseId: target.courseId,
    threadId: target.id,
    lectureId: target.lectureId || '',
    lectureTitle: target.lectureTitle || '',
    studentId: target.studentId,
    studentCode: target.studentCode || '',
    studentName: target.studentName || 'Student',
    senderRole: 'teacher',
    senderName: reply.senderName,
    text: cleanText,
    createdAt: reply.createdAt,
  };
  const allMsgs = readStore(DOUBT_MESSAGES_KEY, mem.doubtMessages);
  const nextMsgs = dedupeDoubts([...(Array.isArray(allMsgs) ? allMsgs : []), msg]);
  mem.doubtMessages = nextMsgs;
  writeStore(DOUBT_MESSAGES_KEY, nextMsgs);
  saveSupportChange('update', updatedThread, reply);
  emitDoubtsUpdatedEvent(target.courseId);

  return { ok: true, thread: updatedThread, reply, message: msg };
}

export function markDoubtThreadResolved({ threadId, resolved = true, status, resolutionNote = '' }) {
  const threads = readDoubtThreadsStore();
  const target = threads.find((t) => t.id === threadId);
  if (!target) return { ok: false, error: 'Doubt thread not found.' };
  const nextStatus = status || (resolved
    ? 'resolved'
    : Array.isArray(target.replies) && target.replies.length > 0
      ? 'answered'
      : 'open');
  const reply = resolutionNote.trim() ? { id: crypto.randomUUID(), text: resolutionNote.trim(), senderRole: 'teacher', senderName: 'Instructor' } : null;
  const updatedThread = {
    ...target,
    status: nextStatus,
    replies: reply ? [...(target.replies || []), reply] : target.replies,
    updatedAt: new Date().toISOString(),
  };
  writeDoubtThreadsStore(threads.map((t) => (t.id === threadId ? updatedThread : t)));
  saveSupportChange('update', updatedThread, reply);
  emitDoubtsUpdatedEvent(target.courseId);
  return { ok: true, thread: updatedThread };
}

export function sendDoubtMessage({
  id = '',
  courseId,
  studentId,
  studentCode = '',
  studentName = 'Student',
  senderRole = 'student',
  senderName = 'Student',
  text,
  lectureId = '',
  lectureTitle = '',
  threadId = '',
  kind = 'doubt',
  context = {},
}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return { ok: false, error: 'Message cannot be empty.' };

  const policy = getCourseDoubtPolicy(courseId);
  if (senderRole === 'student') {
    if (policy.status === 'paused_temp') {
      return { ok: false, error: 'Instructor is temporarily unavailable for doubts.' };
    }
    if (policy.status === 'permanently_disabled') {
      return { ok: false, error: 'Doubt chat has been permanently disabled for this course.' };
    }
    if (isStudentMutedInCourse({ courseId, studentId })) {
      return {
        ok: false,
        code: 'STUDENT_MUTED',
        error: 'Your doubt chat access for this course has been paused by the instructor due to spam.',
      };
    }

    // Anti-spam: 5-minute duplicate guard & max 3 doubts per 10 minutes
    const now = Date.now();
    const normalized = cleanText.toLowerCase().replace(/\s+/g, ' ');
    const recentStudentMsgs = listDoubtMessages({ courseId, studentId }).filter(
      (m) => m.senderRole === 'student'
    );

    const dup = recentStudentMsgs.find((m) => {
      const age = now - new Date(m.createdAt).getTime();
      const prevNorm = String(m.text || '').trim().toLowerCase().replace(/\s+/g, ' ');
      return age <= 5 * 60 * 1000 && prevNorm === normalized;
    });
    if (dup) {
      return {
        ok: false,
        code: 'DOUBT_DUPLICATE',
        error: 'Duplicate question detected. Please wait 5 minutes before asking the same question again.',
      };
    }

    const last10Min = recentStudentMsgs.filter(
      (m) => now - new Date(m.createdAt).getTime() <= 10 * 60 * 1000
    );
    if (last10Min.length >= 3) {
      return {
        ok: false,
        code: 'DOUBT_RATE_LIMIT',
        error: 'Rate limit reached: you can post up to 3 doubts every 10 minutes per course.',
      };
    }
  }

  if (senderRole === 'teacher' && threadId) {
    return replyToDoubtThread({ threadId, courseId, senderName, text: cleanText });
  }

  const nowIso = new Date().toISOString();
  const deterministicMsgId =
    String(id || '').trim() || `dbt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const assignedThreadId =
    senderRole === 'student'
      ? `thread-${deterministicMsgId}`
      : threadId || '';

  const msg = {
    id: deterministicMsgId,
    courseId,
    threadId: assignedThreadId,
    lectureId: lectureId || '',
    lectureTitle: lectureTitle || '',
    studentId,
    studentCode,
    studentName,
    senderRole,
    senderName,
    text: cleanText,
    createdAt: nowIso,
  };

  const all = readStore(DOUBT_MESSAGES_KEY, mem.doubtMessages);
  const next = dedupeDoubts([...(Array.isArray(all) ? all : []), msg]);
  mem.doubtMessages = next;
  writeStore(DOUBT_MESSAGES_KEY, next);

  let createdThread = null;
  if (senderRole === 'student') {
    createdThread = {
      ...context,
      id: assignedThreadId,
      kind,
      courseId,
      lectureId: lectureId || '',
      lectureTitle: lectureTitle || 'General Course',
      studentId,
      studentCode,
      studentName,
      questionText: cleanText,
      status: 'open',
      replies: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const threads = readDoubtThreadsStore();
    writeDoubtThreadsStore([createdThread, ...threads]);
    saveSupportChange('create', createdThread);
  }

  emitDoubtsUpdatedEvent(courseId);
  return { ok: true, message: msg, thread: createdThread };
}

// ==========================================
// 3. COURSE-TO-TEACHER MATRIX & BROADCAST BANNER
// ==========================================
export function getCourseTeacherAssignments() {
  const list = readStore(TEACHER_MATRIX_KEY, mem.teacherMatrix);
  mem.teacherMatrix = Array.isArray(list) ? list : [];
  return mem.teacherMatrix;
}

export function assignTeacherToCourse({
  courseId,
  courseTitle,
  teacherId,
  teacherName,
}) {
  const session = getCurrentSession();
  const list = getCourseTeacherAssignments().filter((r) => r.courseId !== courseId);
  const record = {
    courseId,
    courseTitle: courseTitle || courseId,
    teacherId,
    teacherName: teacherName || 'Assigned Teacher',
    assignedAt: new Date().toISOString(),
  };
  const next = [record, ...list];
  mem.teacherMatrix = next;
  writeStore(TEACHER_MATRIX_KEY, next);

  appendAdminAuditLog({
    actorId: session?.sub,
    actorName: session?.name,
    actorRole: session?.role,
    action: 'ASSIGN_COURSE_TEACHER',
    targetType: 'course',
    targetId: courseId,
    details: `Assigned ${record.teacherName} as lead instructor for ${record.courseTitle}.`,
  });
  return next;
}

async function postGovernanceGateway(payload) {
  try {
    const token = getStoredToken?.() || '';
    const session = getCurrentSession?.();
    const res = await fetch('/api/db-gateway', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session?.role ? { 'x-user-role': session.role } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  }
}

function readDismissedMap() {
  const map = readStore(DISMISSED_BROADCASTS_KEY, mem.dismissedBroadcasts);
  mem.dismissedBroadcasts = map && typeof map === 'object' ? map : {};
  return mem.dismissedBroadcasts;
}

function isBroadcastDismissed(broadcast, userId) {
  if (!broadcast) return false;
  const uid = String(userId || getCurrentSession()?.sub || '').trim();
  if (!uid) return false;
  const bid = String(broadcast.id || broadcast.updatedAt || '');
  if (!bid) return false;
  if (Array.isArray(broadcast.dismissedBy) && broadcast.dismissedBy.includes(uid)) return true;
  const map = readDismissedMap();
  return Array.isArray(map[uid]) && map[uid].includes(bid);
}

function emitBroadcastsChanged() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(BROADCASTS_CHANGED));
  }
}

export function listBroadcastHistory(userId = null) {
  const uid = String(userId || getCurrentSession()?.sub || '').trim();
  const stored = readStore(BROADCAST_HISTORY_KEY, mem.broadcastHistory);
  let list = Array.isArray(stored) ? stored : [];
  const active = readStore(BROADCAST_BANNER_KEY, mem.broadcast);
  if (active?.message && !list.some((b) => (b.id && active.id && b.id === active.id) || (b.updatedAt === active.updatedAt && b.message === active.message))) {
    list = [{ ...active, id: active.id || `bc-${active.updatedAt || 'active'}` }, ...list];
  }
  mem.broadcastHistory = list;
  return list
    .map((b) => {
      const id = String(b.id || `bc-${b.updatedAt || b.message}`);
      const dismissed = isBroadcastDismissed({ ...b, id }, uid);
      return {
        ...b,
        id,
        dismissed,
        status: b.active ? (dismissed ? 'dismissed' : 'active') : 'archived',
      };
    })
    .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
}

export function getBroadcastBanner(userId = null) {
  const banner = readStore(BROADCAST_BANNER_KEY, mem.broadcast);
  mem.broadcast = banner;
  if (!banner?.active || !banner?.message) return null;
  const normalized = { ...banner, id: banner.id || `bc-${banner.updatedAt || banner.message}` };
  if (isBroadcastDismissed(normalized, userId)) return null;
  return normalized;
}

export function dismissBroadcastBanner(broadcastId = null, userId = null) {
  const session = getCurrentSession();
  const uid = String(userId || session?.sub || '').trim();
  const active = readStore(BROADCAST_BANNER_KEY, mem.broadcast);
  const targetId = String(broadcastId || active?.id || (active?.updatedAt ? `bc-${active.updatedAt}` : '')).trim();
  if (uid && targetId) {
    const map = { ...readDismissedMap() };
    const existing = Array.isArray(map[uid]) ? map[uid] : [];
    if (!existing.includes(targetId)) {
      map[uid] = [...existing, targetId];
      mem.dismissedBroadcasts = map;
      writeStore(DISMISSED_BROADCASTS_KEY, map);
    }
    const history = readStore(BROADCAST_HISTORY_KEY, mem.broadcastHistory);
    if (Array.isArray(history) && history.length > 0) {
      const nextHistory = history.map((b) =>
        String(b.id || '') === targetId
          ? { ...b, dismissedBy: [...new Set([...(b.dismissedBy || []), uid])] }
          : b
      );
      mem.broadcastHistory = nextHistory;
      writeStore(BROADCAST_HISTORY_KEY, nextHistory);
    }
    void postGovernanceGateway({ action: 'dismiss_broadcast', broadcastId: targetId, userId: uid });
    emitBroadcastsChanged();
  }
  return listBroadcastHistory(uid);
}

export async function hydrateBroadcastsFromCloud(userId = null) {
  const uid = String(userId || getCurrentSession()?.sub || '').trim();
  const res = await postGovernanceGateway({ action: 'list_broadcasts', userId: uid });
  if (!res?.ok || !Array.isArray(res.broadcasts)) return listBroadcastHistory(uid);

  const localHist = readStore(BROADCAST_HISTORY_KEY, mem.broadcastHistory);
  const mergedMap = new Map();
  [...(Array.isArray(localHist) ? localHist : []), ...res.broadcasts].forEach((b) => {
    const id = String(b?.id || b?._id || `bc-${b?.updatedAt || ''}`);
    if (!id || !b?.message) return;
    const prev = mergedMap.get(id);
    const dismissedBy = [...new Set([...(prev?.dismissedBy || []), ...(b.dismissedBy || [])])];
    mergedMap.set(id, { ...prev, ...b, id, dismissedBy });
  });
  const merged = Array.from(mergedMap.values()).sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  );
  mem.broadcastHistory = merged;
  writeStore(BROADCAST_HISTORY_KEY, merged);

  const serverActive = res.activeBanner || merged.find((b) => b.active) || null;
  mem.broadcast = serverActive;
  writeStore(BROADCAST_BANNER_KEY, serverActive);
  emitBroadcastsChanged();
  return listBroadcastHistory(uid);
}

export function listBroadcastNotificationsForUser(userId = null) {
  const history = listBroadcastHistory(userId);
  return history.map((b) => ({
    id: `notif-${b.id}`,
    broadcastId: b.id,
    type: 'broadcast',
    targetRole: 'all',
    title: b.status === 'active' ? 'Broadcast Announcement' : b.status === 'dismissed' ? 'Broadcast (Dismissed)' : 'Past Broadcast',
    message: b.message,
    tone: b.tone || 'info',
    createdAt: b.updatedAt || new Date().toISOString(),
    updatedBy: b.updatedBy || 'Admin',
    read: b.dismissed || !b.active,
    broadcastStatus: b.status,
  }));
}

export function setBroadcastBanner({ message = '', tone = 'info', active = true }) {
  const session = getCurrentSession();
  const cleanMsg = String(message || '').trim();
  const now = new Date().toISOString();
  const prevHistory = Array.isArray(readStore(BROADCAST_HISTORY_KEY, mem.broadcastHistory))
    ? readStore(BROADCAST_HISTORY_KEY, mem.broadcastHistory)
    : [];
  const banner = cleanMsg && active
    ? {
        id: `bc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        message: cleanMsg,
        tone,
        active: true,
        updatedBy: session?.name || 'Admin',
        updatedAt: now,
        dismissedBy: [],
      }
    : null;
  mem.broadcast = banner;
  writeStore(BROADCAST_BANNER_KEY, banner);

  const deactivatedHistory = prevHistory.map((b) => ({ ...b, active: false }));
  const nextHistory = banner ? [banner, ...deactivatedHistory].slice(0, 100) : deactivatedHistory;
  mem.broadcastHistory = nextHistory;
  writeStore(BROADCAST_HISTORY_KEY, nextHistory);

  void postGovernanceGateway(
    banner
      ? { action: 'publish_broadcast', ...banner }
      : { action: 'clear_broadcast' }
  );
  emitBroadcastsChanged();

  appendAdminAuditLog({
    actorId: session?.sub,
    actorName: session?.name,
    actorRole: session?.role,
    action: banner ? 'PUBLISH_BROADCAST_BANNER' : 'CLEAR_BROADCAST_BANNER',
    targetType: 'platform',
    targetId: 'broadcast_banner',
    details: banner ? `Published banner: "${cleanMsg}"` : 'Cleared platform broadcast banner.',
  });
  return banner;
}

// ==========================================
// 4. PINNED LECTURE FAQs (PII-STRIPPED)
// ==========================================
export function stripDoubtPii(text = '', { studentName = '', studentEmail = '', studentCode = '' } = {}) {
  let cleaned = String(text || '');
  // Strip email addresses
  cleaned = cleaned.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[student]');
  // Strip STU-YYYY-XXXX student codes
  cleaned = cleaned.replace(/\bSTU-\d{4}-\d{4}\b/gi, '[student]');
  if (studentCode && studentCode.trim()) {
    const escapedCode = studentCode.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escapedCode, 'gi'), '[student]');
  }
  if (studentEmail) {
    cleaned = cleaned.split(studentEmail).join('[student]');
  }
  if (studentName && studentName.trim().length > 1) {
    const escaped = studentName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), '[student]');
  }
  return cleaned.trim();
}

export function listLectureFaqs({ courseId = null, lectureId = null } = {}) {
  const all = readStore(LECTURE_FAQS_KEY, []);
  const arr = Array.isArray(all) ? all : [];
  return arr.filter(
    (f) =>
      (!courseId || f.courseId === courseId) &&
      (!lectureId || !f.lectureId || f.lectureId === lectureId)
  );
}

export function promoteDoubtToFaq({
  courseId = 'general',
  lectureId = null,
  question,
  answer,
  studentName = '',
  studentEmail = '',
  studentCode = '',
}) {
  const cleanQ = stripDoubtPii(question, { studentName, studentEmail, studentCode });
  const cleanA = stripDoubtPii(answer, { studentName, studentEmail, studentCode });
  if (!cleanQ || !cleanA) return null;

  const faq = {
    id: `faq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    courseId,
    lectureId: lectureId || null,
    question: cleanQ,
    answer: cleanA,
    pinnedAt: new Date().toISOString(),
  };

  const current = readStore(LECTURE_FAQS_KEY, []);
  const next = [faq, ...(Array.isArray(current) ? current : [])];
  writeStore(LECTURE_FAQS_KEY, next);
  return faq;
}
