// src/components/__tests__/PlaylistTheaterAndMetadata.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import { stripQuizMetadata } from '../../services/quizEngine';
import { listTeacherPlaylists, updatePlaylistItemVideo } from '../../services/playlistClient';
import { DEFAULT_STUDENT_ID } from '../../services/dbClient';
import { clearMemoryVideoNotesForTest, getLectureNote, saveVideoResumeState } from '../../services/theaterSync';
import PlaylistTheater from '../PlaylistTheater';
import FloatingNotepad from '../FloatingNotepad';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  clearMemoryVideoNotesForTest();
});

describe('stripQuizMetadata', () => {
  it('removes PDF filenames, page numbers, concept section counts, and chunk IDs', () => {
    const raw =
      'From AlgorithmsNotes.pdf (Page 14) [p. 12] mat-btree_chunk_0 (3 concept sections): What is the average lookup complexity of a hash set?';
    const cleaned = stripQuizMetadata(raw);
    expect(cleaned).not.toMatch(/\.pdf/i);
    expect(cleaned).not.toMatch(/Page\s*14/i);
    expect(cleaned).not.toMatch(/p\.\s*12/i);
    expect(cleaned).not.toMatch(/chunk_0/i);
    expect(cleaned).not.toMatch(/concept sections/i);
    expect(cleaned).toContain('What is the average lookup complexity of a hash set?');
  });
});

