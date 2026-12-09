import { getStoredToken } from './authService.js';
// src/services/offlineSyncQueue.js
// Offline-first FIFO write-through sync buffer with deduplication & exponential backoff

const QUEUE_KEY = 'cognira_offline_sync_queue';

let memoryQueue = [];
let syncState = {
  status: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'idle',
  queuedCount: 0,
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
};
const listeners = new Set();
let isFlushing = false;
let listenersBound = false;

function dedupeQueueItems(items) {
  if (!Array.isArray(items)) return [];
  const map = new Map();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const key = item.dedupeKey || item.id;
    if (!key) continue;
    map.set(key, item);
  }
  return Array.from(map.values());
}

function readQueue() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        memoryQueue = dedupeQueueItems(parsed);
        return memoryQueue;
      }
    }
  } catch {
    // ignore storage errors
  }
  return memoryQueue;
}

function writeQueue(items) {
  memoryQueue = dedupeQueueItems(items);
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(memoryQueue));
  } catch {
    // ignore storage errors
  }
  const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  syncState = {
    ...syncState,
    isOnline: online,
    queuedCount: memoryQueue.length,
    status: !online
      ? 'offline'
      : isFlushing
      ? 'syncing'
      : syncState.status === 'syncing'
      ? 'synced'
      : 'idle',
  };
  notifyListeners();
}

function notifyListeners() {
  const snapshot = getOfflineSyncState();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

export function getOfflineSyncState() {
  const q = readQueue();
  const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  return {
    ...syncState,
    isOnline: online,
    queuedCount: q.length,
    status: !online
      ? 'offline'
      : isFlushing
      ? 'syncing'
      : syncState.status === 'offline'
      ? 'idle'
      : syncState.status,
  };
}

export function getOfflineQueue() {
  return readQueue();
}

export function subscribeOfflineSync(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetOfflineSyncQueueForTests() {
  isFlushing = false;
  syncState = {
    status: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'idle',
    queuedCount: 0,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  };
  writeQueue([]);
}

/**
 * Enqueue a mutation idempotently using dedupeKey.
 * If an item with the same dedupeKey is already queued, its payload is updated in place.
 */
export function enqueueOfflineMutation({
  type,
  dedupeKey,
  payload,
  endpoint = '/api/db-gateway',
}) {
  const queue = [...readQueue()];
  const nowIso = new Date().toISOString();
  const payloadId = payload?.id || payload?.doubtId || payload?.threadId || '';
  const cleanKey =
    dedupeKey ||
    (payloadId ? `${type}:${payloadId}` : `${type}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`);

  const existingIdx = queue.findIndex((item) => item.dedupeKey === cleanKey);
  if (existingIdx >= 0) {
    queue[existingIdx] = {
      ...queue[existingIdx],
      type,
      payload,
      endpoint,
      updatedAt: nowIso,
    };
  } else {
    queue.push({
      id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type,
      dedupeKey: cleanKey,
      payload,
      endpoint,
      retries: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  writeQueue(queue);
  return queue;
}

async function defaultExecutor(item) {
  const isQuizAttempt = item.payload?.action === 'save_attempt';
  const token = isQuizAttempt ? getStoredToken() : '';
  const res = await fetch(item.endpoint || '/api/db-gateway', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(item.payload),
  });
  if (!res.ok) throw new Error(`Sync HTTP ${res.status}`);
  const result = await res.json().catch(() => null);
  if (isQuizAttempt && !result?.ok) throw new Error('Quiz attempt sync unavailable.');
  return result || { ok: true };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Flush queued mutations in FIFO order with exponential backoff.
 */
export async function flushOfflineQueue({
  executor = defaultExecutor,
  backoffBaseMs = 400,
} = {}) {
  if (isFlushing) return { flushed: 0, remaining: readQueue().length };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    syncState = { ...syncState, isOnline: false, status: 'offline' };
    notifyListeners();
    return { flushed: 0, remaining: readQueue().length };
  }

  let queue = [...readQueue()];
  if (queue.length === 0) {
    syncState = { ...syncState, isOnline: true, status: 'idle', queuedCount: 0 };
    notifyListeners();
    return { flushed: 0, remaining: 0 };
  }

  isFlushing = true;
  syncState = { ...syncState, isOnline: true, status: 'syncing' };
  notifyListeners();

  let flushed = 0;
  while (queue.length > 0) {
    const head = queue[0];
    try {
      await executor(head);
      queue = queue.filter((q) => q.id !== head.id && (!head.dedupeKey || q.dedupeKey !== head.dedupeKey));
      flushed++;
      writeQueue(queue);
    } catch {
      const retries = (head.retries || 0) + 1;
      queue[0] = { ...head, retries };
      writeQueue(queue);
      if (retries >= 3) {
        isFlushing = false;
        syncState = { ...syncState, status: 'offline' };
        notifyListeners();
        return { flushed, remaining: queue.length, pausedOnError: true };
      }
      if (backoffBaseMs > 0) {
        await sleep(backoffBaseMs * Math.pow(2, retries - 1));
      }
    }
  }

  isFlushing = false;
  syncState = {
    isOnline: true,
    queuedCount: 0,
    status: flushed > 0 ? 'synced' : 'idle',
  };
  notifyListeners();
  return { flushed, remaining: 0 };
}

/**
 * Binds global online/offline listeners and flushes any pending mutations on mount.
 */
export function initOfflineSyncListeners() {
  if (typeof window === 'undefined') return () => {};

  const handleOnline = () => {
    flushOfflineQueue().catch(() => {});
  };
  const handleOffline = () => {
    syncState = { ...syncState, isOnline: false, status: 'offline' };
    notifyListeners();
  };

  if (!listenersBound) {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    listenersBound = true;
  }

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    if (readQueue().length > 0) {
      flushOfflineQueue().catch(() => {});
    }
  }

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    listenersBound = false;
  };
}
