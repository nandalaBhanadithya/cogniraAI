import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { handleSupport } from '../netlify/functions/lib/support.mjs';

test('support roles, student identity, and resolution persist through the gateway', async () => {
  const secret = 'test-support-auth-secret-at-least-thirty-two';
  const restore = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  const users = ['student', 'teacher', 'admin'].map((role) => ({
    id: role, name: role, email: `${role}@example.test`, role, status: 'active',
  }));
  const rows = new Map();
  const db = { collection(name) {
    if (name === 'users') return {
      find: ({ id }) => ({ limit: () => ({ toArray: async () => users.filter((user) => user.id === id) }) }),
    };
    if (name === 'enrollments') return { findOne: async () => ({ courseId: 'python' }) };
    if (name === 'playlist_assignments') return { findOne: async () => null };
    assert.equal(name, 'support_threads');
    return {
      findOne: async ({ _id }) => rows.get(_id),
      find: (query) => ({ sort: () => ({ limit: () => ({ toArray: async () =>
        [...rows.values()].filter((row) => (!query.kind || row.kind !== query.kind.$ne) &&
          (!query.studentId || row.studentId === query.studentId)),
      }) }) }),
      updateOne: async ({ _id }, update) => {
        if (update.$setOnInsert && !rows.has(_id)) rows.set(_id, structuredClone(update.$setOnInsert));
        if (update.$set) Object.assign(rows.get(_id), update.$set);
        if (update.$addToSet) rows.get(_id).replies.push(update.$addToSet.replies);
      },
    };
  } };
  async function call(role, operation, thread) {
    const actor = users.find((user) => user.role === role);
    const payload = Buffer.from(JSON.stringify({ sub: actor.id, email: actor.email, exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url');
    const signed = `e30.${payload}`;
    const signature = createHmac('sha256', secret).update(signed).digest('base64url');
    const request = new Request('https://example.test/api/db-gateway', { headers: { authorization: `Bearer ${signed}.${signature}` } });
    const response = await handleSupport(request, db, { operation, thread });
    return { status: response.status, ...await response.json() };
  }
  try {
    await call('student', 'create', { id: 'help', kind: 'technical', studentId: 'forged', questionText: 'PDF fails to open.' });
    await call('student', 'create', { id: 'lesson', kind: 'inconsistency', courseId: 'python', page: 3, questionText: 'The example uses an incorrect value.' });
    assert.deepEqual((await call('teacher', 'list')).rows.map((row) => row.id), ['lesson']);
    assert.equal((await call('teacher', 'update', { id: 'help', status: 'resolved' })).status, 403);
    assert.equal((await call('student', 'update', { id: 'lesson', status: 'resolved' })).status, 403);
    const { row } = await call('admin', 'update', { id: 'help', status: 'resolved', reply: { id: 'note', text: 'The file has been restored.' } });
    assert.equal(row.studentId, 'student');
    assert.equal(row.replies[0].text, 'The file has been restored.');
    const view = (await call('student', 'list')).rows;
    assert.equal(view.find((entry) => entry.id === 'help').status, 'resolved');
    assert.equal(view.find((entry) => entry.id === 'lesson').page, 3);
  } finally {
    if (restore === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = restore;
  }
});
