// src/services/apiClient.js
// Single VITE_API_BASE_URL helper + student alias normalization with safe local fallback.

const ALEX_CANONICAL_ID = 'student-alex-liu-2026';
const ALEX_LEGACY_ID = 'usr-student-alex';

export function getApiBaseUrl() {
  if (import.meta.env?.MODE === 'demo') return '';
  const raw =
    typeof import.meta !== 'undefined' ? import.meta.env?.VITE_API_BASE_URL : '';
  return String(raw || '').trim().replace(/\/+$/, '');
}

export function buildApiUrl(path = '') {
  const cleanPath = String(path || '').startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl();
  return base ? `${base}${cleanPath}` : cleanPath;
}

export function normalizeStudentId(studentId) {
  const clean = String(studentId || '').trim();
  if (!clean || clean === ALEX_LEGACY_ID) return ALEX_CANONICAL_ID;
  return clean;
}

export function getStudentAliasIds(studentId) {
  const clean = String(studentId || '').trim();
  const aliases = new Set(clean ? [clean] : [ALEX_CANONICAL_ID]);
  if (clean === ALEX_LEGACY_ID || clean === ALEX_CANONICAL_ID) {
    aliases.add(ALEX_LEGACY_ID);
    aliases.add(ALEX_CANONICAL_ID);
  }
  return aliases;
}

export async function apiFetch(path, options = {}) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }
  try {
    const res = await fetch(buildApiUrl(path), options);
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || data.fallback) return null;
    return data;
  } catch {
    return null;
  }
}
