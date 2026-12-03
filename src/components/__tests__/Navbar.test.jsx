// src/components/__tests__/Navbar.test.jsx
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import Navbar from '../Navbar';

afterEach(() => {
  cleanup();
});

describe('Navbar Unified Architecture & Profile Role Switcher', () => {
  it('renders unified dark top bar without a center role pill switcher', () => {
    render(
      <Navbar
        currentRole="student"
        onRoleChange={vi.fn()}
        courseOptions={[{ id: 'pl-1', title: 'Python' }]}
        selectedCourseId="pl-1"
        onSelectCourse={vi.fn()}
        searchQuery=""
        onSearchChange={vi.fn()}
      />
    );

    expect(screen.getByText(/cognira/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Active Course Context')).toHaveValue('pl-1');
    expect(screen.getByPlaceholderText('Search modules, PDFs...')).toBeInTheDocument();
    expect(screen.getByText('⌘K')).toBeInTheDocument();

    // Center role switcher pills must not exist in top-level bar when menu is closed
    expect(screen.queryByRole('menuitemradio', { name: /Teacher/i })).not.toBeInTheDocument();
    expect(screen.getByText('Alex Liu')).toBeInTheDocument();
    expect(screen.getByText('Student • Fall Cohort')).toBeInTheDocument();
  });

  it('opens profile menu showing locked role badge and functional Sign Out without role switcher', () => {
    const onSignOut = vi.fn();
    render(
      <Navbar
        currentRole="student"
        user={{ name: 'Alex Liu', email: 'alex.liu@cognira.ai', role: 'student' }}
        onSignOut={onSignOut}
      />
    );

    const trigger = screen.getByRole('button', {
      name: /User profile menu/i,
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByText('Switch Workspace Role')).not.toBeInTheDocument();
    expect(screen.getByText('Student Role')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: /Sign Out/i }));
    expect(onSignOut).toHaveBeenCalledTimes(1);

    // Reopen and close with Escape
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('handles missing/undefined user props defensively', () => {
    render(<Navbar user={{}} currentRole={undefined} courseOptions={null} />);
    expect(screen.getByText('Alex Liu')).toBeInTheDocument();
    expect(screen.getByText('Student • Fall Cohort')).toBeInTheDocument();
  });

  it('marks all notifications read and removes the unread badge', () => {
    const studentNotifs = [
      { id: 1, recipientId: 'stu-1', targetRole: 'student', title: 'Study Suggestion Ready', desc: 'Review concepts.', time: '5m ago', read: false, target: { type: 'course', courseId: 'pl_python_001' } },
      { id: 2, recipientId: 'stu-1', targetRole: 'student', title: 'Course Assigned', desc: 'DSA ready.', time: '10m ago', read: false, target: { type: 'course', courseId: 'pl-dsa-2026' } },
    ];
    render(
      <Navbar
        currentRole="student"
        user={{ id: 'stu-1', role: 'student', name: 'Alex Liu' }}
        serverNotifications={studentNotifs}
      />
    );

    expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('2');
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));

    const scrollList = screen.getByTestId('notifications-scroll-list');
    expect(scrollList).toHaveClass('overflow-y-auto');
    expect(scrollList.querySelectorAll('button').length).toBe(2);

    const markAllBtn = screen.getByRole('button', { name: /Mark all read/i });
    expect(markAllBtn).toBeEnabled();
    fireEvent.click(markAllBtn);

    expect(screen.queryByTestId('notification-unread-badge')).not.toBeInTheDocument();
    expect(markAllBtn).toBeDisabled();
  });

  it('marks an individual notification read on click and calls onSelectNotification', () => {
    const onSelectNotification = vi.fn();
    const studentNotifs = [
      { id: 1, recipientId: 'stu-1', targetRole: 'student', title: 'Study Suggestion Ready', desc: 'Review concepts.', time: '5m ago', read: false, target: { type: 'course', courseId: 'pl_python_001' } },
      { id: 2, recipientId: 'stu-1', targetRole: 'student', title: 'Course Assigned', desc: 'DSA ready.', time: '10m ago', read: false, target: { type: 'course', courseId: 'pl-dsa-2026' } },
    ];
    render(
      <Navbar
        currentRole="student"
        user={{ id: 'stu-1', role: 'student', name: 'Alex Liu' }}
        serverNotifications={studentNotifs}
        onSelectNotification={onSelectNotification}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    fireEvent.click(screen.getByText('Study Suggestion Ready'));

    expect(onSelectNotification).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('1');
  });

  it('isolates notifications strictly by userId and role so teachers/admins never see student alerts', () => {
    const mixedNotifs = [
      { id: 'n-stu', recipientId: 'stu-1', targetRole: 'student', title: 'Spaced Repetition Due', desc: 'Flashcards.', time: '5m ago', read: false },
      { id: 'n-stu-2', recipientId: 'stu-1', targetRole: 'student', title: 'Topic Quiz Ready', desc: 'Quiz.', time: '8m ago', read: false },
      { id: 'n-tch-other', recipientId: 'tch-other', targetRole: 'teacher', title: 'Other Teacher Alert', desc: 'Other.', time: '2m ago', read: false },
      { id: 'n-tch-mine', recipientId: 'tch-1', targetRole: 'teacher', title: 'Bhana requested enrollment in DSA', desc: 'Approve request.', time: '1m ago', read: false },
    ];

    const { rerender } = render(
      <Navbar
        currentRole="teacher"
        user={{ id: 'tch-1', role: 'teacher', name: 'Dr. Aris Thorne' }}
        serverNotifications={mixedNotifs}
      />
    );

    expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('1');
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(screen.getByText('Bhana requested enrollment in DSA')).toBeInTheDocument();
    expect(screen.queryByText('Spaced Repetition Due')).not.toBeInTheDocument();
    expect(screen.queryByText('Topic Quiz Ready')).not.toBeInTheDocument();
    expect(screen.queryByText('Other Teacher Alert')).not.toBeInTheDocument();

    // Admin with 0 role-specific notifications sees clean empty state & no badge
    rerender(
      <Navbar
        currentRole="admin"
        user={{ id: 'adm-1', role: 'admin', name: 'Sarah Jenkins' }}
        serverNotifications={mixedNotifs}
      />
    );
    expect(screen.queryByTestId('notification-unread-badge')).not.toBeInTheDocument();
    expect(screen.getByText('No new notifications')).toBeInTheDocument();
  });

  it('renders Appearance Dark/Light toggle inside Profile Popover and persists cognira_theme + root class', () => {
    function ThemeHarness() {
      const [theme, setTheme] = React.useState('dark');
      React.useEffect(() => {
        document.documentElement.classList.toggle('dark', theme === 'dark');
        localStorage.setItem('cognira_theme', theme);
      }, [theme]);
      return (
        <Navbar
          currentRole="student"
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        />
      );
    }

    render(<ThemeHarness />);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('cognira_theme')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: /User profile menu/i }));
    const toggleBtn = screen.getByRole('button', { name: /Toggle Appearance Theme/i });
    expect(toggleBtn).toHaveTextContent('Dark');

    fireEvent.click(toggleBtn);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('cognira_theme')).toBe('light');
    expect(toggleBtn).toHaveTextContent('Light');
  });

  it('anchors Notes toggle to navbar-notes origin and shows draft indicator when minimized', () => {
    const onToggleNotepad = vi.fn();
    render(
      <Navbar
        currentRole="student"
        notepadOpen={false}
        notepadOriginId="navbar-notes"
        hasActiveNoteDraft={true}
        onToggleNotepad={onToggleNotepad}
      />
    );

    expect(screen.getByLabelText('Active note draft')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Toggle Study Notes'));
    expect(onToggleNotepad).toHaveBeenCalledWith('navbar-notes', expect.any(Object));
  });
});
