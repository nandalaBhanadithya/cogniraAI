// src/components/__tests__/TeacherStudioRefactor.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import TeacherStudio from '../TeacherStudio';
import * as assignmentService from '../../services/assignmentService';
import * as dbClient from '../../services/dbClient';

beforeEach(() => {
  localStorage.clear();
  assignmentService.resetAssignmentStoreForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Unified TeacherStudio Refactor & Drawers', () => {
  it('removes redundant lists, hardcoded student pills, and fake Class Schedule widget, and opens Upload modal on click', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([
      { id: 'stu-bhan', name: 'Bhanadithya', email: 'bhan@cognira.ai', role: 'student', status: 'active' },
    ]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);

    render(<TeacherStudio userRole="teacher" />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Courses' })).toBeInTheDocument();
    });

    // Purged dummy / redundant sections
    expect(screen.queryByText(/Class Schedule & Notifications/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Scaling Transformers/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Send Reminder/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Learning Playlists & Module Builder/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Maya Patel/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Liam Chen/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Materials' }));
    expect(screen.getByRole('heading', { name: 'Materials' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Uploaded PDFs/i })).toBeInTheDocument();
  });

  it('shows newly approved active students in CourseManagementDrawer and keeps Completion Analysis strictly read-only', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([
      { id: 'stu-bhan', name: 'Bhanadithya', email: 'bhan@cognira.ai', role: 'student', status: 'active' },
    ]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([
      { id: 'asg-1', studentId: 'stu-bhan', courseId: 'pl_python_001', courseTitle: 'Intro to Python' },
    ]);

    render(<TeacherStudio userRole="teacher" />);

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Manage Course/i }).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Manage Course/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Students', exact: true }));

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Manage Students/i }).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Manage Students/i })[0]);

    await waitFor(() => {
      expect(screen.getByTestId('course-management-drawer')).toBeInTheDocument();
      expect(screen.getAllByText('Bhanadithya').length).toBeGreaterThan(0);
    });

    // Switch to Student Completion Analysis tab (100% read-only)
    fireEvent.click(screen.getByRole('button', { name: /Student Completion Analysis/i }));
    expect(screen.getByText(/Read-Only Completion Telemetry/i)).toBeInTheDocument();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();
  });

  it('allows renaming a Published Course Quiz and editing an MCQ stem & option via PublishedContentEditor', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);

    // Seed a published quiz + question bank
    await dbClient.saveCourseMaterial({
      title: 'AlgorithmsNotesForProfessionals',
      rawText: 'Binary search complexity is O(log n).',
      topicIndex: [],
      pageCount: 5,
    });
    const mats = dbClient.getCachedMaterials();
    const matId = mats[0]._id || mats[0].id;
    await dbClient.saveQuestionBank(matId, [
      {
        id: 'mcq-alg-1',
        question: 'What is binary search complexity?',
        options: ['O(n)', 'O(log n)', 'O(n^2)', 'O(1)'],
        correctIndex: 1,
        explanation: 'Halves search space each step.',
      },
    ]);
    await dbClient.saveQuiz({
      materialId: matId,
      title: 'AlgorithmsNotesForProfessionals',
      questions: dbClient.getQuestionBank(matId),
    });

    render(<TeacherStudio userRole="teacher" />);

    // Switch to Published Quiz Banks tab
    fireEvent.click(screen.getByRole('button', { name: 'Materials' }));
    const quizTab = await screen.findByRole('button', { name: /Published Quiz Banks/i });
    fireEvent.click(quizTab);

    await waitFor(() => {
      expect(screen.getByText('AlgorithmsNotesForProfessionals')).toBeInTheDocument();
    });

    // Open Review & Edit
    fireEvent.click(screen.getAllByRole('button', { name: /Review & Edit/i })[0]);
    expect(screen.getByTestId('published-content-editor')).toBeInTheDocument();

    // Rename display title & edit MCQ stem + option
    fireEvent.change(screen.getByLabelText('Display Title'), {
      target: { value: 'Algorithms & Data Structures' },
    });
    fireEvent.change(screen.getByLabelText('MCQ 1 Stem'), {
      target: { value: 'What is the worst-case time complexity of binary search?' },
    });
    fireEvent.change(screen.getByLabelText('MCQ 1 Option 2'), {
      target: { value: 'O(log2 n)' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(screen.getByText(/Changes saved to shared database/i)).toBeInTheDocument();
    });

    // Verify persistence in dbClient
    const updatedBank = dbClient.getQuestionBank(matId);
    expect(updatedBank[0].question).toBe(
      'What is the worst-case time complexity of binary search?'
    );
    expect(updatedBank[0].options[1]).toBe('O(log2 n)');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.getByText('Algorithms & Data Structures')).toBeInTheDocument();
    });
  });
});
