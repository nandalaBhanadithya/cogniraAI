import { activeSigningSecret, enrollmentPlaybackEnabled, adminRoles, staffRoles, hasDefaultDemoPassword, inspectAccountSession, verifiedAccount } from './lib/access.mjs';
import { bootstrapAdminRecord, ensureBootstrapAdmin } from './lib/access.mjs';
// netlify/functions/auth.mjs
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';

const DB_NAME = 'cogniraai_lms';
let cachedClient = null;
let seededThisInstance = false;

async function getDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) return null;
  if (!cachedClient) {
    cachedClient = new MongoClient(uri, {
      maxPoolSize: 3,
      maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 4000,
    });
    await cachedClient.connect();
  }
  return cachedClient.db(DB_NAME);
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(String(password ?? '')).digest('hex');
}

function matchesPassword(user, inputPassword) {
  if (!user) return false;
  const raw = String(inputPassword ?? '');
  const trimmed = raw.trim();
  if (user.passwordHash) {
    return (
      user.passwordHash === hashPassword(raw) ||
      (trimmed.length > 0 && user.passwordHash === hashPassword(trimmed))
    );
  }
  if (user.password !== undefined) {
    return user.password === raw || (trimmed.length > 0 && user.password === trimmed);
  }
  return false;
}

async function ensureSeededUsers(usersCol) {
  if (seededThisInstance) return;
  const now = new Date().toISOString();
  const seeds = [
    {
      id: 'usr-admin-root',
      name: 'Sarah Jenkins',
      email: 'admin@cognira.ai',
      passwordHash: hashPassword('Admin@2026!'),
      role: 'admin',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
    {
      id: 'usr-student-alex',
      name: 'Alex Liu',
      email: 'alex.liu@cognira.ai',
      passwordHash: hashPassword('Student@2026!'),
      role: 'student',
      studentCode: 'STU-2026-1042',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
    {
      id: 'usr-teacher-aris',
      name: 'Dr. Aris Thorne',
      email: 'aris.thorne@cognira.ai',
      passwordHash: hashPassword('Teacher@2026!'),
      role: 'teacher',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
  ];
  await Promise.all(
    seeds.map((seed) =>
      usersCol.updateOne(
        { email: seed.email },
        { $setOnInsert: seed },
        { upsert: true }
      )
    )
  );
  seededThisInstance = true;
}

const VALID_ROLES = new Set(['student', 'teacher', 'admin', 'co_admin']);

function normalizeRole(role) {
  const clean = String(role || 'student').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return VALID_ROLES.has(clean) ? clean : 'student';
}

function sanitizeServerUser(user) {
  if (!user) return null;
  const { _id, password: _p, passwordHash: _ph, ...safe } = user;
  return { ...safe, id: String(safe.id || _id), email: String(safe.email || '').trim().toLowerCase() };
}

export function signServerJwt(user, overrides = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: String(user.email || '').trim().toLowerCase(),
      name: user.name,
      role: user.role,
      studentCode: user.studentCode || '',
      status: user.status,
      sessionVersion: user.sessionVersion || '',
      mustChangePassword:
        overrides.mustChangePassword !== undefined
          ? Boolean(overrides.mustChangePassword)
          : Boolean(user.mustChangePassword),
      iat: nowSec,
      exp: nowSec + 60 * 60 * 8,
    })
  ).toString('base64url');
  const secret = activeSigningSecret() || process.env.JWT_SECRET || 'cogniraai-rbac-hmac-key-2026';
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      },
    });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method Not Allowed' }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  if (body?.action === 'auth_mode') return Response.json({ ok: true, demoAvailable: false });
  const db = await getDb().catch(() => null);
  if (!db) {
    if (process.env.MONGODB_URI) return Response.json({ ok: false, error: 'Account database is temporarily unavailable.' }, { status: 503 });
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  const usersCol = db.collection('users');
  await ensureSeededUsers(usersCol);
  const { action } = body || {};
  const findByEmail = (email) => usersCol.findOne({ email }, { collation: { locale: 'en', strength: 2 } });
  if (action === 'current_session') {
    if (!activeSigningSecret()) return Response.json({ configured: false, fallback: true });
    const session = await inspectAccountSession(req, db).catch(() => null);
    if (!session) return Response.json({ ok: false, error: 'Account verification is temporarily unavailable.' }, { status: 503 });
    const { account, reason, role } = session;
    const errors = {
      missing_session: 'No active session. Sign in to continue.',
      invalid_signature: 'This session is no longer valid on this server. Sign in again.',
      session_expired: 'Your session expired. Sign in to continue.',
      account_missing: 'This account is no longer available.',
      identity_mismatch: 'Your account identity has changed. Sign in with your current email.',
      account_inactive: 'Your account is inactive. Contact an administrator.',
      password_change_required: 'Your password was reset. Sign in with your temporary password.',
      session_revoked: 'Your password or access credentials changed. Sign in again.',
      demo_disabled: 'Demo sign-in is available only in isolated local mode.',
    };
    if (!account) {
      console.warn('Account session rejected', reason);
      return Response.json({ ok: false, invalidSession: true, reason, error: errors[reason] || 'Your session could not be verified.' }, { status: 401 });
    }
    return Response.json({ ok: true, user: sanitizeServerUser(account), ...(role !== account.role && { token: signServerJwt(account) }) });
  }
  if (['request_password_reset', 'list_password_resets', 'resolve_password_reset'].includes(action)) {
    if (!activeSigningSecret()) return Response.json({ configured: false, fallback: true });
    const requests = db.collection('password_reset_requests');
    const list = (filter = {}) => requests.find(filter).sort({ requestedAt: -1 }).limit(500).toArray();
    if (action === 'request_password_reset') {
      const email = String(body.email || '').trim().toLowerCase();
      const user = await findByEmail(email);
      if (user?.id && user.status === 'active' && !hasDefaultDemoPassword(user)) {
        const previous = await requests.findOne({ _id: user.id });
        if (previous?.status !== 'pending') {
          await requests.updateOne({ _id: user.id }, { $set: {
            id: crypto.randomUUID(), userId: user.id, userName: user.name, email, role: user.role,
            status: 'pending', requestedAt: new Date().toISOString(),
          } }, { upsert: true });
        }
      }
      return Response.json({ ok: true, message: 'If this account is eligible, the reset request is pending admin approval.' });
    }
    const admin = await verifiedAccount(req, db);
    if (!admin || !adminRoles.includes(admin.role)) return Response.json({ ok: false, error: 'Administrator authorization is required.' }, { status: 403 });
    if (action === 'list_password_resets') return Response.json({ ok: true, requests: await list({ status: 'pending' }) });
    const request = await requests.findOne({ id: String(body.requestId || ''), status: 'pending' });
    const approval = body.status === 'approved';
    const password = String(body.tempPassword || '');
    const target = request && await usersCol.findOne({ id: request.userId });
    if (!request || !target || (admin.role === 'co_admin' && adminRoles.includes(target.role)) ||
        !['approved', 'rejected'].includes(body.status) || (approval && (target.status !== 'active' || password.length < 8))) {
      return Response.json({ ok: false, error: 'This reset request is unavailable or cannot be changed.' }, { status: 409 });
    }
    const claimed = await requests.updateOne({ _id: request._id, id: request.id, status: 'pending' },
      { $set: { status: approval ? 'processing' : 'rejected', resolvedAt: new Date().toISOString() } });
    if (!claimed.matchedCount) return Response.json({ ok: false, error: 'This reset request has already been handled.' }, { status: 409 });
    if (approval) {
      try {
        const changed = await usersCol.updateOne({ _id: target._id, status: 'active' }, {
          $set: { passwordHash: hashPassword(password), mustChangePassword: true, sessionVersion: crypto.randomUUID() },
          $unset: { password: '' },
        });
        if (!changed.matchedCount) throw new Error('Account unavailable');
      } catch {
        await requests.updateOne({ _id: request._id, id: request.id }, { $set: { status: 'pending' } });
        return Response.json({ ok: false, error: 'The server could not update the temporary password.' }, { status: 503 });
      }
      await requests.updateOne({ _id: request._id, id: request.id }, { $set: { status: 'approved' } });
    }
    return Response.json({ ok: true, requests: await list({ status: 'pending' }),
      user: sanitizeServerUser(approval ? { ...target, mustChangePassword: true } : target) });
  }
  if (action === 'delete_user') {
    const account = await verifiedAccount(req, db);
    if (!account || !adminRoles.includes(account.role)) {
      return Response.json({ ok: false, error: 'Authorized administrator required.' }, { status: 403 });
    }
    const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
    if (!userId || userId === account.id || ['usr-admin-root', 'usr-student-alex', 'usr-teacher-aris'].includes(userId)) {
      return Response.json({ ok: false, error: 'This account cannot be deleted.' }, { status: 403 });
    }
    const filter = { id: userId, ...(account.role === 'co_admin' && { role: { $nin: adminRoles } }) };
    const result = await usersCol.deleteOne(filter);
    if (!result.deletedCount) {
      return Response.json({ ok: false, error: 'Account unavailable or protected.' }, { status: 404 });
    }
    return Response.json({ ok: true, deletedUserId: userId });
  }
  let staffAccount = null;
  {
    const accountMutations = ['create_user_temp', 'provision_user', 'admin_reset_temp_password',
      'approve_user', 'reject_user', 'suspend_user', 'reactivate_user', 'promote_user_role'];
    if (accountMutations.includes(action) || action === 'list_users') {
      const account = await verifiedAccount(req, db);
      const permitted = action === 'list_users' ? staffRoles : adminRoles;
      if (!account || !permitted.includes(account.role)) {
        return Response.json({ ok: false, error: 'Authorized LMS account required.' }, { status: 403 });
      }
      staffAccount = account;
    }
  }

  if (action === 'request_access') {
    const email = String(body.email || '').trim().toLowerCase();
    const existing = await findByEmail(email);
    if (existing) return Response.json({ ok: false, error: 'Email already registered' }, { status: 409 });

    const role = body.role === 'teacher' ? 'teacher' : 'student';
    const doc = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: String(body.name || '').trim(),
      email,
      passwordHash: hashPassword(String(body.password || '').trim()),
      role,
      ...(role === 'student'
        ? { studentCode: `STU-${new Date().getFullYear()}-${1000 + Math.floor(Math.random() * 9000)}` }
        : {}),
      status: 'pending',
      mustChangePassword: false,
      createdAt: new Date().toISOString(),
    };
    await usersCol.insertOne(doc);
    return Response.json({ ok: true, status: 'pending', user: sanitizeServerUser(doc) }, { status: 201 });
  }

  if (action === 'login_otp') {
    if (!activeSigningSecret()) return Response.json({ configured: false, fallback: true });
    const email = String(body.email || '').trim().toLowerCase();
    const { default: verifyEmail } = await import('./send-email.js');
    const verification = await verifyEmail(new Request(req.url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'verify_otp', email, code: body.code, challengeToken: body.challengeToken }),
    }));
    const proof = await verification.json();
    if (!verification.ok || !proof.verified) return Response.json(proof, { status: verification.status });
    const user = await findByEmail(email);
    if (!user?.id || user.status !== 'active' || hasDefaultDemoPassword(user)) {
      return Response.json({ ok: false, error: 'An active LMS account is required.' }, { status: 403 });
    }
    if (user.mustChangePassword) {
      return Response.json({ ok: false, error: 'Sign in with your temporary password to set a new password first.' }, { status: 403 });
    }
    const challengeId = crypto.createHash('sha256').update(String(body.challengeToken)).digest('hex');
    const claim = await db.collection('used_login_challenges').updateOne(
      { _id: challengeId }, { $setOnInsert: { usedAt: new Date() } }, { upsert: true },
    );
    if (!claim.upsertedCount) return Response.json({ ok: false, error: 'This OTP has already been used.' }, { status: 409 });
    const token = signServerJwt(user);
    return Response.json({ ok: true, gate: 'active', token, user: sanitizeServerUser(user) });
  }

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    let user = await findByEmail(email);
    const bootstrapEmail = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
    if ((!user || !matchesPassword(user, body.password)) && (bootstrapEmail === email || !user) &&
        (process.env.BOOTSTRAP_ADMIN_EMAIL !== undefined || process.env.BOOTSTRAP_ADMIN_PASSWORD !== undefined)) {
      try {
        const record = bootstrapAdminRecord();
        if (record && record.email === email) {
          if (!activeSigningSecret()) throw new Error('Set JWT_SECRET on the server to at least 32 characters for shared Admin sign-in.');
          await ensureBootstrapAdmin(usersCol, record);
          user = await findByEmail(email);
          if (user?.id === record.id && !matchesPassword(user, body.password) && matchesPassword(record, body.password)) {
            const credentials = { passwordHash: record.passwordHash, mustChangePassword: false, sessionVersion: crypto.randomUUID() };
            const change = await usersCol.updateOne(
              { _id: user._id, status: 'active', role: 'admin', passwordHash: user.passwordHash },
              { $set: credentials, $unset: { password: '' } },
            );
            user = change.matchedCount ? { ...user, ...credentials, password: undefined } : await findByEmail(email);
          }
        }
      } catch (error) {
        return Response.json({ ok: false, error: error.message }, { status: 503 });
      }
    }
    const bootstrapPassword = process.env.LMS_BOOTSTRAP_ADMIN_PASSWORD;
    if (activeSigningSecret() && user?.id === 'usr-admin-root' && hasDefaultDemoPassword(user) &&
        bootstrapPassword?.length >= 16 && hashPassword(body.password) === hashPassword(bootstrapPassword)) {
      const passwordHash = hashPassword(bootstrapPassword);
      const result = await usersCol.updateOne({ _id: user._id, passwordHash: user.passwordHash }, {
        $set: { passwordHash }, $unset: { password: '' },
      });
      if (result.matchedCount) user = { ...user, password: undefined, passwordHash };
    }
    if (matchesPassword(user, body.password) && hasDefaultDemoPassword(user)) {
      return Response.json({ ok: false, error: 'Demo credentials are disabled on the shared database. Use your provisioned credentials.' }, { status: 403 });
    }
    if (!matchesPassword(user, body.password)) {
      return Response.json({ ok: false, error: 'Invalid email or password.' }, { status: 401 });
    }
    if (!user.id || user.email !== email) {
      const identity = { id: String(user.id || user._id), email };
      await usersCol.updateOne({ _id: user._id }, { $set: identity });
      user = { ...user, ...identity };
    }
    if (user.status === 'pending') {
      return Response.json({
        ok: false,
        gate: 'pending',
        user: sanitizeServerUser(user),
        error: 'Access Pending Admin Approval.',
      }, { status: 200 });
    }
    if (user.status === 'suspended') {
      return Response.json({
        ok: false,
        gate: 'suspended',
        user: sanitizeServerUser(user),
        error: user.suspensionReason ? `Account Suspended: ${user.suspensionReason}` : 'Account Suspended — Contact Administrator.',
      }, { status: 200 });
    }
    if (user.mustChangePassword) {
      return Response.json({
        ok: false,
        gate: 'must_change_password',
        user: sanitizeServerUser(user),
      }, { status: 200 });
    }
    const token = signServerJwt(user);
    return Response.json({ ok: true, gate: 'active', token, role: user.role, user: sanitizeServerUser(user) }, { status: 200 });
  }

  if (action === 'create_user_temp' || action === 'provision_user') {
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const role = normalizeRole(body.role);
    if (adminRoles.includes(role) && staffAccount?.role !== 'admin') {
      return Response.json({ ok: false, error: 'Only a full Admin can create administrator accounts.' }, { status: 403 });
    }
    const plainPassword = String(body.tempPassword || body.plainPassword || '').trim();
    if (!name || !email || plainPassword.length < 6) {
      return Response.json({ ok: false, error: 'Name, email, and temporary password (min 6 chars) are required.' }, { status: 400 });
    }
    const existing = await findByEmail(email);
    if (existing) {
      return Response.json({ ok: false, error: 'A user with this email already exists.' }, { status: 409 });
    }
    const doc = {
      id: String(body.id || '').trim() || `usr-${crypto.randomUUID()}`,
      name,
      email,
      passwordHash: hashPassword(plainPassword),
      role,
      ...(role === 'student'
        ? { studentCode: body.studentCode || `STU-${new Date().getFullYear()}-${1000 + Math.floor(Math.random() * 9000)}` }
        : {}),
      ...(body.courseCode ? { courseCode: String(body.courseCode).trim() } : {}),
      status: 'active',
      mustChangePassword: true,
      suspensionReason: '',
      createdAt: new Date().toISOString(),
    };
    await usersCol.insertOne(doc);
    const allUsers = (await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray()).map(sanitizeServerUser);
    return Response.json({ ok: true, user: sanitizeServerUser(doc), users: allUsers }, { status: 201 });
  }

  if (action === 'admin_reset_temp_password') {
    const email = String(body.email || '').trim().toLowerCase();
    const plainPassword = String(body.tempPassword || body.plainPassword || '').trim();
    if (!email || plainPassword.length < 6) {
      return Response.json({ ok: false, error: 'Email and temporary password (min 6 chars) are required.' }, { status: 400 });
    }
    const role = normalizeRole(body.role);
    const resetTarget = await findByEmail(email);
    if (staffAccount.role !== 'admin' && (adminRoles.includes(role) || adminRoles.includes(resetTarget?.role))) {
      return Response.json({ ok: false, error: 'Only a full Admin can reset administrator accounts.' }, { status: 403 });
    }
    const now = new Date().toISOString();
    await usersCol.updateOne(
      resetTarget ? { _id: resetTarget._id } : { email },
      {
        $set: {
          passwordHash: hashPassword(plainPassword),
          mustChangePassword: true,
          sessionVersion: crypto.randomUUID(),
          status: 'active',
          updatedAt: now,
        },
        $setOnInsert: {
          id: body.id || `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: String(body.name || email.split('@')[0]).trim(),
          email,
          role,
          ...(role === 'student'
            ? { studentCode: body.studentCode || `STU-${new Date().getFullYear()}-${1000 + Math.floor(Math.random() * 9000)}` }
            : {}),
          suspensionReason: '',
          createdAt: now,
        },
        $unset: { password: '' },
      },
      { upsert: true }
    );
    const users = (await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray()).map(sanitizeServerUser);
    return Response.json({ ok: true, users }, { status: 200 });
  }

  if (action === 'change_temp_password') {
    const email = String(body.email || '').trim().toLowerCase();
    const newPerm = String(body.newPermanentPassword || '').trim();
    if (newPerm.length < 8) {
      return Response.json({ ok: false, error: 'Permanent password must be at least 8 characters.' }, { status: 400 });
    }
    const user = await findByEmail(email);
    if (!matchesPassword(user, body.currentTempPassword) ||
        ((enrollmentPlaybackEnabled() || activeSigningSecret()) && (hasDefaultDemoPassword(user) || user.status !== 'active'))) {
      return Response.json({ ok: false, error: 'Invalid credentials for password update.' }, { status: 401 });
    }
    const updatedFields = {
      id: String(user.id || user._id),
      email,
      passwordHash: hashPassword(newPerm),
      sessionVersion: crypto.randomUUID(),
      mustChangePassword: false,
      status: 'active',
      updatedAt: new Date().toISOString(),
    };
    await usersCol.updateOne({ _id: user._id }, { $set: updatedFields, $unset: { password: '' } });
    const updatedUser = { ...user, ...updatedFields };
    const token = signServerJwt(updatedUser, { mustChangePassword: false });
    return Response.json({ ok: true, token, user: sanitizeServerUser(updatedUser) }, { status: 200 });
  }

  if (action === 'resolve_user') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!email) return Response.json({ ok: false, error: 'Email is required.' }, { status: 400 });
    const user = await findByEmail(email);
    if (!user) return Response.json({ ok: false, error: 'No account found with that email address.' }, { status: 404 });
    return Response.json({ ok: true, user: sanitizeServerUser(user) }, { status: 200 });
  }

  if (action === 'list_users') {
    const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
    return Response.json({ ok: true, users: docs.map(sanitizeServerUser) }, { status: 200 });
  }

  if (action === 'approve_user') {
    const updated = await usersCol.updateOne({
      id: body.userId, status: 'pending', ...(staffAccount.role === 'co_admin' && { role: { $nin: adminRoles } }),
    }, { $set: { status: 'active', suspensionReason: '' } });
    if (!updated.matchedCount) return Response.json({ ok: false, error: 'No eligible pending account was found.' }, { status: 404 });
    const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
    return Response.json({ ok: true, users: docs.map(sanitizeServerUser) }, { status: 200 });
  }

  if (action === 'promote_user_role') {
    const target = await usersCol.findOne({ id: body.userId, status: 'active' });
    const role = body.role;
    if (!target || !VALID_ROLES.has(role) || target.id === staffAccount.id ||
        (staffAccount.role !== 'admin' && (adminRoles.includes(role) || adminRoles.includes(target.role)))) {
      return Response.json({ ok: false, error: 'This role change is not permitted.' }, { status: 403 });
    }
    await usersCol.updateOne({ _id: target._id, role: target.role, status: 'active' }, { $set: { role } });
    return Response.json({ ok: true, user: sanitizeServerUser({ ...target, role }) });
  }

  if (action === 'reject_user') {
    await usersCol.deleteOne({ id: body.userId, status: 'pending' });
    const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
    return Response.json({ ok: true, users: docs.map(sanitizeServerUser) }, { status: 200 });
  }

  if (action === 'suspend_user') {
    await usersCol.updateOne(
      { id: body.userId },
      { $set: { status: 'suspended', suspensionReason: String(body.reason || '').trim() } }
    );
    const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
    return Response.json({ ok: true, users: docs.map(sanitizeServerUser) }, { status: 200 });
  }

  if (action === 'reactivate_user') {
    await usersCol.updateOne({ id: body.userId }, { $set: { status: 'active', suspensionReason: '' } });
    const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
    return Response.json({ ok: true, users: docs.map(sanitizeServerUser) }, { status: 200 });
  }

  return Response.json({ error: 'Unsupported action' }, { status: 400 });
};
