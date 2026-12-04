// src/components/__tests__/QuizTelemetryIntegration.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import PlaylistTheater from '../PlaylistTheater';
import LecturePreviewModal from '../LecturePreviewModal';
import QuizAnalytics from '../student/QuizAnalytics';
import * as playlistClient from '../../services/playlistClient';
import * as dbClient from '../../services/dbClient';
import * as streakEngine from '../../services/streakEngine';
import { sanitizeStudyText } from '../../utils/sanitizeStudyText';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Unified Quiz Telemetry Pipeline & Sanitized MCQ Generation', () => {
  it('persists CourseTheater 6-MCQ attempt and immediately updates QuizAnalytics, Theater mastery badge, Flashcards, and Streak', async () => {
    const store = playlistClient.listTeacherPlaylists();
    const courseId = store.playlists[0].id;
    const lec = store.items[1];
    const lecId = lec.id || lec._id;

    // Ensure lecture has 6 MCQs
    await playlistClient.generateLectureMcqBank({
      itemId: lecId,
      notesText: 'Hash tables provide O(1) average lookup.',
      userRole: 'teacher',
    });

    render(
      <PlaylistTheater
        playlistId={courseId}
        initialItemId={lecId}
        studentId="stu-int-1"
        onBackToDashboard={vi.fn()}
      />
    );

    // Launch Related Test -> unified FullViewQuizArena
    fireEvent.click(screen.getByRole('button', { name: /Related Test/i }));
    await waitFor(() => {
      expect(screen.getByTestId('theater-fullview-quiz')).toBeInTheDocument();
    });

    const updatedLec = playlistClient
      .listTeacherPlaylists()
      .items.find((it) => (it.id || it._id) === lecId);
    const correctTexts = new Set(
      (updatedLec?.cached_mcqs || []).map(
        (m) => m.options?.[m.correctIndex ?? m.correct_index ?? 1]
      )
    );

    // Answer all but 1 correctly across the one-by-one card arena (>60% Mastered)
    const counterText = screen.getByTestId('quiz-question-counter').textContent || '';
    const totalMatch = counterText.match(/of\s+(\d+)/i);
    const totalQuestions = totalMatch ? Number(totalMatch[1]) : 6;

    for (let q = 0; q < totalQuestions; q++) {
      const group = screen.getAllByRole('button', { name: /^[A-D]\./ });
      const isMatch = (btn) =>
        Array.from(correctTexts).some((txt) => btn.textContent.includes(txt));
      const targetBtn =
        q < totalQuestions - 1
          ? group.find(isMatch) || group[0]
          : group.find((b) => !isMatch(b)) || group[0];
      fireEvent.click(targetBtn);
      if (q < totalQuestions - 1) {
        fireEvent.click(screen.getByRole('button', { name: /Next Question/i }));
      }
    }

    fireEvent.click(screen.getByRole('button', { name: /Finish & View Report/i }));

    await waitFor(() => {
      expect(screen.getByTestId('quiz-result-report')).toBeInTheDocument();
      expect(screen.getByTestId('quiz-result-status-pill')).toHaveTextContent('Passed');
    });

    // Return to lecture -> Curriculum Accordion updates to Mastered (>60%)
    fireEvent.click(screen.getByRole('button', { name: /Continue Learning/i }));
    await waitFor(() => {
      expect(screen.getByText(/Mastered \(>60%\)/i)).toBeInTheDocument();
    });

    // Downstream 1 & 2: QuizAnalytics renders the recorded attempt, charts, and focus region
    const attempts = dbClient.getCachedQuizAttempts('stu-int-1');
    expect(attempts.length).toBeGreaterThanOrEqual(1);
    render(<QuizAnalytics attempts={attempts} />);
    expect(screen.getByTestId('quiz-analytics-dashboard')).toBeInTheDocument();
    expect(screen.getByTestId('performance-progression-chart')).toBeInTheDocument();
    expect(screen.getByTestId('mastery-donut-chart')).toBeInTheDocument();

    // Downstream 3: Deduplicated flashcard generated for missed concept
    const cards = dbClient.getCachedFlashcards('stu-int-1');
    expect(cards.length).toBeGreaterThanOrEqual(1);

    // Downstream 4: Streak engine recorded today's activity
    const streak = streakEngine.calculateStreakStats({
      quizAttempts: attempts,
      activityTimestamps: streakEngine.getStoredActivityTimestamps('stu-int-1'),
    });
    expect(streak.currentStreak).toBeGreaterThanOrEqual(1);
  });

  it('strips PDF copyright disclaimers and never emits (Case 1) boilerplate in generated MCQs', async () => {
    const dirty =
      'This is an unofficial free book created for educational purposes. All trademarks and registered trademarks are the property of their respective owners. Stack Overflow contributors. ...... Section 12.2: Sorting (Case 1) Merge sort runs in O(n log n).';
    const cleaned = sanitizeStudyText(dirty);
    expect(cleaned).not.toMatch(/unofficial free book/i);
    expect(cleaned).not.toMatch(/trademarks/i);
    expect(cleaned).not.toMatch(/Stack Overflow/i);
    expect(cleaned).not.toMatch(/Case 1/i);
    expect(cleaned).toContain('Merge sort runs in O(n log n).');

    const store = playlistClient.listTeacherPlaylists();
    const lecId = store.items[0].id || store.items[0]._id;
    const res = await playlistClient.generateLectureMcqBank({
      itemId: lecId,
      notesText: dirty,
      userRole: 'teacher',
    });
    expect(res.mcqs.length).toBeGreaterThanOrEqual(18);
    for (const q of res.mcqs) {
      expect(q.question).not.toMatch(/\(Case \d+\)/i);
      expect(q.question).not.toMatch(/unofficial free book/i);
    }
  });

  it('runs LecturePreviewModal FullViewQuizArena in preview mode with zero writes to student analytics or streak', async () => {
    const attemptsBefore = dbClient.getCachedQuizAttempts('teacher-preview-readonly');
    const cardsBefore = dbClient.getCachedFlashcards('teacher-preview-readonly');

    const pool = Array.from({ length: 6 }, (_, i) => ({
      id: `pmcq-${i + 1}`,
      question: `Preview Scenario ${i + 1}?`,
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 1,
      explanation: 'Conceptual explanation.',
    }));

    render(
      <LecturePreviewModal
        isOpen={true}
        onClose={vi.fn()}
        lecture={{
          id: 'lec-preview-iso',
          code: '1.1',
          title: 'Binary Trees',
          cached_mcqs: pool,
        }}
        initialTab="quiz"
      />
    );

    expect(screen.getByText(/Teacher Quiz Preview/i)).toBeInTheDocument();
    const optionButtons = screen.getAllByRole('button', { name: /^[A-D]\./ });
    fireEvent.click(optionButtons[1]);
    fireEvent.click(screen.getByRole('button', { name: /Finish & View Report/i }));

    await waitFor(() => {
      expect(screen.getByText(/Preview Mode \(Not Recorded\)/i)).toBeInTheDocument();
    });
    expect(dbClient.getCachedQuizAttempts('teacher-preview-readonly')).toEqual(attemptsBefore);
    expect(dbClient.getCachedFlashcards('teacher-preview-readonly')).toEqual(cardsBefore);
  });
});
