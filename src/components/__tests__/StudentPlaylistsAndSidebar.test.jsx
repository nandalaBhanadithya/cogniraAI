// src/components/__tests__/StudentPlaylistsAndSidebar.test.jsx
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import StudentPlaylistView from '../StudentPlaylistView';
import StudentWorkspace from '../StudentWorkspace';

afterEach(() => {
  cleanup();
});

describe('StudentPlaylistView Privacy Isolation & 3x3 Cover-Card Grid', () => {
  it('renders only the logged-in student courses in a 3-column grid with zero student-switcher dropdown', () => {
    const onLaunchCourse = vi.fn();
    render(<StudentPlaylistView studentId="usr-student-alex" onLaunchCourse={onLaunchCourse} />);

    // No student-switcher dropdown
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText(/Student:/i)).not.toBeInTheDocument();
    expect(screen.getByText('Courses Enrolled')).toBeInTheDocument();

    // 3-column scrollable grid
    const grid = screen.getByTestId('my-courses-grid');
    expect(grid).toHaveClass('grid-cols-1', 'md:grid-cols-2', 'lg:grid-cols-3', 'overflow-y-auto');

    // Only Alex's assigned courses render
    expect(screen.getByRole('article', { name: 'Course card Python' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Course card DSA' })).toBeInTheDocument();

    // Clicking a course card launches Course Theater
    fireEvent.click(screen.getByRole('article', { name: 'Course card DSA' }));
    expect(onLaunchCourse).toHaveBeenCalledWith('pl-dsa-2026');
  });

  it('shows empty state when an authenticated student has no assigned courses', () => {
    render(<StudentPlaylistView studentId="usr-unassigned-999" />);
    expect(screen.getByText(/No courses assigned to your account yet/i)).toBeInTheDocument();
  });
});

describe('Hover-Only Left Sidebar', () => {
  it('starts collapsed at w-16, expands to w-56 on hover, and collapses back on mouseLeave', () => {
    render(
      <StudentWorkspace
        activeVideo={{ id: 'v1', title: 'Intro', instructor: 'Prof', duration: 300, chapters: [] }}
        allVideos={[]}
        onSelectVideo={vi.fn()}
        currentVideoTime={0}
        onSeekTime={vi.fn()}
        isPlaying={false}
        onTogglePlay={vi.fn()}
        playbackSpeed={1}
        onChangePlaybackSpeed={vi.fn()}
        formatTime={(s) => `${s}s`}
        studentProgress={{ streakDays: 5 }}
        aiRecommendations={[]}
        onOpenNotepad={vi.fn()}
      />
    );

    const sidebar = screen.getByLabelText('Student Workspace Sidebar');
    expect(sidebar).toHaveClass('w-16');
    expect(sidebar).not.toHaveClass('w-56');
    expect(screen.queryByText('Courses Enrolled')).not.toBeInTheDocument();

    fireEvent.mouseEnter(sidebar);
    expect(sidebar).toHaveClass('w-56');
    expect(screen.getByText('Courses Enrolled')).toBeInTheDocument();
    expect(screen.getByText('Quiz Analytics')).toBeInTheDocument();

    fireEvent.mouseLeave(sidebar);
    expect(sidebar).toHaveClass('w-16');
    expect(screen.queryByText('Courses Enrolled')).not.toBeInTheDocument();
  });
});
