// src/services/__tests__/DualGateCertificateAndPdf.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import {
  evaluateCertificateEligibility,
  issueCertificateIfEligible,
  revokeCertificate,
  saveCertificateTemplateConfig,
  teacherSignCertificate,
} from '../certificateService';
import { signIn, resetAuthStoreForTests } from '../authService';
import { generateCertificatePdfBlob } from '../../utils/certificatePdfGenerator';
import * as playlistClient from '../playlistClient';
import * as dbClient from '../dbClient';
import { markPdfPageRead } from '../theaterSync';
import { recordCourseExamResult } from '../courseExamSampler';
import {
  createPracticalAssignment,
  submitPracticalAssignment,
  gradeAssignmentSubmission,
  resetPracticalAssignmentsForTests,
} from '../practicalAssignmentService';
import AdminCertificateSettings from '../../components/AdminCertificateSettings';
import CertificateVerifier from '../../components/CertificateVerifier';

describe('Dual-Gate Certificate Engine, High-DPI PDF, Admin Settings & Public Verification', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAuthStoreForTests();
    playlistClient.resetPlaylistStoreForTests?.();
    resetPracticalAssignmentsForTests();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('enforces strict Dual-Gate (Passive AND Active 100%) before auto-issuing and generates valid %PDF-1.4 binary', async () => {
    const sid = 'stu-dual-1';
    const plRes = await playlistClient.createPlaylist({
      title: 'Data Structures & Algorithms',
      description: 'Core DSA',
      userRole: 'teacher',
    });
    const courseId = plRes.playlist.id;

    // Attach 1 PDF (2 pages) + 1 Video + 1 Quiz + 1 Practical Assignment
    const matRes = await dbClient.saveCourseMaterial({
      title: 'DSA Notes',
      rawText: 'Trees and graphs.',
      pageCount: 2,
    });
    const lecRes = await playlistClient.addPlaylistItem({
      playlistId: courseId,
      code: '1.1',
      title: 'Trees & Traversals',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      userRole: 'teacher',
    });
    const itemId = lecRes.item.id;
    await playlistClient.attachExistingPdfToLecture({
      itemId,
      material: matRes.data,
      userRole: 'teacher',
    });
    const mcqs = [
      { id: 'q1', question: 'Q1?', options: ['A', 'B', 'C', 'D'], correctIndex: 0 },
    ];
    const asgn = createPracticalAssignment({
      courseId,
      moduleId: lecRes.item.moduleId,
      title: 'Implement BST',
      rubric: [{ id: 'r1', criterion: 'Correctness', maxPoints: 100 }],
    });

    // Gate Check 1: Finish ONLY Active work (Quiz 100% + Assignment 90%) while Passive (Video & PDF) is incomplete
    await playlistClient.submitLessonQuiz({
      studentId: sid,
      itemId,
      answers: { q1: 0 },
      mcqs,
    });
    const sub = submitPracticalAssignment({
      assignmentId: asgn.id,
      courseId,
      studentId: sid,
      submissionText: 'BST implementation',
    });
    gradeAssignmentSubmission({
      submissionId: sub.id,
      rubricScores: { r1: 90 },
      feedback: 'Great!',
    });

    const activeOnlyElig = evaluateCertificateEligibility(sid, courseId);
    expect(activeOnlyElig.isActiveComplete).toBe(true);
    expect(activeOnlyElig.isPassiveComplete).toBe(false);
    expect(activeOnlyElig.eligible).toBe(false);
    expect(activeOnlyElig.summaryText).toMatch(/Certificate Locked/i);

    const blockedRes = await issueCertificateIfEligible({
      userId: sid,
      studentName: 'Alex Liu',
      courseId,
      courseName: 'Data Structures & Algorithms',
    });
    expect(blockedRes.ok).toBe(false);

    // Gate Check 2: Complete Passive work too (Video completed + all 2 PDF pages read)
    await playlistClient.markLessonVideoCompleted({ studentId: sid, itemId });
    markPdfPageRead(matRes.data._id, 1, 2, sid);
    markPdfPageRead(matRes.data._id, 2, 2, sid);

    const passiveAndActiveElig = evaluateCertificateEligibility(sid, courseId);
    expect(passiveAndActiveElig.isPassiveComplete).toBe(true);
    expect(passiveAndActiveElig.isActiveComplete).toBe(true);
    expect(passiveAndActiveElig.isCourseExamPassed).toBe(false);
    expect(passiveAndActiveElig.eligible).toBe(false);

    // Gate Check 3: Pass Final Course Exam (>60%)
    recordCourseExamResult({
      studentId: sid,
      courseId,
      scorePercent: 85,
      correctCount: 17,
      totalQuestions: 20,
    });

    const bothElig = evaluateCertificateEligibility(sid, courseId);
    expect(bothElig.isPassiveComplete).toBe(true);
    expect(bothElig.isActiveComplete).toBe(true);
    expect(bothElig.isCourseExamPassed).toBe(true);
    expect(bothElig.eligible).toBe(true);

    const issuedRes = await issueCertificateIfEligible({
      userId: sid,
      studentName: 'Alex Liu',
      courseId,
      courseName: 'Data Structures & Algorithms',
      instructorName: 'Dr. Aris Thorne',
    });
    expect(issuedRes.ok).toBe(true);
    expect(issuedRes.certificate.status).toBe('pending_teacher_signoff');
    await signIn('aris.thorne@cognira.ai', 'Teacher@2026!');
    const cert = teacherSignCertificate({ certId: issuedRes.certificate.id });
    expect(cert.certificate_number).toMatch(/^CERT-\d{4}-\d{6}$/);
    expect(cert.student_name).toBe('Alex Liu');
    expect(cert.course_name).toBe('Data Structures & Algorithms');
    expect(cert.status).toBe('published');

    // Generate valid %PDF-1.4 binary blob
    const pdfBlob = await generateCertificatePdfBlob(cert);
    expect(pdfBlob.type).toBe('application/pdf');
    expect(pdfBlob.size).toBeGreaterThan(100);
    const pdfHeader = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).slice(0, 8));
      reader.readAsText(pdfBlob);
    });
    expect(pdfHeader.startsWith('%PDF-1.4')).toBe(true);
  });

  it('updates live template preview and automation settings when Admin toggles Certificate Fields', async () => {
    render(<AdminCertificateSettings users={[]} onNotify={vi.fn()} />);

    const gradeCheckbox = screen.getByLabelText('Grade / Score');
    const durationCheckbox = screen.getByLabelText('Course Duration');

    expect(screen.queryByText(/Grade:\s*94%/i)).not.toBeInTheDocument();
    fireEvent.click(gradeCheckbox);
    await waitFor(() => expect(durationCheckbox).toBeEnabled());
    fireEvent.click(durationCheckbox);

    expect(screen.getByText(/Grade:\s*94%/i)).toBeInTheDocument();
    expect(screen.getByText(/Duration:\s*12 hrs/i)).toBeInTheDocument();

    // Toggle automation
    const autoEmailToggle = screen.getByLabelText("Automatically send certificate to student's email");
    await waitFor(() => expect(autoEmailToggle).toBeEnabled());
    expect(autoEmailToggle).toBeChecked();
    fireEvent.click(autoEmailToggle);
    expect(autoEmailToggle).not.toBeChecked();
  });

  it('CertificateVerifier verifies issued certificates publicly and flags revoked certificates', async () => {
    saveCertificateTemplateConfig('__default__', { approvalMode: 'universal' });
    const issued = await issueCertificateIfEligible({
      userId: 'stu-pub-1',
      studentName: 'Maya Patel',
      courseId: 'pl_pub_1',
      courseName: 'System Design',
      instructorName: 'Prof. Lin',
      forceManual: true,
    });
    await signIn('aris.thorne@cognira.ai', 'Teacher@2026!');
    const certNum = teacherSignCertificate({ certId: issued.certificate.id }).certificate_number;

    const { rerender } = render(<CertificateVerifier certificateId={certNum} />);
    expect(screen.getByTestId('verify-status-authentic')).toBeInTheDocument();
    expect(screen.getByText('Maya Patel')).toBeInTheDocument();
    expect(screen.getByText('System Design')).toBeInTheDocument();

    // Revoke and re-render
    await revokeCertificate(issued.certificate.id);
    rerender(<CertificateVerifier certificateId={`${certNum} `} />);
    expect(screen.getByTestId('verify-status-invalid')).toBeInTheDocument();
  });
});
