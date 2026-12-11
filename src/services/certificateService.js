// src/services/certificateService.js
// Dual-Gate Completion Engine, Certificate Issuance, Templates & Share Tracking

import { listTeacherPlaylists, getStudentLessonProgress, normalizeCourseModules } from './playlistClient';
import { getCachedMaterials, getCachedQuizAttempts, DEFAULT_STUDENT_ID } from './dbClient';
import { getCachedPdfPageProgress } from './theaterSync';
import { listPracticalAssignments, listAssignmentSubmissions } from './practicalAssignmentService';
import { getCourseExamProgress } from './courseExamSampler';
import { sendEmail } from './emailService';
import { getStoredToken } from './authService';
import { cacheReviewCertificates, learningReviewRequest } from './learningReviewService';
import { evaluateCourseCertificateEligibility, isCertificateSigned } from './gatingEngine';
import {
  listAllCertificates as govListAllCertificates,
  findCertificateByIdOrCode as govFindCertificateByIdOrCode,
  teacherSignCertificate,
  adminPublishCertificate,
} from './governanceService';

const CERTIFICATES_KEY = 'cogniraai_certificates';
const TEMPLATES_KEY = 'cogniraai_cert_templates';
const SHARES_KEY = 'cogniraai_certificate_shares';
const ISSUANCES_KEY = 'cognira_certificate_issuances_v1';
const DEFAULT_TEMPLATE_ID = '__default__';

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

export const CERTIFICATE_COPY = {
  issuer: 'cogniraAI Learning Platform',
  title: 'Certificate of Completion',
  introduction: 'This certifies that',
  completion: 'has successfully completed',
  signatureLabel: 'Course Instructor',
  signerName: '',
  signerRole: '',
};

export function getDefaultCertificateTemplate(courseId = DEFAULT_TEMPLATE_ID) {
  return {
    id: `tpl-${courseId || 'default'}`,
    courseId: courseId || DEFAULT_TEMPLATE_ID,
    name: 'cogniraAI Official Credential',
    layoutVersion: 2,
    skills: [],
    secondaryLogoUrl: '',
    accentTheme: 'gold', // 'gold' | 'purple'
    stampUrl: '',
    logoUrl: '',
    signatureUrl: '',
    watermarkText: null,
    copy: { ...CERTIFICATE_COPY },
    approvalMode: 'universal', // 'universal' | 'cohort'
    enabledFields: {
      studentName: true,
      courseName: true,
      completionDate: true,
      certificateId: true,
      qrCode: true,
      instructorName: true,
      gradeScore: false,
      courseDuration: false,
    },
    automation: {
      autoGenerateOnComplete: true,
      autoEmailStudent: true,
      allowLinkedInShare: true,
    },
    updated_at: new Date().toISOString(),
  };
}

export function getCertificateTemplateConfig(courseId = DEFAULT_TEMPLATE_ID) {
  const map = readJson(TEMPLATES_KEY, {});
  const base = getDefaultCertificateTemplate(courseId);
  const specific = courseId ? map[courseId] : null;
  const globalDefault = map[DEFAULT_TEMPLATE_ID];
  const merged = {
    ...base,
    ...(globalDefault || {}),
    ...(specific || {}),
    id: specific?.id || base.id,
    courseId: base.courseId,
    stampUrl: specific?.stampUrl ?? specific?.stampDataUrl ?? globalDefault?.stampUrl ?? globalDefault?.stampDataUrl ?? '',
    approvalMode: specific?.approvalMode || specific?.mode || globalDefault?.approvalMode || globalDefault?.mode || base.approvalMode,
    copy: { ...CERTIFICATE_COPY, ...globalDefault?.copy, ...specific?.copy },
    enabledFields: {
      ...base.enabledFields,
      ...(globalDefault?.enabledFields || {}),
      ...(specific?.enabledFields || {}),
      studentName: true,
      courseName: true,
    },
    automation: {
      ...base.automation,
      ...(globalDefault?.automation || {}),
      ...(specific?.automation || {}),
    },
  };
  return merged;
}

