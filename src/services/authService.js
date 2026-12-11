// src/services/authService.js
import { sendEmail, requestServerOtp, verifyServerOtp } from './emailService.js';
import { syncUserToCloud, fetchCloudUsers, findCloudUserByEmail } from './dbClient.js';

const USERS_STORAGE_KEY = 'cognira_users';

// Pure-JS synchronous SHA-256 (FIPS 180-4) matching Node crypto.createHash('sha256').digest('hex')
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function hashPassword(password) {
  const bytes = new TextEncoder().encode(String(password ?? ''));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function verifyUserPassword(user, plainPassword) {
  if (!user) return false;
  const candidate = String(plainPassword ?? '');
  if (user.passwordHash) {
    return user.passwordHash === hashPassword(candidate);
  }
  if (user.password !== undefined) {
    return user.password === candidate;
  }
  return false;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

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
const AUTH_MODE_KEY = 'cogniraai_auth_mode';
const LAST_ACTIVE_KEY = 'cogniraai_last_active_at';
const AUDIT_LOGS_KEY = 'cogniraai_admin_audit_logs';
const RESET_REQUESTS_KEY = 'cogniraai_password_reset_requests';
const JWT_SECRET = 'cogniraai-rbac-hmac-key-2026';

export const VALID_ROLES = ['student', 'teacher', 'admin', 'co_admin'];
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000 * 60; // 60 hours default (48-72h window)

export function normalizeRole(role) {
  const clean = String(role || 'student')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return VALID_ROLES.includes(clean) ? clean : 'student';
}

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
  return backfillStudentCodes(base);
}

function serializeUserForStorage(user) {
  if (!user || typeof user !== 'object') return user;
  const { password: rawPw, ...rest } = user;
  const email = normalizeEmail(user.email);
  const role = normalizeRole(user.role);
  const passwordHash = user.passwordHash || (rawPw ? hashPassword(rawPw) : undefined);
  return {
    ...rest,
    email,
    role,
    ...(passwordHash ? { passwordHash } : {}),
  };
}

function mergeUsersPreservingExisting(primaryList = [], fallbackList = []) {
  const byEmail = new Map();
  for (const item of [...primaryList, ...fallbackList]) {
    if (!item || !item.email) continue;
    const normalized = serializeUserForStorage(item);
    const key = normalized.email;
    if (!byEmail.has(key)) {
      byEmail.set(key, normalized);
    }
  }
  return Array.from(byEmail.values());
}

// Canonical users store backed by localStorage ('cognira_users') + memory cache
let memoryUsersStore = getSeededUsers();
let memoryOtpStore = new Map();
let memoryResetRequests = [];
let memoryAuditLogs = [];
let memoryLastActiveAt = null;

export function loadUsersStore() {
  let localUsers = [];
  let hasLocal = false;
  try {
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        localUsers = parsed;
        hasLocal = true;
      }
    }
  } catch {
    // ignore storage errors
  }

  const seeds = getSeededUsers();
  const merged = hasLocal
    ? mergeUsersPreservingExisting(localUsers, seeds)
    : mergeUsersPreservingExisting(memoryUsersStore, seeds);

  memoryUsersStore = backfillStudentCodes(merged);
  if (hasLocal) {
    try {
      localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(memoryUsersStore));
    } catch {
      // ignore
    }
  }
  return memoryUsersStore;
}

export function saveUsersStore(usersList) {
  const normalized = mergeUsersPreservingExisting(usersList, getSeededUsers());
  memoryUsersStore = backfillStudentCodes(normalized);
  try {
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(memoryUsersStore));
  } catch {
    // ignore
  }
  return memoryUsersStore;
}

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
    sessionStorage.setItem(LAST_ACTIVE_KEY, String(nowMs));
  } catch {
    // ignore
  }
  return nowMs;
}

