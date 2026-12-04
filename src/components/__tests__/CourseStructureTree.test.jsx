// src/components/__tests__/CourseStructureTree.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import CourseStructureTree from '../CourseStructureTree';
import EditLessonDrawer from '../EditLessonDrawer';
import * as playlistClient from '../../services/playlistClient';

describe('CourseStructureTree, ActionOverflowMenu & EditLessonDrawer', () => {
  beforeEach(() => {
    localStorage.clear();
    playlistClient.resetPlaylistStoreForTests?.();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const sampleCourse = {
    id: 'pl-dsa',
    title: 'DSA',
    description: 'Data Structures and Algorithms',
  };
  const sampleModules = [
    {
      id: 'mod-1',
      number: '1',
      title: 'Introduction',
      unlockRule: { type: 'none' },
      lectures: [
        {
          id: 'lec-1',
          code: '1.1',
          title: 'Time Complexity',
          video_url: 'https://drive.google.com/file/d/1AbCdEf/view',
          providerType: 'Google Drive',
          duration: '10:00',
          cached_mcqs: new Array(18).fill({ id: 'q' }),
        },
      ],
    },
  ];

  it('renders indented tree with only Preview, Edit, and overflow per lesson, + Add Lesson per branch, and + Add Module at bottom', () => {
    render(
      <CourseStructureTree
        course={sampleCourse}
        modules={sampleModules}
        courseItems={sampleModules[0].lectures}
        isTeacher={true}
      />
    );

    expect(screen.getByText('DSA')).toBeInTheDocument();
    expect(screen.getByText('1 Lecture')).toBeInTheDocument();
    expect(screen.getByText('1. Introduction')).toBeInTheDocument();
    expect(screen.getByText('Time Complexity')).toBeInTheDocument();
    expect(screen.getByText('Google Drive • 10:00 • 18 MCQs')).toBeInTheDocument();

    // Primary lesson actions: Preview, Edit, and overflow button
    expect(screen.getByRole('button', { name: 'Preview Time Complexity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit & Notes Time Complexity' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lesson actions for Time Complexity' })).toBeInTheDocument();

    // Terminal branch & bottom structural actions
    expect(screen.getByRole('button', { name: /Add Lesson/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+ Add Module/i })).toBeInTheDocument();

    // No cluttered inline module buttons
    expect(screen.queryByRole('button', { name: /Upload PDF to Course/i })).not.toBeInTheDocument();
  });

  it('exposes scoped Module and Lesson overflow menu items', () => {
    render(
      <CourseStructureTree
        course={sampleCourse}
        modules={sampleModules}
        courseItems={sampleModules[0].lectures}
        isTeacher={true}
      />
    );

    // Module menu
    fireEvent.click(screen.getByRole('button', { name: 'Module actions for Introduction' }));
    expect(screen.getByRole('menuitem', { name: 'Edit Module' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Add Video' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Add Sub-Lecture' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Add Assignment' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Upload PDF to Module' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Module Settings' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete Module' })).toBeInTheDocument();

    // Opening Lesson menu closes Module menu (single-open-at-a-time)
    fireEvent.click(screen.getByRole('button', { name: 'Lesson actions for Time Complexity' }));
    expect(screen.queryByRole('menuitem', { name: 'Edit Module' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Change Video Link' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Replace Video' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Add Notes / Attach PDF' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Manage MCQs' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete Lesson' })).toBeInTheDocument();
  });

  it('EditLessonDrawer transitions across closed/open rerenders and radio modes without hook errors and saves Title, Link, Duration', async () => {
    const store = playlistClient.listTeacherPlaylists();
    const lec = store.items[0];
    const onSaved = vi.fn();
    const onClose = vi.fn();

    const { rerender } = render(
      <EditLessonDrawer
        isOpen={false}
        onClose={onClose}
        mode="edit"
        lecture={lec}
        onSaved={onSaved}
      />
    );
    expect(screen.queryByTestId('edit-lesson-drawer')).not.toBeInTheDocument();

    rerender(
      <EditLessonDrawer
        isOpen={true}
        onClose={onClose}
        mode="edit"
        lecture={lec}
        initialVideoMode="link"
        onSaved={onSaved}
      />
    );
    expect(screen.getByTestId('edit-lesson-drawer')).toBeInTheDocument();

    // Switch between Upload File and Paste Link radios cleanly
    fireEvent.click(screen.getByLabelText('Upload File'));
    expect(screen.queryByLabelText('Link')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Paste Link/i));
    expect(screen.getByLabelText('Link')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Asymptotic Analysis' },
    });
    fireEvent.change(screen.getByLabelText('Link'), {
      target: { value: 'https://drive.google.com/file/d/1NewDriveId/view' },
    });
    fireEvent.change(screen.getByLabelText('Duration'), {
      target: { value: '14:30' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
    const updated = playlistClient
      .listTeacherPlaylists()
      .items.find((it) => (it.id || it._id) === (lec.id || lec._id));
    expect(updated.title).toBe('Asymptotic Analysis');
    expect(updated.video_url).toBe('https://drive.google.com/file/d/1NewDriveId/preview');
    expect(updated.duration).toBe('14:30');
  });
});
