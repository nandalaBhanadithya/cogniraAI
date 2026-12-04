// src/components/__tests__/CertificateFlow.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import CourseCompletionModal from '../CourseCompletionModal';
import PlaylistTheater from '../PlaylistTheater';
import StudentWorkspace from '../StudentWorkspace';
import AdminOps from '../AdminOps';
import * as playlistClient from '../../services/playlistClient';
import * as assignmentService from '../../services/assignmentService';
import * as authService from '../../services/authService';
import * as dbClient from '../../services/dbClient';
import { markPdfPageRead } from '../../services/theaterSync';
import { recordCourseExamResult } from '../../services/courseExamSampler';

describe('Multi-Render & State-Transition React Rules of Hooks Regression Tests', () => {
  beforeEach(() => {
    localStorage.clear();
    playlistClient.resetPlaylistStoreForTests?.();
    authService.resetAuthStoreForTests?.();
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('CourseCompletionModal transitions cleanly from closed (isOpen=false) to open (isOpen=true) without hook count mismatch', () => {
    const mockCert = {
      id: 'cert-hook-1',
      certificate_number: 'DSA-2026-12345',
      student_name: 'Alex Liu',
      course_name: 'Algorithms',
      instructor_name: 'Dr. Thorne',
      completion_date: new Date().toISOString(),
      status: 'issued',
    };

    const { rerender } = render(
      <CourseCompletionModal isOpen={false} onClose={vi.fn()} certificate={null} />
    );
    expect(screen.queryByTestId('course-completion-modal')).not.toBeInTheDocument();

    rerender(
      <CourseCompletionModal isOpen={true} onClose={vi.fn()} certificate={mockCert} />
    );
    expect(screen.getByTestId('course-completion-modal')).toBeInTheDocument();
    expect(screen.getByText('Course Completed!')).toBeInTheDocument();

    rerender(
      <CourseCompletionModal
        isOpen={true}
        onClose={vi.fn()}
        certificate={mockCert}
        initialView="preview"
      />
    );
    expect(screen.getByTestId('a4-certificate-surface')).toBeInTheDocument();
  });

  it('PlaylistTheater transitions cleanly from incomplete Dual-Gate state to completed auto-issuance across rerenders', async () => {
    const sid = 'stu-hooks-theater';
    const plRes = await playlistClient.createPlaylist({
      title: 'Hook Safety Course',
      description: 'Testing hook order',
      userRole: 'teacher',
    });
    const courseId = plRes.playlist.id;
    const matRes = await dbClient.saveCourseMaterial({
      title: 'Hooks PDF',
      rawText: 'Rules of hooks.',
      pageCount: 1,
    });
    const lecRes = await playlistClient.addPlaylistItem({
      playlistId: courseId,
      code: '1.1',
      title: 'Unconditional Hooks',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      userRole: 'teacher',
    });
    const itemId = lecRes.item.id;
    await playlistClient.attachExistingPdfToLecture({
      itemId,
      material: matRes.data,
      userRole: 'teacher',
    });

    const { rerender } = render(
      <PlaylistTheater playlistId={courseId} studentId={sid} />
    );
    expect(screen.getByTestId('theater-certificate-locked')).toBeInTheDocument();

    // Complete Passive + Active + Final Course Exam (3-Gate)
    await playlistClient.markLessonVideoCompleted({ studentId: sid, itemId });
    markPdfPageRead(matRes.data._id, 1, 1, sid);
    await playlistClient.submitLessonQuiz({
      studentId: sid,
      itemId,
      answers: { q1: 0 },
      mcqs: [{ id: 'q1', question: 'Q1?', options: ['A', 'B', 'C', 'D'], correctIndex: 0 }],
    });
    recordCourseExamResult({
      studentId: sid,
      courseId,
      scorePercent: 85,
      correctCount: 17,
      totalQuestions: 20,
    });

    rerender(<PlaylistTheater playlistId={courseId} studentId={sid} key="rerender-same-props" />);
    await waitFor(() => {
      expect(screen.getByTestId('theater-certificate-unlocked')).toBeInTheDocument();
    });
  });

  it('StudentWorkspace and AdminOps switch across all tabs cleanly without hook count errors', async () => {
    const { rerender } = render(
      <StudentWorkspace
        studentId="stu-tab-hooks"
        studentName="Alex"
        requestedView={{ tab: 'overview', nonce: 1 }}
      />
    );

    rerender(
      <StudentWorkspace
        studentId="stu-tab-hooks"
        studentName="Alex"
        requestedView={{ tab: 'playlists', nonce: 2 }}
      />
    );
    rerender(
      <StudentWorkspace
        studentId="stu-tab-hooks"
        studentName="Alex"
        requestedView={{ tab: 'certificates', nonce: 3 }}
      />
    );
    expect(screen.getByTestId('student-certificates-view')).toBeInTheDocument();
    cleanup();

    await authService.signIn('admin@cognira.ai', 'Admin@2026!');
    render(<AdminOps />);
    fireEvent.click(screen.getByRole('button', { name: /Certificates/i }));
    expect(screen.getByTestId('admin-certificate-settings')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Users/i }));
    expect(screen.queryByTestId('admin-certificate-settings')).not.toBeInTheDocument();
  });
});
