// src/components/__tests__/ZeroStateAndEnrollment.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import StudentWorkspace from '../StudentWorkspace';
import Navbar from '../Navbar';
import { resetAssignmentStoreForTests } from '../../services/assignmentService';

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  resetAssignmentStoreForTests();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Zero-State Student Dashboard & Course Enrollment Request', () => {
  it('shows a clear first-course prompt and restores the pending request on Home', async () => {
    render(
      <StudentWorkspace
        studentId="usr-brand-new-999"
        studentName="New Student"
        studentEmail="new@cognira.ai"
        activeVideo={null}
        allVideos={[]}
        onSelectVideo={vi.fn()}
        currentVideoTime={0}
        onSeekTime={vi.fn()}
        isPlaying={false}
        onTogglePlay={vi.fn()}
        playbackSpeed={1}
        onChangePlaybackSpeed={vi.fn()}
        formatTime={(s) => `${s}s`}
        studentProgress={{ streakDays: 0 }}
        aiRecommendations={[]}
        onOpenNotepad={vi.fn()}
      />
    );

    const enrollment = within(await screen.findByRole('region', { name: 'Enrollment status' }));
    expect(enrollment.getByRole('heading', { name: 'Find your first course' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cohort Rankings' })).not.toBeInTheDocument();
    expect(screen.queryByText('Recommended for You')).not.toBeInTheDocument();

    fireEvent.click(enrollment.getByRole('button', { name: /Browse courses/ }));
    const firstRequest = (await screen.findAllByRole('button', { name: 'Request Enrollment' }))[0];
    fireEvent.click(firstRequest);
    expect(await screen.findAllByText('Awaiting Approval')).not.toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    const status = within(await screen.findByRole('region', { name: 'Enrollment status' }));
    expect(await status.findByText('Awaiting Approval')).toBeInTheDocument();

  });

  it('renders a single sticky top-0 Navbar and deep-links when clicking a notification', () => {
    const onSelectNotification = vi.fn();
    const studentNotifs = [
      {
        id: 1,
        recipientId: 'stu-1',
        targetRole: 'student',
        title: 'Study Suggestion Ready',
        desc: 'Review recommended concepts in your course workspace.',
        time: '5m ago',
        read: false,
        target: { type: 'course', courseId: 'pl_python_001' },
      },
    ];
    const { container } = render(
      <Navbar
        currentRole="student"
        user={{ id: 'stu-1', role: 'student', name: 'Alex Liu' }}
        streakDays={0}
        serverNotifications={studentNotifs}
        onSelectNotification={onSelectNotification}
      />
    );

    // Only one header pinned at top-0
    const headers = container.querySelectorAll('header');
    expect(headers).toHaveLength(1);
    expect(headers[0]).toHaveClass('sticky', 'top-0', 'z-40');

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    fireEvent.click(screen.getByText('Study Suggestion Ready'));

    expect(onSelectNotification).toHaveBeenCalledTimes(1);
    expect(onSelectNotification.mock.calls[0][0].target).toEqual({
      type: 'course',
      courseId: 'pl_python_001',
    });
  });
});