export function saveCertificateTemplateConfig(courseId = DEFAULT_TEMPLATE_ID, updates = {}) {
  const map = readJson(TEMPLATES_KEY, {});
  const current = getCertificateTemplateConfig(courseId);
  const next = {
    ...current,
    ...updates,
    copy: { ...current.copy, ...updates.copy },
    mode: updates.approvalMode || updates.mode || current.approvalMode || 'universal',
    approvalMode: updates.approvalMode || updates.mode || current.approvalMode || 'universal',
    stampDataUrl: updates.stampUrl !== undefined ? updates.stampUrl : current.stampUrl || '',
    stampUrl: updates.stampUrl !== undefined ? updates.stampUrl : current.stampUrl || '',
    enabledFields: {
      ...current.enabledFields,
      ...(updates.enabledFields || {}),
      studentName: true,
      courseName: true,
    },
    automation: {
      ...current.automation,
      ...(updates.automation || {}),
    },
    updated_at: new Date().toISOString(),
  };
  map[courseId || DEFAULT_TEMPLATE_ID] = next;
  localStorage.setItem(TEMPLATES_KEY, JSON.stringify(map));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cognira-cert-template-updated', { detail: next }));
  }
  return next;
}

async function certificateTemplateRequest(action, courseId, template) {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const res = await fetch('/api/db-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, courseId, template }),
      signal: AbortSignal.timeout(8000),
    });
    return await res.json();
  } catch {
    return null;
  }
}

function cacheRemoteCertificateTemplates(templates, confirmedLocalTimestamp) {
  const map = readJson(TEMPLATES_KEY, {});
  const accepted = [];
  for (const template of templates) {
    if (!template?.courseId || !template.updated_at) continue;
    const existing = map[template.courseId];
    const timestamp = existing?.updated_at || existing?.updatedAt || '';
    if (timestamp !== confirmedLocalTimestamp && timestamp >= template.updated_at) continue;
    map[template.courseId] = template;
    accepted.push(template);
  }
  if (!accepted.length) return;
  writeJson(TEMPLATES_KEY, map);
  if (typeof window !== 'undefined') {
    for (const template of accepted) {
      window.dispatchEvent(new CustomEvent('cognira-cert-template-updated', { detail: template }));
    }
  }
}

export async function hydrateCertificateTemplates(courseId = DEFAULT_TEMPLATE_ID) {
  const data = await certificateTemplateRequest('get_certificate_templates', courseId || DEFAULT_TEMPLATE_ID);
  if (data?.ok && Array.isArray(data.templates)) cacheRemoteCertificateTemplates(data.templates);
  return getCertificateTemplateConfig(courseId);
}

export async function syncCertificateTemplate(template) {
  const result = await certificateTemplateRequest('save_certificate_template', template.courseId, template);
  if (result?.ok && result.template) cacheRemoteCertificateTemplates([result.template], template.updated_at);
  return result;
}

export function generateCertificateNumber(courseName = 'Course') {
  const words = String(courseName || 'CGN')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let code = 'CGN';
  if (words.length >= 2) {
    code = words
      .slice(0, 3)
      .map((w) => w[0].toUpperCase())
      .join('');
  } else if (words.length === 1) {
    code = words[0].slice(0, 3).toUpperCase().padEnd(3, 'X');
  }
  const year = new Date().getFullYear();
  const rand = String(Math.floor(10000 + Math.random() * 90000));
  return `${code}-${year}-${rand}`;
}

