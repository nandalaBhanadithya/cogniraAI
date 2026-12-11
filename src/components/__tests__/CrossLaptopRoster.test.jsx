import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { loadUsersStore, provisionUserAccount, resetAuthStoreForTests, signIn } from '../../services/authService';
import { assignCourseToStudents, listCourseAssignments, resetAssignmentStoreForTests } from '../../services/assignmentService';
import CourseManagementDrawer from '../CourseManagementDrawer';
import { replaceCourseEnrollment } from '../../../netlify/functions/lib/course-enrollment.mjs';

const response = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const offline = () => response({ configured: false, fallback: true });

beforeEach(() => {
  localStorage.clear();
  resetAuthStoreForTests();
  resetAssignmentStoreForTests();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('requires server confirmation on a hosted URL and preserves the issued ID across browser caches', async () => {
  vi.stubGlobal('window', { location: { hostname: 'lms.example.test' } });
  const learner = { name: 'Test Learner', email: 'student@example.test', plainPassword: 'example-pass' };
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => offline());
  expect(await provisionUserAccount(learner)).toMatchObject({ ok: false, error: expect.stringMatching(/server/i) });
  expect(loadUsersStore().some((user) => user.email === learner.email)).toBe(false);

  const user = { id: 'canonical-account', email: learner.email, name: learner.name, role: 'student', status: 'active' };
  fetch.mockImplementation(async (_url, options) => {
    const payload = JSON.parse(options.body);
    expect(payload.email).toBe(user.email);
    return response(payload.action === 'create_user_temp' ? { ok: true, user } : {
      ok: true, token: 'server-session-token', user,
    });
  });
  expect(await provisionUserAccount({ ...learner, email: ' STUDENT@EXAMPLE.TEST ' })).toMatchObject({ ok: true, syncStatus: 'synced', user });
  localStorage.clear();
  resetAuthStoreForTests();
  expect(await signIn('Student@Example.Test', learner.plainPassword)).toMatchObject({ ok: true, user });
  expect(loadUsersStore().find((entry) => entry.email === learner.email)?.id).toBe(user.id);
  expect(sessionStorage.getItem('cogniraai_jwt')).toBe('server-session-token');
  expect(localStorage.getItem('cogniraai_jwt')).toBeNull();
});

it('adds a fourth learner in the drawer without losing the three checked learners', async () => {
  const course = { id: 'roster-test', title: 'Python' };
  const students = ['Adithya', 'Bhanadithya', 'Alex', 'New Learner'].map((name, index) => ({
    id: `learner-${index}`, name, role: 'student', status: 'active',
  }));
  const roster = students.slice(0, 3).map((student) => ({ courseId: course.id, studentId: student.id }));
  localStorage.setItem('cognira_enrollments_cache_v1', JSON.stringify(roster));
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, options) => JSON.parse(options.body).action === 'list_users'
    ? response({ ok: true, users: students }) : offline());
  render(<CourseManagementDrawer isOpen course={course} existingAssignments={roster} />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Assign New Learner' }));
  await waitFor(() => expect(screen.getByRole('button', { name: /Enrollment Roster \(4\)/ })).toBeInTheDocument());
  for (const student of students) expect(screen.getByRole('checkbox', { name: `Assign ${student.name}` })).toBeChecked();
  expect(await listCourseAssignments({ courseId: course.id })).toHaveLength(4);
});

it('does not write a shared roster change to the local cache when the database rejects it', async () => {
  const roster = [{ courseId: 'python', studentId: 'existing' }];
  localStorage.setItem('cognira_enrollments_cache_v1', JSON.stringify(roster));
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
    JSON.stringify({ ok: false, managedEnrollment: true, error: 'Shared database unavailable.' }),
    { status: 503, headers: { 'Content-Type': 'application/json', 'X-Cognira-Data-Mode': 'shared' } },
  ));
  expect(await assignCourseToStudents({ courseId: 'python', studentIds: ['new'] }))
    .toMatchObject({ ok: false, error: 'Shared database unavailable.' });
  expect(JSON.parse(localStorage.getItem('cognira_enrollments_cache_v1'))).toEqual(roster);
});

it('adds to the backend roster without issuing a roster replacement', async () => {
  const course = { _id: 'python', title: 'Python' };
  const modern = ['adithya', 'bhana'].map((studentId) => ({ courseId: 'python', studentId }));
  const legacy = [{ playlist_id: 'python', student_id: 'alex' }];
  const remove = vi.fn();
  const rosterUpdate = vi.fn();
  const db = { collection(name) {
    if (name === 'private_course_rosters') return { updateOne: rosterUpdate };
    const rows = name === 'enrollments' ? modern : legacy;
    return {
      find: () => ({ toArray: async () => rows }),
      deleteMany: remove,
      bulkWrite: async (operations) => operations.forEach(({ updateOne }) => rows.push(updateOne.update.$setOnInsert)),
    };
  } };
  const roster = await replaceCourseEnrollment(db, course, ['new'], { id: 'teacher' }, '', { additive: true });
  expect(roster.map((row) => row.studentId).sort()).toEqual(['adithya', 'alex', 'bhana', 'new']);
  expect(remove).not.toHaveBeenCalled();
  expect(rosterUpdate).toHaveBeenCalledWith({ _id: course._id }, { $addToSet: { students: { $each: ['new'] } } }, { upsert: true });
});
