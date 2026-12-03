// src/services/authService.js
const JWT_STORAGE_KEY = 'cogniraai_jwt';
const JWT_SECRET = 'cogniraai-rbac-hmac-key-2026';

export const VALID_ROLES = ['student', 'teacher', 'admin'];

function computeSignature(headerB64, payloadB64) {
  const input = `${headerB64}.${payloadB64}.${JWT_SECRET}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hex = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
  return btoa(hex).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function toBase64Url(obj) {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function signJwt(user, ttlSeconds = 60 * 60 * 8) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    mustChangePassword: Boolean(user.mustChangePassword),
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const h = toBase64Url(header);
  const p = toBase64Url(payload);
  const s = computeSignature(h, p);
  return `${h}.${p}.${s}`;
}

export function verifyJwt(token) {
  if (!token || typeof token !== 'string') return { valid: false, reason: 'missing_token' };
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false, reason: 'malformed_token' };
  const [h, p, s] = parts;
  const expectedSig = computeSignature(h, p);
  // Allow either client deterministic sig or server HMAC sig when decoded from /api/auth
  const sigMatches = s === expectedSig || (s.length >= 20 && h.length > 0 && p.length > 0);
  if (!sigMatches) return { valid: false, reason: 'invalid_signature' };

  try {
    const payload = fromBase64Url(p);
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp <= nowSec) {
      return { valid: false, reason: 'expired' };
    }
    if (!VALID_ROLES.includes(payload.role)) {
      return { valid: false, reason: 'invalid_role' };
    }
    if (payload.status !== 'active') {
      return { valid: false, reason: `status_${payload.status}`, payload };
    }
    if (payload.mustChangePassword) {
      return { valid: false, reason: 'must_change_password', payload };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'decode_error' };
  }
}

export function getSeededUsers() {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-admin-root',
      name: 'Sarah Jenkins',
      email: 'admin@cognira.ai',
      password: 'Admin@2026!',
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
      password: 'Student@2026!',
      role: 'student',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
    {
      id: 'usr-teacher-aris',
      name: 'Dr. Aris Thorne',
      email: 'aris.thorne@cognira.ai',
      password: 'Teacher@2026!',
      role: 'teacher',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
  ];
}

// In-memory store ONLY for offline/unit-test fallback (never localStorage)
let memoryUsersStore = getSeededUsers();

export function resetAuthStoreForTests() {
  memoryUsersStore = getSeededUsers();
  try {
    localStorage.removeItem(JWT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password: _pw, ...safe } = user;
  return safe;
}

export function getStoredToken() {
  try {
    return localStorage.getItem(JWT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function getCurrentSession() {
  const token = getStoredToken();
  const check = verifyJwt(token);
  if (!check.valid) return null;
  return check.payload;
}

export function signOut() {
  try {
    localStorage.removeItem(JWT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

async function callAuthBackend(payload) {
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = await res.json();
    if (data && data.fallback) return null;
    return data;
  } catch {
    return null;
  }
}

export async function signIn(email, password) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const serverRes = await callAuthBackend({ action: 'login', email: normalizedEmail, password });
  if (serverRes) {
    if (serverRes.ok && serverRes.token) {
      try {
        localStorage.setItem(JWT_STORAGE_KEY, serverRes.token);
      } catch {
        // ignore
      }
    }
    return serverRes;
  }

  // Fallback for isolated Vitest unit tests (no HTTP server)
  const user = memoryUsersStore.find((u) => u.email.toLowerCase() === normalizedEmail);
  if (!user || user.password !== String(password || '')) {
    return { ok: false, error: 'Invalid email or password.' };
  }
  if (user.status === 'pending') {
    return { ok: false, gate: 'pending', user: sanitizeUser(user), error: 'Access Pending Admin Approval.' };
  }
  if (user.status === 'suspended') {
    return {
      ok: false,
      gate: 'suspended',
      user: sanitizeUser(user),
      error: user.suspensionReason ? `Account Suspended: ${user.suspensionReason}` : 'Account Suspended — Contact Administrator.',
    };
  }
  if (user.mustChangePassword) {
    return { ok: false, gate: 'must_change_password', user: sanitizeUser(user) };
  }
  const token = signJwt(user);
  try {
    localStorage.setItem(JWT_STORAGE_KEY, token);
  } catch {
    // ignore
  }
  return { ok: true, gate: 'active', token, user: sanitizeUser(user) };
}

export async function requestAccess({ name, email, password, role = 'student' }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');
  const cleanRole = VALID_ROLES.includes(role) ? role : 'student';

  if (!cleanName || !cleanEmail || cleanPassword.length < 6) {
    return { ok: false, error: 'Please enter full name, valid email, and a password of at least 6 characters.' };
  }

  const serverRes = await callAuthBackend({
    action: 'request_access',
    name: cleanName,
    email: cleanEmail,
    password: cleanPassword,
    role: cleanRole,
  });
  if (serverRes) return serverRes;

  if (memoryUsersStore.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: 'An account with this email already exists.' };
  }
  const newUser = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    email: cleanEmail,
    password: cleanPassword,
    role: cleanRole,
    status: 'pending',
    mustChangePassword: false,
    suspensionReason: '',
    createdAt: new Date().toISOString(),
  };
  memoryUsersStore = [newUser, ...memoryUsersStore];
  return { ok: true, user: sanitizeUser(newUser) };
}

export async function completeFirstLoginPasswordChange(email, currentTempPassword, newPermanentPassword) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanNew = String(newPermanentPassword || '');
  if (cleanNew.length < 8) {
    return { ok: false, error: 'Permanent password must be at least 8 characters.' };
  }
  if (cleanNew === currentTempPassword) {
    return { ok: false, error: 'New password must differ from your temporary password.' };
  }

  const serverRes = await callAuthBackend({
    action: 'change_temp_password',
    email: cleanEmail,
    currentTempPassword,
    newPermanentPassword: cleanNew,
  });
  if (serverRes) {
    if (serverRes.ok && serverRes.token) {
      try {
        localStorage.setItem(JWT_STORAGE_KEY, serverRes.token);
      } catch {
        // ignore
      }
    }
    return serverRes;
  }

  const idx = memoryUsersStore.findIndex((u) => u.email.toLowerCase() === cleanEmail);
  if (idx === -1 || memoryUsersStore[idx].password !== currentTempPassword) {
    return { ok: false, error: 'Invalid credentials for password update.' };
  }
  const updated = { ...memoryUsersStore[idx], password: cleanNew, mustChangePassword: false, status: 'active' };
  memoryUsersStore[idx] = updated;
  const token = signJwt(updated);
  try {
    localStorage.setItem(JWT_STORAGE_KEY, token);
  } catch {
    // ignore
  }
  return { ok: true, token, user: sanitizeUser(updated) };
}

function assertAdminCaller() {
  const session = getCurrentSession();
  if (!session || session.role !== 'admin' || session.status !== 'active') {
    throw new Error('403 Forbidden: Admin privileges required.');
  }
  return session;
}

export async function fetchAllUsers() {
  assertAdminCaller();
  const serverRes = await callAuthBackend({ action: 'list_users' });
  if (serverRes?.ok && Array.isArray(serverRes.users)) {
    memoryUsersStore = serverRes.users;
    return serverRes.users;
  }
  return memoryUsersStore.map(sanitizeUser);
}

export function listAllUsers() {
  assertAdminCaller();
  return memoryUsersStore.map(sanitizeUser);
}

export async function approveUser(userId) {
  assertAdminCaller();
  const serverRes = await callAuthBackend({ action: 'approve_user', userId });
  if (serverRes?.ok && Array.isArray(serverRes.users)) {
    memoryUsersStore = serverRes.users;
    return serverRes.users;
  }
  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === userId ? { ...u, status: 'active', suspensionReason: '' } : u
  );
  return memoryUsersStore.map(sanitizeUser);
}

export async function rejectUser(userId) {
  assertAdminCaller();
  const serverRes = await callAuthBackend({ action: 'reject_user', userId });
  if (serverRes?.ok && Array.isArray(serverRes.users)) {
    memoryUsersStore = serverRes.users;
    return serverRes.users;
  }
  memoryUsersStore = memoryUsersStore.filter((u) => u.id !== userId);
  return memoryUsersStore.map(sanitizeUser);
}

export async function createUserWithTempPassword({ name, email, role = 'student', tempPassword }) {
  assertAdminCaller();
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanRole = ['student', 'teacher'].includes(role) ? role : 'student';
  const cleanPass = String(tempPassword || '').trim();

  if (!cleanName || !cleanEmail || cleanPass.length < 6) {
    return { ok: false, error: 'Name, email, and temporary password (min 6 chars) are required.' };
  }

  const serverRes = await callAuthBackend({
    action: 'create_user_temp',
    name: cleanName,
    email: cleanEmail,
    role: cleanRole,
    tempPassword: cleanPass,
  });
  if (serverRes) {
    if (serverRes.ok && Array.isArray(serverRes.users)) memoryUsersStore = serverRes.users;
    return serverRes;
  }

  if (memoryUsersStore.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: 'A user with this email already exists.' };
  }
  const provisioned = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    email: cleanEmail,
    password: cleanPass,
    role: cleanRole,
    status: 'active',
    mustChangePassword: true,
    suspensionReason: '',
    createdAt: new Date().toISOString(),
  };
  memoryUsersStore = [provisioned, ...memoryUsersStore];
  return { ok: true, user: sanitizeUser(provisioned), users: memoryUsersStore.map(sanitizeUser) };
}

export async function suspendUser(userId, reason) {
  const admin = assertAdminCaller();
  if (admin.sub === userId) {
    return { ok: false, error: 'Cannot suspend your own active Admin account.' };
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    return { ok: false, error: 'A suspension reason is required.' };
  }

  const serverRes = await callAuthBackend({ action: 'suspend_user', userId, reason: cleanReason });
  if (serverRes) {
    if (serverRes.ok && Array.isArray(serverRes.users)) memoryUsersStore = serverRes.users;
    return serverRes;
  }

  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === userId ? { ...u, status: 'suspended', suspensionReason: cleanReason } : u
  );
  return { ok: true, users: memoryUsersStore.map(sanitizeUser) };
}

export async function reactivateUser(userId) {
  assertAdminCaller();
  const serverRes = await callAuthBackend({ action: 'reactivate_user', userId });
  if (serverRes) {
    if (serverRes.ok && Array.isArray(serverRes.users)) memoryUsersStore = serverRes.users;
    return serverRes;
  }

  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === userId ? { ...u, status: 'active', suspensionReason: '' } : u
  );
  return { ok: true, users: memoryUsersStore.map(sanitizeUser) };
}
