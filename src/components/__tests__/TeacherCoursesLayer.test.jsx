import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import TeacherStudio from '../TeacherStudio';
import * as assignmentService from '../../services/assignmentService';
import * as playlistClient from '../../services/playlistClient';

describe('Teacher Studio course workbench', () => {
  beforeEach(() => {
    localStorage.clear();
    playlistClient.resetPlaylistStoreForTests?.();
    assignmentService.resetAssignmentStoreForTests?.();
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([
      { id: 'stu-1', name: 'Alex Rivera', email: 'alex@cognira.ai', role: 'student', status: 'active' },
      { id: 'stu-2', name: 'Maya Chen', email: 'maya@cognira.ai', role: 'student', status: 'active' },
    ]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens with a searchable course list and a single create action', async () => {
    await playlistClient.createPlaylist({
      title: 'System Design',
      description: 'Distributed caching, sharding, and consensus protocols.',
      courseCode: 'SYS',
      userRole: 'teacher',
    });

    render(<TeacherStudio userRole="teacher" />);

    expect(await screen.findByTestId('teacher-my-courses-layer1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Courses' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage Course: System Design' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New Course' })).toBeInTheDocument();

    expect(screen.queryByTestId('teacher-course-manager-layer2')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+ Add Module/i })).not.toBeInTheDocument();
  });

  it('transitions cleanly between Layer 1 and Layer 2 across multiple rerenders without hook errors', async () => {
    const created = await playlistClient.createPlaylist({
      title: 'DSA',
      description: 'Trees, graphs, and dynamic programming.',
      courseCode: 'DSA',
      userRole: 'teacher',
    });
    const dsaId = created.playlist.id;

    const { rerender } = render(<TeacherStudio userRole="teacher" />);

    expect(await screen.findByTestId('teacher-my-courses-layer1')).toBeInTheDocument();

    // Enter Layer 2 for DSA
    const dsaCard = screen.getByTestId(`instructor-course-card-${dsaId}`);
    fireEvent.click(dsaCard.querySelector('button'));

    expect(await screen.findByTestId('teacher-course-manager-layer2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Back to My Courses/i })).toBeInTheDocument();
    expect(screen.getByTestId(`unified-course-card-${dsaId}`)).toBeInTheDocument();

    // Rerender while in Layer 2 (no Rules of Hooks mismatch)
    rerender(<TeacherStudio userRole="teacher" />);
    expect(screen.getByTestId('teacher-course-manager-layer2')).toBeInTheDocument();

    // Return to Layer 1 via Back to My Courses
    fireEvent.click(screen.getByRole('button', { name: /Back to My Courses/i }));
    expect(await screen.findByTestId('teacher-my-courses-layer1')).toBeInTheDocument();

    // Rerender again and re-enter Layer 2
    rerender(<TeacherStudio userRole="teacher" />);
    const dsaCardAgain = screen.getByTestId(`instructor-course-card-${dsaId}`);
    fireEvent.click(dsaCardAgain.querySelector('button'));
    expect(await screen.findByTestId('teacher-course-manager-layer2')).toBeInTheDocument();
  });

  it('filters the course list and updates the selected course cover', async () => {
    const created = await playlistClient.createPlaylist({
      title: 'Operating Systems',
      description: 'Processes, threads, and virtual memory.',
      courseCode: 'OS',
      userRole: 'teacher',
    });
    const osId = created.playlist.id;

    render(<TeacherStudio userRole="teacher" />);
    expect(await screen.findByTestId('teacher-my-courses-layer1')).toBeInTheDocument();

    // Search filter
    const searchInput = screen.getByLabelText('Search courses');
    fireEvent.change(searchInput, { target: { value: 'Operating Systems' } });
    expect(screen.getByTestId(`instructor-course-card-${osId}`)).toBeInTheDocument();
    expect(screen.queryByText('Intro to Python')).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: 'Manage Course: Operating Systems' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit Course' }));

    expect(await screen.findByTestId('published-content-editor')).toBeInTheDocument();
    const coverInput = screen.getByLabelText('Cover Image URL');
    fireEvent.change(coverInput, {
      target: { value: 'https://example.com/os-cover.png' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      const card = screen.getByTestId('teacher-course-manager-layer2');
      const img = card.querySelector('img');
      expect(img).toBeTruthy();
      expect(img.getAttribute('src')).toBe('https://example.com/os-cover.png');
    });
  });

  it('opens the selected course queue and returns to the same course panel', async () => {
    const { playlist } = await playlistClient.createPlaylist({ title: 'Operating Systems' });
    render(<TeacherStudio userRole="teacher" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Manage Course: Operating Systems' }));
    fireEvent.click(screen.getByRole('button', { name: 'Assignments', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Open course queue' }));
    expect(screen.getByLabelText('Course')).toHaveValue(playlist.id);
    fireEvent.click(screen.getByRole('button', { name: 'Back to Operating Systems' }));
    expect(screen.getByRole('button', { name: 'Assignments', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

});
