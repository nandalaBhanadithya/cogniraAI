import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import PlaylistTheater from '../PlaylistTheater';
import { addPlaylistItem, assignPlaylistToStudents, createPlaylist } from '../../services/playlistClient';
import { markPdfPageRead } from '../../services/theaterSync';

describe('Lesson-specific Theatre', () => {
  const studentId = 'reading-layout-student';
  const documentId = 'list-tuple-pdf';
  let course;
  let lesson;
  let lockedQuiz;

  beforeEach(async () => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
    ({ playlist: course } = await createPlaylist({ title: 'Python notes' }));
    const question = { id: 'q1', question: 'Which Python sequence is immutable?', options: ['Tuple', 'List'], correctIndex: 0 };
    ({ item: lesson } = await addPlaylistItem({
      playlistId: course.id, title: 'List and Tuple', content_type: 'document',
      primary_document: { id: documentId, type: 'pdf', title: 'List and Tuple PDF',
        pageCount: 7, pages: Array.from({ length: 7 }, (_, i) => ({ pageNumber: i + 1, text: 'Page content ' + (i + 1) })) },
      cached_mcqs: [question],
    }));
    ({ item: lockedQuiz } = await addPlaylistItem({
      playlistId: course.id, title: 'Next module quiz', kind: 'quiz', content_type: 'quiz',
      lock_mode: 'prerequisite', prerequisite_ids: [lesson.id], cached_mcqs: [question],
    }));
    await assignPlaylistToStudents({ playlistId: course.id, studentIds: [studentId] });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens an unfinished reading-only lesson at its saved page with the outline available', async () => {
    await markPdfPageRead(documentId, 4, 7, studentId);
    render(<PlaylistTheater playlistId={course.id} studentId={studentId} initialItemId={lesson.id} />);
    expect(await screen.findByText('Page 4 of 7')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Course outline' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Full Video Mode|Mark Watched/i })).not.toBeInTheDocument();
    expect(within(screen.getByTestId('submodule-card-' + lockedQuiz.id)).getByRole('button')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next Page' }));
    expect(await screen.findByText('Page 5 of 7')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Lecture' }));
    expect(await screen.findByRole('button', { name: 'Resume reading' })).toBeInTheDocument();
  });

  it('offers Start Quiz and Review PDF after all seven pages are read', async () => {
    for (let page = 1; page <= 7; page++) await markPdfPageRead(documentId, page, 7, studentId);
    render(<PlaylistTheater playlistId={course.id} studentId={studentId} initialItemId={lesson.id} />);
    const reading = within(await screen.findByRole('region', { name: 'Reading lesson' }));
    expect(reading.getByText(/Reading complete/)).toBeInTheDocument();
    expect(reading.getByRole('button', { name: 'Review PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Full Video Mode|Mark Watched/i })).not.toBeInTheDocument();
    fireEvent.click(reading.getByRole('button', { name: 'Start Quiz' }));
    expect(await screen.findByTestId('theater-fullview-quiz')).toBeInTheDocument();
  });
});