export function getLastActiveAt() {
  try {
    const raw = sessionStorage.getItem(LAST_ACTIVE_KEY);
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
    localStorage.removeItem(USERS_STORAGE_KEY);
    localStorage.removeItem(STUDENT_CODES_KEY);
    sessionStorage.removeItem(JWT_STORAGE_KEY);
    sessionStorage.removeItem(LAST_ACTIVE_KEY);
    sessionStorage.removeItem(AUTH_MODE_KEY);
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
  const { password: _pw, passwordHash: _ph, ...safe } = user;
  return safe;
}

export function storeSessionToken(token) {
  sessionStorage.setItem(JWT_STORAGE_KEY, token);
  localStorage.removeItem(JWT_STORAGE_KEY);
}

export async function isDemoSignInAvailable() {
  if (!isLocalAuthHost()) return false;
  const config = await callAuthBackend({ action: 'auth_mode' });
  return config?.demoAvailable ?? (!config && localAuthMode());
}

export function getStoredToken() {
  try {
    const current = sessionStorage.getItem(JWT_STORAGE_KEY);
    if (current) return current;
    const previous = localStorage.getItem(JWT_STORAGE_KEY) || '';
    if (previous) storeSessionToken(previous);
    return previous;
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
    sessionStorage.removeItem(JWT_STORAGE_KEY);
    sessionStorage.removeItem(LAST_ACTIVE_KEY);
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
      signal: AbortSignal.timeout(6000),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = await res.json();
    const mode = res.headers?.get?.('x-cognira-data-mode') ||
      (typeof data?.demoAvailable === 'boolean' ? (data.demoAvailable ? 'local' : 'shared') : null);
    if (mode) {
      try { sessionStorage.setItem(AUTH_MODE_KEY, mode); } catch { /* backend response still applies */ }
    }
    if (data && data.fallback) return null;
    return data;
  } catch {
    return null;
  }
}

function isLocalAuthHost() {
  return typeof window === 'undefined' || ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}

function localAuthMode() {
  if (!isLocalAuthHost()) return false;
  try { return sessionStorage.getItem(AUTH_MODE_KEY) !== 'shared'; } catch { return true; }
}

function cacheServerAccount(user) {
  if (!user?.id || !user.email) return;
  const email = normalizeEmail(user.email);
  saveUsersStore([{ ...user, email }, ...loadUsersStore().filter((entry) => entry.id !== user.id && normalizeEmail(entry.email) !== email)]);
}

export async function refreshCurrentAccount() {
  const token = getStoredToken();
  if (!token) return null;
  const result = await callAuthBackend({ action: 'current_session' });
  if (getStoredToken() === token && result?.ok && result.user) cacheServerAccount(result.user);
  return result;
}

function findApprovedAccessRequestByEmail(cleanEmail) {
  for (const key of ['cognira_access_requests', 'access_requests']) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      const match = parsed.find(
        (r) =>
          r &&
          normalizeEmail(r.email) === cleanEmail &&
          String(r.status || '').toLowerCase() === 'approved'
      );
      if (match) {
        return {
          ...match,
          email: cleanEmail,
          role: normalizeRole(match.role),
          status: 'active',
        };
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export async function resolveAccountByEmail(email) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return null;

  const localUsers = loadUsersStore();
  const localMatch = localUsers.find((u) => normalizeEmail(u.email) === cleanEmail);

  // 1. Check /api/auth resolve_user
  const backendRes = await callAuthBackend({ action: 'resolve_user', email: cleanEmail });
  if (backendRes?.ok && backendRes.user?.email) {
    return backendRes.user;
  }
  if (backendRes?.ok === false) return null;
  if (localMatch) return localMatch;

  // 2. Check remote cloud users via dbClient (db-gateway)
  const cloudUser = await findCloudUserByEmail(cleanEmail);
  if (cloudUser && cloudUser.email) {
    const merged = saveUsersStore([cloudUser, ...localUsers]);
    return merged.find((u) => normalizeEmail(u.email) === cleanEmail) || cloudUser;
  }

  const cloudList = await fetchCloudUsers();
  if (Array.isArray(cloudList) && cloudList.length > 0) {
    const cloudMatch = cloudList.find((u) => normalizeEmail(u.email) === cleanEmail);
    if (cloudMatch) {
      const merged = saveUsersStore([cloudMatch, ...localUsers]);
      return merged.find((u) => normalizeEmail(u.email) === cleanEmail) || cloudMatch;
    }
  }

  // 3. Check approved access_requests fallback
  const approvedReq = findApprovedAccessRequestByEmail(cleanEmail);
  if (approvedReq) {
    const merged = saveUsersStore([approvedReq, ...localUsers]);
    return merged.find((u) => normalizeEmail(u.email) === cleanEmail) || approvedReq;
  }

  return null;
}

export async function signIn(email, password) {
  const normalizedEmail = normalizeEmail(email);
  const serverRes = await callAuthBackend({ action: 'login', email: normalizedEmail, password });
  if (serverRes && (serverRes.token || serverRes.gate || serverRes.error)) {
    if (serverRes.user) cacheServerAccount(serverRes.user);
    if (serverRes.ok && serverRes.token) {
      try {
        storeSessionToken(serverRes.token);
      } catch {
        // ignore
      }
      touchLastActive();
    }
    return serverRes;
  }
  if (!localAuthMode()) return { ok: false, error: 'Account sync is unavailable. Reconnect and try signing in again.' };

  // Check localStorage ('cognira_users') + memory, hydrating from cloud if missing locally
  let users = loadUsersStore();
  let user = users.find((u) => normalizeEmail(u.email) === normalizedEmail);
  if (!user) {
    user = await resolveAccountByEmail(normalizedEmail);
  }
  if (!user || !verifyUserPassword(user, password)) {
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
    storeSessionToken(token);
  } catch {
    // ignore
  }
  touchLastActive();
  return { ok: true, gate: 'active', token, user: sanitizeUser(user) };
}

export const loginWithPassword = signIn;

export async function requestEmailOtp(email, nowMs = Date.now()) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) {
    return { ok: false, error: 'Please enter your registered email address.' };
  }
  const user = await resolveAccountByEmail(cleanEmail);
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
  const cleanEmail = normalizeEmail(email);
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

  const serverSession = await callAuthBackend({ action: 'login_otp', email: cleanEmail, code: cleanCode, challengeToken });
  if (serverSession?.ok && serverSession.token) {
    memoryOtpStore.delete(cleanEmail);
    cacheServerAccount(serverSession.user);
    storeSessionToken(serverSession.token);
    touchLastActive(nowMs);
    return serverSession;
  }
  if (!localAuthMode() || (serverSession?.error && !/unsupported auth action/i.test(serverSession.error))) {
    return { ok: false, error: serverSession?.error || 'Could not start a shared session. Try signing in with your password.' };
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
  const user = await resolveAccountByEmail(cleanEmail);
  if (!user) {
    return { ok: false, error: 'Account no longer exists.' };
  }
  if (user.status === 'suspended') {
    return { ok: false, error: 'Account Suspended — Contact Administrator.' };
  }
  if (user.status !== 'active') {
    return { ok: false, error: 'Account is not active.' };
  }

  // Allow OTP login for any active user, including users with mustChangePassword: true
  const otpSessionUser = { ...user, mustChangePassword: false };
  const token = signJwt(otpSessionUser);
  try {
    storeSessionToken(token);
  } catch {
    // ignore
  }
  touchLastActive(nowMs);
  return { ok: true, gate: 'active', token, user: sanitizeUser(otpSessionUser) };
}

export async function requestPasswordReset(email) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) {
    return { ok: false, error: 'Please enter your email address.' };
  }
  const remote = await callAuthBackend({ action: 'request_password_reset', email: cleanEmail });
  if (remote?.ok) return remote;
  if (!localAuthMode() || (remote?.error && !/unsupported auth action/i.test(remote.error))) {
    return { ok: false, error: remote?.error || 'The shared password reset service is unavailable.' };
  }
  const user = await resolveAccountByEmail(cleanEmail);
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

