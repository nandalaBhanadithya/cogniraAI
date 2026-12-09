import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const staffRoles = ['admin', 'co_admin', 'teacher'];
export const adminRoles = ['admin', 'co_admin'];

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
  const defaultPassword = passwords[user?.email];
  return Boolean(defaultPassword && (
    user.password === defaultPassword ||
    user.passwordHash === createHash('sha256').update(defaultPassword).digest('hex')
  ));
}

export async function activeAccount(db, accountId, email) {
  if (typeof accountId !== 'string' || typeof email !== 'string' || !accountId || !email) return null;
  const users = await db.collection('users').find({ id: accountId }).limit(2).toArray();
  const [user] = users;
  return users.length === 1 && user.email === email && user.status === 'active' &&
    !user.mustChangePassword && !hasDefaultDemoPassword(user) ? user : null;
}

export async function verifiedAccount(req, db) {
  const secret = activeSigningSecret();
  const token = req.headers.get('authorization')?.match(/^Bearer ([^.]+\.[^.]+\.[^.]+)$/i)?.[1];
  if (!secret || !token) return null;
  const [header, payload, encoded] = token.split('.');
  if (!/^[\w-]{43}$/.test(encoded)) return null;
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(encoded, 'base64url'))) return null;
  try {
    const claim = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof claim.sub !== 'string' || typeof claim.email !== 'string' ||
        !Number.isSafeInteger(claim.exp) || claim.exp <= Date.now() / 1000) return null;
    return await activeAccount(db, claim.sub, claim.email);
  } catch {
    return null;
  }
}
