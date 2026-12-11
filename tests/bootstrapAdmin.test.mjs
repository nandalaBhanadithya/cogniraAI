import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('bootstrap admin and admin-provisioned teacher/student sign in across sessions', async () => {
  const prevCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cognira-bootstrap-'));
  const prevEnv = {
    BOOTSTRAP_ADMIN_EMAIL: process.env.BOOTSTRAP_ADMIN_EMAIL,
    BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD,
    BOOTSTRAP_ADMIN_NAME: process.env.BOOTSTRAP_ADMIN_NAME,
    JWT_SECRET: process.env.JWT_SECRET,
  };

  process.chdir(tmpDir);
  process.env.BOOTSTRAP_ADMIN_EMAIL = 'founder@cognira.ai';
  process.env.BOOTSTRAP_ADMIN_PASSWORD = 'RootAdmin#2026_Secure';
  process.env.BOOTSTRAP_ADMIN_NAME = 'Founder Admin';
  process.env.JWT_SECRET = 'cogniraai-bootstrap-test-secret-key-32-chars';

  try {
    const { bootstrapAdminRecord, ensureBootstrapAdmin } = await import(
      new URL('../netlify/functions/lib/access.mjs', import.meta.url)
    );
    const { handleAuthRequest } = await import(
      new URL('../server/sharedDevStore.mjs', import.meta.url)
    );

    const record = bootstrapAdminRecord();
    assert.equal(record.email, 'founder@cognira.ai');
    assert.equal(record.name, 'Founder Admin');
    assert.equal(record.role, 'admin');

    // Verify ensureBootstrapAdmin upserts cleanly into a collection mock
    const stored = [];
    const mockUsersCol = {
      findOne: async ({ email }) => stored.find((u) => u.email === email) || null,
      updateOne: async ({ _id }, update) => {
        const target = stored.find((u) => u._id === _id || u.id === _id);
        if (target && update?.$set) Object.assign(target, update.$set);
        if (!target && update?.$setOnInsert) stored.push({ _id, ...update.$setOnInsert });
      },
    };
    await ensureBootstrapAdmin(mockUsersCol, record);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].email, 'founder@cognira.ai');

    // 1. Bootstrap Admin signs in
    const adminLogin = handleAuthRequest({
      action: 'login',
      email: 'founder@cognira.ai',
      password: 'RootAdmin#2026_Secure',
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.ok, true);
    assert.equal(adminLogin.data.user.role, 'admin');
    const adminAuth = `Bearer ${adminLogin.data.token}`;

    // 2. Admin creates Teacher & Student accounts
    const teacherRes = handleAuthRequest(
      {
        action: 'create_user_temp',
        name: 'Prof. Maya',
        email: 'maya@cognira.ai',
        role: 'teacher',
        tempPassword: 'TempTeach#1',
      },
      adminAuth
    );
    assert.equal(teacherRes.status, 201);
    assert.equal(teacherRes.data.user.role, 'teacher');

    const studentRes = handleAuthRequest(
      {
        action: 'create_user_temp',
        name: 'Manas Viswanauth',
        email: 'manas@cognira.ai',
        role: 'student',
        tempPassword: 'TempStud#1',
      },
      adminAuth
    );
    assert.equal(studentRes.status, 201);
    assert.equal(studentRes.data.user.role, 'student');

    // 3. Teacher & Student activate permanent password and sign in on separate sessions
    const teacherActivate = handleAuthRequest({
      action: 'change_temp_password',
      email: 'maya@cognira.ai',
      currentTempPassword: 'TempTeach#1',
      newPermanentPassword: 'MayaPermanent#2026',
    });
    assert.equal(teacherActivate.status, 200);
    assert.equal(teacherActivate.data.ok, true);

    const teacherLogin = handleAuthRequest({
      action: 'login',
      email: 'maya@cognira.ai',
      password: 'MayaPermanent#2026',
    });
    assert.equal(teacherLogin.status, 200);
    assert.equal(teacherLogin.data.user.role, 'teacher');

    const studentActivate = handleAuthRequest({
      action: 'change_temp_password',
      email: 'manas@cognira.ai',
      currentTempPassword: 'TempStud#1',
      newPermanentPassword: 'ManasPermanent#2026',
    });
    assert.equal(studentActivate.status, 200);
    assert.equal(studentActivate.data.ok, true);

    const studentLogin = handleAuthRequest({
      action: 'login',
      email: 'manas@cognira.ai',
      password: 'ManasPermanent#2026',
    });
    assert.equal(studentLogin.status, 200);
    assert.equal(studentLogin.data.user.role, 'student');

    // 4. Separate sessions verify independently
    const teacherSession = handleAuthRequest(
      { action: 'current_session' },
      `Bearer ${teacherLogin.data.token}`
    );
    const studentSession = handleAuthRequest(
      { action: 'current_session' },
      `Bearer ${studentLogin.data.token}`
    );
    assert.equal(teacherSession.data.user.email, 'maya@cognira.ai');
    assert.equal(studentSession.data.user.email, 'manas@cognira.ai');
  } finally {
    process.chdir(prevCwd);
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