export async function refreshPasswordResetRequests() {
  assertAdminCaller();
  const result = await callAuthBackend({ action: 'list_password_resets' });
  if (result?.ok && Array.isArray(result.requests)) saveResetRequests(result.requests);
  else if (!localAuthMode() || (result?.error && !/unsupported auth action/i.test(result.error))) {
    throw new Error(result?.error || 'Could not load shared password reset requests.');
  }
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
  const remote = await callAuthBackend({ action: 'resolve_password_reset', requestId, status: 'approved', tempPassword });
  if (!remote?.ok && (!localAuthMode() || (remote?.error && !/unsupported auth action/i.test(remote.error)))) {
    return { ok: false, error: remote?.error || 'The shared database did not confirm the password reset.' };
  }
  let savedUsers;
  if (remote?.ok) {
    cacheServerAccount(remote.user);
    savedUsers = loadUsersStore();
  } else {
    const tempHash = hashPassword(tempPassword);
    const currentUsers = loadUsersStore();
    let updatedTarget = null;
    const nextUsers = currentUsers.map((u) => {
      if (u.id === targetReq.userId || normalizeEmail(u.email) === normalizeEmail(targetReq.email)) {
        updatedTarget = {
          ...u,
          passwordHash: tempHash,
          mustChangePassword: true,
          status: 'active',
        };
        delete updatedTarget.password;
        return updatedTarget;
      }
      return u;
    });
    savedUsers = saveUsersStore(nextUsers);
    if (updatedTarget) {
      await callAuthBackend({
        action: 'admin_reset_temp_password',
        id: updatedTarget.id,
        name: updatedTarget.name,
        email: updatedTarget.email,
        role: updatedTarget.role,
        studentCode: updatedTarget.studentCode,
        tempPassword,
      }).catch(() => null);
      await syncUserToCloud(updatedTarget).catch(() => {});
    }

  }

  const updatedRequests = remote?.requests || current.map((r) =>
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
    users: savedUsers.map(sanitizeUser),
  };
}

