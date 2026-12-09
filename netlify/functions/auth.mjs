import { activeSigningSecret, enrollmentPlaybackEnabled, adminRoles, staffRoles, hasDefaultDemoPassword, verifiedAccount } from './lib/access.mjs';
// netlify/functions/auth.mjs
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';

const DB_NAME = 'cogniraai_lms';
const JWT_SECRET = process.env.JWT_SECRET || 'cogniraai-rbac-hmac-key-2026';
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
  return safe;
}

function signServerJwt(user, overrides = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      studentCode: user.studentCode || '',
      status: user.status,
      mustChangePassword:
        overrides.mustChangePassword !== undefined
          ? Boolean(overrides.mustChangePassword)
          : Boolean(user.mustChangePassword),
      iat: nowSec,
      exp: nowSec + 60 * 60 * 8,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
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

  const db = await getDb().catch(() => null);
  if (!db) {
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  const usersCol = db.collection('users');
  await ensureSeededUsers(usersCol);
  const { action } = body || {};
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
  if (enrollmentPlaybackEnabled() || activeSigningSecret()) {
    const accountMutations = ['create_user_temp', 'provision_user', 'admin_reset_temp_password',
      'approve_user', 'reject_user', 'suspend_user', 'reactivate_user'];
    if (accountMutations.includes(action) || action === 'list_users') {
      const account = await verifiedAccount(req, db);
      const permitted = action === 'list_users' ? staffRoles : adminRoles;
      if (!account || !permitted.includes(account.role)) {
        return Response.json({ ok: false, error: 'Authorized LMS account required.' }, { status: 403 });
      }
    }
  }

  if (action === 'request_access') {
    const email = String(body.email || '').trim().toLowerCase();
    const existing = await usersCol.findOne({ email });
    if (existing) return Response.json({ ok: false, error: 'Email already registered' }, { status: 409 });

    const role = normalizeRole(body.role);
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

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    let user = await usersCol.findOne({ email });
    const bootstrapPassword = process.env.LMS_BOOTSTRAP_ADMIN_PASSWORD;
    if (activeSigningSecret() && user?.id === 'usr-admin-root' && hasDefaultDemoPassword(user) &&
        bootstrapPassword?.length >= 16 && hashPassword(body.password) === hashPassword(bootstrapPassword)) {
      const passwordHash = hashPassword(bootstrapPassword);
      const result = await usersCol.updateOne({ _id: user._id, passwordHash: user.passwordHash }, {
        $set: { passwordHash }, $unset: { password: '' },
      });
      if (result.matchedCount) user = { ...user, password: undefined, passwordHash };
    }
    if (!matchesPassword(user, body.password) || (enrollmentPlaybackEnabled() && hasDefaultDemoPassword(user))) {
      return Response.json({ ok: false, error: 'Invalid email or password.' }, { status: 401 });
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
    const plainPassword = String(body.tempPassword || body.plainPassword || '').trim();
    if (!name || !email || plainPassword.length < 6) {
      return Response.json({ ok: false, error: 'Name, email, and temporary password (min 6 chars) are required.' }, { status: 400 });
    }
    const existing = await usersCol.findOne({ email });
    if (existing) {
      return Response.json({ ok: false, error: 'A user with this email already exists.' }, { status: 409 });
    }
    const doc = {
      id: body.id || `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
    const now = new Date().toISOString();
    await usersCol.updateOne(
      { email },
      {
        $set: {
          passwordHash: hashPassword(plainPassword),
          mustChangePassword: true,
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
    const user = await usersCol.findOne({ email });
    if (!matchesPassword(user, body.currentTempPassword) ||
        ((enrollmentPlaybackEnabled() || activeSigningSecret()) && (hasDefaultDemoPassword(user) || user.status !== 'active'))) {
      return Response.json({ ok: false, error: 'Invalid credentials for password update.' }, { status: 401 });
    }
    const updatedFields = {
      passwordHash: hashPassword(newPerm),
      mustChangePassword: false,
      status: 'active',
      updatedAt: new Date().toISOString(),
    };
    await usersCol.updateOne({ email }, { $set: updatedFields, $unset: { password: '' } });
    const updatedUser = { ...user, ...updatedFields };
    const token = signServerJwt(updatedUser, { mustChangePassword: false });
    return Response.json({ ok: true, token, user: sanitizeServerUser(updatedUser) }, { status: 200 });
  }

  if (action === 'resolve_user') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!email) return Response.json({ ok: false, error: 'Email is required.' }, { status: 400 });
    const user = await usersCol.findOne({ email });
    if (!user) return Response.json({ ok: false, error: 'No account found with that email address.' }, { status: 404 });
    return Response.json({ ok: true, user: sanitizeServerUser(user) }, { status: 200 });
  }

  if (action === 'list_users') {
    const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
    return Response.json({ ok: true, users: docs.map(sanitizeServerUser) }, { status: 200 });
  }

  if (action === 'approve_user') {
    await usersCol.updateOne({ id: body.userId }, { $set: { status: 'active', suspensionReason: '' } });
    const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
    return Response.json({ ok: true, users: docs.map(sanitizeServerUser) }, { status: 200 });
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