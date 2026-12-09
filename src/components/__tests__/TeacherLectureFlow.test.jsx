// src/components/__tests__/TeacherLectureFlow.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import TeacherStudio from '../TeacherStudio';
import LectureEditorModal from '../LectureEditorModal';
import LecturePreviewModal from '../LecturePreviewModal';
import * as assignmentService from '../../services/assignmentService';
import * as playlistClient from '../../services/playlistClient';
import * as dbClient from '../../services/dbClient';
import * as aiClient from '../../services/aiClient';

beforeEach(() => {
  localStorage.clear();
  assignmentService.resetAssignmentStoreForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Teacher Lecture Controls, Cached MCQ Pool & Student Preview', () => {
  it('opens Doubt Inbox and switches course while managing another course', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);
    const { playlist: first } = await playlistClient.createPlaylist({ title: 'First doubt course' });
    const { playlist: second } = await playlistClient.createPlaylist({ title: 'Second doubt course' });
    render(<TeacherStudio userRole="teacher" />);

    fireEvent.click((await screen.findAllByRole('button', { name: /Manage Course/i }))[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Doubt Inbox' }));
    const coursePicker = screen.getByLabelText('Select course for Doubt Inbox');
    const otherCourseId = coursePicker.value === first.id ? second.id : first.id;
    fireEvent.change(coursePicker, { target: { value: otherCourseId } });
    expect(coursePicker).toHaveValue(otherCourseId);
  });

  it('hides stock banks and publishes a real standalone quiz in a new module', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);
    const { playlist } = await playlistClient.createPlaylist({ title: 'Real quiz course' });
    render(<TeacherStudio userRole="teacher" />);
    fireEvent.click(screen.getByRole('button', { name: 'Materials' }));
    fireEvent.click(screen.getByRole('button', { name: /Published Quiz Banks/ }));
    expect(screen.getByText('No published quiz banks.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create quiz' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Create Standalone Quiz' }));
    fireEvent.change(dialog.getByLabelText(/^Course$/), { target: { value: playlist.id } });
    fireEvent.change(dialog.getByLabelText('New module title'), { target: { value: 'Practice unit' } });
    fireEvent.change(dialog.getByLabelText('Sub-lecture title'), { target: { value: 'Practice quiz' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    fireEvent.click(dialog.getByRole('button', { name: '+ Add question' }));
    fireEvent.change(dialog.getByLabelText('Question 1'), { target: { value: 'Which is a list?' } });
    for (const [index, option] of ['Array', 'Clock', 'Door', 'Tree'].entries()) {
      fireEvent.change(dialog.getByRole('textbox', { name: 'Option ' + (index + 1) }), { target: { value: option } });
    }
    fireEvent.click(dialog.getByRole('button', { name: 'Continue' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Publish' }));
    await screen.findByRole('heading', { name: 'Practice quiz' });
    const stored = playlistClient.listTeacherPlaylists();
    const module = stored.modules.find((entry) => entry.title === 'Practice unit' && entry.playlistId === playlist.id);
    expect(stored.items.find((entry) => entry.title === 'Practice quiz')).toMatchObject({
      moduleId: module.id, kind: 'quiz', cached_mcqs: [expect.objectContaining({ question: 'Which is a list?' })],
    });
  });

  it('renders Preview and Edit & Notes controls alongside clickable MCQ count badge on lecture rows', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);

    const { playlist } = await playlistClient.createPlaylist({ title: 'Preview controls' });
    await playlistClient.addPlaylistItem({ playlistId: playlist.id, title: 'Real preview lesson',
      videoUrl: 'https://example.com/preview.mp4', cached_mcqs: [{ question: 'Preview?', options: ['Yes', 'No'], correct_index: 0 }] });
    render(<TeacherStudio userRole="teacher" />);

    const manageBtns = await screen.findAllByRole('button', { name: /Manage Course/i });
    fireEvent.click(manageBtns[0]);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Preview /i }).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByRole('button', { name: /Edit & Notes /i }).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/\d+ MCQs/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('saves updated module code/title, attaches lecture notes, generates an 18-MCQ cached bank, and updates count', async () => {
    const store = playlistClient.listTeacherPlaylists();
    const targetLecture = store.items[0];
    const targetId = targetLecture.id || targetLecture._id;
    const onSaved = vi.fn();

    render(
      <LectureEditorModal
        isOpen={true}
        onClose={vi.fn()}
        lecture={targetLecture}
        initialTab="details"
        userRole="teacher"
        onSaved={onSaved}
      />
    );

    fireEvent.change(screen.getByLabelText('Module Code'), {
      target: { value: '1.1' },
    });
    fireEvent.change(screen.getByLabelText('Lecture Title'), {
      target: { value: 'Time Complexity & Asymptotic Notation' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Lecture/i }));

    await waitFor(() => {
      expect(screen.getByText('Lecture details saved.')).toBeInTheDocument();
    });

    // Switch to Notes & Auto-MCQ Generator tab
    fireEvent.click(screen.getByRole('button', { name: /Notes & Auto-MCQ Generator/i }));
    fireEvent.change(screen.getByLabelText(/Lecture Notes/i), {
      target: {
        value: 'Big-O upper bound characterizes worst-case growth rate across n inputs.',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Generate MCQ Bank/i }));

    await waitFor(() => {
      expect(screen.getByText(/Generated & cached 18 unique MCQs\./i)).toBeInTheDocument();
    });

    const refreshed = playlistClient
      .listTeacherPlaylists()
      .items.find((it) => (it.id || it._id) === targetId);
    expect(refreshed.code).toBe('1.1');
    expect(refreshed.title).toBe('Time Complexity & Asymptotic Notation');
    expect(refreshed.cached_mcqs.length).toBeGreaterThanOrEqual(18);
  });

  it('samples 6 unique non-repeating MCQs from cached pool without triggering a live LLM call', () => {
    const aiSpy = vi.spyOn(aiClient, 'executeAiAction');
    const pool = Array.from({ length: 18 }, (_, i) => ({
      id: `q-${i + 1}`,
      question: `Question ${i + 1}?`,
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 1,
      explanation: 'Expl',
    }));

    const batch1 = playlistClient.sampleSixUniqueLectureMcqs({
      itemId: 'lec-sample-1',
      studentId: 'stu-1',
      pool,
    });
    const batch2 = playlistClient.sampleSixUniqueLectureMcqs({
      itemId: 'lec-sample-1',
      studentId: 'stu-1',
      pool,
    });

    expect(batch1).toHaveLength(6);
    expect(batch2).toHaveLength(6);
    const ids1 = new Set(batch1.map((q) => q.id));
    expect(batch2.some((q) => ids1.has(q.id))).toBe(false);
    expect(aiSpy).not.toHaveBeenCalled();
  });

  it('renders LecturePreviewModal in read-only mode without mutating student progress or telemetry', async () => {
    const progressBefore = playlistClient.getStudentLessonProgress('stu-1');
    const pool = Array.from({ length: 6 }, (_, i) => ({
      id: `pq-${i + 1}`,
      question: `Preview Q${i + 1}?`,
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 0,
      explanation: 'Expl',
    }));

    render(
      <LecturePreviewModal
        isOpen={true}
        onClose={vi.fn()}
        courseTitle="DSA"
        lecture={{
          id: 'lec-prev-1',
          code: '1.1',
          title: 'Binary Search',
          attached_notes: 'Divide search interval in half.',
          cached_mcqs: pool,
        }}
      />
    );

    expect(
      screen.getByText(/Teacher Preview Mode — Student progress, streak, and quiz telemetry are not recorded/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Attached PDF \/ Notes/i }));
    const viewer = screen.getByTestId('pdf-reference-reader');
    expect(within(viewer).getByText(/Divide search interval in half\./i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Video & Notepad' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Transcript' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /6-MCQ Test Preview/i }));
    fireEvent.click(screen.getByRole('button', { name: /Finish & View Report/i }));
    await waitFor(() => {
      expect(screen.getByText(/Preview Mode \(Not Recorded\)/i)).toBeInTheDocument();
    });

    const progressAfter = playlistClient.getStudentLessonProgress('stu-1');
    expect(progressAfter).toEqual(progressBefore);
  });

  it('normalizes legacy pdfChunks into attachedPdfs so LectureEditorModal and LecturePreviewModal show identical PDFs', () => {
    const rawLecture = {
      id: 'lec-legacy-1',
      code: '1.1',
      title: 'Asymptotic Analysis',
      pdfChunks: [
        { chunk_id: 'c1', document_id: 'doc-alg', documentTitle: 'AlgorithmsNotesForProfessionals', pageRef: 'Pages 7–11', preview: 'Big-O bounds.' },
        { chunk_id: 'c2', document_id: 'doc-alg', documentTitle: 'AlgorithmsNotesForProfessionals', pageRef: 'Pages 12–14', preview: 'Recurrence relations.' },
      ],
    };

    const normalized = playlistClient.normalizeLectureRecord(rawLecture);
    expect(normalized.attachedPdfs).toHaveLength(1);
    expect(normalized.attachedPdfs[0].title).toBe('AlgorithmsNotesForProfessionals');
    expect(normalized.attachedPdfs[0].chunks).toHaveLength(2);

    const { unmount } = render(
      <LectureEditorModal
        isOpen={true}
        onClose={vi.fn()}
        lecture={rawLecture}
        initialTab="notes"
        userRole="teacher"
      />
    );
    expect(screen.getByText('AlgorithmsNotesForProfessionals')).toBeInTheDocument();
    expect(screen.getByText(/2 pages • 2 chunks/i)).toBeInTheDocument();
    unmount();

    render(
      <LecturePreviewModal
        isOpen={true}
        onClose={vi.fn()}
        lecture={rawLecture}
        initialTab="pdf"
      />
    );
    expect(within(screen.getByTestId('pdf-reference-reader')).getByRole('heading', { level: 1, name: 'AlgorithmsNotesForProfessionals' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Inspect Full Extracted Pages' }));
    expect(screen.getByText(/Pages 7–11/i)).toBeInTheDocument();
    expect(screen.getByText(/Pages 12–14/i)).toBeInTheDocument();
  });

  it('syncs renamed PDF and lecture title live between LectureEditorModal, LecturePreviewModal, and Uploaded PDFs tab', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);

    const matRes = await dbClient.saveCourseMaterial({
      title: 'AlgorithmsNotesForProfessionals',
      rawText: 'Divide and conquer.',
      topicIndex: [{ sectionTitle: 'Sorting', pageRef: 'Pages 1-5', highlightSnippet: 'Merge sort.' }],
      pageCount: 5,
    });
    const mat = matRes.data;
    const { playlist } = await playlistClient.createPlaylist({ title: 'Real PDF course' });
    const { item } = await playlistClient.addPlaylistItem({ playlistId: playlist.id, title: 'Real PDF lesson' });
    const lecId = item.id;
    await playlistClient.attachExistingPdfToLecture({ itemId: lecId, material: mat, userRole: 'teacher' });

    // Open Preview Modal by live lectureId
    render(
      <LecturePreviewModal
        isOpen={true}
        onClose={vi.fn()}
        lectureId={lecId}
        initialTab="pdf"
      />
    );
    expect(within(screen.getByTestId('pdf-reference-reader')).getByRole('heading', { level: 1, name: 'AlgorithmsNotesForProfessionals' })).toBeInTheDocument();

    // Rename PDF inside Preview Mode
    const renameBtns = screen.getAllByRole('button', { name: /Rename PDF/i });
    fireEvent.click(renameBtns[renameBtns.length - 1]);
    fireEvent.change(screen.getByLabelText('Rename PDF in preview'), {
      target: { value: 'Algorithms & Data Structures' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Name' }));

    await waitFor(() => {
      expect(within(screen.getByTestId('pdf-reference-reader')).getByRole('heading', { level: 1, name: 'Algorithms & Data Structures' })).toBeInTheDocument();
    });

    // Verify TeacherStudio Uploaded PDFs tab reflects the renamed PDF
    cleanup();
    render(<TeacherStudio userRole="teacher" />);
    fireEvent.click(screen.getByRole('button', { name: 'Materials' }));
    fireEvent.click(await screen.findByRole('button', { name: /Uploaded PDFs/i }));
    await waitFor(() => {
      expect(screen.getByText('Algorithms & Data Structures')).toBeInTheDocument();
    });
  });
});