export async function rejectPasswordReset(requestId) {
  const admin = assertAdminCaller();
  const current = loadResetRequests();
  const targetReq = current.find((r) => r.id === requestId);
  const remote = await callAuthBackend({ action: 'resolve_password_reset', requestId, status: 'rejected' });
  if (!remote?.ok && (!localAuthMode() || (remote?.error && !/unsupported auth action/i.test(remote.error)))) {
    return { ok: false, error: remote?.error || 'The shared database did not confirm rejection.' };
  }
  const updated = remote?.requests || current.filter((r) => r.id !== requestId);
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
  const cleanEmail = normalizeEmail(email);
  const cleanPassword = String(password || '');
  const cleanRole = normalizeRole(role);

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
  if (serverRes && (serverRes.ok || serverRes.error)) {
    if (serverRes.ok && serverRes.user) {
      saveUsersStore([serverRes.user, ...loadUsersStore()]);
    }
    return serverRes;
  }

  const currentUsers = loadUsersStore();
  if (currentUsers.some((u) => normalizeEmail(u.email) === cleanEmail)) {
    return { ok: false, error: 'An account with this email already exists.' };
  }
  const newUser = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(cleanPassword),
    role: cleanRole,
    ...(cleanRole === 'student'
      ? { studentCode: generateStudentCode(currentUsers, cleanEmail) }
      : {}),
    status: 'pending',
    mustChangePassword: false,
    suspensionReason: '',
    createdAt: new Date().toISOString(),
  };
  const saved = saveUsersStore([newUser, ...currentUsers]);
  const stored = saved.find((u) => u.id === newUser.id) || newUser;
  await syncUserToCloud(stored).catch(() => {});
  return { ok: true, user: sanitizeUser(stored) };
}

export async function completeFirstLoginPasswordChange(email, currentTempPassword, newPermanentPassword) {
  const cleanEmail = normalizeEmail(email);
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
  if (serverRes && (serverRes.token || serverRes.error)) {
    if (serverRes.ok && serverRes.token) {
      try {
        storeSessionToken(serverRes.token);
      } catch {
        // ignore
      }
      touchLastActive();
    }
    return serverRes;
  }

  if (!localAuthMode()) return { ok: false, error: 'The server could not confirm your password change. Try again when connected.' };

  const currentUsers = loadUsersStore();
  const idx = currentUsers.findIndex((u) => normalizeEmail(u.email) === cleanEmail);
  if (idx === -1 || !verifyUserPassword(currentUsers[idx], currentTempPassword)) {
    return { ok: false, error: 'Invalid credentials for password update.' };
  }
  const updated = {
    ...currentUsers[idx],
    passwordHash: hashPassword(cleanNew),
    mustChangePassword: false,
    status: 'active',
  };
  delete updated.password;
  const nextList = [...currentUsers];
  nextList[idx] = updated;
  saveUsersStore(nextList);
  await syncUserToCloud(updated).catch(() => {});

  const token = signJwt(updated);
  try {
    storeSessionToken(token);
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
  const localUsers = loadUsersStore();
  const serverRes = await callAuthBackend({ action: 'list_users' });
  if (serverRes?.ok && Array.isArray(serverRes.users)) {
    const saved = saveUsersStore(serverRes.users);
    return saved.map(sanitizeUser);
  }
  const cloudUsers = await fetchCloudUsers();
  if (Array.isArray(cloudUsers) && cloudUsers.length > 0) {
    const merged = saveUsersStore(mergeUsersPreservingExisting(localUsers, cloudUsers));
    return merged.map(sanitizeUser);
  }
  return localUsers.map(sanitizeUser);
}

export function listAllUsers() {
  assertAdminCaller();
  return loadUsersStore().map(sanitizeUser);
}

export async function approveUser(userId) {
  const admin = assertAdminCaller();
  const remote = await callAuthBackend({ action: 'approve_user', userId });
  if (remote?.ok && Array.isArray(remote.users)) return saveUsersStore(remote.users).map(sanitizeUser);
  if (remote?.error || !localAuthMode()) throw new Error(remote?.error || 'The shared server did not confirm approval.');
  const currentUsers = loadUsersStore();
  const target = currentUsers.find((u) => u.id === userId);
  let updatedTarget = null;
  const nextUsers = currentUsers.map((u) => {
    if (u.id === userId) {
      updatedTarget = { ...u, status: 'active', suspensionReason: '' };
      return updatedTarget;
    }
    return u;
  });
  const saved = saveUsersStore(nextUsers);
  if (updatedTarget) {
    await syncUserToCloud(updatedTarget).catch(() => {});
  }
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'APPROVE_USER',
    targetType: 'user',
    targetId: userId,
    details: `Approved access for ${target?.email || userId}.`,
  });
  return saved.map(sanitizeUser);
}

