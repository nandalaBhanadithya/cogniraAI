// src/components/__tests__/EnterpriseUpgradeSuite.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { parseCsvText, parseXlsxBuffer } from '../../utils/spreadsheetParser';
import {
  resetAuthStoreForTests,
  signIn,
  requestEmailOtp,
  verifyEmailOtp,
  requestPasswordReset,
  approvePasswordReset,
  createUserWithTempPassword,
  promoteUserRole,
  listAdminAuditLogs,
  touchLastActive,
  checkInactivityExpired,
  INACTIVITY_TIMEOUT_MS,
} from '../../services/authService';
import sendEmailHandler from '../../../netlify/functions/send-email.js';
import {
  resetGovernanceStoreForTests,
  saveCertificateTemplate,
  issueOrEvaluateCourseCertificate,
  teacherSignCertificate,
  adminBulkPublishCertificates,
  setTeacherTemporaryDoubtPause,
  requestPermanentDoubtDisable,
  adminApprovePermanentDoubtDisable,
  sendDoubtMessage,
  listAdminAlerts,
} from '../../services/governanceService';
import {
  computeQuestionsPerQuiz,
  MAX_QUIZ_ATTEMPTS,
  getQuizAttemptsUsed,
  incrementQuizAttempt,
  canAttemptQuiz,
} from '../../services/quizSampler';
import QuizAnalytics from '../student/QuizAnalytics';
import CohortStandingsCard from '../student/CohortStandingsCard';
import FullViewQuizArena from '../student/FullViewQuizArena';

// Helper to build a minimal valid stored-method (method 0) ZIP buffer for .xlsx tests
function buildMinimalZipBuffer(filesMap) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, content] of Object.entries(filesMap)) {
    const nameBytes = encoder.encode(name);
    const dataBytes = encoder.encode(content);

    const lh = new Uint8Array(30 + nameBytes.length);
    const lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true);
    lhv.setUint16(4, 20, true);
    lhv.setUint16(8, 0, true); // stored
    lhv.setUint32(18, dataBytes.length, true);
    lhv.setUint32(22, dataBytes.length, true);
    lhv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    const ch = new Uint8Array(46 + nameBytes.length);
    const chv = new DataView(ch.buffer);
    chv.setUint32(0, 0x02014b50, true);
    chv.setUint16(4, 20, true);
    chv.setUint16(6, 20, true);
    chv.setUint16(10, 0, true); // stored
    chv.setUint32(20, dataBytes.length, true);
    chv.setUint32(24, dataBytes.length, true);
    chv.setUint16(28, nameBytes.length, true);
    chv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    localParts.push(lh, dataBytes);
    centralParts.push(ch);
    offset += lh.length + dataBytes.length;
  }

  const cdSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out.buffer;
}

let capturedServerEmails = [];

beforeEach(() => {
  localStorage.clear();
  capturedServerEmails = [];
  process.env.EMAIL_WEBHOOK_URL = 'https://mock-relay.local/send';
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
    if (String(url).includes('send-email')) {
      const req = new Request('https://localhost/.netlify/functions/send-email', {
        method: opts?.method || 'POST',
        headers: opts?.headers || { 'Content-Type': 'application/json' },
        body: opts?.body,
      });
      return sendEmailHandler(req);
    }
    if (String(url).includes('mock-relay.local')) {
      capturedServerEmails.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ ok: true, id: `msg-${capturedServerEmails.length}` }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  resetAuthStoreForTests();
  resetGovernanceStoreForTests();
});

afterEach(() => {
  delete process.env.EMAIL_WEBHOOK_URL;
  cleanup();
  vi.restoreAllMocks();
});

