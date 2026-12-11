import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const staffRoles = ['admin', 'co_admin', 'teacher'];
export const adminRoles = ['admin', 'co_admin'];

export function bootstrapAdminRecord(env = process.env) {
  const email = String(env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(env.BOOTSTRAP_ADMIN_PASSWORD || '').trim();
  if (!email && !password) return null;
  if (!email) throw new Error('Set BOOTSTRAP_ADMIN_EMAIL on the server to enable bootstrap sign-in.');
  const isDemoEmail = ['admin@cognira.ai', 'alex.liu@cognira.ai', 'aris.thorne@cognira.ai'].includes(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || isDemoEmail) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL must be a valid non-demo email address.');
  }
  if (!password) throw new Error('Set BOOTSTRAP_ADMIN_PASSWORD on the server for the configured bootstrap email.');
  if (password.length < 8) throw new Error('BOOTSTRAP_ADMIN_PASSWORD on the server must contain at least 8 characters.');
  const digest = createHash('sha256').update(email).digest('hex');
  const name = String(env.BOOTSTRAP_ADMIN_NAME || 'Administrator').trim() || 'Administrator';
  return {
    id: `usr-bootstrap-${digest}`, email, name, role: 'admin',
    status: 'active', mustChangePassword: false,
    passwordHash: createHash('sha256').update(password).digest('hex'),
    createdAt: new Date().toISOString(),
  };
}

export async function ensureBootstrapAdmin(users, record) {
  if (!record) return;
  const existing = await users.findOne({ email: record.email }, { collation: { locale: 'en', strength: 2 } });
  if (existing) {
    if (existing.role !== 'admin' || existing.status !== 'active') throw new Error('Bootstrap email belongs to an existing account that is not an active Admin.');
    return;
  }
  await users.updateOne({ _id: record.id }, { $setOnInsert: record }, { upsert: true });
}

export function enrollmentPlaybackEnabled() {
  return process.env.GOOGLE_DRIVE_ENROLLED_PLAYBACK === 'true';
}

export function activeSigningSecret() {
  const secret = process.env.JWT_SECRET;
  return secret?.length >= 32 ? secret : null;
}

export function hasDefaultDemoPassword(user) {
  const passwords = {
    'admin@cognira.ai': 'Admin@2026!',
    'alex.liu@cognira.ai': 'Student@2026!',
    'aris.thorne@cognira.ai': 'Teacher@2026!',
  };
  const defaultPassword = passwords[String(user?.email || '').trim().toLowerCase()];
  return Boolean(defaultPassword && (
    user.password === defaultPassword ||
    user.passwordHash === createHash('sha256').update(defaultPassword).digest('hex')
  ));
}

export async function activeAccount(db, accountId, email) {
  return (await lookupSessionAccount(db, accountId, email)).account || null;
}

async function lookupSessionAccount(db, accountId, email) {
  if (typeof accountId !== 'string' || typeof email !== 'string' || !accountId || !email) return { reason: 'invalid_identity' };
  const users = await db.collection('users').find({ id: accountId }).limit(2).toArray();
  const [user] = users;
  if (!user) return { reason: 'account_missing' };
  if (users.length !== 1 || String(user.email || '').trim().toLowerCase() !== email.trim().toLowerCase()) return { reason: 'identity_mismatch' };
  if (user.status !== 'active') return { reason: 'account_inactive' };
  if (user.mustChangePassword) return { reason: 'password_change_required' };
  if (hasDefaultDemoPassword(user)) return { reason: 'demo_disabled' };
  return { account: user };
}

export async function verifiedAccount(req, db) {
  return (await inspectAccountSession(req, db)).account || null;
}

export async function inspectAccountSession(req, db) {
  const secret = activeSigningSecret();
  const token = req.headers.get('authorization')?.match(/^Bearer ([^.]+\.[^.]+\.[^.]+)$/i)?.[1];
  if (!secret || !token) return { reason: 'missing_session' };
  const [header, payload, encoded] = token.split('.');
  if (!/^[\w-]{43}$/.test(encoded)) return { reason: 'invalid_signature' };
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(encoded, 'base64url'))) return { reason: 'invalid_signature' };
  let claim;
  try {
    claim = JSON.parse(Buffer.from(payload, 'base64url').toString());
  } catch {
    return { reason: 'invalid_identity' };
  }
  if (!Number.isSafeInteger(claim?.exp) || claim.exp <= Date.now() / 1000) return { reason: 'session_expired' };
  const result = await lookupSessionAccount(db, claim.sub, claim.email);
  if (result.account?.sessionVersion && result.account.sessionVersion !== claim.sessionVersion) return { reason: 'session_revoked' };
  return { ...result, role: claim.role };
}