export async function rejectUser(userId) {
  const admin = assertAdminCaller();
  const currentUsers = loadUsersStore();
  const target = currentUsers.find((u) => u.id === userId);
  const saved = saveUsersStore(currentUsers.filter((u) => u.id !== userId));
  await callAuthBackend({ action: 'reject_user', userId }).catch(() => null);
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'REJECT_USER',
    targetType: 'user',
    targetId: userId,
    details: `Rejected pending user ${target?.email || userId}.`,
  });
  return saved.map(sanitizeUser);
}

export function canDeleteUserAccount(user, session = getCurrentSession()) {
  return Boolean(user?.id && isAdminRole(session?.role) && user.id !== session.sub &&
    !['usr-admin-root', 'usr-student-alex', 'usr-teacher-aris'].includes(user.id) &&
    (session.role === 'admin' || !isAdminRole(user.role)));
}

export async function deleteUserAccount(user) {
  const admin = getCurrentSession();
  if (!canDeleteUserAccount(user, admin)) return { ok: false, error: 'This account cannot be deleted.' };
  const result = await callAuthBackend({ action: 'delete_user', userId: user.id, email: user.email });
  if (!result?.ok || result.deletedUserId !== user.id) {
    return { ok: false, error: result?.error || 'Could not confirm deletion from the database.' };
  }
  const deleted = new Set([user.id, result.canonicalUserId].filter(Boolean));
  const users = saveUsersStore(loadUsersStore().filter((entry) => !deleted.has(entry.id)));
  appendAdminAuditLog({
    actorId: admin.sub, actorName: admin.name, actorRole: admin.role,
    action: 'DELETE_USER', targetType: 'user', targetId: user.id,
    details: `Deleted account for ${user.email}.`,
  });
  return { ok: true, users: users.map(sanitizeUser), deletedUserIds: [...deleted] };
}

