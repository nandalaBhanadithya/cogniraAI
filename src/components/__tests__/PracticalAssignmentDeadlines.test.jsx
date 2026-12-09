import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AssignmentBuilderModal from '../AssignmentBuilderModal';
import TeacherAssignmentsQueue from '../TeacherAssignmentsQueue';
import StudentPlaylistView from '../StudentPlaylistView';
import { assignPlaylistToStudents, createPlaylist } from '../../services/playlistClient';
import { assignmentDueAt, createPracticalAssignment, listAssignmentSubmissions, listLocalAssignmentPage, listPracticalAssignments, resetPracticalAssignmentsForTests, submitPracticalAssignment } from '../../services/practicalAssignmentService';

afterEach(() => {
  cleanup();
  resetPracticalAssignmentsForTests();
});

it.each([24, 72])('creates a course-wide assignment due %i hours after save', async (hours) => {
  const onCreated = vi.fn();
  render(<AssignmentBuilderModal isOpen courseId="course" moduleTitle="Python" onCreated={onCreated} />);
  fireEvent.change(screen.getByPlaceholderText(/implement raft/i), { target: { value: 'Practice Python' } });
  fireEvent.change(screen.getByPlaceholderText(/describe deliverables/i), { target: { value: 'Write a function.' } });
  fireEvent.click(screen.getByRole('button', { name: `+${hours}h` }));
  fireEvent.click(screen.getByRole('button', { name: 'Save Assignment' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalled());
  const [record] = listPracticalAssignments('course');
  expect(record.moduleId).toBeNull();
  expect(record.course_id).toBe('course');
  expect(Date.parse(record.due_at) - Date.parse(record.createdAt)).toBe(hours * 3_600_000);
});

it('honors a manual deadline override and rejects a late submission', async () => {
  const onCreated = vi.fn();
  render(<AssignmentBuilderModal isOpen courseId="course" onCreated={onCreated} />);
  fireEvent.change(screen.getByPlaceholderText(/implement raft/i), { target: { value: 'Practice Python' } });
  fireEvent.change(screen.getByPlaceholderText(/describe deliverables/i), { target: { value: 'Write a function.' } });
  fireEvent.click(screen.getByRole('button', { name: '+72h' }));
  fireEvent.change(screen.getByLabelText(/due date and time/i), { target: { value: '2000-01-01T10:30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Assignment' }));
  await waitFor(() => expect(onCreated).toHaveBeenCalled());
  const [record] = listPracticalAssignments('course');
  expect(assignmentDueAt(record)).toBe(new Date('2000-01-01T10:30').getTime());
  expect(submitPracticalAssignment({ assignmentId: record.id, courseId: 'course', content: 'solution' }).ok).toBe(false);
});

it('opens the course assignment filter without launching the lecture when the badge is clicked', async () => {
  const { playlist } = await createPlaylist({ title: 'Test Course', userRole: 'teacher' });
  const studentId = 'assignment-badge-test-student';
  await assignPlaylistToStudents({ playlistId: playlist.id, studentIds: [studentId] });
  const openAssignments = vi.fn();
  const launchCourse = vi.fn();
  render(<StudentPlaylistView studentId={studentId} assignmentBadges={{ [playlist.id]: 2 }}
    onOpenAssignments={openAssignments} onLaunchCourse={launchCourse} />);
  const badge = await screen.findByRole('button', { name: 'Assignments for Test Course (2 pending)' });
  fireEvent.click(badge);
  expect(openAssignments).toHaveBeenCalledWith(playlist.id);
  expect(launchCourse).not.toHaveBeenCalled();
});

const queueRubric = [
  { id: 'function', criterion: 'Functionality', maxPoints: 40 },
  { id: 'quality', criterion: 'Code quality', maxPoints: 30 },
  { id: 'tests', criterion: 'Tests', maxPoints: 30 },
];

it('paginates the offline catalog without mixing in student rows', () => {
  for (let index = 0; index < 27; index += 1) {
    createPracticalAssignment({ courseId: 'course', title: 'Task ' + index, prompt: 'Submit a solution', rubric: queueRubric });
  }
  const first = listLocalAssignmentPage({ kind: 'published', page: 1 });
  const second = listLocalAssignmentPage({ kind: 'published', page: 2 });
  expect(first.total).toBe(27);
  expect(first.rows).toHaveLength(25);
  expect(second.rows).toHaveLength(2);
  expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(27);
  expect(first.metrics).toMatchObject({ published: 27, review: 0, graded: 0 });
});

it('grades a filtered submission and opens the next unreviewed student', async () => {
  const { assignment } = createPracticalAssignment({ courseId: 'course', title: 'Build it', prompt: 'Submit a solution', rubric: queueRubric });
  const submit = (studentId, studentName) => submitPracticalAssignment({
    assignmentId: assignment.id, courseId: 'course', studentId, studentName, content: 'https://github.com/example/answer',
  });
  const first = submit('one', 'First learner').submission;
  submit('two', 'Second learner');
  render(<TeacherAssignmentsQueue courses={[{ id: 'course', title: 'Python' }]} onEdit={vi.fn()} notify={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'View Submissions' }));
  fireEvent.click(await screen.findByRole('button', { name: 'First learner' }));
  await screen.findByRole('dialog', { name: 'First learner' });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Functionality' }), { target: { value: '30' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Remarks' }), { target: { value: 'Add edge cases' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save & Next Unreviewed' }));
  await screen.findByRole('dialog', { name: 'Second learner' });
  expect(listAssignmentSubmissions().find((row) => row.id === first.id)).toMatchObject({
    status: 'graded', scorePct: 30, feedback: 'Add edge cases',
  });
});
