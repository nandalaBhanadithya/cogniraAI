import { getCurrentSession, getStoredToken } from './authService.js';

const storeKey = 'cognira-support-v1';
export const SUPPORT_CHANGED = 'cognira:support-updated';
const read = () => {
  try { return JSON.parse(localStorage.getItem(storeKey)) || { rows: [], pending: [] }; }
  catch { return { rows: [], pending: [] }; }
};
function write(store) {
  localStorage.setItem(storeKey, JSON.stringify(store));
  window.dispatchEvent(new Event(SUPPORT_CHANGED));
}
export const supportStatus = (status) => ({ open: 'Open', answered: 'In Review', resolved: 'Resolved' })[status] || 'Open';
export function listSupportThreads() {
  const actor = getCurrentSession();
  if (!actor) return [];
  return read().rows.filter((row) => actor.role === 'student' ? row.studentId === actor.sub
    : actor.role === 'teacher' ? row.kind !== 'technical' : ['admin', 'co_admin'].includes(actor.role))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
export function saveSupportChange(operation, row, reply) {
  const actor = getCurrentSession();
  if (!actor) return;
  const store = read();
  const next = { ...row, kind: row.kind || 'doubt', pendingSync: true };
  store.rows = [next, ...store.rows.filter((item) => item.id !== row.id)];
  store.pending.push({ id: crypto.randomUUID(), actorId: actor.sub, operation, thread: operation === 'create' ? row : { id: row.id, status: row.status, reply } });
  write(store);
  void syncSupportThreads();
}
async function request(operation, thread, token) {
  const response = await fetch('/.netlify/functions/db-gateway', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: 'support_threads', operation, thread }),
    signal: AbortSignal.timeout(6000),
  });
  const data = await response.json();
  if (!response.ok || !data.configured) throw new Error(data.error || 'Support sync is unavailable.');
  return data;
}
let inFlight;
export function syncSupportThreads() {
  if (inFlight) return inFlight;
  const actor = getCurrentSession();
  const token = getStoredToken();
  if (!actor || !token) return Promise.resolve(false);
  inFlight = (async () => {
    try {
      let allSynced = true;
      for (const change of read().pending.filter((entry) => entry.actorId === actor.sub)) {
        try {
          const { row } = await request(change.operation, change.thread, token);
          const latest = read();
          latest.pending = latest.pending.filter((entry) => entry.id !== change.id);
          if (!latest.pending.some((entry) => entry.thread.id === row.id)) {
            latest.rows = [row, ...latest.rows.filter((item) => item.id !== row.id)];
          }
          write(latest);
        } catch {
          allSynced = false;
        }
      }
      const { rows } = await request('list', undefined, token);
      const latest = read();
      const pendingIds = new Set(latest.pending.map((entry) => entry.thread.id));
      const remote = new Map(rows.map((row) => [row.id, row]));
      latest.rows = [...latest.rows.filter((row) => pendingIds.has(row.id) || !remote.has(row.id)),
        ...rows.filter((row) => !pendingIds.has(row.id))];
      write(latest);
      return allSynced;
    } catch {
      return false;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