describe('1. Auth, CSV/XLSX Onboarding, Email OTP, Admin Reset & 60h Auto-Logout', () => {
  it('parses CSV and zero-dependency XLSX files cleanly', async () => {
    const csvRows = parseCsvText('name,email,role,courseCode\nMaya Patel,maya@cognira.ai,student,pl_py_01\nBad Row,not-an-email,student,pl_py_01');
    expect(csvRows).toHaveLength(2);
    expect(csvRows[0]).toMatchObject({ name: 'Maya Patel', email: 'maya@cognira.ai', role: 'student', courseCode: 'pl_py_01', valid: true });
    expect(csvRows[1].valid).toBe(false);

    const xlsxBuf = buildMinimalZipBuffer({
      'xl/sharedStrings.xml': '<sst><si><t>name</t></si><si><t>email</t></si><si><t>role</t></si><si><t>courseCode</t></si><si><t>Jordan</t></si><si><t>jordan@cognira.ai</t></si><si><t>teacher</t></si><si><t>CS101</t></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row><row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2" t="s"><v>7</v></c></row></sheetData></worksheet>',
    });
    const xlsxRows = await parseXlsxBuffer(xlsxBuf);
    expect(xlsxRows).toHaveLength(1);
    expect(xlsxRows[0]).toMatchObject({ name: 'Jordan', email: 'jordan@cognira.ai', role: 'teacher', courseCode: 'CS101', valid: true });
  });

  it('enforces Email OTP, Admin-approved temp password reset, mustChangePassword, and 60h auto-logout', async () => {
    // Email OTP flow via real send-email.js HMAC challenge
    const otpReq = await requestEmailOtp('alex.liu@cognira.ai', 1000);
    expect(otpReq.ok).toBe(true);
    expect(otpReq.challengeToken).toBeTruthy();
    const sentText = capturedServerEmails[capturedServerEmails.length - 1]?.text || '';
    const code = sentText.match(/\b(\d{6})\b/)?.[1];
    expect(code).toMatch(/^\d{6}$/);

    const expired = await verifyEmailOtp('alex.liu@cognira.ai', code, Date.now() + 11 * 60 * 1000);
    expect(expired.ok).toBe(false);

    const otpReq2 = await requestEmailOtp('alex.liu@cognira.ai');
    expect(otpReq2.ok).toBe(true);
    const sentText2 = capturedServerEmails[capturedServerEmails.length - 1]?.text || '';
    const code2 = sentText2.match(/\b(\d{6})\b/)?.[1];
    const verified = await verifyEmailOtp('alex.liu@cognira.ai', code2, Date.now());
    expect(verified.ok).toBe(true);

    // 60h inactivity auto-logout
    touchLastActive(1000);
    const stillValid = checkInactivityExpired(1000 + INACTIVITY_TIMEOUT_MS - 1000);
    expect(stillValid.expired).toBe(false);
    const expiredRes = checkInactivityExpired(1000 + INACTIVITY_TIMEOUT_MS + 1000);
    expect(expiredRes.expired).toBe(true);
    expect(expiredRes.message).toMatch(/inactivity/i);

    // Admin-approved password reset -> mustChangePassword
    await signIn('admin@cognira.ai', 'Admin@2026!');
    const resetReq = await requestPasswordReset('alex.liu@cognira.ai');
    expect(resetReq.ok).toBe(true);
    const approved = await approvePasswordReset(resetReq.request.id, 'TempReset#99');
    expect(approved.ok).toBe(true);

    const tempLogin = await signIn('alex.liu@cognira.ai', 'TempReset#99');
    expect(tempLogin.gate).toBe('must_change_password');
  });
});

