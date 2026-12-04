import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import CourseExamModal from '../CourseExamModal';
import FullViewQuizArena from '../student/FullViewQuizArena';
import { buildProportionalCourseExam, recordCourseExamResult } from '../../services/courseExamSampler';
import {
  evaluateCertificateEligibility,
  issueCertificateIfEligible,
} from '../../services/certificateService';
import * as playlistClient from '../../services/playlistClient';
import * as dbClient from '../../services/dbClient';

describe('3-Gate Certificate Eligibility, Proportional Course Exam & Course Exam Studio', () => {
  beforeEach(() => {
    localStorage.clear();
    playlistClient.resetPlaylistStoreForTests?.();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it('samples 30 MCQs balanced proportionately (10 per module) for a 15-video course across 3 modules', async () => {
    const plRes = await playlistClient.createPlaylist({
      title: 'Algorithms & Systems',
      description: '15-video course',
      userRole: 'teacher',
    });
    const courseId = plRes.playlist.id;

    const m1 = (await playlistClient.createMainModule({ playlistId: courseId, title: 'Introduction', userRole: 'teacher' })).module;
    const m2 = (await playlistClient.createMainModule({ playlistId: courseId, title: 'Bit Manipulation', userRole: 'teacher' })).module;
    const m3 = (await playlistClient.createMainModule({ playlistId: courseId, title: 'Trees & Graphs', userRole: 'teacher' })).module;
    const mods = [m1, m2, m3];

    // Create 15 lecture videos (5 per module), each with 3 unique MCQs (45 total pool)
    for (let i = 0; i < 15; i += 1) {
      const mod = mods[Math.floor(i / 5)];
      const lec = await playlistClient.addPlaylistItem({
        playlistId: courseId,
        moduleId: mod.id,
        title: `Lecture ${i + 1}`,
        videoUrl: `https://www.youtube.com/watch?v=vid${i}`,
        userRole: 'teacher',
      });
      const mcqs = [1, 2, 3].map((k) => ({
        id: `q-${i}-${k}`,
        question: `Module ${mod.title} Lec ${i + 1} Question ${k}?`,
        options: ['Opt A', 'Opt B', 'Opt C', 'Opt D'],
        correctIndex: 0,
      }));
      await playlistClient.updateLectureItem({
        itemId: lec.item.id,
        cached_mcqs: mcqs,
        userRole: 'teacher',
      });
    }

    const sampled = buildProportionalCourseExam(courseId);
    expect(sampled.lectureVideoCount).toBe(15);
    expect(sampled.targetCount).toBe(30);
    expect(sampled.questions).toHaveLength(30);
    expect(sampled.moduleBreakdown).toHaveLength(3);
    sampled.moduleBreakdown.forEach((b) => {
      expect(b.selectedCount).toBe(10);
    });
  });

  it('runs FullViewQuizArena in course_exam mode with 45:00 countdown, immediate explanation reveal, and auto-submit at 00:00', async () => {
    vi.useFakeTimers();

    const examQuestions = [
      {
        id: 'ce-1',
        question: 'What is the time complexity of heapify?',
        options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
        correctIndex: 2,
        conceptTag: 'Heaps',
        explanation: 'Bottom-up buildHeap runs in linear O(n) time.',
      },
      {
        id: 'ce-2',
        question: 'Which traversal yields sorted order in a BST?',
        options: ['Preorder', 'Inorder', 'Postorder', 'Level-order'],
        correctIndex: 1,
        conceptTag: 'BST',
        explanation: 'Inorder visits Left -> Root -> Right.',
      },
    ];

    render(
      <FullViewQuizArena
        userId="stu-exam-timer"
        courseId="course-exam-1"
        lectureId="course-exam-course-exam-1"
        topicTitle="Algorithms — Final Comprehensive Exam"
        questions={examQuestions}
        mode="course_exam"
        timeLimitMinutes={45}
      />
    );

    expect(screen.getByTestId('course-exam-countdown')).toHaveTextContent('45:00');

    // Immediate answer reveal + View Explanation
    fireEvent.click(screen.getByRole('button', { name: /C\.\s*O\(n\)/i }));
    expect(screen.getByText('✓ Correct Answer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /View Explanation/i }));
    expect(screen.getByTestId('question-explanation-box')).toHaveTextContent(
      'Bottom-up buildHeap runs in linear O(n) time.'
    );

    // Advance fake timers by full 45 minutes -> auto-submits at 00:00
    await act(async () => {
      vi.advanceTimersByTime(45 * 60 * 1000 + 1000);
    });

    expect(screen.getByTestId('quiz-result-report')).toBeInTheDocument();
  });

  it('enforces 3-Gate Certificate Eligibility (Passive >=75%, Active 100%, Course Exam >60%) with idempotent single issuance', async () => {
    const sid = 'stu-3gate';
    const plRes = await playlistClient.createPlaylist({
      title: '3-Gate Course',
      description: 'Verification',
      userRole: 'teacher',
    });
    const courseId = plRes.playlist.id;

    // 1 video + 2 quizzes
    const lec1 = await playlistClient.addPlaylistItem({
      playlistId: courseId,
      title: 'Lesson 1',
      videoUrl: 'https://www.youtube.com/watch?v=abc',
      userRole: 'teacher',
    });
    const lec2 = await playlistClient.addPlaylistItem({
      playlistId: courseId,
      title: 'Lesson 2',
      userRole: 'teacher',
    });
    const q1 = [{ id: 'q1', question: 'Q1?', options: ['A', 'B', 'C', 'D'], correctIndex: 0 }];
    const q2 = [{ id: 'q2', question: 'Q2?', options: ['A', 'B', 'C', 'D'], correctIndex: 0 }];
    await playlistClient.updateLectureItem({ itemId: lec1.item.id, cached_mcqs: q1, userRole: 'teacher' });
    await playlistClient.updateLectureItem({ itemId: lec2.item.id, cached_mcqs: q2, userRole: 'teacher' });

    // Gate 1 check: watched_pct = 74% (below 75%), Active 100% (pass both), Course Exam passed
    // Test Active incomplete first: pass only lec1, leave lec2 unattempted, set watched_pct = 75%
    await playlistClient.markLessonVideoCompleted({ itemId: lec1.item.id, studentId: sid, watchedPct: 75 });
    await playlistClient.submitLessonQuiz({ studentId: sid, itemId: lec1.item.id, answers: { q1: 0 }, mcqs: q1 });
    recordCourseExamResult({ studentId: sid, courseId, scorePercent: 90, correctCount: 9, totalQuestions: 10 });

    const activeIncomplete = evaluateCertificateEligibility(sid, courseId);
    expect(activeIncomplete.isPassiveComplete).toBe(true);
    expect(activeIncomplete.isActiveComplete).toBe(false);
    expect(activeIncomplete.eligible).toBe(false);

    // Now pass lec2 (Active 100%), but drop watched_pct to 74% -> Passive gate blocks
    await playlistClient.submitLessonQuiz({ studentId: sid, itemId: lec2.item.id, answers: { q2: 0 }, mcqs: q2 });
    await playlistClient.markLessonVideoCompleted({ itemId: lec1.item.id, studentId: sid, watchedPct: 74 });

    const at74 = evaluateCertificateEligibility(sid, courseId);
    expect(at74.passivePercent).toBe(74);
    expect(at74.isPassiveComplete).toBe(false);
    expect(at74.isActiveComplete).toBe(true);
    expect(at74.eligible).toBe(false);

    // Raise watched_pct to 80%, but reset Course Exam -> Gate 3 blocks
    await playlistClient.markLessonVideoCompleted({ itemId: lec1.item.id, studentId: sid, watchedPct: 80 });
    localStorage.removeItem('cogniraai_course_exam_results_v1');
    const examMissing = evaluateCertificateEligibility(sid, courseId);
    expect(examMissing.isPassiveComplete).toBe(true);
    expect(examMissing.isActiveComplete).toBe(true);
    expect(examMissing.isCourseExamPassed).toBe(false);
    expect(examMissing.eligible).toBe(false);

    // Pass Final Course Exam (>60%) -> eligible & idempotent single issuance
    recordCourseExamResult({ studentId: sid, courseId, scorePercent: 85, correctCount: 17, totalQuestions: 20 });
    const ready = evaluateCertificateEligibility(sid, courseId);
    expect(ready.eligible).toBe(true);

    const firstIssue = await issueCertificateIfEligible({
      userId: sid,
      studentName: 'Alex Liu',
      courseId,
      courseName: '3-Gate Course',
    });
    expect(firstIssue.ok).toBe(true);
    expect(firstIssue.alreadyIssued).toBeFalsy();

    const secondIssue = await issueCertificateIfEligible({
      userId: sid,
      studentName: 'Alex Liu',
      courseId,
      courseName: '3-Gate Course',
    });
    expect(secondIssue.ok).toBe(true);
    expect(secondIssue.alreadyIssued).toBe(true);
    expect(secondIssue.certificate.id).toBe(firstIssue.certificate.id);
  });

  it('allows faculty to aggregate, generate from course material, add custom exam MCQs, and rerender CourseExamModal with zero hook errors', async () => {
    const plRes = await playlistClient.createPlaylist({
      title: 'System Design',
      description: 'Distributed systems',
      userRole: 'teacher',
    });
    const course = plRes.playlist;
    await dbClient.saveCourseMaterial({
      title: 'Caching Notes',
      rawText: 'Consistent hashing minimizes key remapping when nodes join or leave.',
      pageCount: 2,
    });

    const { rerender } = render(
      <CourseExamModal isOpen={true} onClose={vi.fn()} course={course} />
    );

    expect(screen.getByTestId('course-exam-modal')).toBeInTheDocument();

    // Generate from Course Lecture Material
    fireEvent.click(screen.getByRole('button', { name: /Generate from Course Lecture Material/i }));
    await waitFor(() => {
      expect(screen.getByText(/Generated \d+ exam MCQs from course material\./i)).toBeInTheDocument();
    });

    // Add Custom Exam Question
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Custom Exam Question/i }));
    fireEvent.change(screen.getByPlaceholderText(/Enter exam question prompt/i), {
      target: { value: 'What does CAP theorem state?' },
    });
    fireEvent.change(screen.getByPlaceholderText('Option A'), { target: { value: 'Consistency, Availability, Partition Tolerance' } });
    fireEvent.change(screen.getByPlaceholderText('Option B'), { target: { value: 'Cache, API, Proxy' } });
    fireEvent.change(screen.getByPlaceholderText('Option C'), { target: { value: 'Compute, Auth, Persistence' } });
    fireEvent.change(screen.getByPlaceholderText('Option D'), { target: { value: 'None of the above' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Exam Question/i }));

    expect(screen.getByText('What does CAP theorem state?')).toBeInTheDocument();

    // Rerender closed -> open -> closed without hook errors
    rerender(<CourseExamModal isOpen={false} onClose={vi.fn()} course={course} />);
    rerender(<CourseExamModal isOpen={true} onClose={vi.fn()} course={course} />);
    expect(screen.getByTestId('course-exam-modal')).toBeInTheDocument();
  });
});
