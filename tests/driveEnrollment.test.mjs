import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { handleCourseEnrollmentAction } from '../netlify/functions/lib/course-enrollment.mjs';
import { canPlayEnrolledVideo } from '../netlify/functions/drive-video.mjs';

test('staff-confirmed enrollment authorizes the matching Drive lesson and removal revokes access', async (t) => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = 'testing-secret-used-only-for-unit-tests';
  process.env.JWT_SECRET = secret;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });

  const fileId = 'exampleDriveFile001';
  const course = { _id: 'course', title: 'Python' };
  const lesson = { _id: 'lesson', playlist_id: course._id, video_url: `https://drive.google.com/file/d/${fileId}/preview` };
  const teacher = { id: 'staff', email: 'staff@example.test', role: 'teacher', status: 'active' };
  const enrolled = { id: 'enrolled', email: 'enrolled@example.test', role: 'student', status: 'active' };
  const outsider = { id: 'outsider', email: 'outsider@example.test', role: 'student', status: 'active' };
  const rosters = new Map();
  const enrollmentMirror = { deleteMany: async () => {}, bulkWrite: async () => {}, find: () => ({ toArray: async () => [] }) };
  const db = { collection: (name) => ({
    users: { find: ({ id }) => ({ limit: () => ({ toArray: async () => [teacher, enrolled, outsider].filter((user) => user.id === id) }) }) },
    playlists: { findOne: async ({ _id }) => _id === course._id ? course : null },
    playlist_items: { findOne: async ({ _id }) => _id === lesson._id ? lesson : null },
    enrollments: enrollmentMirror,
    playlist_assignments: enrollmentMirror,
    private_course_rosters: {
      findOne: async ({ _id, students }) => rosters.get(_id)?.includes(students) ? { _id } : null,
      updateOne: async ({ _id }, change) => {
        if (change.$set) rosters.set(_id, change.$set.students);
        else if (change.$addToSet) rosters.set(_id, [...new Set([...(rosters.get(_id) || []), ...change.$addToSet.students.$each])]);
        else if (change.$pull) rosters.set(_id, rosters.get(_id).filter((student) => !change.$pull.students.$in.includes(student)));
      },
    },
  })[name] };

  function requestFor(user, secretOverride = secret) {
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const header = encode({ alg: 'HS256', typ: 'JWT' });
    const claim = encode({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 300 });
    const signature = createHmac('sha256', secretOverride).update(`${header}.${claim}`).digest('base64url');
    return new Request('http://localhost/api/db-gateway', { method: 'POST',
      headers: { Authorization: `Bearer ${header}.${claim}.${signature}`, 'x-user-role': 'teacher' } });
  }

  const assignment = { action: 'assign_course_students', courseId: course._id, studentIds: [enrolled.id] };
  const playback = { lessonId: lesson._id, fileId, account: enrolled };
  assert.equal(await canPlayEnrolledVideo(db, playback), false);
  assert.equal((await handleCourseEnrollmentAction(requestFor(outsider), db, assignment)).status, 403);
  assert.equal((await handleCourseEnrollmentAction(requestFor(teacher, 'invalid secret'), db, assignment)).status, 401);
  assert.equal((await handleCourseEnrollmentAction(requestFor(teacher), db, assignment)).status, 200);
  assert.equal(await canPlayEnrolledVideo(db, playback), true);
  assert.equal(await canPlayEnrolledVideo(db, { ...playback, account: outsider }), false);
  assert.equal(await canPlayEnrolledVideo(db, { ...playback, fileId: 'differentDriveFile' }), false);

  const removal = { action: 'unassign_course_student', courseId: course._id, studentId: enrolled.id };
  assert.equal((await handleCourseEnrollmentAction(requestFor(teacher), db, removal)).status, 200);
  assert.equal(await canPlayEnrolledVideo(db, playback), false);
});