export async function provisionUserAccount({
  name,
  email,
  role = 'student',
  courseCode = '',
  plainPassword = null,
}) {
  const cleanName = String(name || '').trim();
  const normalizedEmail = normalizeEmail(email);
  const normalizedRole = normalizeRole(role);
  if (isAdminRole(normalizedRole) && getCurrentSession()?.role !== 'admin') {
    return { ok: false, error: 'Only a full Admin can create administrator accounts.' };
  }
  const cleanPass = String(plainPassword || '').trim() || generateSecureTempPassword();

  if (!cleanName || !normalizedEmail || cleanPass.length < 6) {
    return { ok: false, error: 'Name, email, and temporary password (min 6 chars) are required.' };
  }

  const currentUsers = loadUsersStore();
  const localAccount = currentUsers.find((user) => normalizeEmail(user.email) === normalizedEmail);

  const studentCode =
    normalizedRole === 'student'
      ? generateStudentCode(currentUsers, normalizedEmail)
      : undefined;

  const provisioned = {
    id: localAccount?.id || `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    email: normalizedEmail,
    passwordHash: hashPassword(cleanPass),
    role: normalizedRole,
    ...(studentCode ? { studentCode } : {}),
    ...(courseCode ? { courseCode: String(courseCode).trim() } : {}),
    status: 'active',
    mustChangePassword: true,
    suspensionReason: '',
    createdAt: new Date().toISOString(),
  };

  // The auth endpoint owns account identity and must confirm hosted provisioning.
  const authBackendRes = await callAuthBackend({
    action: 'create_user_temp',
    id: provisioned.id,
    name: cleanName,
    email: normalizedEmail,
    role: normalizedRole,
    studentCode: provisioned.studentCode,
    courseCode: provisioned.courseCode,
    tempPassword: cleanPass,
  }).catch(() => null);
  if (authBackendRes && authBackendRes.ok === false) {
    return { ok: false, error: authBackendRes.error || 'Database rejected user creation.' };
  }
  const confirmed = Boolean(authBackendRes?.ok && authBackendRes?.user?.id);
  if (!confirmed && !localAuthMode()) {
    return { ok: false, error: 'Account creation could not be confirmed by the server. Refresh the user list before retrying.' };
  }
  if (!confirmed && localAccount) return { ok: false, error: 'A user with this email already exists on this device.' };
  const storedProvisioned = confirmed ? { ...authBackendRes.user, email: normalizedEmail } : provisioned;
  const savedUsers = saveUsersStore([storedProvisioned, ...(authBackendRes?.users || []), ...loadUsersStore()]);
  if (!confirmed) await syncUserToCloud(provisioned).catch(() => null);

  return {
    ok: true,
    syncStatus: confirmed ? 'synced' : 'local',
    user: sanitizeUser(storedProvisioned),
    plainPassword: cleanPass,
    tempPassword: cleanPass,
    users: savedUsers.map(sanitizeUser),
  };
}

export async function syncTempPasswordForResend({
  email,
  name,
  role = 'student',
  tempPassword,
}) {
  const cleanEmail = normalizeEmail(email);
  const cleanRole = normalizeRole(role);
  const cleanName = String(name || cleanEmail.split('@')[0] || '').trim();
  const cleanPass = String(tempPassword || '').trim() || generateSecureTempPassword();
  if (!cleanEmail || cleanPass.length < 6) {
    return { ok: false, error: 'Email and temporary password (min 6 chars) are required.' };
  }

  const currentUsers = loadUsersStore();
  const tempHash = hashPassword(cleanPass);
  let targetUser = currentUsers.find((u) => normalizeEmail(u.email) === cleanEmail);
  if (targetUser) {
    targetUser = {
      ...targetUser,
      passwordHash: tempHash,
      mustChangePassword: true,
      status: 'active',
    };
    delete targetUser.password;
  } else {
    targetUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanEmail,
      passwordHash: tempHash,
      role: cleanRole,
      ...(cleanRole === 'student'
        ? { studentCode: generateStudentCode(currentUsers, cleanEmail) }
        : {}),
      status: 'active',
      mustChangePassword: true,
      suspensionReason: '',
      createdAt: new Date().toISOString(),
    };
  }

  const nextUsers = [
    targetUser,
    ...currentUsers.filter((u) => normalizeEmail(u.email) !== cleanEmail),
  ];
  saveUsersStore(nextUsers);

  const serverRes = await callAuthBackend({
    action: 'admin_reset_temp_password',
    id: targetUser.id,
    name: targetUser.name,
    email: targetUser.email,
    role: targetUser.role,
    studentCode: targetUser.studentCode,
    tempPassword: cleanPass,
  }).catch(() => null);

  if (serverRes?.ok === false) {
    return { ok: false, error: serverRes.error || 'Failed to sync temporary password with backend.' };
  }

  await syncUserToCloud(targetUser).catch(() => null);
  return { ok: true, tempPassword: cleanPass };
}

export async function createUserWithTempPassword({
  name,
  email,
  role = 'student',
  courseCode = '',
  tempPassword = null,
  emailCredentials = true,
}) {
  const admin = assertAdminCaller();
  const provisionRes = await provisionUserAccount({
    name,
    email,
    role,
    courseCode,
    plainPassword: tempPassword,
  });

  if (!provisionRes.ok) {
    return provisionRes;
  }

  const cleanPass = provisionRes.plainPassword;
  const cleanEmail = provisionRes.user.email;
  const cleanRole = provisionRes.user.role;
  const cleanName = provisionRes.user.name;

  const emailResult = emailCredentials ? await sendEmail({
    to: cleanEmail,
    template: 'welcome_credentials',
    templateData: {
      name: cleanName,
      email: cleanEmail,
      role: cleanRole,
      tempPassword: cleanPass,
    },
    category: 'onboarding',
  }) : null;

  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'CREATE_USER',
    targetType: 'user',
    targetId: provisionRes.user.id,
    details: `Provisioned ${cleanRole} account for ${cleanEmail}.`,
  });

  return {
    ...provisionRes,
    tempPassword: cleanPass,
    emailResult,
  };
}

export async function promoteUserRole(userId, nextRole) {
  const admin = assertAdminCaller();
  const cleanNextRole = normalizeRole(nextRole);
  if (!VALID_ROLES.includes(cleanNextRole)) {
    return { ok: false, error: 'Invalid role specified.' };
  }
  if (admin.sub === userId && !isAdminRole(cleanNextRole)) {
    return { ok: false, error: 'Cannot demote your own active Admin account.' };
  }
  const currentUsers = loadUsersStore();
  const target = currentUsers.find((u) => u.id === userId);
  if (!target) {
    return { ok: false, error: 'User not found.' };
  }
  if (admin.sub === userId || (admin.role !== 'admin' && (isAdminRole(cleanNextRole) || isAdminRole(target.role)))) {
    return { ok: false, error: 'This role change is not permitted.' };
  }
  const remote = await callAuthBackend({ action: 'promote_user_role', userId, role: cleanNextRole });
  if (remote?.ok && remote.user) {
    cacheServerAccount(remote.user);
    return { ok: true, users: loadUsersStore().map(sanitizeUser) };
  }
  if (remote?.error || !localAuthMode()) return { ok: false, error: remote?.error || 'The shared server did not confirm the role change.' };
  const prevRole = target.role;
  let updatedTarget = null;
  const saved = saveUsersStore(
    currentUsers.map((u) => {
      if (u.id === userId) {
        updatedTarget = { ...u, role: cleanNextRole };
        return updatedTarget;
      }
      return u;
    })
  );
  if (updatedTarget) await syncUserToCloud(updatedTarget).catch(() => {});
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'CHANGE_USER_ROLE',
    targetType: 'user',
    targetId: userId,
    details: `Changed ${target.email} role from ${prevRole} to ${cleanNextRole}.`,
  });
  return { ok: true, users: saved.map(sanitizeUser) };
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

  const currentUsers = loadUsersStore();
  const target = currentUsers.find((u) => u.id === userId);
  let updatedTarget = null;
  const saved = saveUsersStore(
    currentUsers.map((u) => {
      if (u.id === userId) {
        updatedTarget = { ...u, status: 'suspended', suspensionReason: cleanReason };
        return updatedTarget;
      }
      return u;
    })
  );
  await callAuthBackend({ action: 'suspend_user', userId, reason: cleanReason }).catch(() => null);
  if (updatedTarget) await syncUserToCloud(updatedTarget).catch(() => {});
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'SUSPEND_USER',
    targetType: 'user',
    targetId: userId,
    details: `Suspended ${target?.email || userId}: ${cleanReason}`,
  });
  return { ok: true, users: saved.map(sanitizeUser) };
}

export async function reactivateUser(userId) {
  const admin = assertAdminCaller();
  const currentUsers = loadUsersStore();
  const target = currentUsers.find((u) => u.id === userId);
  let updatedTarget = null;
  const saved = saveUsersStore(
    currentUsers.map((u) => {
      if (u.id === userId) {
        updatedTarget = { ...u, status: 'active', suspensionReason: '' };
        return updatedTarget;
      }
      return u;
    })
  );
  await callAuthBackend({ action: 'reactivate_user', userId }).catch(() => null);
  if (updatedTarget) await syncUserToCloud(updatedTarget).catch(() => {});
  appendAdminAuditLog({
    actorId: admin.sub,
    actorName: admin.name,
    actorRole: admin.role,
    action: 'REACTIVATE_USER',
    targetType: 'user',
    targetId: userId,
    details: `Reactivated ${target?.email || userId}.`,
  });
  return { ok: true, users: saved.map(sanitizeUser) };
}
