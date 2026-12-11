import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signServerJwt } from '../netlify/functions/auth.mjs';
import { handleAuthRequest } from '../server/sharedDevStore.mjs';
import { bootstrapAdminRecord, ensureBootstrapAdmin, inspectAccountSession, verifiedAccount } from '../netlify/functions/lib/access.mjs';

test('a token issued after server configuration is loaded survives account refresh', async (t) => {
  const original = process.env.JWT_SECRET;
  t.after(() => {
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  });
  process.env.JWT_SECRET = 'test-session-refresh-private-key-32';
  const user = { id: 'learner', name: 'Learner', email: 'Learner@example.test', role: 'student', status: 'active' };
  const db = {
    collection: () => ({
      find: ({ id }) => ({ limit: () => ({ toArray: async () => id === user.id ? [user] : [] }) }),
    }),
  };
  const token = signServerJwt(user);
  const request = new Request('https://example.test/api/auth', { headers: { authorization: `Bearer ${token}` } });
  assert.equal((await verifiedAccount(request, db))?.id, user.id);
  user.role = 'teacher';
  const refreshed = await inspectAccountSession(request, db);
  assert.equal(refreshed.role, 'student');
  assert.equal(refreshed.account.role, 'teacher');
  user.sessionVersion = 'after-reset';
  assert.equal((await inspectAccountSession(request, db)).reason, 'session_revoked');
  process.env.JWT_SECRET = 'different-test-session-private-key';
  assert.equal(await verifiedAccount(request, db), null);
});

test('bootstrap creates a canonical Admin once and refuses to elevate an existing student', async () => {
  const env = { BOOTSTRAP_ADMIN_EMAIL: ' Owner@Example.Test ', BOOTSTRAP_ADMIN_PASSWORD: 'example-long-password' };
  const record = bootstrapAdminRecord(env);
  assert.equal(record.email, 'owner@example.test');
  assert.equal(record.role, 'admin');
  assert.equal(record.mustChangePassword, false);
  assert.notEqual(record.passwordHash, env.BOOTSTRAP_ADMIN_PASSWORD);
  assert.throws(() => bootstrapAdminRecord({ ...env, BOOTSTRAP_ADMIN_EMAIL: 'admin@cognira.ai' }), /non-demo/);
  assert.equal(bootstrapAdminRecord({ ...env, BOOTSTRAP_ADMIN_PASSWORD: '  abcdefgh  ' }).passwordHash,
    bootstrapAdminRecord({ ...env, BOOTSTRAP_ADMIN_PASSWORD: 'abcdefgh' }).passwordHash);
  assert.throws(() => bootstrapAdminRecord({ BOOTSTRAP_ADMIN_PASSWORD: 'abcdefgh' }), /Set BOOTSTRAP_ADMIN_EMAIL/);
  assert.throws(() => bootstrapAdminRecord({ BOOTSTRAP_ADMIN_EMAIL: 'owner@example.test' }), /Set BOOTSTRAP_ADMIN_PASSWORD/);
  assert.throws(() => bootstrapAdminRecord({ ...env, BOOTSTRAP_ADMIN_PASSWORD: 'abcdefg' }), /at least 8/);
  let stored;
  let writes = 0;
  const users = {
    findOne: async () => stored,
    updateOne: async ({ _id }, both) => { assert.equal(_id, record.id); stored = both.$setOnInsert; writes++; },
  };
  await ensureBootstrapAdmin(users, record);
  await ensureBootstrapAdmin(users, bootstrapAdminRecord({ ...env, BOOTSTRAP_ADMIN_PASSWORD: 'different-long-password' }));
  assert.equal(writes, 1);
  assert.equal(stored.passwordHash, record.passwordHash);
  stored = { ...stored, role: 'student' };
  await assert.rejects(ensureBootstrapAdmin(users, record), /not an active Admin/);
});

test('isolated demo issues and verifies Student, Teacher, and Admin sessions', (t) => {
  const original = process.env.LMS_ISOLATED_DEMO_MODE;
  process.env.LMS_ISOLATED_DEMO_MODE = 'true';
  t.after(() => {
    if (original === undefined) delete process.env.LMS_ISOLATED_DEMO_MODE;
    else process.env.LMS_ISOLATED_DEMO_MODE = original;
  });
  for (const [role, email, password] of [
    ['student', 'alex.liu@cognira.ai', 'Student@2026!'],
    ['teacher', 'aris.thorne@cognira.ai', 'Teacher@2026!'],
    ['admin', 'admin@cognira.ai', 'Admin@2026!'],
  ]) {
    const login = handleAuthRequest({ action: 'login', email, password });
    assert.equal(login.status, 200);
    assert.equal(login.data.user.role, role);
    const current = handleAuthRequest({ action: 'current_session' }, `Bearer ${login.data.token}`);
    assert.equal(current.data.user.role, role);
  }
});