describe('PlaylistTheater layout and lesson actions', () => {
  let videoLesson;
  beforeEach(async () => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    videoLesson = listTeacherPlaylists().items.find((item) => item.code === '1.1');
    await updatePlaylistItemVideo({ itemId: videoLesson.id, videoUrl: 'https://example.test/python.mp4' });
  });

  it('restores the saved position of an actual video lesson', async () => {
    saveVideoResumeState({ userId: DEFAULT_STUDENT_ID, courseId: videoLesson.playlist_id,
      lectureId: videoLesson.id, lastWatchedSeconds: 65, durationSeconds: 180 });
    const { container } = render(<PlaylistTheater />);
    const video = container.querySelector('video');
    expect(video).toBeInTheDocument();
    Object.defineProperty(video, 'duration', { value: 180 });
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(65);
    expect(await screen.findByRole('button', { name: 'Resume at 01:05' })).toBeInTheDocument();
  });

  it('floats, docks, and saves notes without opening a locked lesson', async () => {
    const onBack = vi.fn();
    render(<PlaylistTheater onBackToDashboard={onBack} />);

    expect(screen.getByRole('button', { name: /Back to Dashboard/i })).toBeInTheDocument();
    expect(screen.getByTestId('floating-notepad-panel')).toHaveAttribute('data-notepad-mode', 'docked');

    // Collapsed lecture 1.2 shows only single-line code + title; Related Test is only under expanded 1.1
    const outline = within(screen.getByRole('complementary', { name: 'Course outline' }));
    const lec2Header = outline.getByRole('button', {
      name: /1\.2 Comprehensions, Generators & Memory Efficiency/i,
    });
    expect(lec2Header).toHaveAttribute('aria-expanded', 'false');

    // Float <-> Dock Note Taker using shared FloatingNotepad
    fireEvent.click(screen.getByRole('button', { name: /Float Note Taker/i }));
    expect(screen.getByTestId('floating-notepad-panel')).toHaveAttribute('data-notepad-mode', 'floating');

    fireEvent.click(screen.getByRole('button', { name: /Dock Note Taker/i }));
    expect(screen.getByTestId('floating-notepad-panel')).toHaveAttribute('data-notepad-mode', 'docked');

    // Save a note for Lecture 1.1
    const textarea = screen.getByPlaceholderText(/Write study notes here/i);
    fireEvent.change(textarea, {
      target: { value: '# Lecture 1.1 Notes\nO(1) average lookup.' },
    });
    fireEvent.click(screen.getByTitle('Save linked note to Study Drawer'));

    await waitFor(async () => {
      const saved = await getLectureNote({ userId: DEFAULT_STUDENT_ID, courseId: videoLesson.playlist_id, lectureId: videoLesson.id });
      expect(saved?.content).toBe('# Lecture 1.1 Notes\nO(1) average lookup.');
      expect(screen.getByPlaceholderText(/Write study notes here/i)).toHaveValue(
        '# Lecture 1.1 Notes\nO(1) average lookup.'
      );
    });

    expect(lec2Header).toBeDisabled();
    fireEvent.click(lec2Header);
    expect(screen.getByPlaceholderText(/Write study notes here/i)).toHaveValue(
      '# Lecture 1.1 Notes\nO(1) average lookup.'
    );

  });

  it('opens and pages through the lesson PDF', async () => {
    render(<PlaylistTheater />);
    const outline = within(screen.getByRole('complementary', { name: 'Course outline' }));
    // Open Ref PDF -> Full-View PDF Reader -> Back to Lecture
    fireEvent.click(outline.getByRole('button', { name: /Ref PDF/i }));
    await waitFor(() => {
      expect(screen.getByTestId('theater-fullview-pdf')).toBeInTheDocument();
      expect(screen.getByText(/Page 1 of/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Next Page/i }));
    await waitFor(() => {
      expect(screen.getByText(/Page 2 of/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Back to Lecture/i }));
    expect(screen.queryByTestId('theater-fullview-pdf')).not.toBeInTheDocument();

  });

  it('opens the available lesson quiz and returns to the dashboard', async () => {
    const onBack = vi.fn();
    render(<PlaylistTheater onBackToDashboard={onBack} />);
    // Open Related Test -> Full-View 6-MCQ Quiz Arena -> Back to Lecture
    fireEvent.click(within(screen.getByRole('complementary', { name: 'Course outline' })).getByRole('button', { name: /Related Test/i }));
    await waitFor(() => {
      expect(screen.getByTestId('theater-fullview-quiz')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Back to Lecture/i }));

    fireEvent.click(screen.getByRole('button', { name: /Back to Dashboard/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('mounts at most 1 unified floating notepad trigger at any time (never both pencil bubble and Notes pill)', async () => {
    const onBack = vi.fn();
    render(<PlaylistTheater onBackToDashboard={onBack} />);

    // Default split view: 0 floating triggers
    expect(document.querySelectorAll('[data-unified-notepad-trigger="true"]')).toHaveLength(0);
    expect(screen.queryByTestId('fullscreen-notepad-bubble')).not.toBeInTheDocument();

    // Enter Full Video Mode: strictly 1 floating trigger (Notes pill), never circular pencil bubble
    fireEvent.click(screen.getByRole('button', { name: /Full Video Mode/i }));
    await waitFor(() => {
      expect(document.querySelectorAll('[data-unified-notepad-trigger="true"]')).toHaveLength(1);
    });
    expect(screen.getByTestId('persistent-notes-pill')).toBeInTheDocument();
    expect(screen.queryByTestId('fullscreen-notepad-bubble')).not.toBeInTheDocument();

    // Click the unified trigger -> floating panel opens and trigger hides (0 floating triggers)
    fireEvent.click(screen.getByTestId('persistent-notes-pill'));
    await waitFor(() => {
      expect(screen.getByTestId('floating-notepad-panel')).toBeInTheDocument();
    });
    expect(document.querySelectorAll('[data-unified-notepad-trigger="true"]')).toHaveLength(0);
    expect(screen.queryByTestId('fullscreen-notepad-bubble')).not.toBeInTheDocument();

    // Minimize/close floating panel -> collapses back to strictly 1 unified trigger
    fireEvent.click(screen.getByTitle('Minimize to Notes Button'));
    await waitFor(() => {
      expect(document.querySelectorAll('[data-unified-notepad-trigger="true"]')).toHaveLength(1);
    });
    expect(screen.queryByTestId('fullscreen-notepad-bubble')).not.toBeInTheDocument();
  });

  it('hides floating notepad and trigger completely in Teacher Preview Mode (isPreviewMode === true)', () => {
    render(<PlaylistTheater onBackToDashboard={vi.fn()} isPreviewMode={true} />);
    fireEvent.click(screen.getByRole('button', { name: /Full Video Mode/i }));
    expect(document.querySelectorAll('[data-unified-notepad-trigger="true"]')).toHaveLength(0);
    expect(screen.queryByTestId('persistent-notes-pill')).not.toBeInTheDocument();
    expect(screen.queryByTestId('fullscreen-notepad-bubble')).not.toBeInTheDocument();
    expect(screen.queryByTestId('floating-notepad-panel')).not.toBeInTheDocument();
  });
});
