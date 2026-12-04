// src/components/__tests__/VideoUploadModal.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import VideoUploadModal from '../VideoUploadModal';
import TeacherStudio from '../TeacherStudio';
import * as playlistClient from '../../services/playlistClient';
import * as assignmentService from '../../services/assignmentService';

describe('VideoUploadModal & TeacherStudio Add Video Flow', () => {
  beforeEach(() => {
    localStorage.clear();
    playlistClient.resetPlaylistStoreForTests?.();
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('switches cleanly between Upload File and Paste Link while preserving shared fields', () => {
    const modules = [
      { id: 'mod-1', number: '1', title: 'Introduction', lectures: [] },
      { id: 'mod-2', number: '2', title: 'Graph Algorithms', lectures: [] },
    ];

    render(
      <VideoUploadModal
        isOpen={true}
        onClose={vi.fn()}
        courseId="pl_test_1"
        modules={modules}
        initialModuleId="mod-1"
        initialTab="upload"
      />
    );

    // Default tab is Upload File
    expect(screen.getByTestId('video-dropzone')).toBeInTheDocument();
    expect(screen.queryByLabelText('Video Link *')).not.toBeInTheDocument();

    // Fill shared fields
    fireEvent.change(screen.getByLabelText('Video Title *'), {
      target: { value: 'Dijkstra Shortest Path' },
    });
    fireEvent.change(screen.getByLabelText('Target Main Module'), {
      target: { value: 'mod-2' },
    });
    fireEvent.click(screen.getByLabelText('Make this video free preview'));

    // Switch to Paste Link
    fireEvent.click(screen.getByRole('button', { name: /Paste Link/i }));
    expect(screen.queryByTestId('video-dropzone')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Video Link *')).toBeInTheDocument();

    // Shared fields remain preserved
    expect(screen.getByLabelText('Video Title *')).toHaveValue('Dijkstra Shortest Path');
    expect(screen.getByLabelText('Target Main Module')).toHaveValue('mod-2');
    expect(screen.getByLabelText('Make this video free preview')).toBeChecked();

    // Paste Google Drive link -> shows Google Drive badge + /preview + amber privacy notice
    fireEvent.change(screen.getByLabelText('Video Link *'), {
      target: { value: 'https://drive.google.com/file/d/1DriveFileId/view?usp=sharing' },
    });
    expect(screen.getByTestId('link-preview-card')).toBeInTheDocument();
    expect(screen.getByText('Google Drive')).toBeInTheDocument();
    expect(
      screen.getByText('https://drive.google.com/file/d/1DriveFileId/preview')
    ).toBeInTheDocument();
    expect(screen.getByTestId('private-link-warning')).toBeInTheDocument();
  });

  it('submitting Add Video in TeacherStudio saves the lecture to the module and updates the course card', async () => {
    render(<TeacherStudio userRole="teacher" />);

    const manageBtns = await screen.findAllByRole('button', { name: /Manage Course/i });
    fireEvent.click(manageBtns[0]);

    const modMenuBtn = (await screen.findAllByRole('button', { name: /Module actions for/i }))[0];
    fireEvent.click(modMenuBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: /Add Video/i }));

    expect(screen.getByTestId('video-upload-modal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Paste Link/i }));
    fireEvent.change(screen.getByLabelText('Video Link *'), {
      target: { value: 'https://drive.google.com/file/d/1DriveXYZ/view' },
    });
    fireEvent.change(screen.getByLabelText('Video Title *'), {
      target: { value: 'Heap Sort Walkthrough' },
    });
    fireEvent.click(screen.getByLabelText('Make this video free preview'));

    // Submit form via footer Add Video button
    const modal = screen.getByTestId('video-upload-modal');
    const submitBtn = modal.querySelector('button[type="submit"]');
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('video-upload-modal')).not.toBeInTheDocument();
    });

    await waitFor(() => {
      expect(screen.getByText('Heap Sort Walkthrough')).toBeInTheDocument();
    });
    expect(screen.getByText('Free Preview')).toBeInTheDocument();
  });
});
