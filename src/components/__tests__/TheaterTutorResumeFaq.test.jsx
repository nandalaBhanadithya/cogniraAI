// src/components/__tests__/TheaterTutorResumeFaq.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import PlaylistTheater from '../PlaylistTheater';
import CourseSocraticTutor from '../CourseSocraticTutor';
import { saveVideoResumeState } from '../../services/theaterSync';
import {
  resetGovernanceStoreForTests,
  promoteDoubtToFaq,
} from '../../services/governanceService';
import * as playlistClient from '../../services/playlistClient';

beforeEach(() => {
  localStorage.clear();
  resetGovernanceStoreForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Step 3: Video Resume, Speed Pills, Input-Safe Shortcuts, AI Tutor Lock & Pinned FAQs', () => {
  it('restores lastWatchedSeconds on loadedmetadata, updates playbackRate via speed pills, and ignores shortcuts inside inputs/notepad', async () => {
    const { playlist } = await playlistClient.createPlaylist({
      title: 'Resume Test Course',
      description: 'Video controls',
      userRole: 'teacher',
    });
    const { module: mod } = await playlistClient.createMainModule({
      playlistId: playlist.id,
      title: 'Module 1',
      number: '1',
      userRole: 'teacher',
    });
    const { item } = await playlistClient.addPlaylistItem({
      playlistId: playlist.id,
      moduleId: mod.id,
      title: 'Sample MP4 Lecture',
      videoUrl: 'https://cdn.cognira.ai/sample-lecture.mp4',
      userRole: 'teacher',
    });
    await playlistClient.assignPlaylistToStudents({
      playlistId: playlist.id,
      studentIds: ['stu-res-1'],
    });

    saveVideoResumeState({
      userId: 'stu-res-1',
      courseId: playlist.id,
      lectureId: item.id,
      lastWatchedSeconds: 145,
      durationSeconds: 600,
    });

    render(<PlaylistTheater playlistId={playlist.id} studentId="stu-res-1" />);

    const videoEl = document.querySelector('video');
    expect(videoEl).toBeTruthy();
    Object.defineProperty(videoEl, 'duration', { value: 600, configurable: true });
    fireEvent.loadedMetadata(videoEl);
    expect(videoEl.currentTime).toBe(145);

    // Speed pill 1.5x updates playbackRate
    fireEvent.click(screen.getByRole('button', { name: '1.5x' }));
    expect(videoEl.playbackRate).toBe(1.5);

    // ArrowRight on stage seeks +10s
    fireEvent.keyDown(window, { code: 'ArrowRight' });
    expect(videoEl.currentTime).toBe(155);

    // Typing inside FloatingNotepad textarea ignores ArrowLeft / Space shortcuts
    const notepadTextarea = screen.getByPlaceholderText(/Write study notes here/i);
    notepadTextarea.focus();
    fireEvent.keyDown(notepadTextarea, { code: 'ArrowLeft' });
    expect(videoEl.currentTime).toBe(155);
  });

  it('renders AI Socratic Tutor with clickable citations and locks completely during active quizzes', () => {
    const onJump = vi.fn();
    const onOpenPdf = vi.fn();

    const { rerender } = render(
      <CourseSocraticTutor
        courseTitle="Distributed Systems"
        lectureTitle="Raft Consensus"
        transcriptCues={[
          { id: 'c1', startSeconds: 258, displayTime: '04:18', text: 'Raft elects a single leader per term.' },
        ]}
        pdfChunks={[
          { document_id: 'doc-raft', pageRef: 'Page 12', startPage: 12, text: 'Leader election uses randomized timeouts.' },
        ]}
        isQuizActive={false}
        onJumpToTime={onJump}
        onOpenPdfPage={onOpenPdf}
      />
    );

    const input = screen.getByPlaceholderText(/Ask for a step-by-step hint/i);
    fireEvent.change(input, { target: { value: 'How does Raft leader election work?' } });
    fireEvent.click(screen.getByRole('button', { name: /Ask AI Tutor/i }));

    const jumpBtn = screen.getByRole('button', { name: /Jump to 04:18/i });
    fireEvent.click(jumpBtn);
    expect(onJump).toHaveBeenCalledWith(258);

    const pdfBtn = screen.getByRole('button', { name: /Open PDF Page 12/i });
    fireEvent.click(pdfBtn);
    expect(onOpenPdf).toHaveBeenCalledWith('doc-raft', 12);

    // Hard Quiz Lock when isQuizActive === true
    rerender(
      <CourseSocraticTutor
        courseTitle="Distributed Systems"
        lectureTitle="Raft Consensus"
        isQuizActive={true}
      />
    );
    expect(screen.getByTestId('socratic-tutor-locked')).toHaveTextContent(
      'AI Tutor is disabled during active quizzes'
    );
    expect(screen.queryByTestId('course-socratic-tutor')).not.toBeInTheDocument();
  });

  it('promotes resolved doubts with PII stripped and displays them in Pinned Lecture FAQs accordion', async () => {
    const store = playlistClient.listTeacherPlaylists();
    const firstCourse = store.playlists[0];
    const firstItem = store.items.find(
      (it) => (it.playlist_id || it.playlistId) === (firstCourse.id || firstCourse._id)
    );

    const faq = promoteDoubtToFaq({
      courseId: firstCourse.id || firstCourse._id,
      lectureId: firstItem.id || firstItem._id,
      question: 'Hi, I am Alex Liu (alex.liu@cognira.ai). Why is Big-O O(1)?',
      answer: 'Alex Liu, hash tables compute array indices directly in constant time.',
      studentName: 'Alex Liu',
      studentEmail: 'alex.liu@cognira.ai',
    });

    expect(faq.question).not.toContain('Alex Liu');
    expect(faq.question).not.toContain('alex.liu@cognira.ai');
    expect(faq.answer).not.toContain('Alex Liu');

    render(<PlaylistTheater playlistId={firstCourse.id || firstCourse._id} />);
    fireEvent.click(screen.getByRole('button', { name: /Ask a Doubt/i }));

    expect(screen.getByTestId('pinned-faqs-accordion')).toBeInTheDocument();
    const faqToggle = screen.getByText(/Why is Big-O O\(1\)\?/i);
    fireEvent.click(faqToggle);
    expect(screen.getByText(/hash tables compute array indices directly/i)).toBeInTheDocument();
  });
});
