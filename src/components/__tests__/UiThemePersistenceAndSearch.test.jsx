import React, { useState } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import PlaylistTheater from '../PlaylistTheater';
import QuizAnalytics from '../student/QuizAnalytics';
import Navbar from '../Navbar';
import { saveQuizAttempt, saveCourseMaterial } from '../../services/dbClient';

describe('UI Theme Parity, Exclusive Tabs, Analytics Persistence & Search/Notifications', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('keeps Course Outline available when opening the AI Tutor with Dark/Light theme classes', () => {
    render(<PlaylistTheater studentId="stu-tab-test" />);

    // Default Curriculum tab shows Lecture Curriculum, without Saved Notes stacked above
    expect(screen.getByRole('heading', { name: 'Course Outline' })).toBeInTheDocument();
    expect(screen.queryByText(/Saved Notes \(/i)).not.toBeInTheDocument();

    // Switching to AI Tutor hides Lecture Curriculum & Saved Notes completely
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI Tutor' }));
    expect(screen.getByTestId('course-socratic-tutor')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Course outline' })).toBeInTheDocument();
    expect(screen.queryByText(/Saved Notes \(/i)).not.toBeInTheDocument();

    const outlineButton = screen.getByRole('button', { name: 'Course Outline' });
    fireEvent.click(outlineButton);
    expect(outlineButton).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(screen.getByRole('complementary', { name: 'Course outline' }), { key: 'Escape' });
    expect(outlineButton).toHaveAttribute('aria-expanded', 'false');

    // Theme parity: both Light surface (bg-white) and Dark surface (dark:bg-slate-900/90) classes are present
    const tutorCard = screen.getByTestId('course-socratic-tutor');
    expect(tutorCard.className).toContain('bg-white');
    expect(tutorCard.className).toContain('dark:bg-slate-900/90');
  });

  it('QuizAnalytics persists recorded attempts across simulated page reloads and uses dynamic empty copy', async () => {
    // Save an attempt for student 'stu-persist-1'
    await saveQuizAttempt({
      studentId: 'stu-persist-1',
      quizId: 'quiz-alg-1',
      playlistId: 'pl-alg',
      scorePct: 84,
      answersTelemetry: {},
      aiDiagnosis: {
        quizTitle: 'Dynamic Programming Basics',
        behavioralCounts: { solidMastery: 5, conceptualConfusion: 1, rushedGuess: 0, luckyGuess: 0 },
        missedDiagnoses: [],
      },
    });

    // Simulate page reload by mounting fresh QuizAnalytics with studentId (and empty passed attempts)
    const { unmount } = render(
      <QuizAnalytics
        attempts={[]}
        allAttempts={null}
        studentId="stu-persist-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('quiz-analytics-dashboard')).toBeInTheDocument();
    });
    expect(screen.getByText('84%')).toBeInTheDocument();
    unmount();

    // Empty state for a student with no attempts shows updated dynamic copy
    render(<QuizAnalytics attempts={[]} allAttempts={[]} studentId="stu-empty-99" />);
    expect(screen.getByTestId('quiz-analytics-empty')).toBeInTheDocument();
    expect(
      screen.getByText(/Complete a topic quiz to unlock performance analytics/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/6-Q/i)).not.toBeInTheDocument();
  });

  it('deletes read notifications and filters courses/modules/PDFs via global search with clear (x) button', async () => {
    await saveCourseMaterial({
      title: 'Binary Trees Handbook',
      subject: 'Algorithms',
      rawText: 'Binary search trees and AVL rotations.',
      pageCount: 4,
    });

    const onSelectSearchResult = vi.fn();

    function NavbarHarness() {
      const [q, setQ] = useState('');
      const [notifs, setNotifs] = useState([
        { id: 'n-unread', title: 'New Quiz Ready', desc: 'Take quiz 1', time: '2m', read: false },
        { id: 'n-read', title: 'PDF Uploaded', desc: 'Notes ready', time: '1h', read: true },
      ]);

      return (
        <Navbar
          currentRole="student"
          user={{ sub: 'stu-nav-1', name: 'Alex', role: 'student' }}
          searchQuery={q}
          onSearchChange={setQ}
          onSelectSearchResult={onSelectSearchResult}
          serverNotifications={notifs}
          onDeleteNotification={(id) => setNotifs((prev) => prev.filter((n) => n.id !== id))}
          onClearReadNotifications={() => setNotifs((prev) => prev.filter((n) => !n.read))}
        />
      );
    }

    render(<NavbarHarness />);

    // 1. Open Notifications: unread has no delete button, read has Delete button
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.queryByRole('button', { name: 'Delete notification New Quiz Ready' })).not.toBeInTheDocument();
    const deleteReadBtn = screen.getByRole('button', { name: 'Delete notification PDF Uploaded' });
    fireEvent.click(deleteReadBtn);
    await waitFor(() => {
      expect(screen.queryByText('PDF Uploaded')).not.toBeInTheDocument();
    });
    expect(screen.getByText('New Quiz Ready')).toBeInTheDocument();

    // 2. Global Search filters PDFs/courses and clears via X button
    const searchInput = screen.getByLabelText('Global command search');
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'Binary Trees' } });

    await waitFor(() => {
      expect(screen.getByTestId('global-search-dropdown')).toBeInTheDocument();
    });
    expect(screen.getByText('Binary Trees Handbook')).toBeInTheDocument();

    // Click clear (X) button
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(searchInput.value).toBe('');
    expect(screen.queryByTestId('global-search-dropdown')).not.toBeInTheDocument();
  });
});