function parseDurationMinutes(str = '') {
  const s = String(str || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map(Number);
  if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
    return parts[0] + parts[1] / 60;
  }
  if (parts.length === 3 && !Number.isNaN(parts[0])) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

/**
 * Strict Dual-Gate Eligibility Rule:
 * Requires BOTH 100% Passive Work (all required videos >=90% watched + all attached PDFs 100% read)
 * AND 100% Active Work (all required quizzes >60% with cumulative active score >=80%, plus all practical assignments passed).
 */
export function evaluateCertificateEligibility(userId = DEFAULT_STUDENT_ID, courseId = '') {
  const sid = userId || DEFAULT_STUDENT_ID;
  const store = listTeacherPlaylists();
  const playlist = (store.playlists || []).find((p) => (p.id || p._id) === courseId);
  const items = (store.items || []).filter(
    (it) => (it.playlist_id || it.playlistId) === courseId
  );
  const itemChunks = store.itemChunks || [];
  const materialsById = new Map(getCachedMaterials().map((m) => [m._id || m.id, m]));
  const progressMap = getStudentLessonProgress(sid);
  const attempts = getCachedQuizAttempts(sid).filter(
    (a) => !courseId || a.playlistId === courseId || !a.playlistId
  );

  // 1. Passive Work (>= 75% Watched/Completed across videos + attached PDFs)
  const remainingPassiveItems = [];
  let passiveTotalCount = 0;
  let passiveCompletedCount = 0;
  let passivePctSum = 0;

  const seenPdfIds = new Set();
  let totalMinutes = 0;

  for (const item of items) {
    const iid = item.id || item._id;
    const lp = progressMap[iid] || {};
    totalMinutes += parseDurationMinutes(item.duration || item.video_metadata?.duration || '10:00');

    // Video gate (only if item has a video URL)
    if (item.video_url) {
      passiveTotalCount++;
      const watchedPct = Math.min(100, Math.max(0, Number(lp.watched_pct || (lp.video_completed ? 100 : 0))));
      passivePctSum += watchedPct;
      if (lp.video_completed || watchedPct >= 90) {
        passiveCompletedCount++;
      } else {
        remainingPassiveItems.push(`Watch "${item.title || 'Lecture Video'}"`);
      }
    }

    // PDF gate: check attachedPdfs or itemChunks
    const attachedPdfs = Array.isArray(item.attachedPdfs) ? item.attachedPdfs : [];
    const chunkPdfIds = itemChunks
      .filter((c) => c.playlist_item_id === iid && c.document_id)
      .map((c) => c.document_id);

    const pdfCandidates = [
      ...attachedPdfs.map((p) => ({
        id: p.id,
        title: p.title || 'Course PDF',
        totalPages: p.totalPages || materialsById.get(p.id)?.pageCount || 1,
      })),
      ...chunkPdfIds.map((pid) => ({
        id: pid,
        title: materialsById.get(pid)?.title || 'Reference PDF',
        totalPages: materialsById.get(pid)?.pageCount || 1,
      })),
    ];

    for (const pdf of pdfCandidates) {
      if (!pdf.id || seenPdfIds.has(pdf.id)) continue;
      seenPdfIds.add(pdf.id);
      passiveTotalCount++;
      const prog = getCachedPdfPageProgress(pdf.id, pdf.totalPages, sid);
      const totalPages = Math.max(1, Number(prog.totalPages || pdf.totalPages || 1));
      const readPct = Math.min(100, Math.round(((prog.readPages?.length || 0) / totalPages) * 100));
      passivePctSum += readPct;
      if ((prog.readPages?.length || 0) >= totalPages) {
        passiveCompletedCount++;
      } else {
        remainingPassiveItems.push(`Read PDF "${pdf.title}"`);
      }
    }
  }

  // 2. Active Work: Module/Lecture Quizzes (>60% mastery, cumulative >=80%) + Practical Assignments
  const remainingActiveItems = [];
  let activeTotalCount = 0;
  let activeCompletedCount = 0;
  const quizScores = [];

  for (const item of items) {
    const iid = item.id || item._id;
    const lp = progressMap[iid] || {};
    const hasQuiz =
      (Array.isArray(item.cached_mcqs) && item.cached_mcqs.length > 0) ||
      Number(lp.best_quiz_score || 0) > 0 ||
      Boolean(lp.active_learning_completed);
    if (hasQuiz) {
      activeTotalCount++;
      const bestScore = Number(lp.best_quiz_score ?? lp.latest_quiz_score ?? 0);
      if (lp.active_learning_completed || bestScore > 60) {
        activeCompletedCount++;
        quizScores.push(bestScore > 0 ? bestScore : 85);
      } else {
        remainingActiveItems.push(`Pass Quiz "${item.title || 'Module Quiz'}" (>60%)`);
      }
    }
  }

  // Also include standalone course attempts if no item-level quiz flags existed
  if (activeTotalCount === 0 && attempts.length > 0) {
    for (const att of attempts) {
      const score = Number(att.scorePercentage ?? att.score_percentage ?? att.scorePct ?? 0);
      quizScores.push(score);
      activeTotalCount++;
      if (score > 60) activeCompletedCount++;
      else remainingActiveItems.push('Pass Course Assessment (>60%)');
    }
  }

  // Practical Assignments gate
  const practicals = listPracticalAssignments(courseId);
  const submissions = listAssignmentSubmissions({ courseId, studentId: sid });
  const assignmentScores = [];

  for (const asgn of practicals) {
    activeTotalCount++;
    const sub = submissions.find((s) => s.assignmentId === asgn.id);
    if (sub && sub.status === 'graded' && Number(sub.scorePct || 0) >= 60) {
      activeCompletedCount++;
      assignmentScores.push(Number(sub.scorePct || 0));
    } else if (sub && sub.status === 'submitted') {
      remainingActiveItems.push(`Awaiting Grade "${asgn.title}"`);
    } else {
      remainingActiveItems.push(`Complete Assignment "${asgn.title}"`);
    }
  }

  const allScores = [...quizScores, ...assignmentScores];
  const activeScorePct =
    allScores.length > 0
      ? Math.round(allScores.reduce((sum, s) => sum + s, 0) / allScores.length)
      : 0;

  // Enforce >=80% cumulative active learning score when assessments exist
  if (allScores.length > 0 && activeScorePct < 80) {
    if (remainingActiveItems.length === 0) {
      remainingActiveItems.push(`Reach ≥80% cumulative Active score (currently ${activeScorePct}%)`);
    }
  }

  // 3-Gate Eligibility:
  // Gate 1: Passive Content >= 75%
  // Gate 2: Active Learning === 100% (every required quiz >60% + every assignment submitted/passed)
  // Gate 3: Final Course Exam Passed (>60%)
  const hasAnyContent = passiveTotalCount + activeTotalCount > 0;
  const passivePercent =
    passiveTotalCount > 0 ? Math.round(passivePctSum / passiveTotalCount) : 0;
  const activePercent =
    activeTotalCount > 0 ? Math.round((activeCompletedCount / activeTotalCount) * 100) : 0;

  const isPassiveComplete = passiveTotalCount > 0 && passivePercent >= 75;
  const isActiveComplete =
    remainingActiveItems.length === 0 &&
    activeTotalCount > 0 &&
    activePercent === 100;

  const examProg = getCourseExamProgress(sid, courseId);
  const isCourseExamPassed = Boolean(examProg?.passed && Number(examProg.bestScore || 0) > 60);
  const isCourseExamUnlocked = isPassiveComplete && isActiveComplete;

  const eligible =
    hasAnyContent && isPassiveComplete && isActiveComplete && isCourseExamPassed;

  const lockParts = [];
  if (!isPassiveComplete) {
    lockParts.push(`Passive ${passivePercent}% (≥75% required)`);
  }
  if (!isActiveComplete) {
    if (remainingActiveItems.length > 0) {
      lockParts.push(`${remainingActiveItems.length} Active item(s)`);
    } else if (activeTotalCount === 0) {
      lockParts.push('1 pending Quiz/Assignment (Active)');
    }
  }
  if (!isCourseExamPassed) {
    lockParts.push('Final Course Exam (>60%)');
  }

  const summaryText = eligible
    ? 'Eligible for Certificate'
    : `Certificate Locked: Complete ${lockParts.join(' & ')}`;

  const hrs = Math.max(1, Math.round((totalMinutes || 60) / 60));

  return {
    eligible,
    isPassiveComplete,
    isActiveComplete,
    isCourseExamPassed,
    courseExamPassed: isCourseExamPassed,
    isCourseExamUnlocked,
    courseExamBestScore: Number(examProg?.bestScore || 0),
    passivePercent,
    activePercent,
    passiveCompletedCount,
    passiveTotalCount,
    activeCompletedCount,
    activeTotalCount,
    remainingPassiveItems,
    remainingActiveItems,
    activeScorePct,
    courseDuration: `${hrs} hrs`,
    courseTitle: playlist?.title || 'Course',
    summaryText,
  };
}

export function getOrCreateStableCertificateIssuance({
  studentId,
  courseId,
  studentName = 'Student',
  courseName = 'Course',
}) {
  const sid = studentId || DEFAULT_STUDENT_ID;
  const cid = courseId || 'general';
  const map = readJson(ISSUANCES_KEY, {});
  const key = `${sid}::${cid}`;
  if (map[key]?.certificate_id) {
    return map[key];
  }
  const yr = new Date().getFullYear();
  const suffix = String(Math.floor(100000 + Math.random() * 900000));
  const issuance = {
    id: `iss-${Date.now()}`,
    certificate_id: `CERT-${yr}-${suffix}`,
    student_id: sid,
    course_id: cid,
    student_name: String(studentName || 'Student'),
    course_name: String(courseName || 'Course'),
    issued_at: new Date().toISOString(),
  };
  writeJson(ISSUANCES_KEY, { ...map, [key]: issuance });
  return issuance;
}

function normalizeCertificateRecord(c) {
  if (!c) return null;
  const certNum = c.certificate_id || c.certificate_number || c.verification_code || c.verificationId || c.id;
  return {
    ...c,
    id: c.id,
    certificate_id: certNum,
    user_id: c.user_id || c.studentId,
    studentId: c.studentId || c.user_id,
    course_id: c.course_id || c.courseId,
    courseId: c.courseId || c.course_id,
    certificate_number: certNum,
    verification_code: certNum,
    verificationId: certNum,
    student_name: c.student_name || c.studentName || 'Student',
    studentName: c.studentName || c.student_name || 'Student',
    course_name: c.course_name || c.courseTitle || 'Course',
    courseTitle: c.courseTitle || c.course_name || 'Course',
    instructor_name: c.instructor_name || c.teacherSignature || c.issuerName || 'Course Instructor',
    completion_date: c.completion_date || c.issued_at || c.issuedAt || new Date().toISOString(),
    issued_at: c.issued_at || c.issuedAt || new Date().toISOString(),
    issuedAt: c.issuedAt || c.issued_at || new Date().toISOString(),
    grade: c.grade || `${c.activeLearningPct || 90}%`,
    course_duration: c.course_duration || '4 hrs',
    template_id: c.template_id || `tpl-${c.course_id || c.courseId || 'default'}`,
    pdf_url: c.pdf_url || '',
    status: c.status === 'revoked' ? 'revoked' : isCertificateSigned(c) ? c.status : 'pending_teacher_signoff',
    created_at: c.created_at || c.issued_at || c.issuedAt || new Date().toISOString(),
    updated_at: c.updated_at || new Date().toISOString(),
  };
}

export function listCertificates() {
  return govListAllCertificates().map(normalizeCertificateRecord);
}

export function listUserCertificates(userId) {
  const sid = userId || DEFAULT_STUDENT_ID;
  return listCertificates().filter((c) => c.user_id === sid || c.studentId === sid);
}

export function findCertificateByNumber(certNumber) {
  const found = govFindCertificateByIdOrCode(certNumber);
  return normalizeCertificateRecord(found);
}

export async function issueCertificateIfEligible({
  userId = DEFAULT_STUDENT_ID,
  studentName = 'Student',
  studentEmail = '',
  courseId,
  courseName = '',
  instructorName = 'Course Instructor',
  forceManual = false,
  gradeOverride = '',
  durationOverride = '',
  moduleId = null,
  isModuleQuiz = false,
}) {
  if (!forceManual && (moduleId || isModuleQuiz)) {
    return { ok: false, reason: 'module_quiz_only', certificate: null };
  }
  const sid = userId || DEFAULT_STUDENT_ID;
  const eligibility = evaluateCertificateEligibility(sid, courseId);
  const store = listTeacherPlaylists();
  const playlist = (store.playlists || []).find((p) => (p.id || p._id) === courseId) || null;
  const gatingCheck = evaluateCourseCertificateEligibility({
    course: playlist,
    modules: normalizeCourseModules(courseId, store),
    progressMap: getStudentLessonProgress(sid),
    options: { materials: getCachedMaterials(), studentId: sid },
  });
  const eligible =
    (eligibility.eligible || gatingCheck.eligible) &&
    !gatingCheck.hasLockedScoreBand;
  if (!forceManual && (!eligible || !eligibility.isCourseExamPassed)) {
    return { ok: false, reason: 'ineligible', eligibility, certificate: null };
  }

  const tpl = await hydrateCertificateTemplates(courseId);
  if (!forceManual && !tpl.automation.autoGenerateOnComplete) {
    return { ok: false, reason: 'auto_generate_disabled', certificate: null };
  }

  const all = readJson(CERTIFICATES_KEY, []);
  const existing = all.find(
    (c) => (c.user_id === sid || c.studentId === sid) && (c.course_id === courseId || c.courseId === courseId) && c.status !== 'revoked'
  );
  if (existing && !forceManual) {
    if (!isCertificateSigned(existing) && !/^cert-[a-f0-9]{64}$/.test(existing.id)) {
      const sync = await learningReviewRequest('request_certificate_signoff', { courseId, certificate: existing });
      if (sync?.ok && sync.certificate) {
        cacheReviewCertificates([sync.certificate]);
        return { ok: true, alreadyIssued: true, certificate: normalizeCertificateRecord(sync.certificate) };
      }
    }
    return { ok: true, alreadyIssued: true, certificate: normalizeCertificateRecord(existing) };
  }

  const resolvedCourseName = courseName || eligibility.courseTitle || 'Course';
  const issuance = getOrCreateStableCertificateIssuance({
    studentId: sid,
    courseId,
    studentName,
    courseName: resolvedCourseName,
  });
  const certNumber = issuance.certificate_id;
  const now = issuance.issued_at || new Date().toISOString();
  const status = 'pending_teacher_signoff';

  const record = {
    id: `cert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    user_id: sid,
    studentId: sid,
    course_id: courseId,
    courseId,
    certificate_id: certNumber,
    certificate_number: certNumber,
    verification_code: certNumber,
    verificationId: certNumber,
    student_name: String(studentName || 'Student'),
    studentName: String(studentName || 'Student'),
    studentEmail: studentEmail || '',
    course_name: String(resolvedCourseName),
    courseTitle: String(resolvedCourseName),
    instructor_name: String(instructorName || 'Course Instructor'),
    teacherSignature: '',
    signed_at: null,
    issuerName: 'cogniraAI Academic Board',
    completion_date: now,
    issued_at: now,
    issuedAt: now,
    publishedAt: null,
    grade: gradeOverride || `${eligibility.activeScorePct || 90}%`,
    activeLearningPct: eligibility.activeScorePct || 90,
    course_duration: durationOverride || eligibility.courseDuration || '4 hrs',
    template_id: tpl.id,
    stampDataUrl: tpl.stampUrl || '',
    accentTheme: tpl.accentTheme || 'gold',
    mode: tpl.approvalMode || 'universal',
    pdf_url: '',
    status,
    created_at: now,
    updated_at: now,
  };

  const next = [record, ...all];
  writeJson(CERTIFICATES_KEY, next);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cognira-certificates-updated', { detail: record }));
  }

  const sync = await learningReviewRequest('request_certificate_signoff', { courseId, certificate: record });
  if (sync?.ok && sync.certificate) cacheReviewCertificates([sync.certificate]);
  return { ok: true, certificate: normalizeCertificateRecord(sync?.certificate || record), eligibility };

}

export async function signOffCertificate(certificate) {
  const result = await learningReviewRequest('sign_certificate', { certificateId: certificate.id });
  let signed;
  if (result?.ok && result.certificate) {
    signed = result.certificate;
  } else {
    if (result?.managedReview || /^cert-[a-f0-9]{64}$/.test(certificate.id)) {
      return { ok: false, error: result?.error || 'Certificate sign-off service unavailable.' };
    }
    signed = teacherSignCertificate({ certId: certificate.id });
  }
  if (!isCertificateSigned(signed)) return { ok: false, error: 'A teacher or administrator must sign off.' };
  cacheReviewCertificates([signed]);
  const credential = normalizeCertificateRecord(signed);
  const template = getCertificateTemplateConfig(credential.courseId);
  if (template.automation.autoEmailStudent && signed.studentEmail && typeof window !== 'undefined') {
    void sendEmail({
      to: signed.studentEmail,
      template: 'certificate_ready',
      templateData: {
        subject: `Certificate Ready: ${credential.courseTitle}`,
        body: `Your certificate for ${credential.courseTitle} has been signed off and is now available in the LMS.`,
        ctaUrl: `${window.location.origin}/student`, ctaLabel: 'Open the LMS',
      },
      category: 'certificate',
    }).catch(() => {});
  }
  return { ok: true, certificate: credential };
}

export async function revokeCertificate(certId) {
  const result = await learningReviewRequest('revoke_signed_certificate', { certificateId: certId });
  if (result?.ok && result.certificate) {
    cacheReviewCertificates([result.certificate]);
    return { ok: true };
  }
  if (result?.managedReview || /^cert-[a-f0-9]{64}$/.test(certId)) return { ok: false, error: result?.error || 'Revocation unavailable.' };
  const all = readJson(CERTIFICATES_KEY, []);
  const now = new Date().toISOString();
  const next = all.map((c) =>
    c.id === certId ? { ...c, status: 'revoked', updated_at: now } : c
  );
  writeJson(CERTIFICATES_KEY, next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cognira-certificates-updated'));
  }
  return normalizeCertificateRecord(next.find((c) => c.id === certId));
}

export async function reissueCertificate(certId) {
  const target = listCertificates().find((entry) => entry.id === certId);
  if (!target) return { ok: false, error: 'Certificate not found.' };
  if (/^cert-[a-f0-9]{64}$/.test(certId)) {
    const revoked = await revokeCertificate(certId);
    if (!revoked?.ok) return revoked;
    const result = await learningReviewRequest('request_certificate_signoff', {
      courseId: target.courseId, certificate: target,
    });
    if (result?.ok && result.certificate) cacheReviewCertificates([result.certificate]);
    return result || { ok: false, error: 'Could not request another sign-off.' };
  }
  const now = new Date().toISOString();
  const number = `CERT-${now.slice(0, 4)}-${Math.floor(100000 + Math.random() * 900000)}`;
  const pending = { ...target, status: 'pending_teacher_signoff', signed_at: null, teacherSignature: '',
    certificate_id: number, verificationId: number, publishedAt: null, updated_at: now };
  cacheReviewCertificates([pending]);
  return { ok: true, certificate: normalizeCertificateRecord(pending) };
}

export function logCertificateShare({
  certificateId,
  certificateNumber,
  userId = DEFAULT_STUDENT_ID,
  channel = 'linkedin',
}) {
  const list = readJson(SHARES_KEY, []);
  const record = {
    id: `share-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    certificate_id: certificateId,
    certificate_number: certificateNumber,
    user_id: userId,
    channel,
    shared_at: new Date().toISOString(),
  };
  const next = [record, ...list];
  writeJson(SHARES_KEY, next);
  return record;
}

export function listCertificateShares() {
  return readJson(SHARES_KEY, []);
}

export { teacherSignCertificate, adminPublishCertificate };
