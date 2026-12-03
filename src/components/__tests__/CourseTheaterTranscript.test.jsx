// src/components/__tests__/CourseTheaterTranscript.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import {
  createPlaylist,
  createMainModule,
  addPlaylistItem,
  updateLectureItem,
  assignPlaylistToStudents,
} from '../../services/playlistClient';
import PlaylistTheater from '../PlaylistTheater';
import LecturePreviewModal from '../LecturePreviewModal';

describe('CourseTheater & LecturePreviewModal Clickable [MM:SS] Transcript Badges', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders visible [MM:SS] timestamp badges for every transcript cue and seeks videoRef.current.currentTime on click', async () => {
    const vtt = `WEBVTT

00:00.000 --> 00:45.000
Introduction to binary heaps.

02:15.400 --> 02:45.000
Heapify runs in linear O(n) time.
`;

    const { playlist } = await createPlaylist({
      title: 'Algorithms',
      description: 'Heaps & Priority Queues',
      userRole: 'teacher',
    });
    const { module: mod } = await createMainModule({
      playlistId: playlist.id,
      title: 'Heaps',
      number: '1',
      userRole: 'teacher',
    });
    const { item } = await addPlaylistItem({
      playlistId: playlist.id,
      moduleId: mod.id,
      code: '1.1',
      title: 'Binary Heaps',
      videoUrl: 'https://cdn.example.com/heaps.mp4',
      userRole: 'teacher',
    });
    await updateLectureItem({
      itemId: item.id,
      subtitlesVtt: vtt,
      transcriptText: 'Introduction to binary heaps. Heapify runs in linear O(n) time.',
      transcriptionStatus: 'ready',
      userRole: 'teacher',
    });
    await assignPlaylistToStudents({
      playlistId: playlist.id,
      studentIds: ['usr-student-alex'],
      userRole: 'teacher',
    });

    const origCreateObjectUrl = URL.createObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-vtt');

    render(
      <PlaylistTheater
        playlistId={playlist.id}
        studentId="usr-student-alex"
        onBackToDashboard={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Transcript' }));
    expect(screen.getByTestId('transcript-timestamp-cue-1')).toHaveTextContent('[00:00]');
    const badge2 = screen.getByTestId('transcript-timestamp-cue-2');
    expect(badge2).toHaveTextContent('[02:15]');

    fireEvent.click(badge2);
    const videoEl = document.querySelector('video');
    expect(videoEl.currentTime).toBeCloseTo(135.4, 2);

    // Also verify LecturePreviewModal Transcript tab renders [MM:SS] badges
    render(
      <LecturePreviewModal
        isOpen={true}
        onClose={vi.fn()}
        courseTitle="Algorithms"
        lecture={{
          id: item.id,
          code: '1.1',
          title: 'Binary Heaps',
          videoUrl: 'https://cdn.example.com/heaps.mp4',
          subtitlesVtt: vtt,
          attachedPdfs: [],
          mcqBank: [],
        }}
      />
    );
    const transcriptTabs = screen.getAllByRole('button', { name: 'Transcript' });
    fireEvent.click(transcriptTabs[transcriptTabs.length - 1]);
    expect(screen.getAllByText('[02:15]').length).toBeGreaterThanOrEqual(2);

    URL.createObjectURL = origCreateObjectUrl;
  });
});