describe('2. Co-Admin Audit Logs, Two-Track Certificates & Doubt Chat Governance', () => {
  it('logs Co-Admin actions, runs cohort vs universal certificates, and triggers Admin alert on locked doubt re-enable', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');
    const coRes = await createUserWithTempPassword({
      name: 'CoAdmin Pat',
      email: 'pat.coadmin@cognira.ai',
      role: 'co_admin',
      tempPassword: 'TempCoAdmin#1',
    });
    expect(coRes.ok).toBe(true);
    expect(coRes.user.role).toBe('co_admin');

    await promoteUserRole(coRes.user.id, 'teacher');
    const logs = listAdminAuditLogs();
    expect(logs.some((l) => l.action === 'CREATE_USER')).toBe(true);
    expect(logs.some((l) => l.action === 'CHANGE_USER_ROLE')).toBe(true);

    // Cohort certificate -> pending_teacher_signature -> teacherSignCertificate -> published
    saveCertificateTemplate({ courseId: 'c-cohort', courseTitle: 'Cohort ML', mode: 'cohort' });
    const cohortCert = issueOrEvaluateCourseCertificate({
      studentId: 'stu-1',
      studentName: 'Alex Liu',
      courseId: 'c-cohort',
      courseTitle: 'Cohort ML',
      activeLearningPct: 85,
    });
    expect(cohortCert.status).toBe('pending_teacher_signature');
    const signed = teacherSignCertificate({
      certId: cohortCert.id,
      teacherId: 't-1',
      teacherName: 'Dr. Aris Thorne',
      signatureText: 'Dr. Aris Thorne',
    });
    expect(signed.status).toBe('published');

    // Universal certificate -> bulk publish
    saveCertificateTemplate({ courseId: 'c-univ', courseTitle: 'Public Python', mode: 'universal' });
    const univCert = issueOrEvaluateCourseCertificate({
      studentId: 'stu-2',
      studentName: 'Sam',
      courseId: 'c-univ',
      courseTitle: 'Public Python',
      activeLearningPct: 90,
    });
    expect(univCert.status).toBe('pending_admin_validation');
    const bulkRes = adminBulkPublishCertificates([univCert.id]);
    expect(bulkRes.find((c) => c.id === univCert.id).status).toBe('published');

    // Doubt Chat: Temp pause -> block; Permanent lock -> Admin approval -> Re-enable triggers Admin alert
    await setTeacherTemporaryDoubtPause({ courseId: 'c-cohort', courseTitle: 'Cohort ML', paused: true });
    const blockedTemp = sendDoubtMessage({ courseId: 'c-cohort', studentId: 'stu-1', senderRole: 'student', text: 'Help?' });
    expect(blockedTemp.ok).toBe(false);
    expect(blockedTemp.error).toMatch(/temporarily unavailable/i);

    requestPermanentDoubtDisable({ courseId: 'c-cohort', courseTitle: 'Cohort ML', teacherName: 'Dr. Aris Thorne' });
    adminApprovePermanentDoubtDisable({ courseId: 'c-cohort', approved: true });
    await setTeacherTemporaryDoubtPause({ courseId: 'c-cohort', courseTitle: 'Cohort ML', teacherName: 'Dr. Aris Thorne', paused: false });
    const alerts = listAdminAlerts();
    expect(alerts.some((a) => a.type === 'doubt_chat_reenabled')).toBe(true);
  });
});

describe('3. Dynamic Quiz Scaling, 4-Attempt Cap, QuizAnalytics & Positive-Only Consistency Badge', () => {
  it('computes Math.min(21, Math.floor(N / 4)), enforces 4 attempts, hydrates QuizAnalytics, and hides negative consistency', () => {
    expect(computeQuestionsPerQuiz(40, 4)).toBe(10);
    expect(computeQuestionsPerQuiz(120, 4)).toBe(21);
    expect(computeQuestionsPerQuiz(3, 4)).toBe(1);

    // 4-attempt cap
    const qKey = 'course-x::lec-1';
    const clock = vi.spyOn(Date, 'now');
    const now = Date.now();
    try {
      for (let i = 0; i < MAX_QUIZ_ATTEMPTS; i++) {
        clock.mockReturnValue(now - (MAX_QUIZ_ATTEMPTS - 1 - i) * 3_600_000);
        expect(canAttemptQuiz('stu-cap', qKey)).toBe(true);
        incrementQuizAttempt('stu-cap', qKey);
      }
    } finally {
      clock.mockRestore();
    }
    expect(getQuizAttemptsUsed('stu-cap', qKey)).toBe(4);
    expect(canAttemptQuiz('stu-cap', qKey)).toBe(false);

    render(
      <FullViewQuizArena
        userId="stu-cap"
        courseId="course-x"
        lectureId="lec-1"
        topicTitle="Distributed Systems"
        questions={[{ id: 'q1', question: 'Q1?', options: ['A', 'B'], correctIndex: 0 }]}
      />
    );
    expect(screen.getByTestId('quiz-attempt-limit-reached')).toBeInTheDocument();

    // QuizAnalytics with score_percentage
    render(
      <QuizAnalytics
        attempts={[
          { id: 'a1', score_percentage: 85, createdAt: new Date().toISOString() },
        ]}
      />
    );
    expect(screen.getByTestId('quiz-analytics-dashboard')).toBeInTheDocument();
    expect(screen.getAllByText('85%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Avg Rating: 8\.5 \/ 10/i)).toBeInTheDocument();

    // Consistency badge: positive-only (renders on steady activity, nothing when irregular)
    const { rerender } = render(
      <CohortStandingsCard streakDays={3} longestStreak={3} consistency30dPct={35} personalBestScore={88} />
    );
    expect(screen.getByTestId('consistent-learner-badge')).toHaveTextContent('Consistent Learner');

    rerender(
      <CohortStandingsCard streakDays={0} longestStreak={0} consistency30dPct={0} personalBestScore={50} />
    );
    expect(screen.queryByTestId('consistent-learner-badge')).not.toBeInTheDocument();
  });
});
