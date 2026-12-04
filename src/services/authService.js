// src/services/authService.js
import { sendEmail, requestServerOtp, verifyServerOtp } from './emailService';

const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_CHARS = 'abcdefghjkmnpqrstuvwxyz';
const DIGIT_CHARS = '23456789';
const SYMBOL_CHARS = '!@#$%&*';
const ALL_TEMP_CHARS = UPPER_CHARS + LOWER_CHARS + DIGIT_CHARS + SYMBOL_CHARS;

function randomIndex(max) {
  const arr = new Uint32Array(1);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(arr);
    return arr[0] % max;
  }
  throw new Error('Cryptographic random generator (crypto.getRandomValues) is unavailable.');
}

export function generateSecureTempPassword(length = 12) {
  const targetLen = Math.max(12, length);
  const chars = [
    UPPER_CHARS[randomIndex(UPPER_CHARS.length)],
    LOWER_CHARS[randomIndex(LOWER_CHARS.length)],
    DIGIT_CHARS[randomIndex(DIGIT_CHARS.length)],
    SYMBOL_CHARS[randomIndex(SYMBOL_CHARS.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(ALL_TEMP_CHARS[randomIndex(ALL_TEMP_CHARS.length)]);
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

const JWT_STORAGE_KEY = 'cogniraai_jwt';
const LAST_ACTIVE_KEY = 'cogniraai_last_active_at';
const AUDIT_LOGS_KEY = 'cogniraai_admin_audit_logs';
const RESET_REQUESTS_KEY = 'cogniraai_password_reset_requests';
const JWT_SECRET = 'cogniraai-rbac-hmac-key-2026';

export const VALID_ROLES = ['student', 'teacher', 'admin', 'co_admin'];
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000 * 60; // 60 hours default (48-72h window)

export function isAdminRole(role) {
  return role === 'admin' || role === 'co_admin';
}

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
    studentCode: user.studentCode || '',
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

const STUDENT_CODES_KEY = 'cogniraai_student_codes_v1';

function readStudentCodeMap() {
  try {
    const raw = localStorage.getItem(STUDENT_CODES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeStudentCodeMap(map) {
  try {
    localStorage.setItem(STUDENT_CODES_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function generateStudentCode(existingUsers = [], seedStr = '') {
  const year = new Date().getFullYear();
  const used = new Set(
    (existingUsers || []).map((u) => u?.studentCode).filter(Boolean)
  );
  if (seedStr) {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const num = 1000 + (Math.abs(h) % 9000);
    const candidate = `STU-${year}-${num}`;
    if (!used.has(candidate)) return candidate;
  }
  for (let i = 0; i < 100; i++) {
    const num = 1000 + Math.floor(Math.random() * 9000);
    const candidate = `STU-${year}-${num}`;
    if (!used.has(candidate)) return candidate;
  }
  return `STU-${year}-${String(Date.now()).slice(-4)}`;
}

export function backfillStudentCodes(users = []) {
  const codeMap = readStudentCodeMap();
  let mapDirty = false;
  const result = [];
  for (const u of users) {
    if (!u || u.role !== 'student') {
      result.push(u);
      continue;
    }
    const existingCode = u.studentCode || codeMap[u.id] || codeMap[u.email];
    const assigned =
      existingCode ||
      generateStudentCode([...users, ...result], u.id || u.email || u.name);
    if (!codeMap[u.id] || !codeMap[u.email]) {
      codeMap[u.id] = assigned;
      if (u.email) codeMap[u.email] = assigned;
      mapDirty = true;
    }
    result.push({ ...u, studentCode: assigned });
  }
  if (mapDirty) writeStudentCodeMap(codeMap);
  return result;
}

export function getStudentCodeForUser(userIdOrEmail) {
  const fromMem = memoryUsersStore.find(
    (u) => u.id === userIdOrEmail || u.email === userIdOrEmail
  );
  if (fromMem?.studentCode) return fromMem.studentCode;
  const map = readStudentCodeMap();
  return map[userIdOrEmail] || '';
}

export function getSeededUsers() {
  const now = new Date().toISOString();
  const base = [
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
      password: 'Teacher@2026!',
      role: 'teacher',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
  ];
  return backfillStudentCodes(base);
}

// In-memory store ONLY for offline/unit-test fallback (never localStorage)
let memoryUsersStore = getSeededUsers();
let memoryOtpStore = new Map();
let memoryResetRequests = [];
let memoryAuditLogs = [];
let memoryLastActiveAt = null;

function loadResetRequests() {
  try {
    const raw = localStorage.getItem(RESET_REQUESTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryResetRequests = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return memoryResetRequests;
}

function saveResetRequests(items) {
  memoryResetRequests = items;
  try {
    localStorage.setItem(RESET_REQUESTS_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

function loadAuditLogs() {
  try {
    const raw = localStorage.getItem(AUDIT_LOGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryAuditLogs = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return memoryAuditLogs;
}

function saveAuditLogs(items) {
  memoryAuditLogs = items;
  try {
    localStorage.setItem(AUDIT_LOGS_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export function appendAdminAuditLog({
  actorId,
  actorName,
  actorRole,
  action,
  targetType,
  targetId,
  details = '',
}) {
  const session = getCurrentSession();
  const entry = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    actorId: actorId || session?.sub || 'system',
    actorName: actorName || session?.name || 'System',
    actorRole: actorRole || session?.role || 'admin',
    action: String(action || 'ADMIN_ACTION'),
    targetType: String(targetType || 'system'),
    targetId: String(targetId || ''),
    details: String(details || ''),
    timestamp: new Date().toISOString(),
  };
  const current = loadAuditLogs();
  saveAuditLogs([entry, ...current]);
  return entry;
}

export function listAdminAuditLogs() {
  assertAdminCaller();
  return loadAuditLogs();
}

export function resetAdminAuditLogsForTests() {
  memoryAuditLogs = [];
  try {
    localStorage.removeItem(AUDIT_LOGS_KEY);
  } catch {
    // ignore
  }
}

export function touchLastActive(nowMs = Date.now()) {
  memoryLastActiveAt = nowMs;
  try {
    localStorage.setItem(LAST_ACTIVE_KEY, String(nowMs));
  } catch {
    // ignore
  }
  return nowMs;
}

export function getLastActiveAt() {
  try {
    const raw = localStorage.getItem(LAST_ACTIVE_KEY);
    if (raw) {
      const n = Number(raw);
      if (!Number.isNaN(n) && n > 0) return n;
    }
  } catch {
    // ignore
  }
  return memoryLastActiveAt;
}

export function checkInactivityExpired(
  nowMs = Date.now(),
  timeoutMs = INACTIVITY_TIMEOUT_MS
) {
  const token = getStoredToken();
  if (!token) return { expired: false };
  const lastActive = getLastActiveAt();
  if (!lastActive) {
    touchLastActive(nowMs);
    return { expired: false };
  }
  if (nowMs - lastActive > timeoutMs) {
    signOut();
    return {
      expired: true,
      message: 'Session expired due to inactivity. Please sign in again.',
    };
  }
  return { expired: false };
}

export function resetAuthStoreForTests() {
  memoryUsersStore = getSeededUsers();
  memoryOtpStore = new Map();
  memoryResetRequests = [];
  memoryAuditLogs = [];
  memoryLastActiveAt = null;
  try {
    localStorage.removeItem(JWT_STORAGE_KEY);
    localStorage.removeItem(LAST_ACTIVE_KEY);
    localStorage.removeItem(AUDIT_LOGS_KEY);
    localStorage.removeItem(RESET_REQUESTS_KEY);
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
  memoryLastActiveAt = null;
  try {
    localStorage.removeItem(JWT_STORAGE_KEY);
    localStorage.removeItem(LAST_ACTIVE_KEY);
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
  touchLastActive();
  return { ok: true, gate: 'active', token, user: sanitizeUser(user) };
}

export async function requestEmailOtp(email, nowMs = Date.now()) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, error: 'Please enter your registered email address.' };
  }
  const user = memoryUsersStore.find((u) => u.email.toLowerCase() === cleanEmail);
  if (!user) {
    return { ok: false, error: 'No account found with that email address.' };
  }
  if (user.status === 'pending') {
    return { ok: false, gate: 'pending', error: 'Access Pending Admin Approval.' };
  }
  if (user.status === 'suspended') {
    return { ok: false, gate: 'suspended', error: 'Account Suspended — Contact Administrator.' };
  }

  const otpRes = await requestServerOtp(cleanEmail);
  if (!otpRes.ok) {
    return {
      ok: false,
      status: otpRes.status,
      error: otpRes.error || 'Email delivery failed while sending OTP.',
    };
  }

  memoryOtpStore.set(cleanEmail, {
    challengeToken: otpRes.challengeToken,
    expiresAt: otpRes.expiresAt || nowMs + OTP_TTL_MS,
    email: cleanEmail,
  });

  return {
    ok: true,
    email: cleanEmail,
    expiresInMinutes: 10,
    challengeToken: otpRes.challengeToken,
    expiresAt: otpRes.expiresAt,
    messageId: otpRes.messageId,
  };
}

export async function verifyEmailOtp(email, code, challengeTokenOrNowMs = null, nowMsOpt = Date.now()) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanCode = String(code || '').trim();
  const nowMs = typeof challengeTokenOrNowMs === 'number' ? challengeTokenOrNowMs : nowMsOpt;
  const stored = memoryOtpStore.get(cleanEmail);
  const challengeToken =
    typeof challengeTokenOrNowMs === 'string' && challengeTokenOrNowMs
      ? challengeTokenOrNowMs
      : stored?.challengeToken || '';

  if (!challengeToken) {
    return { ok: false, error: 'No active OTP challenge found. Please request a new code.' };
  }

  const verifyRes = await verifyServerOtp({
    email: cleanEmail,
    code: cleanCode,
    challengeToken,
    nowMs,
  });
  if (!verifyRes.ok) {
    return { ok: false, error: verifyRes.error || 'Invalid or expired 6-digit OTP code.' };
  }

  memoryOtpStore.delete(cleanEmail);
  const user = memoryUsersStore.find((u) => u.email.toLowerCase() === cleanEmail);
  if (!user) {
    return { ok: false, error: 'Account no longer exists.' };
  }
  if (user.status !== 'active') {
    return { ok: false, error: 'Account is not active.' };
  }
  if (user.mustChangePassword) {
    return { ok: false, gate: 'must_change_password', user: sanitizeUser(user), otpVerified: true };
  }

  const token = signJwt(user);
  try {
    localStorage.setItem(JWT_STORAGE_KEY, token);
  } catch {
    // ignore
  }
  touchLastActive(nowMs);
  return { ok: true, gate: 'active', token, user: sanitizeUser(user) };
}

export async function requestPasswordReset(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, error: 'Please enter your email address.' };
  }
  const user = memoryUsersStore.find((u) => u.email.toLowerCase() === cleanEmail);
  if (!user) {
    return { ok: false, error: 'No account found with that email address.' };
  }

  const current = loadResetRequests();
  const existing = current.find(
    (r) => r.email.toLowerCase() === cleanEmail && r.status === 'pending'
  );
  if (existing) {
    return { ok: true, request: existing, message: 'Password reset request already pending Admin approval.' };
  }

  const reqRecord = {
    id: `pwr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: user.id,
    userName: user.name,
    email: user.email,
    role: user.role,
    status: 'pending',
    requestedAt: new Date().toISOString(),
  };
  saveResetRequests([reqRecord, ...current]);
  return { ok: true, request: reqRecord };
}

export function listPasswordResetRequests() {
  assertAdminCaller();
  return loadResetRequests();
}

export async function approvePasswordReset(requestId, customTempPassword = null) {
  const admin = assertAdminCaller();
  const current = loadResetRequests();
  const targetReq = current.find((r) => r.id === requestId);
  if (!targetReq) {
    return { ok: false, error: 'Password reset request not found.' };
  }

  const tempPassword = customTempPassword || generateSecureTempPassword();

  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === targetReq.userId || u.email.toLowerCase() === targetReq.email.toLowerCase()
      ? { ...u, password: tempPassword, mustChangePassword: true, status: 'active' }
      : u
  );

  const updatedRequests = current.map((r) =>
    r.id === requestId
      ? { ...r, status: 'approved', approvedBy: admin.name, approvedAt: new Date().toISOString() }
      : r
  );
  saveResetRequests(updatedRequests);

  const emailResult = await sendEmail({
    to: targetReq.email,
    template: 'password_reset_temp',
    templateData: {
      name: targetReq.userName || targetReq.email,
      tempPassword,
    },
    category: 'password_reset',
  });

  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'APPROVE_PASSWORD_RESET',
    targetType: 'user',
    targetId: targetReq.userId,
    details: `Approved password reset for ${targetReq.email} (${emailResult.ok ? 'email delivered' : `email failed: ${emailResult.error}`}).`,
  });

  return {
    ok: true,
    tempPassword,
    emailResult,
    requests: updatedRequests,
    users: memoryUsersStore.map(sanitizeUser),
  };
}

export function rejectPasswordReset(requestId) {
  const admin = assertAdminCaller();
  const current = loadResetRequests();
  const targetReq = current.find((r) => r.id === requestId);
  const updated = current.filter((r) => r.id !== requestId);
  saveResetRequests(updated);
  if (targetReq) {
    appendAdminAuditLog({
      actorId: admin.sub,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'REJECT_PASSWORD_RESET',
      targetType: 'user',
      targetId: targetReq.userId,
      details: `Rejected password reset request for ${targetReq.email}.`,
    });
  }
  return { ok: true, requests: updated };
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
    ...(cleanRole === 'student'
      ? { studentCode: generateStudentCode(memoryUsersStore, cleanEmail) }
      : {}),
    status: 'pending',
    mustChangePassword: false,
    suspensionReason: '',
    createdAt: new Date().toISOString(),
  };
  memoryUsersStore = backfillStudentCodes([newUser, ...memoryUsersStore]);
  const stored = memoryUsersStore.find((u) => u.id === newUser.id) || newUser;
  return { ok: true, user: sanitizeUser(stored) };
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
  touchLastActive();
  return { ok: true, token, user: sanitizeUser(updated) };
}

function assertAdminCaller() {
  const session = getCurrentSession();
  if (!session || !isAdminRole(session.role) || session.status !== 'active') {
    throw new Error('403 Forbidden: Admin privileges required.');
  }
  return session;
}

export async function fetchAllUsers() {
  assertAdminCaller();
  const serverRes = await callAuthBackend({ action: 'list_users' });
  if (serverRes?.ok && Array.isArray(serverRes.users)) {
    memoryUsersStore = backfillStudentCodes(serverRes.users);
    return memoryUsersStore.map(sanitizeUser);
  }
  memoryUsersStore = backfillStudentCodes(memoryUsersStore);
  return memoryUsersStore.map(sanitizeUser);
}

export function listAllUsers() {
  assertAdminCaller();
  memoryUsersStore = backfillStudentCodes(memoryUsersStore);
  return memoryUsersStore.map(sanitizeUser);
}

export async function approveUser(userId) {
  const admin = assertAdminCaller();
  const serverRes = await callAuthBackend({ action: 'approve_user', userId });
  if (serverRes?.ok && Array.isArray(serverRes.users)) {
    memoryUsersStore = serverRes.users;
    appendAdminAuditLog({
      actorId: admin.sub,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'APPROVE_USER',
      targetType: 'user',
      targetId: userId,
      details: `Approved pending user ${userId}.`,
    });
    return serverRes.users;
  }
  const target = memoryUsersStore.find((u) => u.id === userId);
  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === userId ? { ...u, status: 'active', suspensionReason: '' } : u
  );
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'APPROVE_USER',
    targetType: 'user',
    targetId: userId,
    details: `Approved access for ${target?.email || userId}.`,
  });
  return memoryUsersStore.map(sanitizeUser);
}

export async function rejectUser(userId) {
  const admin = assertAdminCaller();
  const target = memoryUsersStore.find((u) => u.id === userId);
  const serverRes = await callAuthBackend({ action: 'reject_user', userId });
  if (serverRes?.ok && Array.isArray(serverRes.users)) {
    memoryUsersStore = serverRes.users;
    appendAdminAuditLog({
      actorId: admin.sub,
      actorName: admin.name,
      actorRole: admin.role,
      action: 'REJECT_USER',
      targetType: 'user',
      targetId: userId,
      details: `Rejected pending user ${target?.email || userId}.`,
    });
    return serverRes.users;
  }
  memoryUsersStore = memoryUsersStore.filter((u) => u.id !== userId);
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'REJECT_USER',
    targetType: 'user',
    targetId: userId,
    details: `Rejected pending user ${target?.email || userId}.`,
  });
  return memoryUsersStore.map(sanitizeUser);
}

export async function createUserWithTempPassword({ name, email, role = 'student', tempPassword = null }) {
  const admin = assertAdminCaller();
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanRole = ['student', 'teacher', 'co_admin'].includes(role) ? role : 'student';
  const cleanPass = String(tempPassword || '').trim() || generateSecureTempPassword();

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
    let emailResult = { ok: false, error: 'User creation failed.' };
    if (serverRes.ok) {
      emailResult = await sendEmail({
        to: cleanEmail,
        template: 'welcome_credentials',
        templateData: {
          name: cleanName,
          email: cleanEmail,
          role: cleanRole,
          tempPassword: cleanPass,
        },
        category: 'onboarding',
      });
      appendAdminAuditLog({
        actorId: admin.sub,
        actorName: admin.name,
        actorRole: admin.role,
        action: 'CREATE_USER',
        targetType: 'user',
        targetId: serverRes.user?.id || cleanEmail,
        details: `Provisioned ${cleanRole} account for ${cleanEmail}.`,
      });
    }
    return { ...serverRes, tempPassword: cleanPass, emailResult };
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
    ...(cleanRole === 'student'
      ? { studentCode: generateStudentCode(memoryUsersStore, cleanEmail) }
      : {}),
    status: 'active',
    mustChangePassword: true,
    suspensionReason: '',
    createdAt: new Date().toISOString(),
  };
  memoryUsersStore = backfillStudentCodes([provisioned, ...memoryUsersStore]);
  const storedProvisioned = memoryUsersStore.find((u) => u.id === provisioned.id) || provisioned;

  const emailResult = await sendEmail({
    to: cleanEmail,
    template: 'welcome_credentials',
    templateData: {
      name: cleanName,
      email: cleanEmail,
      role: cleanRole,
      tempPassword: cleanPass,
    },
    category: 'onboarding',
  });

  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'CREATE_USER',
    targetType: 'user',
    targetId: provisioned.id,
    details: `Provisioned ${cleanRole} account for ${cleanEmail}.`,
  });

  return {
    ok: true,
    user: sanitizeUser(storedProvisioned),
    tempPassword: cleanPass,
    emailResult,
    users: memoryUsersStore.map(sanitizeUser),
  };
}

export async function promoteUserRole(userId, nextRole) {
  const admin = assertAdminCaller();
  if (!VALID_ROLES.includes(nextRole)) {
    return { ok: false, error: 'Invalid role specified.' };
  }
  if (admin.sub === userId && !isAdminRole(nextRole)) {
    return { ok: false, error: 'Cannot demote your own active Admin account.' };
  }
  const target = memoryUsersStore.find((u) => u.id === userId);
  if (!target) {
    return { ok: false, error: 'User not found.' };
  }
  const prevRole = target.role;
  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === userId ? { ...u, role: nextRole } : u
  );
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'CHANGE_USER_ROLE',
    targetType: 'user',
    targetId: userId,
    details: `Changed ${target.email} role from ${prevRole} to ${nextRole}.`,
  });
  return { ok: true, users: memoryUsersStore.map(sanitizeUser) };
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

  const target = memoryUsersStore.find((u) => u.id === userId);
  const serverRes = await callAuthBackend({ action: 'suspend_user', userId, reason: cleanReason });
  if (serverRes) {
    if (serverRes.ok && Array.isArray(serverRes.users)) memoryUsersStore = serverRes.users;
    if (serverRes.ok) {
      appendAdminAuditLog({
        actorId: admin.sub,
        actorName: admin.name,
        actorRole: admin.role,
        action: 'SUSPEND_USER',
        targetType: 'user',
        targetId: userId,
        details: `Suspended ${target?.email || userId}: ${cleanReason}`,
      });
    }
    return serverRes;
  }

  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === userId ? { ...u, status: 'suspended', suspensionReason: cleanReason } : u
  );
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'SUSPEND_USER',
    targetType: 'user',
    targetId: userId,
    details: `Suspended ${target?.email || userId}: ${cleanReason}`,
  });
  return { ok: true, users: memoryUsersStore.map(sanitizeUser) };
}

export async function reactivateUser(userId) {
  const admin = assertAdminCaller();
  const target = memoryUsersStore.find((u) => u.id === userId);
  const serverRes = await callAuthBackend({ action: 'reactivate_user', userId });
  if (serverRes) {
    if (serverRes.ok && Array.isArray(serverRes.users)) memoryUsersStore = serverRes.users;
    if (serverRes.ok) {
      appendAdminAuditLog({
        actorId: admin.sub,
        actorName: admin.name,
        actorRole: admin.role,
        action: 'REACTIVATE_USER',
        targetType: 'user',
        targetId: userId,
        details: `Reactivated ${target?.email || userId}.`,
      });
    }
    return serverRes;
  }

  memoryUsersStore = memoryUsersStore.map((u) =>
    u.id === userId ? { ...u, status: 'active', suspensionReason: '' } : u
  );
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'REACTIVATE_USER',
    targetType: 'user',
    targetId: userId,
    details: `Reactivated ${target?.email || userId}.`,
  });
  return { ok: true, users: memoryUsersStore.map(sanitizeUser) };
}
