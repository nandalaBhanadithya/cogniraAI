import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { handleLearningReview } from '../netlify/functions/lib/learning-review.mjs';

test('an enrolled student requests sign-off, and only staff can record a signed certificate', async (t) => {
  const original = process.env.JWT_SECRET;
  const mode = process.env.GOOGLE_DRIVE_ENROLLED_PLAYBACK;
  const secret = 'learning-review-fixture-signature-secret';
  process.env.JWT_SECRET = secret;
  delete process.env.GOOGLE_DRIVE_ENROLLED_PLAYBACK;
  t.after(() => {
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
    if (mode === undefined) delete process.env.GOOGLE_DRIVE_ENROLLED_PLAYBACK;
    else process.env.GOOGLE_DRIVE_ENROLLED_PLAYBACK = mode;
  });
  const student = { id: 'learner', name: 'Alex Liu', role: 'student', email: 'learner@example.test', status: 'active' };
  const teacher = { id: 'teacher', name: 'Instructor', role: 'teacher', email: 'teacher@example.test', status: 'active' };
  let certificate;
  let events = [];
  const db = { collection: (name) => ({
    users: { find: ({ id }) => ({ limit: () => ({ toArray: async () => [teacher, student].filter((user) => user.id === id) }) }) },
    playlists: { findOne: async () => ({ title: 'Python' }) },
    enrollments: { findOne: async () => ({ courseId: 'course', studentId: student.id }) },
    course_certificates: {
      updateOne: async (_filter, update) => { certificate ||= update.$setOnInsert; },
      findOne: async () => certificate,
      findOneAndUpdate: async (filter, update) => {
        assert.equal(filter.id, certificate.id);
        assert.equal(filter.status, 'pending_teacher_signoff');
        certificate = { ...certificate, ...update.$set };
        return certificate;
      },
    },
    activity_logs: { bulkWrite: async (writes) => { events = writes.map((row) => row.updateOne.update.$setOnInsert); } },
  })[name] };
  const request = (account) => {
    const encode = (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url');
    const unsigned = `${encode({ alg: 'HS256' })}.${encode({
      sub: account.id, email: account.email, exp: Math.floor(Date.now() / 1000) + 60,
    })}`;
    const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
    return new Request('http://localhost/api/db-gateway', { method: 'POST',
      headers: { Authorization: `Bearer ${unsigned}.${signature}` } });
  };

  const pendingResponse = await handleLearningReview(request(student), db, {
    action: 'request_certificate_signoff', courseId: 'course', certificate: { studentId: 'another-user' },
  });
  const pending = (await pendingResponse.json()).certificate;
  assert.equal(pending.studentId, student.id);
  assert.equal(pending.status, 'pending_teacher_signoff');
  assert.equal(pending.signed_at, null);
  assert.match(pending.certificate_id, /^CERT-\d{4}-\d{6}$/);
  const sign = { action: 'sign_certificate', certificateId: pending.id };
  assert.equal((await handleLearningReview(request(student), db, sign)).status, 403);
  const signed = (await (await handleLearningReview(request(teacher), db, sign)).json()).certificate;
  assert.equal(signed.status, 'published');
  assert.ok(Date.parse(signed.signed_at));
  assert.equal(signed.signedByTeacherId, teacher.id);

  await handleLearningReview(request(student), db, { action: 'save_learning_activity', entries: [4, 5].map((switches) => ({
    id: `event-${switches}`, student_id: student.id, course_id: 'course', event_type: 'quiz_departure', metadata: { switches, flagged: false },
  })) });
  assert.deepEqual(events.map((event) => event.metadata.flagged), [false, true]);
});
