import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import TeacherStudio from '../TeacherStudio';
import * as assignmentService from '../../services/assignmentService';
import * as playlistClient from '../../services/playlistClient';
import * as dbClient from '../../services/dbClient';

describe('MCQStudioModal, Hook Safety & Manual Quiz Builder', () => {
  beforeEach(() => {
    localStorage.clear();
    playlistClient.resetPlaylistStoreForTests?.();
    assignmentService.resetAssignmentStoreForTests?.();
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('opens and closes all MCQ entry points (Lesson Manage MCQs, Course PDF Preview MCQ & Generate/Review MCQs) and switches all 4 tabs across rerenders with zero hook errors', async () => {
    await dbClient.saveCourseMaterial({
      title: 'Graphs Study Guide',
      rawText: 'BFS uses a FIFO queue to explore shortest paths in unweighted graphs.',
      topicIndex: [],
      pageCount: 4,
    });
    const mats = dbClient.getCachedMaterials();
    const matId = mats[0]._id || mats[0].id;
    await dbClient.saveQuestionBank(matId, [
      {
        id: 'pdf-mcq-1',
        question: 'Which data structure does BFS use?',
        options: ['Stack', 'Queue', 'Heap', 'Trie'],
        correctIndex: 1,
        explanation: 'FIFO queue guarantees level-order traversal.',
      },
    ]);

    const { rerender } = render(<TeacherStudio userRole="teacher" />);

    // Enter Layer 2
    const manageBtns = await screen.findAllByRole('button', { name: /Manage Course/i });
    fireEvent.click(manageBtns[0]);

    // 1. Open Lesson ⋮ -> Manage MCQs
    const lessonMenus = await screen.findAllByRole('button', { name: /Lesson actions for/i });
    fireEvent.click(lessonMenus[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: /Manage MCQs/i }));

    expect(await screen.findByTestId('mcq-studio-modal')).toBeInTheDocument();

    // Switch through all 4 tabs + rerender
    fireEvent.click(screen.getByRole('button', { name: /Bulk Paste \/ CSV/i }));
    rerender(<TeacherStudio userRole="teacher" />);
    fireEvent.click(screen.getByRole('button', { name: /AI Generate/i }));
    rerender(<TeacherStudio userRole="teacher" />);
    fireEvent.click(screen.getByRole('button', { name: /Preview MCQs/i }));
    rerender(<TeacherStudio userRole="teacher" />);
    fireEvent.click(screen.getByRole('button', { name: /Manual Quiz Builder/i }));

    // Close modal
    fireEvent.click(screen.getByRole('button', { name: /Close MCQ Studio/i }));
    expect(screen.queryByTestId('mcq-studio-modal')).not.toBeInTheDocument();

    // 2. Switch to Uploaded PDFs tab -> Preview MCQ & Generate / Review MCQs
    fireEvent.click(screen.getByRole('button', { name: 'Materials' }));
    fireEvent.click(screen.getByRole('button', { name: /Uploaded PDFs/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /^Preview MCQ$/i })[0]);
    expect(await screen.findByTestId('mcq-studio-preview')).toBeInTheDocument();
    expect(screen.getByText(/Question 1 of 1/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close MCQ Studio/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /Generate \/ Review MCQs/i })[0]);
    expect(await screen.findByTestId('mcq-studio-modal')).toBeInTheDocument();
    expect(screen.getByText('Which data structure does BFS use?')).toBeInTheDocument();
  });

  it('creates a manual quiz via Edit Lesson and Module ⋮ menu, adds 4 custom MCQs, persists count, and steps through Preview MCQs', async () => {
    render(<TeacherStudio userRole="teacher" />);

    const manageBtns = await screen.findAllByRole('button', { name: /Manage Course/i });
    fireEvent.click(manageBtns[0]);

    // Open Edit Lesson drawer -> Notes, PDF & Quiz Options -> + Create / Manage Quiz
    const editBtns = await screen.findAllByRole('button', { name: /Edit & Notes /i });
    fireEvent.click(editBtns[0]);

    expect(await screen.findByTestId('edit-lesson-drawer')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Notes, PDF & Quiz Options/i }));
    fireEvent.click(screen.getByRole('button', { name: /\+ Create \/ Manage Quiz/i }));

    expect(await screen.findByTestId('mcq-studio-modal')).toBeInTheDocument();
    const initialCount = Number(
      (screen.getByTestId('mcq-studio-total-count').textContent || '0').match(/\d+/)?.[0] || 0
    );

    // Add 1 custom MCQ inside Edit Lesson flow
    fireEvent.change(screen.getByLabelText(/Question Prompt \*/i), {
      target: { value: 'Lesson Custom Question?' },
    });
    fireEvent.change(screen.getByLabelText('Option A'), { target: { value: 'Opt LA' } });
    fireEvent.change(screen.getByLabelText('Option B'), { target: { value: 'Opt LB' } });
    fireEvent.change(screen.getByLabelText('Option C'), { target: { value: 'Opt LC' } });
    fireEvent.change(screen.getByLabelText('Option D'), { target: { value: 'Opt LD' } });
    fireEvent.click(screen.getByLabelText('Correct Answer Option B'));
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Question/i }));

    await waitFor(() => {
      expect(screen.getByText('Lesson Custom Question?')).toBeInTheDocument();
      expect(screen.getByTestId('mcq-studio-total-count')).toHaveTextContent(
        `${initialCount + 1} MCQs`
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Close MCQ Studio/i }));

    // Now create a standalone manual quiz via Module ⋮ -> + Create Manual Quiz and add 4 custom MCQs
    const modMenuBtn = (await screen.findAllByRole('button', { name: /Module actions for/i }))[0];
    fireEvent.click(modMenuBtn);
    fireEvent.click(screen.getByRole('menuitem', { name: /\+ Create Manual Quiz/i }));
    expect(await screen.findByTestId('mcq-studio-modal')).toBeInTheDocument();

    for (let qNum = 1; qNum <= 4; qNum += 1) {
      fireEvent.change(screen.getByLabelText(/Question Prompt \*/i), {
        target: { value: `Custom Question ${qNum}?` },
      });
      fireEvent.change(screen.getByLabelText('Option A'), { target: { value: `Opt A${qNum}` } });
      fireEvent.change(screen.getByLabelText('Option B'), { target: { value: `Opt B${qNum}` } });
      fireEvent.change(screen.getByLabelText('Option C'), { target: { value: `Opt C${qNum}` } });
      fireEvent.change(screen.getByLabelText('Option D'), { target: { value: `Opt D${qNum}` } });
      fireEvent.click(screen.getByLabelText('Correct Answer Option B'));
      fireEvent.change(screen.getByLabelText(/Concept \/ Topic Tag/i), {
        target: { value: `Topic ${qNum}` },
      });
      fireEvent.change(screen.getByLabelText(/Explanation/i), {
        target: { value: `Because B${qNum} is right.` },
      });
      fireEvent.click(screen.getByRole('button', { name: /\+ Add Question/i }));

      await waitFor(() => {
        expect(screen.getByText(`Custom Question ${qNum}?`)).toBeInTheDocument();
      });
    }

    // Verify Preview MCQs steps 1..4 and reveals correct answer & explanation
    fireEvent.click(screen.getByRole('button', { name: /Preview MCQs/i }));
    expect(screen.getByText(/Question 1 of 4/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /B\.\s*Opt B1/i }));
    expect(screen.getByText('Correct Answer: Option B')).toBeInTheDocument();
    expect(screen.getByText('Because B1 is right.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(screen.getByText(/Question 2 of 4/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Previous$/i }));
    expect(screen.getByText(/Question 1 of 4/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Close MCQ Studio/i }));

    // Verify new quiz row shows 4 MCQs
    await waitFor(() => {
      expect(screen.getAllByText(/4 MCQs/i).length).toBeGreaterThanOrEqual(1);
    });
  });
});
