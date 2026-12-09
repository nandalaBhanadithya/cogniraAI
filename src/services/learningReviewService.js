import { getStudentAliasIds, normalizeStudentId } from './apiClient.js';
import { getStoredToken } from './authService.js';

export const LEARNING_REVIEW_CHANGED = 'cognira-learning-review-updated';
const ACTIVITY_KEY = 'cognira_activity_logs_v1';
const CERTIFICATES_KEY = 'cogniraai_certificates';
const syncedActivity = new Set();
let activityTimer;
let activityInFlight;

function read(key) {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}

export async function learningReviewRequest(action, payload = {}, keepalive = false) {
  const token = getStoredToken();
  if (!token) return null;
  try {
    const response = await fetch('/api/db-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...payload }),
      keepalive,
      signal: AbortSignal.timeout(8000),
    });
    return await response.json();
  } catch { return null; }
}

export function cacheReviewCertificates(records = []) {
  if (!records.length) return;
  const key = (entry) => JSON.stringify([normalizeStudentId(entry.student_id || entry.studentId || entry.user_id), String(entry.course_id || entry.courseId || '')]);
  const remote = new Map(records.map((entry) => [key(entry), entry]));
  try {
    const local = read(CERTIFICATES_KEY);
    for (const entry of local) {
      const incoming = remote.get(key(entry));
      if (incoming?.id === entry.id && (entry.updated_at || '') > (incoming.updated_at || '')) {
        remote.set(key(entry), entry);
      }
    }
    localStorage.setItem(CERTIFICATES_KEY, JSON.stringify([
      ...remote.values(), ...local.filter((entry) => !remote.has(key(entry))),
    ]));
    window.dispatchEvent(new Event('cognira-certificates-updated'));
  } catch { /* Browser storage unavailable. */ }
}

export async function hydrateLearningReview(filters = {}) {
  const result = await learningReviewRequest('get_learning_review', filters);
  if (!result?.ok) return;
  if (result.entries?.length) {
    try {
      const byId = new Map([...read(ACTIVITY_KEY), ...result.entries].map((entry) => [JSON.stringify([
        normalizeStudentId(entry.student_id || entry.studentId),
        entry.id || entry._id || [entry.course_id || entry.courseId, entry.lesson_id || entry.lessonId, entry.event_type, entry.created_at || entry.createdAt],
      ]), entry]));
      const entries = [...byId.values()].sort((a, b) => String(b.created_at || b.createdAt || '').localeCompare(String(a.created_at || a.createdAt || ''))).slice(0, 2000);
      localStorage.setItem(ACTIVITY_KEY, JSON.stringify(entries));
    } catch { /* Browser storage unavailable. */ }
  }
  cacheReviewCertificates(result.certificates);
  window.dispatchEvent(new Event(LEARNING_REVIEW_CHANGED));
  return result;
}

export function queueLearningActivitySync(studentId, urgent = false) {
  if (!getStoredToken() || typeof window === 'undefined') return;
  const flush = async () => {
    if (activityInFlight) {
      if (!activityTimer) activityTimer = setTimeout(() => { activityTimer = null; void flush(); }, 2000);
      return;
    }
    const entries = read(ACTIVITY_KEY).filter((entry) => getStudentAliasIds(studentId).has(entry.student_id || entry.studentId) && !syncedActivity.has(entry.id)).slice(0, 40);
    if (!entries.length) return;
    activityInFlight = learningReviewRequest('save_learning_activity', { entries }, urgent);
    const result = await activityInFlight;
    activityInFlight = null;
    if (result?.ok) entries.forEach((entry) => syncedActivity.add(entry.id));
  };
  if (urgent) {
    clearTimeout(activityTimer);
    activityTimer = null;
    void flush();
  } else if (!activityTimer) {
    activityTimer = setTimeout(() => { activityTimer = null; void flush(); }, 30_000);
  }
}
