import { buildSemanticChunks } from './documentExtractor';
import { lessonChunkRows, normalizeDocumentChunk, documentCourseId } from '../utils/documentChunks';
import { documentIds, lessonDocumentRecords, stripDocumentReferences } from '../utils/documentReferences.js';
import { LEARNING_REVIEW_CHANGED, queueLearningActivitySync } from './learningReviewService.js';
import { getStoredToken } from './authService.js';
// src/services/playlistClient.js
import { recordActivityEvent } from './streakEngine.js';
import { stripQuizMetadata } from './quizEngine.js';
import { executeAiAction } from './aiClient.js';
import { enqueueOfflineMutation } from './offlineSyncQueue.js';
import { resolveVideoLink } from '../utils/videoLinkResolver.js';
import { apiFetch, buildApiUrl, getStudentAliasIds } from './apiClient.js';
import {
  saveQuestionBank,
  getQuestionBank,
  deleteDocumentCascade,
  getDeletedDocumentIds,
  applySyncedDocumentDeletions,
  idbGetPdfVault,
  getCachedMaterials,
  saveFlashcards,
  buildTopicWiseFlashcardsFromQuestions,
} from './dbClient.js';

export { getStudentAliasIds };

let playlistSnapshot = null;
const PLAYLIST_STORAGE_KEY = 'cogniraai_playlists_v1';
const DB_FALLBACK_STORAGE_KEY = 'cogniraai_db_fallback_v2';

export const DEMO_STUDENTS = [
  { id: 'student-alex-liu-2026', name: 'Alex Liu', cohort: 'Fall 2026' },
  { id: 'student-maya-patel-2026', name: 'Maya Patel', cohort: 'Fall 2026' },
  { id: 'student-liam-chen-2026', name: 'Liam Chen', cohort: 'Spring 2027' },
];

function safeGetStorage(key) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key, value) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage quota or privacy mode errors
  }
}

export function getEmbedVideoUrl(rawUrl) {
  const resolved = resolveVideoLink(rawUrl);
  if (!resolved.valid) {
    return { type: 'none', embedUrl: '', provider: 'none' };
  }
  return {
    type: resolved.embedType,
    embedUrl: resolved.embedUrl,
    provider: resolved.provider,
    videoId: resolved.videoId,
    providerLabel: resolved.providerLabel,
    thumbnailUrl: resolved.thumbnailUrl,
  };
}

function getInitialPlaylistStore() {
  const plId = 'pl_python_001';
  const itemId1 = 'item_py_1_1';
  const itemId2 = 'item_py_1_2';

  const initialMcqs1 = [
    {
      id: 'py_q1',
      question:
        'In Python (1.1), why does `list.append(x)` run in O(1) amortized time while `list.insert(0, x)` runs in O(n)?',
      options: [
        'Python lists are doubly linked lists with O(1) head insertion',
        'Python lists are contiguous dynamic arrays; inserting at index 0 shifts all n elements right',
        'append() bypasses the Global Interpreter Lock (GIL)',
        'insert(0, x) sorts the entire list on every call',
      ],
      correctIndex: 1,
      conceptTag: 'Dynamic Array Complexity',
      explanation:
        'CPython lists are backed by contiguous pointer arrays, so prepending shifts every element by one slot.',
    },
    {
      id: 'py_q2',
      question:
        'Why does using a mutable list as a default function argument (`def add_item(x, buf=[]):`) cause unexpected state sharing across calls?',
      options: [
        'Python evaluates default argument objects once at function definition time, not on each call',
        'Lists are automatically converted to global tuples inside functions',
        'Garbage collection frees the list only after program exit',
        'Default arguments are stored in read-only CPU registers',
      ],
      correctIndex: 0,
      conceptTag: 'Mutable Default Arguments',
      explanation:
        'Use `buf=None` and initialize `buf = []` inside the function body so each call gets a fresh list.',
    },
    {
      id: 'py_q3',
      question:
        'Which Python data structure guarantees O(1) average-case membership testing (`x in collection`) without preserving duplicate values?',
      options: ['tuple', 'list', 'set', 'collections.deque'],
      correctIndex: 2,
      conceptTag: 'Hash-Based Collections',
      explanation:
        'Python `set` uses an open-addressing hash table for O(1) average lookup and uniqueness.',
    },
    {
      id: 'py_q4',
      question:
        'When iterating over a dictionary with `for k, v in d.items():`, why is mutating `d` (adding/deleting keys) inside the loop unsafe?',
      options: [
        'Dictionary views are backed by live hash tables and raise RuntimeError if size changes during iteration',
        'd.items() creates a deep copy of all keys and values',
        'Python converts the dictionary into a read-only frozenset',
        'Mutating keys automatically clears all dictionary values',
      ],
      correctIndex: 0,
      conceptTag: 'Dictionary Iteration Safety',
      explanation:
        'Iterate over `list(d.items())` or build a new dictionary via comprehension when adding/removing keys.',
    },
  ];

  const SEED_TS = '2026-01-01T00:00:00.000Z';

  return {
    playlists: [
      {
        _id: plId,
        id: plId,
        title: 'Python',
        description:
          'Structured Python fundamentals covering core data structures, complexity, and modular design.',
        created_by: 'teacher',
        created_at: SEED_TS,
        _isSeed: true,
      },
      {
        _id: 'pl-dsa-2026',
        id: 'pl-dsa-2026',
        title: 'DSA',
        description:
          'Data Structures & Algorithms: Graph traversals (BFS/DFS), dynamic programming, and B-Tree indexing.',
        created_by: 'teacher',
        created_at: SEED_TS,
        _isSeed: true,
      },
    ],
    modules: [],
    items: [
      {
        _id: itemId1,
        id: itemId1,
        playlist_id: plId,
        parent_item_id: null,
        order_index: 1,
        code: '1.1',
        title: 'Intro to Python and Data Structures',
        video_url: '',
        video_metadata: {
          title: 'Intro to Python and Data Structures',
          description:
            'Dynamic arrays (lists), hash tables (dicts & sets), and mutable default argument pitfalls.',
          tags: ['Python', 'Data Structures', 'Big-O'],
          duration: '12:30',
        },
        cached_mcqs: initialMcqs1,
        created_at: SEED_TS,
        _isSeed: true,
      },
      {
        _id: itemId2,
        id: itemId2,
        playlist_id: plId,
        parent_item_id: null,
        order_index: 2,
        code: '1.2',
        title: 'Comprehensions, Generators & Memory Efficiency',
        video_url: '',
        video_metadata: {
          title: 'Comprehensions, Generators & Memory Efficiency',
          description:
            'Lazy evaluation with yield generators vs eager list comprehensions for streaming datasets.',
          tags: ['Generators', 'Iterators', 'Memory'],
          duration: '14:15',
        },
        cached_mcqs: [],
        created_at: new Date().toISOString(),
      },
      {
        _id: 'pl_item_dsa_1',
        id: 'pl_item_dsa_1',
        playlist_id: 'pl-dsa-2026',
        parent_item_id: null,
        order_index: 1,
        code: '2.1',
        title: 'Graph Traversal: BFS & DFS',
        video_url: '',
        video_metadata: {
          title: 'Graph Traversal: BFS & DFS',
          description:
            'Shortest unweighted paths with queues (BFS) vs topological sort and cycle detection (DFS).',
          tags: ['DSA', 'Graphs', 'BFS', 'DFS'],
          duration: '16:40',
        },
        cached_mcqs: [
          {
            id: 'dsa_q1',
            question:
              'Which data structure does Breadth-First Search (BFS) use to guarantee shortest-path discovery in unweighted graphs?',
            options: ['FIFO Queue', 'LIFO Stack', 'Min-Heap', 'Disjoint Set'],
            correctIndex: 0,
            conceptTag: 'BFS Queue Frontier',
            explanation: 'A FIFO queue explores vertices level by level in order of edge distance.',
          },
        ],
        created_at: new Date().toISOString(),
      },
      {
        _id: 'pl_item_dsa_2',
        id: 'pl_item_dsa_2',
        playlist_id: 'pl-dsa-2026',
        parent_item_id: null,
        order_index: 2,
        code: '2.2',
        title: 'Dynamic Programming & Memoization',
        video_url: '',
        video_metadata: {
          title: 'Dynamic Programming & Memoization',
          description:
            'Optimal substructure and overlapping subproblems with top-down memoization vs bottom-up tabulation.',
          tags: ['DSA', 'Dynamic Programming'],
          duration: '18:10',
        },
        cached_mcqs: [],
        created_at: new Date().toISOString(),
      },
    ],
    itemChunks: [
      {
        _id: `${itemId1}_chk_0`,
        id: `${itemId1}_chk_0`,
        playlist_item_id: itemId1,
        document_id: 'mat-btree-adamw-001',
        chunk_id: 'mat-btree-adamw-001_chunk_0',
        pageRef: 'Pages 1–4',
        chunk_index: 0,
        preview:
          'Core data structure tradeoffs: contiguous array indexing vs hash-based O(1) lookups and mutable reference semantics.',
      },
    ],
    assignments: [
      {
        _id: `${plId}_student-alex-liu-2026`,
        id: `${plId}_student-alex-liu-2026`,
        playlist_id: plId,
        student_id: 'student-alex-liu-2026',
        assigned_by: 'teacher',
        assigned_at: new Date().toISOString(),
      },
      {
        _id: `${plId}_usr-student-alex`,
        id: `${plId}_usr-student-alex`,
        playlist_id: plId,
        student_id: 'usr-student-alex',
        assigned_by: 'teacher',
        assigned_at: new Date().toISOString(),
      },
      {
        _id: `pl-dsa-2026_student-alex-liu-2026`,
        id: `pl-dsa-2026_student-alex-liu-2026`,
        playlist_id: 'pl-dsa-2026',
        student_id: 'student-alex-liu-2026',
        assigned_by: 'teacher',
        assigned_at: new Date().toISOString(),
      },
      {
        _id: `pl-dsa-2026_usr-student-alex`,
        id: `pl-dsa-2026_usr-student-alex`,
        playlist_id: 'pl-dsa-2026',
        student_id: 'usr-student-alex',
        assigned_by: 'teacher',
        assigned_at: new Date().toISOString(),
      },
    ],
    progress: {},
  };
}

let inMemoryPlaylistStore = null;

function stripOversizedDataUrls(store) {
  if (!store || typeof store !== 'object') return store;
  const trimDoc = (doc) => {
    if (!doc || typeof doc !== 'object') return doc;
    const next = { ...doc };
    if (typeof next.dataUrl === 'string' && next.dataUrl.length > 180000) {
      next.dataUrl = '';
    }
    return next;
  };
  return {
    ...store,
    items: (store.items || []).map((it) => ({
      ...it,
      ...(it.primary_document ? { primary_document: trimDoc(it.primary_document) } : {}),
      ...(it.primaryDocument ? { primaryDocument: trimDoc(it.primaryDocument) } : {}),
      ...(Array.isArray(it.assets) ? { assets: it.assets.map(trimDoc) } : {}),
    })),
  };
}

function readUnfilteredPlaylistStore() {
  try {
    const raw = safeGetStorage(PLAYLIST_STORAGE_KEY);
    if (!raw) {
      const seeded = getInitialPlaylistStore();
      safeSetStorage(PLAYLIST_STORAGE_KEY, JSON.stringify(seeded));
      inMemoryPlaylistStore = seeded;
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (inMemoryPlaylistStore && raw === playlistSnapshot) return inMemoryPlaylistStore;
    playlistSnapshot = raw;
    inMemoryPlaylistStore = parsed;
    return parsed;
  } catch {
    return inMemoryPlaylistStore || getInitialPlaylistStore();
  }
}

function readPlaylistStore() {
  const store = readUnfilteredPlaylistStore();
  const ids = getDeletedDocumentIds();
  return ids.size ? stripDocumentReferences(store, ids) : store;
}

function writePlaylistStore(store, { emitEvent = true } = {}) {
  inMemoryPlaylistStore = store;
  const serialized = JSON.stringify(store);
  const payload =
    serialized.length > 2500000
      ? JSON.stringify(stripOversizedDataUrls(store))
      : serialized;
  const saved = safeSetStorage(PLAYLIST_STORAGE_KEY, payload);
  if (!saved && payload === serialized) {
    safeSetStorage(PLAYLIST_STORAGE_KEY, JSON.stringify(stripOversizedDataUrls(store)));
  }
  playlistSnapshot = safeGetStorage(PLAYLIST_STORAGE_KEY);
  if (emitEvent && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('cognira-playlist-updated'));
  }
}

async function postPlaylistApi(path, body, userRole = 'teacher') {
  // The gateway accepts the canonical document field. Avoid transmitting its binary twice.
  const payload = { ...body, userRole };
  if (payload.primaryDocument === payload.primary_document) delete payload.primaryDocument;
  const data = await apiFetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-role': userRole,
      ...(getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (data?.configured) return data;
  if (path !== '/api/playlists/sync') {
    const store = readPlaylistStore();
    const syncRes = await apiFetch('/api/playlists/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
      ...(getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {}),
      },
      body: JSON.stringify({ ...store, userRole }),
    });
    if (syncRes?.configured) return syncRes;
  }
  return null;
}

function getRecordTimestampMs(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  const raw = rec.updated_at || rec.updatedAt || rec.created_at || rec.createdAt || 0;
  const ms = raw ? new Date(raw).getTime() : 0;
  return Number.isNaN(ms) ? 0 : ms;
}

function mergeRecordsById(localList = [], remoteList = [], keyFn) {
  const byKey = new Map();
  for (const item of Array.isArray(localList) ? localList : []) {
    const k = keyFn(item);
    if (k) byKey.set(k, item);
  }
  for (const remoteItem of Array.isArray(remoteList) ? remoteList : []) {
    const k = keyFn(remoteItem);
    if (!k) continue;
    const localItem = byKey.get(k);
    if (!localItem) {
      byKey.set(k, remoteItem);
    } else if (localItem._isSeed && !remoteItem._isSeed) {
      byKey.set(k, remoteItem);
    } else {
      const localTs = getRecordTimestampMs(localItem);
      const remoteTs = getRecordTimestampMs(remoteItem);
      byKey.set(k, localTs > remoteTs ? localItem : { ...localItem, ...remoteItem });
    }
  }
  return Array.from(byKey.values());
}

function mergeRemoteStoreIntoLocal(remoteData, studentId) {
  if (!remoteData) return readPlaylistStore();
  const local = readPlaylistStore();
  const byId = (r) => String(r?.id || r?._id || '');
  const byChunk = (c) =>
    String(c?.id || c?._id || (c?.playlist_item_id && c?.chunk_id ? `${c.playlist_item_id}_${c.chunk_id}` : ''));
  const byAsg = (a) => {
    const pid = String(a?.playlist_id || a?.playlistId || a?.courseId || '');
    const rawSid = String(a?.student_id || a?.studentId || '');
    const sid = rawSid === 'usr-student-alex' ? 'student-alex-liu-2026' : rawSid;
    return pid && sid ? `${pid}::${sid}` : '';
  };

  const next = {
    ...local,
    playlists: mergeRecordsById(local.playlists, remoteData.playlists, byId),
    modules: mergeRecordsById(local.modules, remoteData.modules, byId),
    items: mergeRecordsById(local.items, remoteData.items, byId),
    itemChunks: mergeRecordsById(local.itemChunks, remoteData.itemChunks, byChunk),
    assignments: mergeRecordsById(studentId && Array.isArray(remoteData.assignments)
      ? (local.assignments || []).filter((entry) => !getStudentAliasIds(studentId).has(String(entry.student_id || entry.studentId)))
      : local.assignments, remoteData.assignments, byAsg),
  };
  writePlaylistStore(next, { emitEvent: false });
  return next;
}

const HYDRATE_TTL_MS = 30 * 1000;
const playlistHydrateInFlight = new Map();
const playlistHydrateCache = new Map();

export async function hydratePlaylistsFromCloud(studentId = null, { force = false, requireRemote = false } = {}) {
  const cacheKey = String(studentId || '__all__');
  const cached = playlistHydrateCache.get(cacheKey);
  if (!force && cached && Date.now() - cached.ts < HYDRATE_TTL_MS) {
    const persisted = safeGetStorage(PLAYLIST_STORAGE_KEY);
    if (persisted) {
      const snapshot = readPlaylistStore();
      if (snapshot.playlists?.length) return snapshot;
    }
  }
  if (playlistHydrateInFlight.has(cacheKey)) {
    return playlistHydrateInFlight.get(cacheKey);
  }

  const promise = (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (requireRemote) throw new Error('Course sync is offline.');
        return readPlaylistStore();
      }
      const query = studentId ? `?student_id=${encodeURIComponent(studentId)}` : '';
      const data = await apiFetch(`/api/playlists${query}`, { method: 'GET', headers: getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {} });
      if (data?.configured && Array.isArray(data.playlists)) {
        applySyncedDocumentDeletions(data.deletedDocumentIds);
        playlistHydrateCache.set(cacheKey, { ts: Date.now() });
        return mergeRemoteStoreIntoLocal(data, studentId);
      }
    } catch (error) {
      if (requireRemote) throw error;
    } finally {
      playlistHydrateInFlight.delete(cacheKey);
    }
    if (requireRemote) throw new Error('Course sync is unavailable.');
    return readPlaylistStore();
  })();

  playlistHydrateInFlight.set(cacheKey, promise);
  return promise;
}

export async function syncPlaylistStoreToCloud(userRole = 'teacher') {
  const store = readPlaylistStore();
  await postPlaylistApi('/api/playlists/sync', store, userRole);
  return store;
}

function getCourseIdSet(course, courseId) {
  const ids = new Set();
  if (courseId) ids.add(String(courseId));
  if (course?.id) ids.add(String(course.id));
  if (course?._id) ids.add(String(course._id));
  return ids;
}

export function normalizeLectureRecord(rawItem, allItemChunks = [], materials = []) {
  if (!rawItem) return null;
  const itemId = rawItem.id || rawItem._id;
  const matMap = new Map(
    (Array.isArray(materials) ? materials : []).map((m) => [m._id || m.id, m])
  );

  const explicitPdfs = Array.isArray(rawItem.attachedPdfs) ? rawItem.attachedPdfs : [];
  const legacyChunks = [
    ...(Array.isArray(rawItem.pdfChunks) ? rawItem.pdfChunks : []),
    ...(Array.isArray(allItemChunks)
      ? allItemChunks.filter((c) => c.playlist_item_id === itemId)
      : []),
  ];

  const pdfById = new Map();
  for (const pdf of explicitPdfs) {
    if (!pdf) continue;
    const pid = pdf.id || `pdf-${itemId}`;
    const mat = matMap.get(pid);
    pdfById.set(pid, {
      id: pid,
      title: mat?.title || pdf.title || pdf.fileName || 'Attached Reference PDF',
      fileName: pdf.fileName || pdf.title || 'Reference.pdf',
      totalPages: Number(pdf.totalPages || pdf.chunks?.length || 1),
      chunks: Array.isArray(pdf.chunks) ? pdf.chunks : [],
    });
  }

  for (const ch of legacyChunks) {
    const pid = ch.document_id || rawItem.attached_pdf_id || `pdf-${itemId}`;
    const mat = matMap.get(pid);
    const existing = pdfById.get(pid) || {
      id: pid,
      title:
        mat?.title ||
        rawItem.attached_pdf_title ||
        ch.documentTitle ||
        'Attached Reference PDF',
      fileName: rawItem.attached_pdf_title || mat?.title || 'Reference.pdf',
      totalPages: Number(mat?.pageCount || 1),
      chunks: [],
    };
    const cid = ch.chunk_id || ch._id || `${pid}_c_${existing.chunks.length}`;
    if (!existing.chunks.some((c) => (c.chunk_id || c._id) === cid)) {
      existing.chunks.push({ ...ch, chunk_id: cid, document_id: pid });
    }
    existing.totalPages = Math.max(existing.totalPages, existing.chunks.length);
    pdfById.set(pid, existing);
  }

  if (pdfById.size === 0 && (rawItem.attached_pdf_title || rawItem.attached_pdf_id)) {
    const pid = rawItem.attached_pdf_id || `pdf-${itemId}`;
    const mat = matMap.get(pid);
    pdfById.set(pid, {
      id: pid,
      title: mat?.title || rawItem.attached_pdf_title || 'Attached Reference PDF',
      fileName: rawItem.attached_pdf_title || mat?.title || 'Reference.pdf',
      totalPages: Number(mat?.pageCount || 1),
      chunks: [],
    });
  }

  const attachedPdfs = Array.from(pdfById.values());

  return {
    ...rawItem,
    id: itemId,
    courseId: rawItem.playlist_id || rawItem.playlistId || rawItem.courseId || '',
    code: rawItem.code || '',
    title: rawItem.title || '',
    videoUrl: rawItem.video_url || rawItem.videoUrl || '',
    summary: rawItem.video_metadata?.description || rawItem.summary || '',
    attachedPdfs,
    attached_pdf_title: attachedPdfs[0]?.title || rawItem.attached_pdf_title || '',
    attached_pdf_id: attachedPdfs[0]?.id || rawItem.attached_pdf_id || '',
    lectureNotes: rawItem.attached_notes || rawItem.lectureNotes || '',
    transcriptText: rawItem.transcriptText || '',
    subtitlesVtt: rawItem.subtitlesVtt || '',
    transcriptSegments: Array.isArray(rawItem.transcriptSegments)
      ? rawItem.transcriptSegments
      : [],
    transcriptionStatus: rawItem.transcriptionStatus || 'idle',
    mcqBank: Array.isArray(rawItem.cached_mcqs)
      ? rawItem.cached_mcqs
      : Array.isArray(rawItem.mcqBank)
      ? rawItem.mcqBank
      : [],
    lock_mode: String(
      rawItem.lock_mode && rawItem.lock_mode !== 'none'
        ? rawItem.lock_mode
        : rawItem.lockMode && rawItem.lockMode !== 'none'
        ? rawItem.lockMode
        : 'sequential'
    ),
    lockMode: String(
      rawItem.lock_mode && rawItem.lock_mode !== 'none'
        ? rawItem.lock_mode
        : rawItem.lockMode && rawItem.lockMode !== 'none'
        ? rawItem.lockMode
        : 'sequential'
    ),
    prerequisite_ids: Array.isArray(rawItem.prerequisite_ids)
      ? rawItem.prerequisite_ids
      : Array.isArray(rawItem.prerequisiteIds)
      ? rawItem.prerequisiteIds
      : [],
    prerequisiteIds: Array.isArray(rawItem.prerequisite_ids)
      ? rawItem.prerequisite_ids
      : Array.isArray(rawItem.prerequisiteIds)
      ? rawItem.prerequisiteIds
      : [],
    required_progress_percentage: Number(
      rawItem.required_progress_percentage ?? rawItem.requiredProgressPercentage ?? 0
    ),
    requiredProgressPercentage: Number(
      rawItem.required_progress_percentage ?? rawItem.requiredProgressPercentage ?? 0
    ),
    progress_scope: String(rawItem.progress_scope || rawItem.progressScope || 'module'),
    progressScope: String(rawItem.progress_scope || rawItem.progressScope || 'module'),
    lock_answers:
      rawItem.lock_answers !== undefined
        ? rawItem.lock_answers
        : rawItem.lockAnswers !== undefined
        ? rawItem.lockAnswers
        : null,
    score_bands: Array.isArray(rawItem.score_bands)
      ? rawItem.score_bands
      : Array.isArray(rawItem.scoreBands)
      ? rawItem.scoreBands
      : null,
    assets: Array.isArray(rawItem.assets) ? rawItem.assets : [],
    content_type: String(
      rawItem.content_type || rawItem.contentType || (rawItem.kind === 'quiz' ? 'quiz' : rawItem.primary_document ? 'document' : 'video')
    ),
    primary_document: rawItem.primary_document === undefined ? rawItem.primaryDocument || null : rawItem.primary_document,
    primaryDocument: rawItem.primary_document === undefined ? rawItem.primaryDocument || null : rawItem.primary_document,
  };
}

export function buildProtectedMediaUrl({
  assetId,
  lessonId = '',
  courseId = '',
  studentId = '',
  role = 'student',
}) {
  const params = new URLSearchParams({
    role: String(role || 'student'),
    lesson_id: String(lessonId || ''),
    course_id: String(courseId || ''),
    student_id: String(studentId || ''),
  });
  return buildApiUrl(`/api/media/${encodeURIComponent(String(assetId || 'asset'))}?${params.toString()}`);
}

export function getLectureById(lectureId) {
  if (!lectureId) return null;
  const store = readPlaylistStore();
  const materials = getCachedMaterials();
  const raw = (store.items || []).find((it) => (it.id || it._id) === lectureId);
  return normalizeLectureRecord(raw, store.itemChunks || [], materials);
}

export function generateGroundedLessonMcqsFallback({ item, attachedChunks = [] }) {
  const meta = item?.video_metadata || {};
  const lessonTitle = meta.title || item?.title || 'Lesson Module';
  const tags =
    Array.isArray(meta.tags) && meta.tags.length > 0
      ? meta.tags
      : ['Core Concept', 'Implementation'];
  const chunkTexts = attachedChunks.map(
    (c) => `${c.pageRef || 'Section'}: ${c.preview || c.text || ''}`
  );
  const combinedHint = chunkTexts.join(' | ').slice(0, 180) || meta.description || lessonTitle;

  const focusAreas = [
    tags[0] || 'Core Architecture',
    tags[1] || 'Edge-Case Handling',
    `${lessonTitle} Complexity`,
    'Production Best Practices',
  ];

  return focusAreas.map((focus, idx) => ({
    id: `${item?.id || 'item'}_mcq_${Date.now()}_${idx}`,
    question: `[${item?.code || '1.1'} • ${lessonTitle}] Regarding "${focus}" (${
      attachedChunks[idx % Math.max(1, attachedChunks.length)]?.pageRef || 'Lesson Notes'
    }), which approach prevents bugs or performance degradation?`,
    options: [
      `Skipping validation and relying on default unindexed behavior for ${focus}`,
      `Applying the ${focus} pattern covered in "${lessonTitle}" with explicit boundary checks`,
      `Duplicating mutable state globally across all ${focus} calls`,
      `Disabling error handling to maximize raw throughput`,
    ],
    correctIndex: 1,
    conceptTag: focus,
    explanation: `Grounded in ${lessonTitle} (${combinedHint}${
      combinedHint.length >= 180 ? '...' : ''
    }).`,
  }));
}

export function gradeLessonQuiz({ mcqs = [], answers = {} }) {
  let correct = 0;
  const weakConcepts = [];
  mcqs.forEach((q) => {
    const picked = answers[q.id];
    if (picked === q.correctIndex) {
      correct += 1;
    } else {
      weakConcepts.push({
        conceptTag: q.conceptTag || 'Lesson Concept',
        explanation: q.explanation || 'Review the attached PDF chunks and video.',
      });
    }
  });

  const scorePercentage = mcqs.length > 0 ? Math.round((correct / mcqs.length) * 100) : 0;
  const activeLearningCompleted = scorePercentage > 60;

  return {
    score_percentage: scorePercentage,
    correct_count: correct,
    total_questions: mcqs.length,
    active_learning_completed: activeLearningCompleted,
    weak_concepts: weakConcepts,
  };
}

export async function getDocumentChunks({ documentId, userRole = 'teacher' }) {
  if (!['teacher', 'admin'].includes(userRole)) {
    return { error: 'Forbidden: Teacher role required.', status: 403, chunks: [] };
  }
  const vault = await idbGetPdfVault(documentId);
  if (vault?.pages?.length && (!vault.chunks?.length || vault.chunks.some((chunk) => !chunk.pageStart || chunk.pageEnd !== chunk.pageStart))) {
    const rebuilt = buildSemanticChunks(vault.pages);
    if (rebuilt.length) return { chunks: rebuilt.map((chunk, index) => normalizeDocumentChunk(chunk, index, {
      _id: documentId + '_chunk_' + index, document_id: documentId, courseId: vault.courseId,
      moduleId: vault.moduleId, lectureId: vault.lectureId,
    })) };
  }
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/chunks`, {
      method: 'GET',
      headers: { 'x-user-role': userRole, ...(getStoredToken() ? { Authorization: 'Bearer ' + getStoredToken() } : {}) },
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.chunks) && data.chunks.length > 0) {
        return { chunks: data.chunks };
      }
    }
  } catch {
    // fall back to localStorage
  }

  try {
    const raw = safeGetStorage(DB_FALLBACK_STORAGE_KEY);
    if (raw) {
      const db = JSON.parse(raw);
      const storedChunks = (db.documentChunks || []).filter((c) => c.document_id === documentId);
      if (storedChunks.length > 0) {
        return { chunks: storedChunks.map(normalizeDocumentChunk).sort((a, b) => a.chunkIndex - b.chunkIndex) };
      }

    }
  } catch {
    // ignore
  }
  return { chunks: [] };
}

export function stripLeadingNumericPrefix(rawTitle = '') {
  const s = String(rawTitle || '').trim();
  if (!s) return '';
  return s.replace(/^\d+(?:\.\d+)*\.?(?:\s*[-:•)]\s*|\s+)(?=[A-Za-z(])/, '').trim() || s;
}

export function reindexCourseModulesAndItems(store, courseId) {
  if (!store || !courseId) return store;
  const course = (store.playlists || []).find((p) => String(p.id || p._id) === String(courseId)) || null;
  const courseIds = getCourseIdSet(course, courseId);

  const courseModules = (store.modules || [])
    .filter((m) => courseIds.has(String(m.playlistId || m.playlist_id || m.courseId || '')))
    .sort((a, b) => Number(a.orderIndex ?? a.order_index ?? 0) - Number(b.orderIndex ?? b.order_index ?? 0));

  const modMetaById = new Map();
  courseModules.forEach((m, modIdx) => {
    const mid = String(m.id || m._id);
    const num = modIdx + 1;
    modMetaById.set(mid, { num, orderIndex: num });
  });

  if (courseModules.length > 0) {
    store.modules = (store.modules || []).map((m) => {
      const mid = String(m.id || m._id);
      const meta = modMetaById.get(mid);
      if (!meta) return m;
      return {
        ...m,
        number: String(meta.num),
        orderIndex: meta.orderIndex,
        title: stripLeadingNumericPrefix(m.title || 'Introduction') || 'Introduction',
      };
    });
  }

  const courseItems = (store.items || []).filter((it) =>
    courseIds.has(String(it.playlist_id || it.playlistId || it.courseId || ''))
  );
  const byMod = new Map();
  courseItems.forEach((it) => {
    const mid = String(it.moduleId || it.module_id || '__default__');
    if (!byMod.has(mid)) byMod.set(mid, []);
    byMod.get(mid).push(it);
  });

  const reindexedItems = new Map();
  if (courseModules.length > 0) {
    courseModules.forEach((m, modIdx) => {
      const mid = String(m.id || m._id);
      const list = (byMod.get(mid) || []).sort(
        (a, b) => Number(a.order_index ?? a.orderIndex ?? 0) - Number(b.order_index ?? b.orderIndex ?? 0)
      );
      list.forEach((it, lecIdx) => {
        const iid = String(it.id || it._id);
        reindexedItems.set(iid, {
          ...it,
          moduleId: mid,
          moduleNumber: String(modIdx + 1),
          order_index: lecIdx + 1,
          code: `${modIdx + 1}.${lecIdx + 1}`,
          title: stripLeadingNumericPrefix(it.title || 'Untitled Lecture') || 'Untitled Lecture',
        });
      });
    });
  } else {
    const list = courseItems.sort(
      (a, b) => Number(a.order_index ?? a.orderIndex ?? 0) - Number(b.order_index ?? b.orderIndex ?? 0)
    );
    list.forEach((it, lecIdx) => {
      const iid = String(it.id || it._id);
      reindexedItems.set(iid, {
        ...it,
        moduleNumber: '1',
        order_index: lecIdx + 1,
        code: `1.${lecIdx + 1}`,
        title: stripLeadingNumericPrefix(it.title || 'Untitled Lecture') || 'Untitled Lecture',
      });
    });
  }

  store.items = (store.items || []).map((it) => reindexedItems.get(String(it.id || it._id)) || it);
  return store;
}

export function normalizeCourseModules(courseId, storeOverride = null) {
  const store = storeOverride || readPlaylistStore();
  const playlists = Array.isArray(store.playlists) ? store.playlists : [];
  const course =
    playlists.find((p) => String(p.id || p._id) === String(courseId)) || null;
  const courseIds = getCourseIdSet(course, courseId);
  const canonicalCourseId = String(course?.id || course?._id || courseId || '');

  const rawModules = [
    ...(Array.isArray(store.modules)
      ? store.modules.filter((m) =>
          courseIds.has(String(m.playlistId || m.playlist_id || m.courseId || ''))
        )
      : []),
    ...(Array.isArray(course?.modules) ? course.modules : []),
  ];

  const moduleMap = new Map();
  const numberToIdMap = new Map();
  rawModules.forEach((m, idx) => {
    const mid = String(m.id || m._id || `mod_${canonicalCourseId}_${idx + 1}`);
    const numStr = String(m.number || idx + 1);
    if (!moduleMap.has(mid)) {
      const reqPct = Number(
        m.required_completion_percentage ?? m.requiredCompletionPercentage ?? 100
      );
      moduleMap.set(mid, {
        id: mid,
        playlistId: canonicalCourseId,
        number: numStr,
        title: String(m.title || 'Introduction').trim(),
        orderIndex: Number(m.orderIndex ?? idx + 1),
        unlockRule: m.unlockRule || { type: 'none' },
        required_completion_percentage: Number.isFinite(reqPct) ? Math.max(0, Math.min(100, reqPct)) : 100,
        requiredCompletionPercentage: Number.isFinite(reqPct) ? Math.max(0, Math.min(100, reqPct)) : 100,
        lectures: [],
      });
      if (!numberToIdMap.has(numStr)) {
        numberToIdMap.set(numStr, mid);
      }
    }
  });

  const courseItems = (store.items || []).filter((it) =>
    courseIds.has(String(it.playlist_id || it.playlistId || it.courseId || ''))
  );

  if (
    moduleMap.size === 0 ||
    courseItems.some((it) => {
      const rawModId = String(it.moduleId || it.module_id || '');
      const prefixNum = String(it.code || '').split('.')[0];
      return !moduleMap.has(rawModId) && !numberToIdMap.has(prefixNum);
    })
  ) {
    const defaultId = `mod_${canonicalCourseId}_1`;
    if (!moduleMap.has(defaultId)) {
      moduleMap.set(defaultId, {
        id: defaultId,
        synthetic: true,
        playlistId: canonicalCourseId,
        number: '1',
        title: 'Introduction',
        orderIndex: 1,
        unlockRule: { type: 'none' },
        required_completion_percentage: 100,
        requiredCompletionPercentage: 100,
        lectures: [],
      });
    }
  }

  const defaultModuleId = Array.from(moduleMap.keys())[0];
  courseItems.forEach((it) => {
    const rawModId = String(it.moduleId || it.module_id || '');
    const prefixNum = String(it.code || '').split('.')[0];
    const targetModId = moduleMap.has(rawModId)
      ? rawModId
      : numberToIdMap.get(prefixNum) || defaultModuleId;
    moduleMap.get(targetModId).lectures.push({
      ...it,
      moduleId: targetModId,
    });
  });

  return Array.from(moduleMap.values())
    .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0))
    .map((mod, modIdx) => {
      const modNumber = String(modIdx + 1);
      const sortedLectures = (mod.lectures || [])
        .slice()
        .sort(
          (a, b) =>
            Number(a.order_index ?? a.orderIndex ?? 0) -
            Number(b.order_index ?? b.orderIndex ?? 0)
        )
        .map((lec, lecIdx) => ({
          ...lec,
          moduleId: mod.id,
          moduleNumber: modNumber,
          order_index: lecIdx + 1,
          code: `${modNumber}.${lecIdx + 1}`,
          title: stripLeadingNumericPrefix(lec.title || 'Untitled Lecture') || 'Untitled Lecture',
        }));
      return {
        ...mod,
        number: modNumber,
        orderIndex: modIdx + 1,
        title: stripLeadingNumericPrefix(mod.title || 'Introduction') || 'Introduction',
        lectures: sortedLectures,
      };
    });
}

export function collectCourseLibraryMaterials(store, materials = []) {
  const catalog = new Map();
  const rows = new Map(materials.flatMap((row) => documentIds(row).map((id) => [id, row])));
  for (const course of store.playlists || []) {
    const courseId = String(course.id || course._id);
    const scopeIds = new Set([course.id, course._id].filter(Boolean).map(String));
    const add = (record, fallback = {}) => {
      const id = documentIds(record)[0];
      if (!id) return;
      const persisted = rows.get(id);
      if (persisted && documentCourseId(persisted) && !scopeIds.has(documentCourseId(persisted))) return;
      const key = courseId + ':' + (documentIds(persisted)[0] || id);
      const row = { ...persisted, ...catalog.get(key), ...record, id, _id: id, courseId, subject: course.title,
        title: record.title || persisted?.title || catalog.get(key)?.title || record.fileName || 'Course material',
        moduleId: fallback.moduleId || record.moduleId || persisted?.moduleId,
        lectureId: fallback.lectureId || record.lectureId || persisted?.lectureId,
        pdfUrl: record.pdfUrl || record.dataUrl || record.url || persisted?.pdfUrl || catalog.get(key)?.pdfUrl };
      catalog.set(key, row);
    };
    for (const material of materials) if (scopeIds.has(documentCourseId(material))) add(material);
    for (const module of normalizeCourseModules(courseId, store)) {
      for (const doc of lessonDocumentRecords(module).filter(Boolean)) add(doc, { moduleId: module.id });
      for (const lesson of module.lectures || []) {
        const placement = { moduleId: module.id, lectureId: lesson.id || lesson._id };
        if (lesson.attached_pdf_id) add({ id: lesson.attached_pdf_id, title: lesson.attached_pdf_title || undefined }, placement);
        for (const doc of lessonDocumentRecords(lesson).filter(Boolean)) add(doc, placement);
      }
    }
  }
  return [...catalog.values()];
}

export function listTeacherPlaylists() {
  const store = readPlaylistStore();
  return {
    playlists: store.playlists || [],
    modules: store.modules || [],
    items: store.items || [],
    itemChunks: store.itemChunks || [],
    assignments: store.assignments || [],
  };
}

export function listAssignedPlaylistsForStudent(studentId) {
  const store = readPlaylistStore();
  const aliases = getStudentAliasIds(studentId);
  const assignedPlaylistIds = new Set(
    (store.assignments || [])
      .filter((a) => aliases.has(String(a.student_id || a.studentId || '')))
      .map((a) => String(a.playlist_id || a.playlistId || a.courseId || ''))
      .filter(Boolean)
  );
  const playlists = (store.playlists || []).filter((p) =>
    assignedPlaylistIds.has(String(p.id || p._id || ''))
  );
  const modules = (store.modules || []).filter((m) =>
    assignedPlaylistIds.has(String(m.playlistId || m.playlist_id || m.courseId || ''))
  );
  const items = (store.items || []).filter((it) =>
    assignedPlaylistIds.has(String(it.playlist_id || it.playlistId || it.courseId || ''))
  );
  const itemIds = new Set(items.map((it) => it.id || it._id));
  const itemChunks = (store.itemChunks || []).filter((c) => itemIds.has(c.playlist_item_id));
  return { playlists, modules, items, itemChunks };
}

export async function createMainModule({
  playlistId,
  title = 'Introduction',
  number = null,
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  if (!playlistId) return { error: 'Missing playlistId', status: 400 };
  const store = readPlaylistStore();
  const existing = normalizeCourseModules(playlistId, store).filter((module) => !module.synthetic || module.lectures.length);
  const nextNum = String(number || existing.length + 1);
  const id = `mod_${playlistId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const mod = {
    id,
    playlistId,
    playlist_id: playlistId,
    number: nextNum,
    title: String(title || `Module ${nextNum}`).trim(),
    orderIndex: existing.length + 1,
  };
  store.modules = [...(store.modules || []), mod];
  writePlaylistStore(store);
  await postPlaylistApi(`/api/playlists/${encodeURIComponent(playlistId)}/modules`, mod, userRole);
  return { module: mod };
}

export async function renameMainModule({
  moduleId,
  title,
  number = null,
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  let updated = null;
  store.modules = (store.modules || []).map((m) => {
    if (m.id === moduleId) {
      updated = {
        ...m,
        title: title !== undefined ? String(title).trim() : m.title,
        number: number !== null ? String(number).trim() : m.number,
      };
      return updated;
    }
    return m;
  });
  writePlaylistStore(store);
  const pid = String(updated?.playlistId || updated?.playlist_id || '');
  if (pid && updated) {
    await postPlaylistApi(`/api/playlists/${encodeURIComponent(pid)}/modules`, updated, userRole);
  }
  return { module: updated };
}

export async function deleteMainModule({ moduleId, userRole = 'teacher' }) {
  if (userRole !== 'teacher' && userRole !== 'admin') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const target = (store.modules || []).find((m) => m.id === moduleId);
  const pid = String(target?.playlistId || target?.playlist_id || '');
  store.modules = (store.modules || []).filter((m) => m.id !== moduleId);
  store.items = (store.items || []).filter((it) => it.moduleId !== moduleId);
  if (pid) reindexCourseModulesAndItems(store, pid);
  writePlaylistStore(store);
  if (pid) {
    await postPlaylistApi(
      `/api/playlists/${encodeURIComponent(pid)}/modules`,
      { action: 'delete', moduleId },
      userRole
    );
  }
  return { ok: true, deletedModuleId: moduleId };
}

export async function createPlaylist({
  title,
  description,
  courseCode = '',
  coverImageUrl = '',
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const id = `pl_${Date.now()}`;
  const cleanTitle = String(title || 'Untitled Playlist').trim();
  const derivedCode =
    String(courseCode || '').trim() ||
    cleanTitle
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') ||
    'COURSE';
  const playlist = {
    _id: id,
    id,
    title: cleanTitle,
    description: String(description || '').trim(),
    courseCode: derivedCode,
    coverImageUrl: String(coverImageUrl || '').trim(),
    created_by: 'teacher',
    created_at: new Date().toISOString(),
  };

  const store = readPlaylistStore();
  store.playlists = [playlist, ...(store.playlists || [])];
  writePlaylistStore(store);

  const remote = await postPlaylistApi('/api/playlists', playlist, userRole);
  return { playlist, syncStatus: remote && !remote.error ? 'synced' : 'local' };
}

export async function addPlaylistItem({
  playlistId,
  moduleId = null,
  code,
  title,
  videoUrl = '',
  embedUrl = '',
  providerType = '',
  thumbnailUrl = '',
  duration = '10:00',
  isFreePreview = false,
  subtitlesVtt = '',
  transcriptText = '',
  transcriptSegments = [],
  videoMetadata,
  selectedChunks = [],
  cached_mcqs = [],
  kind = null,
  content_type = 'video',
  primary_document = null,
  assets = [],
  attachedNotes = '',
  lock_mode = 'sequential',
  prerequisite_ids = [],
  required_progress_percentage = 0,
  progress_scope = 'module',
  lock_answers = null,
  score_bands = null,
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const existingForPl = (store.items || []).filter(
    (it) => (it.playlist_id || it.playlistId) === playlistId
  );
  const courseMods = normalizeCourseModules(playlistId, store);
  const targetMod =
    courseMods.find((m) => m.id === moduleId) ||
    courseMods[0] || { id: `mod_${playlistId}_1`, number: '1', lectures: [] };
  if (!(store.modules || []).some((m) => m.id === targetMod.id)) {
    store.modules = [
      ...(store.modules || []),
      {
        id: targetMod.id,
        playlistId,
        playlist_id: playlistId,
        number: targetMod.number || '1',
        title: targetMod.title || 'Introduction',
        orderIndex: targetMod.orderIndex || 1,
      },
    ];
  }
  const id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const resolved = resolveVideoLink(embedUrl || videoUrl);
  const normalizedUrl = resolved.valid ? resolved.embedUrl : getEmbedVideoUrl(videoUrl).embedUrl;
  const item = {
    _id: id,
    id,
    playlist_id: playlistId,
    playlistId,
    moduleId: targetMod.id,
    parent_item_id: null,
    order_index: (targetMod.lectures?.length || 0) + 1,
    code: `${targetMod.number || '1'}.${(targetMod.lectures?.length || 0) + 1}`,
    title: stripLeadingNumericPrefix(title || 'Untitled Lesson') || 'Untitled Lesson',
    video_url: normalizedUrl,
    embedUrl: normalizedUrl,
    providerType:
      providerType ||
      (resolved.valid ? resolved.providerLabel : content_type === 'quiz' ? 'QUIZ' : content_type === 'document' ? 'DOCUMENT' : ''),
    thumbnailUrl: thumbnailUrl || resolved.thumbnailUrl || '',
    duration: duration || videoMetadata?.duration || '10:00',
    isFreePreview: Boolean(isFreePreview),
    ...(subtitlesVtt ? { subtitlesVtt, transcriptionStatus: 'ready' } : {}),
    ...(transcriptText ? { transcriptText } : {}),
    ...(Array.isArray(transcriptSegments) && transcriptSegments.length
      ? { transcriptSegments }
      : {}),
    video_metadata: videoMetadata || {
      title: title || 'Lesson Video',
      description: '',
      tags: [],
      duration: duration || '10:00',
    },
    cached_mcqs: Array.isArray(cached_mcqs) ? cached_mcqs : [],
    ...(kind ? { kind } : {}),
    content_type: content_type || (primary_document ? 'document' : 'video'),
    contentType: content_type || (primary_document ? 'document' : 'video'),
    primary_document: primary_document || null,
    primaryDocument: primary_document || null,
    assets: Array.isArray(assets) ? assets : [],
    attached_notes: attachedNotes || '',
    attached_pdf_id: primary_document?.id || '',
    attached_pdf_title: primary_document?.title || '',
    lock_mode: lock_mode || 'sequential',
    lockMode: lock_mode || 'sequential',
    prerequisite_ids: Array.isArray(prerequisite_ids) ? prerequisite_ids : [],
    prerequisiteIds: Array.isArray(prerequisite_ids) ? prerequisite_ids : [],
    required_progress_percentage: Number(required_progress_percentage || 0),
    requiredProgressPercentage: Number(required_progress_percentage || 0),
    progress_scope: progress_scope || 'module',
    progressScope: progress_scope || 'module',
    ...(lock_answers !== null && lock_answers !== undefined
      ? { lock_answers, lockAnswers: lock_answers }
      : {}),
    ...(Array.isArray(score_bands) ? { score_bands, scoreBands: score_bands } : {}),
    created_at: new Date().toISOString(),
  };

  const chunkLinks = lessonChunkRows(selectedChunks, item);

  store.items = [...(store.items || []), item];
  reindexCourseModulesAndItems(store, playlistId);
  const reindexedItem = store.items.find((it) => it.id === id) || item;
  store.itemChunks = [...(store.itemChunks || []), ...chunkLinks];
  writePlaylistStore(store);

  const remote = await postPlaylistApi(
    `/api/playlists/${encodeURIComponent(playlistId)}/items`,
    { ...reindexedItem, selected_chunks: chunkLinks },
    userRole
  );

  return { item: reindexedItem, chunkLinks, syncStatus: remote && !remote.error ? 'synced' : 'local' };
}

export async function updatePlaylistItemVideo({ itemId, videoUrl, userRole = 'teacher' }) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const normalizedUrl = getEmbedVideoUrl(videoUrl).embedUrl;
  const store = readPlaylistStore();
  store.items = (store.items || []).map((it) =>
    (it.id || it._id) === itemId
      ? { ...it, video_url: normalizedUrl, embedUrl: normalizedUrl }
      : it
  );
  writePlaylistStore(store);

  await postPlaylistApi(
    `/api/playlists/items/${encodeURIComponent(itemId)}/update-video`,
    { video_url: normalizedUrl },
    userRole
  );

  return { video_url: normalizedUrl };
}

export async function assignPlaylistToStudents({
  playlistId,
  studentIds = [],
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const remaining = (store.assignments || []).filter((a) => a.playlist_id !== playlistId);
  const newAssignments = studentIds.map((sid) => ({
    _id: `${playlistId}_${sid}`,
    id: `${playlistId}_${sid}`,
    playlist_id: playlistId,
    student_id: sid,
    assigned_by: 'teacher',
    assigned_at: new Date().toISOString(),
  }));
  store.assignments = [...remaining, ...newAssignments];
  writePlaylistStore(store);

  await postPlaylistApi(
    `/api/playlists/${encodeURIComponent(playlistId)}/assign`,
    { student_ids: studentIds },
    userRole
  );

  return { assigned: studentIds };
}

export async function generateLessonMcqs({
  itemId,
  regenerate = false,
  userRole = 'teacher',
}) {
  const store = readPlaylistStore();
  const item = (store.items || []).find((it) => (it.id || it._id) === itemId);
  if (!item) return { error: 'Lesson item not found', mcqs: [] };

  if (item.cached_mcqs?.length > 0 && !regenerate) {
    return { cached: true, mcqs: item.cached_mcqs };
  }

  try {
    const res = await fetch(`/api/playlists/items/${encodeURIComponent(itemId)}/generate-mcqs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'x-user-role': userRole,
        ...(getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {}),
      },
      body: JSON.stringify({ regenerate, userRole }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.mcqs) && data.mcqs.length > 0) {
        store.items = store.items.map((it) =>
          (it.id || it._id) === itemId ? { ...it, cached_mcqs: data.mcqs } : it
        );
        writePlaylistStore(store);
        return { cached: false, mcqs: data.mcqs };
      }
    }
  } catch {
    // fall back to grounded deterministic generator
  }

  const attachedChunks = (store.itemChunks || []).filter(
    (c) => c.playlist_item_id === itemId
  );
  const mcqs = generateGroundedLessonMcqsFallback({ item, attachedChunks });
  store.items = store.items.map((it) =>
    (it.id || it._id) === itemId ? { ...it, cached_mcqs: mcqs } : it
  );
  writePlaylistStore(store);
  return { cached: false, mcqs };
}

export function listLessonProgressForReview() {
  return Object.values(readPlaylistStore().progress || {});
}

export function getStudentLessonProgress(studentId) {
  const store = readPlaylistStore();
  const aliases = getStudentAliasIds(studentId);
  const map = {};
  for (const [key, val] of Object.entries(store.progress || {})) {
    const recStudent = String(val?.student_id || val?.studentId || '');
    const keyMatches = Array.from(aliases).some((aid) => key.startsWith(`${aid}_`));
    if (keyMatches || aliases.has(recStudent)) {
      map[val.playlist_item_id] = val;
    }
  }
  return map;
}

const progressHydrateInFlight = new Map();
const progressHydrateCache = new Map();

export async function hydrateProgressFromCloud(studentId, { force = false, requireRemote = false } = {}) {
  const cleanId = String(studentId || '').trim();
  if (!cleanId) return { progressMap: {}, pdfProgressById: {} };

  const aliases = getStudentAliasIds(cleanId);
  const readLocalPdfMap = () => {
    const pdfMap = {};
    try {
      const raw = safeGetStorage('cognira_pdf_progress_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        for (const [k, val] of Object.entries(parsed || {})) {
          const [sid, pdfId] = k.split('::');
          if (pdfId && aliases.has(sid)) {
            const prev = pdfMap[pdfId];
            const pages = Array.from(
              new Set([...(prev?.readPages || []), ...(val?.readPages || [])])
            ).sort((a, b) => a - b);
            pdfMap[pdfId] = {
              ...prev,
              ...val,
              readPages: pages,
              totalPages: Math.max(1, Number(prev?.totalPages || 1), Number(val?.totalPages || 1), pages.length),
            };
          }
        }
      }
    } catch {
      // ignore
    }
    return pdfMap;
  };

  const cached = progressHydrateCache.get(cleanId);
  if (!force && cached && Date.now() - cached.ts < HYDRATE_TTL_MS) {
    return {
      progressMap: getStudentLessonProgress(cleanId),
      pdfProgressById: readLocalPdfMap(),
    };
  }
  if (progressHydrateInFlight.has(cleanId)) {
    return progressHydrateInFlight.get(cleanId);
  }

  const promise = (async () => {
    let synced = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (requireRemote) throw new Error('Progress sync is offline.');
        return {
          progressMap: getStudentLessonProgress(cleanId),
          pdfProgressById: readLocalPdfMap(),
        };
      }
      const data = await apiFetch(
        `/api/progress?student_id=${encodeURIComponent(cleanId)}`,
        { method: 'GET', headers: getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {} }
      );
      if (data?.configured) {
        synced = true;
        progressHydrateCache.set(cleanId, { ts: Date.now() });

        // Merge lesson progress into local store
        if (Array.isArray(data.progress) && data.progress.length > 0) {
          const store = readPlaylistStore();
          const nextProgress = { ...(store.progress || {}) };
          for (const remoteRec of data.progress) {
            const iid = String(remoteRec?.playlist_item_id || remoteRec?.lesson_id || '');
            if (!iid) continue;
            const key = `${cleanId}_${iid}`;
            const existing = nextProgress[key] || {};
            const mergedBuckets = Array.from(
              new Set([
                ...(Array.isArray(existing.watched_buckets) ? existing.watched_buckets : []),
                ...(Array.isArray(remoteRec.watched_buckets) ? remoteRec.watched_buckets : []),
              ])
            )
              .map(Number)
              .filter((n) => Number.isFinite(n) && n >= 0)
              .sort((a, b) => a - b);
            const bestPct = Math.max(
              Number(existing.watch_percentage ?? existing.watched_pct ?? 0),
              Number(remoteRec.watch_percentage ?? remoteRec.watched_pct ?? 0)
            );
            const completed = Boolean(
              existing.is_completed ||
                existing.video_completed ||
                remoteRec.is_completed ||
                remoteRec.video_completed
            );
            nextProgress[key] = {
              ...existing,
              ...remoteRec,
              student_id: cleanId,
              playlist_item_id: iid,
              watched_buckets: mergedBuckets,
              watch_percentage: bestPct,
              watched_pct: bestPct,
              ...((existing.position_updated_at || existing.updated_at || '') >
                (remoteRec.position_updated_at || remoteRec.updated_at || '') ||
                remoteRec.last_position_seconds == null
                ? {
                    last_position_seconds: existing.last_position_seconds,
                    position_updated_at: existing.position_updated_at || existing.updated_at,
                  }
                : {
                    last_position_seconds: remoteRec.last_position_seconds,
                    position_updated_at: remoteRec.position_updated_at || remoteRec.updated_at,
                  }),
              duration_seconds: Math.max(
                Number(existing.duration_seconds || 0),
                Number(remoteRec.duration_seconds || 0)
              ),
              video_completed: completed,
              is_completed: completed,
              active_learning_completed: Boolean(
                existing.active_learning_completed || remoteRec.active_learning_completed
              ),
              best_quiz_score: Math.max(
                Number(existing.best_quiz_score || 0),
                Number(remoteRec.best_quiz_score || 0)
              ),
            };
          }
          writePlaylistStore({ ...store, progress: nextProgress }, { emitEvent: false });
        }

        // Merge PDF page progress into cognira_pdf_progress_v1
        if (Array.isArray(data.pdfProgress) && data.pdfProgress.length > 0) {
          let lsMap = {};
          try {
            const raw = safeGetStorage('cognira_pdf_progress_v1');
            if (raw) lsMap = JSON.parse(raw) || {};
          } catch {
            lsMap = {};
          }
          for (const p of data.pdfProgress) {
            const pid = String(p?.pdf_id || '');
            if (!pid) continue;
            const key = `${cleanId}::${pid}`;
            const existing = lsMap[key] || {};
            const mergedPages = Array.from(
              new Set([
                ...(Array.isArray(existing.readPages) ? existing.readPages : []),
                ...(Array.isArray(p.readPages) ? p.readPages : []),
              ])
            ).sort((a, b) => a - b);
            lsMap[key] = {
              readPages: mergedPages,
              totalPages: Math.max(
                1,
                Number(existing.totalPages || 1),
                Number(p.totalPages || 1),
                mergedPages.length
              ),
              lastPage: Math.max(1, Number(p.lastPage || existing.lastPage || 1)),
              updatedAt: p.updatedAt || existing.updatedAt || new Date().toISOString(),
            };
          }
          safeSetStorage('cognira_pdf_progress_v1', JSON.stringify(lsMap));
        }
      }
    } catch (error) {
      if (requireRemote) throw error;
    } finally {
      progressHydrateInFlight.delete(cleanId);
    }
    if (requireRemote && !synced) throw new Error('Progress sync is unavailable.');
    return {
      progressMap: getStudentLessonProgress(cleanId),
      pdfProgressById: readLocalPdfMap(),
    };
  })();

  progressHydrateInFlight.set(cleanId, promise);
  return promise;
}

export async function recordLessonVideoPlayback({
  itemId,
  courseId = '',
  studentId,
  currentTime = 0,
  duration = 0,
  watchedFrom = currentTime,
  sync = false,
  keepalive = false,
}) {
  if (!itemId || !studentId) return { progress: null, syncStatus: 'idle' };
  const store = readPlaylistStore();
  const key = `${studentId}_${itemId}`;
  const existing = store.progress?.[key] || {
    student_id: studentId,
    course_id: courseId,
    playlist_item_id: itemId,
  };

  const safeDur = Math.max(1, Math.round(Number(duration || existing.duration_seconds || 1)));
  const safePos = Math.max(0, Math.min(safeDur, Math.floor(Number(currentTime || 0))));
  const totalBuckets = Math.max(1, Math.ceil(safeDur / 5));

  const prevBuckets = Array.isArray(existing.watched_buckets) ? existing.watched_buckets : [];
  const bucketSet = new Set(
    prevBuckets
      .map((b) => Math.floor(Number(b)))
      .filter((b) => Number.isFinite(b) && b >= 0 && b < totalBuckets)
  );
  if (safePos > 0 && Number.isFinite(watchedFrom) && watchedFrom <= safePos + 1) {
    const startBucket = Math.max(0, Math.floor(watchedFrom / 5));
    const endBucket = Math.min(totalBuckets - 1, Math.floor(safePos / 5));
    for (let bucket = Math.min(startBucket, endBucket); bucket <= endBucket; bucket += 1) {
      bucketSet.add(bucket);
    }
  }
  const mergedBuckets = Array.from(bucketSet).sort((a, b) => a - b);
  const computedPct = Math.min(100, Math.round((mergedBuckets.length / totalBuckets) * 100));
  const prevPct = Number(existing.watch_percentage ?? existing.watched_pct ?? 0);
  const watchPct = Math.max(prevPct, computedPct);
  const completed = Boolean(existing.is_completed || existing.video_completed || watchPct >= 90);
  const now = new Date().toISOString();

  const updated = {
    ...existing,
    student_id: studentId,
    course_id: courseId || existing.course_id || '',
    playlist_item_id: itemId,
    last_position_seconds: safePos,
    position_updated_at: now,
    duration_seconds: safeDur,
    watched_buckets: mergedBuckets,
    watch_percentage: watchPct,
    watched_pct: watchPct,
    video_completed: completed,
    is_completed: completed,
    updated_at: now,
    ...(completed && !existing.passive_learning_completed_at
      ? { passive_learning_completed_at: now }
      : {}),
  };

  store.progress = { ...(store.progress || {}), [key]: updated };
  writePlaylistStore(store, { emitEvent: sync || completed || watchPct !== prevPct });
  if (completed) {
    recordActivityEvent(studentId, updated.passive_learning_completed_at || now);
  }

  if (!sync) {
    return { progress: updated, syncStatus: 'local' };
  }

  const payload = {
    student_id: studentId,
    course_id: updated.course_id,
    last_position_seconds: safePos,
    position_updated_at: now,
    duration_seconds: safeDur,
    watched_buckets: mergedBuckets,
  };
  const endpoint = buildApiUrl(`/api/progress/${encodeURIComponent(itemId)}/video-complete`);
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  if (isOffline) {
    enqueueOfflineMutation({
      type: 'video_progress',
      dedupeKey: `video_progress:${studentId}:${itemId}`,
      payload,
      endpoint,
    });
    return { progress: updated, syncStatus: 'queued' };
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      ...(keepalive ? { keepalive: true } : {}),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data?.configured && data?.progress) {
        const latestStore = readPlaylistStore();
        const latest = latestStore.progress?.[key];
        if (latest && latest.position_updated_at !== now) {
          return { progress: latest, syncStatus: 'synced' };
        }
        const reconciled = { ...latest, ...data.progress };
        latestStore.progress = { ...(latestStore.progress || {}), [key]: reconciled };
        writePlaylistStore(latestStore, { emitEvent: false });
        return { progress: reconciled, syncStatus: 'synced' };
      }
      return { progress: updated, syncStatus: 'synced' };
    }
  } catch {
    // fall through to offline queue
  }

  enqueueOfflineMutation({
    type: 'video_progress',
    dedupeKey: `video_progress:${studentId}:${itemId}`,
    payload,
    endpoint,
  });
  return { progress: updated, syncStatus: 'queued' };
}

export async function markLessonVideoCompleted({ itemId, studentId, watchedPct = 100 }) {
  const store = readPlaylistStore();
  const key = `${studentId}_${itemId}`;
  const existing = store.progress?.[key] || {
    student_id: studentId,
    playlist_item_id: itemId,
  };
  const pct = Math.min(100, Math.max(0, Number(watchedPct)));
  const updated = {
    ...existing,
    watched_pct: pct,
    video_completed: pct >= 90,
    passive_learning_completed_at: new Date().toISOString(),
  };
  store.progress = { ...(store.progress || {}), [key]: updated };
  writePlaylistStore(store);
  recordActivityEvent(studentId);
  recordActivityEvent(studentId, updated.passive_learning_completed_at);

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    enqueueOfflineMutation({
      type: 'video_progress',
      dedupeKey: `video_progress:${studentId}:${itemId}`,
      payload: { student_id: studentId, itemId, video_completed: true },
      endpoint: `/api/progress/${encodeURIComponent(itemId)}/video-complete`,
    });
  } else {
    fetch(buildApiUrl(`/api/progress/${encodeURIComponent(itemId)}/video-complete`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ student_id: studentId }),
    }).catch(() => {
      enqueueOfflineMutation({
        type: 'video_progress',
        dedupeKey: `video_progress:${studentId}:${itemId}`,
        payload: { student_id: studentId, itemId, video_completed: true },
        endpoint: `/api/progress/${encodeURIComponent(itemId)}/video-complete`,
      });
    });
  }

  return { progress: updated };
}

export async function submitLessonQuiz({ itemId, studentId, answers, mcqs = [] }) {
  const store = readPlaylistStore();
  const item = (store.items || []).find((it) => (it.id || it._id) === itemId);
  const effectiveMcqs = mcqs.length > 0 ? mcqs : item?.cached_mcqs || [];
  const graded = gradeLessonQuiz({ mcqs: effectiveMcqs, answers });

  const key = `${studentId}_${itemId}`;
  const existing = store.progress?.[key] || {
    student_id: studentId,
    playlist_item_id: itemId,
    video_completed: false,
  };

  const activeCompleted =
    graded.active_learning_completed || Boolean(existing.active_learning_completed);
  const updated = {
    ...existing,
    latest_quiz_score: graded.score_percentage,
    active_learning_completed: activeCompleted,
    ...(graded.active_learning_completed && !existing.active_learning_completed_at
      ? { active_learning_completed_at: new Date().toISOString() }
      : {}),
  };
  store.progress = { ...(store.progress || {}), [key]: updated };
  writePlaylistStore(store);
  recordActivityEvent(studentId);
  recordActivityEvent(studentId, updated.passive_learning_completed_at);

  fetch(buildApiUrl(`/api/progress/${encodeURIComponent(itemId)}/submit-quiz`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ student_id: studentId, answers, mcqs: effectiveMcqs }),
  }).catch(() => {});

  return {
    ...graded,
    active_learning_completed: activeCompleted,
    progress: updated,
  };
}

export function recordAssessmentBandOutcome({
  itemId,
  studentId,
  scorePercent = 0,
  scoreBand = null,
  weakTopics = [],
}) {
  if (!itemId || !studentId) return null;
  const store = readPlaylistStore();
  const key = `${studentId}_${itemId}`;
  const existing = store.progress?.[key] || {
    student_id: studentId,
    playlist_item_id: itemId,
    video_completed: false,
  };
  const unlocksNext = scoreBand ? scoreBand.action !== 'lock' : Number(scorePercent) > 60;
  const activeCompleted = Boolean(existing.active_learning_completed || unlocksNext);
  const updated = {
    ...existing,
    latest_quiz_score: Math.round(Number(scorePercent || 0)),
    best_quiz_score: Math.max(
      Number(existing.best_quiz_score || 0),
      Math.round(Number(scorePercent || 0))
    ),
    score_band: scoreBand || existing.score_band || null,
    weak_topics: Array.isArray(weakTopics) ? weakTopics : [],
    active_learning_completed: activeCompleted,
    ...(activeCompleted && !existing.active_learning_completed_at
      ? { active_learning_completed_at: new Date().toISOString() }
      : {}),
  };
  store.progress = { ...(store.progress || {}), [key]: updated };
  writePlaylistStore(store);
  return updated;
}

export async function updatePlaylistDetails({
  playlistId,
  title,
  description = '',
  courseCode = null,
  coverImageUrl = null,
  requiredCompletionPercentage = null,
  lockAnswers = null,
  scoreBands = null,
  items = null,
  linkedMaterialIds = null,
  userRole = 'teacher',
}) {
  const store = readPlaylistStore();
  let updatedCourse = null;
  store.playlists = (store.playlists || []).map((p) => {
    const pid = p.id || p._id;
    if (pid !== playlistId) return p;
    const nextReqPct =
      requiredCompletionPercentage !== null && requiredCompletionPercentage !== undefined
        ? Math.max(0, Math.min(100, Number(requiredCompletionPercentage)))
        : Number(p.required_completion_percentage ?? p.requiredCompletionPercentage ?? 100);
    const nextLockAnswers =
      lockAnswers !== null && lockAnswers !== undefined
        ? Boolean(lockAnswers)
        : p.lock_answers !== undefined
        ? Boolean(p.lock_answers)
        : true;
    const nextScoreBands = Array.isArray(scoreBands)
      ? scoreBands
      : Array.isArray(p.score_bands)
      ? p.score_bands
      : undefined;
    updatedCourse = {
      ...p,
      title: String(title ?? p.title).trim() || p.title,
      description: description !== undefined && description !== null ? description : p.description,
      required_completion_percentage: Number.isFinite(nextReqPct) ? nextReqPct : 100,
      requiredCompletionPercentage: Number.isFinite(nextReqPct) ? nextReqPct : 100,
      lock_answers: nextLockAnswers,
      lockAnswers: nextLockAnswers,
      ...(nextScoreBands ? { score_bands: nextScoreBands, scoreBands: nextScoreBands } : {}),
      ...(courseCode !== null ? { courseCode: String(courseCode || '').trim() } : {}),
      ...(coverImageUrl !== null
        ? { coverImageUrl: String(coverImageUrl || '').trim() }
        : {}),
      ...(Array.isArray(linkedMaterialIds) ? { linkedMaterialIds } : {}),
    };
    return updatedCourse;
  });

  if (Array.isArray(items)) {
    const otherItems = (store.items || []).filter(
      (it) => (it.playlist_id || it.playlistId) !== playlistId
    );
    const normalized = items.map((it, idx) => ({
      ...it,
      playlist_id: playlistId,
      playlistId,
      order_index: idx,
    }));
    store.items = [...otherItems, ...normalized];
  }
  reindexCourseModulesAndItems(store, playlistId);

  writePlaylistStore(store);
  await postPlaylistApi(
    `/api/playlists/${encodeURIComponent(playlistId)}/update`,
    {
      title: updatedCourse?.title ?? title,
      description: updatedCourse?.description ?? description,
      courseCode: updatedCourse?.courseCode ?? courseCode,
      coverImageUrl: updatedCourse?.coverImageUrl ?? coverImageUrl,
      linkedMaterialIds: updatedCourse?.linkedMaterialIds ?? linkedMaterialIds,
    },
    userRole
  );
  return { ok: true, store };
}

export async function deletePlaylist({ playlistId, userRole = 'teacher' }) {
  if (userRole !== 'teacher') {
    return { ok: false, error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const removedItemIds = new Set(
    (store.items || [])
      .filter((it) => (it.playlist_id || it.playlistId) === playlistId)
      .map((it) => it.id || it._id)
  );
  store.playlists = (store.playlists || []).filter((p) => (p.id || p._id) !== playlistId);
  store.modules = (store.modules || []).filter(
    (m) => (m.playlist_id || m.playlistId || m.courseId) !== playlistId
  );
  store.items = (store.items || []).filter(
    (it) => (it.playlist_id || it.playlistId) !== playlistId
  );
  store.itemChunks = (store.itemChunks || []).filter(
    (c) => !removedItemIds.has(c.playlist_item_id)
  );
  writePlaylistStore(store);
  await postPlaylistApi(
    `/api/playlists/${encodeURIComponent(playlistId)}`,
    { action: 'delete' },
    userRole
  );
  return { ok: true, deletedPlaylistId: playlistId };
}

export function getStudentCourseCompletionMetrics({ studentId, courseId }) {
  const store = readPlaylistStore();
  const aliases = getStudentAliasIds(studentId);
  const courseItems = (store.items || []).filter(
    (it) => (it.playlist_id || it.playlistId) === courseId
  );
  const progressMap = getStudentLessonProgress(studentId);

  let watchedCount = 0;
  let bestQuizScore = null;
  let quizPassed = false;

  for (const it of courseItems) {
    const iid = it.id || it._id;
    const lp = progressMap[iid];
    if (lp?.video_completed) watchedCount += 1;
    if (typeof lp?.latest_quiz_score === 'number') {
      bestQuizScore =
        bestQuizScore === null
          ? lp.latest_quiz_score
          : Math.max(bestQuizScore, lp.latest_quiz_score);
    }
    if (lp?.active_learning_completed) quizPassed = true;
  }

  let weakConcepts = [];
  try {
    const raw = safeGetStorage(DB_FALLBACK_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const studentAttempts = (parsed?.attempts || []).filter(
        (a) =>
          (!a.studentId || aliases.has(String(a.studentId))) &&
          (!a.playlistId || a.playlistId === courseId)
      );
      for (const att of studentAttempts) {
        const s = Number(att.scorePercentage ?? 0);
        if (bestQuizScore === null || s > bestQuizScore) bestQuizScore = Math.round(s);
        if (s > 60) quizPassed = true;
        for (const wt of att.weakTopics || []) {
          if (!weakConcepts.includes(wt)) weakConcepts.push(wt);
        }
      }
    }
  } catch {
    // ignore
  }

  const lecturePct =
    courseItems.length > 0 ? Math.round((watchedCount / courseItems.length) * 100) : 0;

  return {
    lecturePct,
    watchedCount,
    totalLectures: courseItems.length,
    bestQuizScore,
    quizPassed,
    weakConcepts,
  };
}

export async function updateLectureItem({
  itemId,
  moduleId,
  code,
  title,
  videoUrl,
  embedUrl,
  providerType,
  thumbnailUrl,
  duration,
  isFreePreview,
  summary,
  attachedNotes,
  attachedPdfId,
  attachedPdfTitle,
  attachedChunks = null,
  transcriptText,
  subtitlesVtt,
  transcriptSegments,
  transcriptionStatus,
  cached_mcqs,
  mcqBank,
  quizTitle,
  lock_mode,
  lockMode,
  prerequisite_ids,
  prerequisiteIds,
  required_progress_percentage,
  requiredProgressPercentage,
  progress_scope,
  progressScope,
  lock_answers,
  lockAnswers,
  score_bands,
  scoreBands,
  assets,
  attachedPdfs,
  kind,
  content_type,
  primary_document,
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const normalizedUrl =
    embedUrl !== undefined
      ? embedUrl
      : videoUrl !== undefined
      ? getEmbedVideoUrl(videoUrl).embedUrl
      : undefined;

  const resolvedLockMode = lock_mode ?? lockMode;
  const resolvedPrereqs = prerequisite_ids ?? prerequisiteIds;
  const resolvedReqProg = required_progress_percentage ?? requiredProgressPercentage;
  const resolvedScope = progress_scope ?? progressScope;

  let updatedItem = null;
  store.items = (store.items || []).map((it) => {
    if ((it.id || it._id) !== itemId) return it;
    updatedItem = {
      ...it,
      ...(moduleId !== undefined ? { moduleId } : {}),
      ...(code !== undefined ? { code: String(code).trim() || it.code } : {}),
      ...(title !== undefined ? { title: String(title).trim() || it.title } : {}),
      ...(normalizedUrl !== undefined
        ? { video_url: normalizedUrl, embedUrl: normalizedUrl }
        : {}),
      ...(providerType !== undefined ? { providerType } : {}),
      ...(thumbnailUrl !== undefined ? { thumbnailUrl } : {}),
      ...(duration !== undefined ? { duration } : {}),
      ...(isFreePreview !== undefined ? { isFreePreview: Boolean(isFreePreview) } : {}),
      ...(summary !== undefined || duration !== undefined
        ? {
            video_metadata: {
              ...(it.video_metadata || {}),
              ...(summary !== undefined ? { description: summary } : {}),
              ...(duration !== undefined ? { duration } : {}),
            },
          }
        : {}),
      ...(attachedNotes !== undefined ? { attached_notes: attachedNotes } : {}),
      ...(Array.isArray(cached_mcqs) ? { cached_mcqs } : {}),
      ...(Array.isArray(mcqBank) ? { mcqBank, cached_mcqs: mcqBank } : {}),
      ...(quizTitle !== undefined ? { quizTitle: String(quizTitle).trim() } : {}),
      ...(attachedPdfId !== undefined ? { attached_pdf_id: attachedPdfId } : {}),
      ...(attachedPdfTitle !== undefined ? { attached_pdf_title: attachedPdfTitle } : {}),
      ...(transcriptText !== undefined ? { transcriptText } : {}),
      ...(subtitlesVtt !== undefined ? { subtitlesVtt } : {}),
      ...(transcriptSegments !== undefined ? { transcriptSegments } : {}),
      ...(transcriptionStatus !== undefined ? { transcriptionStatus } : {}),
      ...(resolvedLockMode !== undefined
        ? { lock_mode: resolvedLockMode, lockMode: resolvedLockMode }
        : {}),
      ...(Array.isArray(resolvedPrereqs)
        ? { prerequisite_ids: resolvedPrereqs, prerequisiteIds: resolvedPrereqs }
        : {}),
      ...(resolvedReqProg !== undefined
        ? {
            required_progress_percentage: Math.max(0, Math.min(100, Number(resolvedReqProg) || 0)),
            requiredProgressPercentage: Math.max(0, Math.min(100, Number(resolvedReqProg) || 0)),
          }
        : {}),
      ...(resolvedScope !== undefined
        ? { progress_scope: resolvedScope, progressScope: resolvedScope }
        : {}),
      ...(lock_answers !== undefined || lockAnswers !== undefined
        ? {
            lock_answers: lock_answers !== undefined ? lock_answers : lockAnswers,
            lockAnswers: lock_answers !== undefined ? lock_answers : lockAnswers,
          }
        : {}),
      ...(score_bands !== undefined || scoreBands !== undefined
        ? {
            score_bands: score_bands !== undefined ? score_bands : scoreBands,
            scoreBands: score_bands !== undefined ? score_bands : scoreBands,
          }
        : {}),
      ...(Array.isArray(assets) ? { assets } : {}),
      ...(Array.isArray(attachedPdfs) ? { attachedPdfs } : {}),
      updated_at: new Date().toISOString(),
      ...(kind !== undefined ? { kind } : {}),
      ...(content_type !== undefined ? { content_type, contentType: content_type } : {}),
      ...(primary_document !== undefined
        ? { primary_document, primaryDocument: primary_document }
        : {}),
    };
    return updatedItem;
  });

  if (Array.isArray(attachedChunks)) {
    const others = (store.itemChunks || []).filter(
      (c) => c.playlist_item_id !== itemId
    );
    const nextChunks = updatedItem ? lessonChunkRows(attachedChunks, updatedItem) : [];
    store.itemChunks = [...others, ...nextChunks];
  }

  writePlaylistStore(store);
  let remote;
  if (updatedItem) {
    remote = await postPlaylistApi(
      `/api/playlists/items/${encodeURIComponent(itemId)}/update`,
      {
        ...updatedItem,
        ...(Array.isArray(attachedChunks) ? { attachedChunks } : {}),
      },
      userRole
    );
  }
  return { ok: Boolean(updatedItem), item: updatedItem, syncStatus: remote && !remote.error ? 'synced' : 'local' };
}

export async function deleteLectureItem({ itemId, userRole = 'teacher' }) {
  if (userRole !== 'teacher' && userRole !== 'admin') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const target = (store.items || []).find((it) => (it.id || it._id) === itemId);
  const pid = String(target?.playlist_id || target?.playlistId || '');
  store.items = (store.items || []).filter((it) => (it.id || it._id) !== itemId);
  store.itemChunks = (store.itemChunks || []).filter(
    (c) => c.playlist_item_id !== itemId
  );
  if (pid) reindexCourseModulesAndItems(store, pid);
  writePlaylistStore(store);
  await postPlaylistApi(
    `/api/playlists/items/${encodeURIComponent(itemId)}/update`,
    { action: 'delete' },
    userRole
  );
  await deleteDocumentCascade({ documentId: itemId, userRole }).catch(() => {});
  return { ok: true };
}

function buildExpandedLecturePool({
  item,
  notesText = '',
  attachedChunks = [],
  targetCount = 18,
}) {
  const cleanTitle = stripQuizMetadata(item?.title || 'Core Concept');
  const snippet = stripQuizMetadata(
    notesText || attachedChunks.map((c) => c.preview || c.text || '').join('\n') || ''
  ).slice(0, 180);

  const scenarios = [
    {
      concept: 'Time & Space Complexity',
      stem: `When scaling ${cleanTitle} to large production inputs, which design choice prevents asymptotic bottlenecks?`,
      correct: `Selecting data structures and bounds that keep dominant operations sub-quadratic`,
      distractors: [
        `Recomputing intermediate results on every iteration without memoization`,
        `Copying full collections inside nested loops to simplify ownership`,
        `Replacing indexed lookups with linear scans across unsorted buffers`,
      ],
      explanation: `Sub-quadratic complexity keeps latency predictable as input volume grows. ${snippet}`,
    },
    {
      concept: 'Boundary & Edge Cases',
      stem: `Which failure mode most commonly occurs when ${cleanTitle} receives empty, null, or single-element inputs?`,
      correct: `Off-by-one index bounds or unguarded base cases causing invalid state transitions`,
      distractors: [
        `Automatic compiler vectorization eliminating all conditional checks`,
        `Constant-time cache hits bypassing memory allocation`,
        `Deterministic convergence regardless of loop termination conditions`,
      ],
      explanation: `Explicit base-case guards prevent out-of-bounds access and infinite loops on minimal inputs.`,
    },
    {
      concept: 'Data Structure Invariants',
      stem: `During concurrent or multi-step updates in ${cleanTitle}, what preserves structural invariants?`,
      correct: `Validating preconditions and restoring ordering or balance properties after each mutation`,
      distractors: [
        `Skipping invariant checks in release builds to save branch instructions`,
        `Mutating shared pointers without synchronizing state transitions`,
        `Deferring all validation until process shutdown`,
      ],
      explanation: `Restoring invariants immediately after each mutation guarantees subsequent reads observe valid state.`,
    },
    {
      concept: 'Algorithmic Trade-offs',
      stem: `If a workload using ${cleanTitle} shifts from read-heavy to write-heavy traffic, which trade-off becomes decisive?`,
      correct: `Balancing incremental update overhead against query-time lookup efficiency`,
      distractors: [
        `Eliminating all write paths in favor of static read-only snapshots`,
        `Increasing key duplication across every partition without compaction`,
        `Disabling deterministic hashing to avoid bucket resizing`,
      ],
      explanation: `Write-heavy workloads require bounding maintenance cost per update rather than optimizing reads alone.`,
    },
    {
      concept: 'Memory & Allocation',
      stem: `How can memory overhead be minimized without degrading correctness in ${cleanTitle}?`,
      correct: `Reusing bounded buffers and avoiding unnecessary deep copies along the hot path`,
      distractors: [
        `Allocating unbounded recursive stack frames for arbitrary input depths`,
        `Retaining stale references in global caches indefinitely`,
        `Serializing and deserializing every element on each comparison`,
      ],
      explanation: `Bounded in-place or pooled allocations reduce garbage-collection pressure and peak memory usage.`,
    },
    {
      concept: 'Implementation Pitfalls',
      stem: `A baseline implementation of ${cleanTitle} passes small unit tests but fails under skewed real-world data. What is the likeliest cause?`,
      correct: `Worst-case degradation triggered by non-uniform input distributions or collisions`,
      distractors: [
        `CPU branch predictors disabling arithmetic instructions`,
        `Excessive code comments increasing runtime stack depth`,
        `Using immutable constants for configuration thresholds`,
      ],
      explanation: `Skewed inputs expose worst-case paths that uniform synthetic fixtures rarely exercise.`,
    },
  ];

  const pool = [];
  for (let i = 0; i < targetCount; i++) {
    const sc = scenarios[i % scenarios.length];
    const pass = Math.floor(i / scenarios.length);
    const contextQualifier =
      pass === 0
        ? ''
        : pass === 1
        ? ' Under high-concurrency workloads, '
        : ' Under strict latency SLAs, ';
    const rawSourceRef = attachedChunks[i % Math.max(1, attachedChunks.length)]?.pageRef || 'Notes';
    const stemText = contextQualifier
      ? `${contextQualifier.trim()} ${sc.stem.charAt(0).toLowerCase()}${sc.stem.slice(1)}`
      : sc.stem;

    pool.push({
      id: `${item?.id || 'lec'}_mcq_${Date.now()}_${i}`,
      question: stripQuizMetadata(stemText),
      options: [
        stripQuizMetadata(sc.distractors[0]),
        stripQuizMetadata(sc.correct),
        stripQuizMetadata(sc.distractors[1]),
        stripQuizMetadata(sc.distractors[2]),
      ],
      correctIndex: 1,
      conceptTag: sc.concept,
      difficulty: 5 + (i % 4),
      explanation: stripQuizMetadata(sc.explanation),
      sourceRef: rawSourceRef,
    });
  }
  return pool;
}

export async function generateLectureMcqBank({
  itemId,
  notesText = '',
  attachedChunks = [],
  targetCount = 18,
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', mcqs: [] };
  }
  const store = readPlaylistStore();
  const item = (store.items || []).find((it) => (it.id || it._id) === itemId);
  if (!item) return { error: 'Lecture not found', mcqs: [] };

  const effectiveChunks =
    attachedChunks.length > 0
      ? attachedChunks
      : (store.itemChunks || []).filter((c) => c.playlist_item_id === itemId);
  const combinedText = [
    notesText || item.attached_notes || '',
    item.transcriptText || '',
    ...effectiveChunks.map((c) => c.preview || c.text || ''),
  ]
    .filter(Boolean)
    .join('\n')
    .trim();

  let generated = [];
  try {
    const aiRes = await executeAiAction('quiz', {
      topic: item.title || 'Lecture Topic',
      notes: combinedText.slice(0, 12000),
      questionCount: Math.max(18, Math.min(24, targetCount)),
    });
    if (Array.isArray(aiRes?.questions) && aiRes.questions.length > 0) {
      generated = aiRes.questions;
    }
  } catch {
    // fallback to deterministic pool below
  }

  const strippedAi = generated.map((q, idx) => ({
    ...q,
    id: q.id || `${itemId}_ai_${Date.now()}_${idx}`,
    question: stripQuizMetadata(q.question || ''),
    options: (q.options || []).map((opt) => stripQuizMetadata(opt)),
    explanation: stripQuizMetadata(q.explanation || ''),
  }));

  const fallbackPool = buildExpandedLecturePool({
    item,
    notesText: combinedText,
    attachedChunks: effectiveChunks,
    targetCount: Math.max(18, Math.min(24, targetCount)),
  });

  const combinedPool = [...strippedAi];
  const seenStems = new Set(combinedPool.map((q) => q.question.toLowerCase()));
  for (const fq of fallbackPool) {
    if (combinedPool.length >= 18) break;
    if (!seenStems.has(fq.question.toLowerCase())) {
      seenStems.add(fq.question.toLowerCase());
      combinedPool.push(fq);
    }
  }

  store.items = (store.items || []).map((it) =>
    (it.id || it._id) === itemId
      ? { ...it, cached_mcqs: combinedPool, attached_notes: notesText || it.attached_notes }
      : it
  );
  writePlaylistStore(store);
  await saveQuestionBank(itemId, combinedPool).catch(() => {});
  const topicCards = buildTopicWiseFlashcardsFromQuestions({
    questions: combinedPool,
    materialId: item.attached_pdf_id || itemId,
    courseId: item.playlist_id || item.playlistId || null,
    fallbackTitle: item.title || 'Lecture Topic',
  });
  if (topicCards.length > 0) {
    await saveFlashcards(topicCards).catch(() => {});
  }

  return {
    ok: true,
    mcqs: combinedPool,
    count: combinedPool.length,
    flashcardCount: topicCards.length,
  };
}

export function sampleSixUniqueLectureMcqs({ itemId, studentId = 'default', pool = [] }) {
  const bankFromDb = getQuestionBank(itemId);
  const rawPool = Array.isArray(pool) && pool.length > 0 ? pool : bankFromDb;
  if (!Array.isArray(rawPool) || rawPool.length === 0) return [];

  const storageKey = `cognira_seen_mcqs_${studentId}_${itemId}`;
  let seenIds = [];
  try {
    const raw = safeGetStorage(storageKey);
    seenIds = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(seenIds)) seenIds = [];
  } catch {
    seenIds = [];
  }

  const seenSet = new Set(seenIds);
  let unseen = rawPool.filter((q) => !seenSet.has(q.id));
  if (unseen.length < 6 && rawPool.length >= 6) {
    seenIds = [];
    unseen = [...rawPool];
  }

  const picked = unseen.slice(0, 6);
  const nextSeen = Array.from(new Set([...seenIds, ...picked.map((q) => q.id)]));
  safeSetStorage(storageKey, JSON.stringify(nextSeen));

  return picked.map((q) => ({
    ...q,
    question: stripQuizMetadata(q.question || ''),
    options: (q.options || []).map((opt) => stripQuizMetadata(opt)),
    explanation: stripQuizMetadata(q.explanation || ''),
  }));
}

export async function attachExistingPdfToLecture({ itemId, material, userRole = 'teacher', makePrimary = false }) {
  if (!['teacher', 'admin'].includes(userRole)) {
    return { error: 'Forbidden: Teacher role required.' };
  }
  if (!itemId || !material) return { error: 'Missing lecture or PDF material.' };
  const matId = material._id || material.id;
  const lesson = readPlaylistStore().items.find((item) => (item.id || item._id) === itemId);
  if (!lesson) return { ok: false, error: 'Lesson not found.' };
  if (documentCourseId(material) && documentCourseId(material) !== documentCourseId(lesson)) {
    return { ok: false, error: 'Choose a PDF from the same course.' };
  }
  const { chunks } = await getDocumentChunks({ documentId: matId, userRole });
  const store = readPlaylistStore();
  if (!store.items.some((item) => (item.id || item._id) === itemId)) return { ok: false, error: 'Lesson not found.' };
  const remainingChunks = (store.itemChunks || []).filter(
    (chunk) => !(chunk.playlist_item_id === itemId && chunk.document_id === matId)
  );
  const existingLinks = remainingChunks.filter((chunk) => chunk.playlist_item_id === itemId);
  const topicChunks = lessonChunkRows([...existingLinks, ...chunks.map((chunk) => ({ ...chunk, document_id: matId }))], lesson);
  store.itemChunks = [...remainingChunks.filter((chunk) => chunk.playlist_item_id !== itemId), ...topicChunks];

  let updatedLecture = null;
  store.items = (store.items || []).map((it) => {
    if ((it.id || it._id) !== itemId) return it;
    const prevPdfs = Array.isArray(it.attachedPdfs) ? it.attachedPdfs : [];
    const nextPdf = {
      id: matId,
      title: material.title,
      fileName: material.title,
      totalPages: Number(material.pageCount || topicChunks.length || 1),
      courseId: documentCourseId(lesson),
      pdfUrl: material.pdfUrl || material.fileUrl || '',
      chunks: topicChunks.filter((chunk) => chunk.document_id === matId),
    };
    const filteredPdfs = prevPdfs.filter((p) => p.id !== matId);
    updatedLecture = {
      ...it,
      attached_pdf_id: matId,
      attached_pdf_title: material.title,
      attachedPdfs: [...filteredPdfs, nextPdf],
      ...(makePrimary ? {
        primary_document: {
          id: matId, type: 'pdf', title: material.title,
          fileName: material.filename || material.fileName || material.title,
          url: material.pdfUrl || material.fileUrl || '',
          pageCount: nextPdf.totalPages,
        },
        primaryDocument: null,
        updated_at: new Date().toISOString(),
      } : {}),
    };
    return updatedLecture;
  });

  writePlaylistStore(store);
  let remote;
  if (updatedLecture) {
    remote = await postPlaylistApi(
      `/api/playlists/items/${encodeURIComponent(itemId)}/update`,
      {
        attached_pdf_id: updatedLecture.attached_pdf_id,
        attached_pdf_title: updatedLecture.attached_pdf_title,
        attachedPdfs: updatedLecture.attachedPdfs,
        attachedChunks: store.itemChunks.filter((chunk) => chunk.playlist_item_id === itemId),
        ...(makePrimary ? {
          primary_document: updatedLecture.primary_document,
          primaryDocument: null,
          updated_at: updatedLecture.updated_at,
        } : {}),
      },
      userRole
    );
  }
  return { ok: Boolean(updatedLecture), lecture: getLectureById(itemId), syncStatus: remote?.configured ? 'synced' : 'local' };
}

export async function detachPdfFromLecture({ itemId, pdfId, userRole = 'teacher' }) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.' };
  }
  const store = readPlaylistStore();
  store.itemChunks = (store.itemChunks || []).filter(
    (c) => !(c.playlist_item_id === itemId && (!pdfId || c.document_id === pdfId))
  );
  let updatedLecture = null;
  store.items = (store.items || []).map((it) => {
    if ((it.id || it._id) !== itemId) return it;
    const nextPdfs = (Array.isArray(it.attachedPdfs) ? it.attachedPdfs : []).filter(
      (p) => pdfId && p.id !== pdfId
    );
    updatedLecture = {
      ...it,
      attachedPdfs: nextPdfs,
      attached_pdf_id: nextPdfs[0]?.id || '',
      attached_pdf_title: nextPdfs[0]?.title || '',
      pdfChunks: [],
    };
    return updatedLecture;
  });
  writePlaylistStore(store);
  if (updatedLecture) {
    await postPlaylistApi(
      `/api/playlists/items/${encodeURIComponent(itemId)}/update`,
      {
        attachedPdfs: updatedLecture.attachedPdfs,
        attached_pdf_id: updatedLecture.attached_pdf_id,
        attached_pdf_title: updatedLecture.attached_pdf_title,
        attachedChunks: [],
      },
      userRole
    );
  }
  return { ok: true, lecture: getLectureById(itemId) };
}

export async function updateModuleUnlockRule({
  moduleId,
  unlockRule = null,
  requiredCompletionPercentage = null,
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher' && userRole !== 'admin' && userRole !== 'co_admin') {
    return { error: 'Forbidden: Teacher or Admin role required.' };
  }
  const store = readPlaylistStore();
  const normalizedRule = unlockRule
    ? {
        type: ['none', 'mastery', 'date'].includes(unlockRule?.type) ? unlockRule.type : 'none',
        ...(unlockRule?.type === 'mastery'
          ? { minScorePercent: Math.max(1, Number(unlockRule.minScorePercent ?? 60)) }
          : {}),
        ...(unlockRule?.type === 'date' && unlockRule?.unlockAt
          ? { unlockAt: String(unlockRule.unlockAt) }
          : {}),
      }
    : null;

  let updatedMod = null;
  store.modules = (store.modules || []).map((m) => {
    if ((m.id || m._id) !== moduleId) return m;
    const nextReqPct =
      requiredCompletionPercentage !== null && requiredCompletionPercentage !== undefined
        ? Math.max(0, Math.min(100, Number(requiredCompletionPercentage)))
        : Number(m.required_completion_percentage ?? m.requiredCompletionPercentage ?? 100);
    updatedMod = {
      ...m,
      ...(normalizedRule ? { unlockRule: normalizedRule } : {}),
      required_completion_percentage: Number.isFinite(nextReqPct) ? nextReqPct : 100,
      requiredCompletionPercentage: Number.isFinite(nextReqPct) ? nextReqPct : 100,
    };
    return updatedMod;
  });
  writePlaylistStore(store);
  const pid = String(updatedMod?.playlistId || updatedMod?.playlist_id || '');
  if (pid && updatedMod) {
    await postPlaylistApi(`/api/playlists/${encodeURIComponent(pid)}/modules`, updatedMod, userRole);
  }
  return { ok: true, unlockRule: normalizedRule };
}

export function evaluateModuleUnlock({
  module,
  prevModule = null,
  prevModuleItems = [],
  progressMap = {},
  attempts = [],
  isPreviewMode = false,
  now = new Date(),
}) {
  if (isPreviewMode || !module?.unlockRule || module.unlockRule.type === 'none') {
    return { unlocked: true, reason: '' };
  }

  const rule = module.unlockRule;
  if (rule.type === 'date' && rule.unlockAt) {
    const unlockMs = new Date(rule.unlockAt).getTime();
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    if (!Number.isNaN(unlockMs) && nowMs < unlockMs) {
      return {
        unlocked: false,
        reason: `Drip-locked until ${new Date(rule.unlockAt).toLocaleString()}`,
      };
    }
    return { unlocked: true, reason: '' };
  }

  if (rule.type === 'mastery' && prevModule) {
    const minScore = Number(rule.minScorePercent ?? 60);
    const prevIds = new Set((prevModuleItems || []).map((it) => it.id || it._id));
    let bestScore = 0;

    for (const id of prevIds) {
      const p = progressMap[id];
      const s = Number(p?.best_quiz_score ?? p?.quiz_score ?? 0);
      if (s > bestScore) bestScore = s;
    }

    for (const att of Array.isArray(attempts) ? attempts : []) {
      const qid = att?.quizId || att?.lectureId;
      if (prevIds.has(qid)) {
        const s = Number(
          att?.scorePercentage ?? att?.score_percentage ?? att?.score_pct ?? 0
        );
        if (s > bestScore) bestScore = s;
      }
    }

    if (bestScore <= minScore) {
      return {
        unlocked: false,
        reason: `Requires >${minScore}% mastery on "${prevModule.title}"`,
      };
    }
  }

  return { unlocked: true, reason: '' };
}

const ACTIVITY_LOGS_KEY = 'cognira_activity_logs_v1';

export function recordLearnerActivity({
  studentId,
  courseId = '',
  moduleId = '',
  lessonId = '',
  eventType = 'video_watch',
  durationSeconds = 0,
  metadata = {},
}) {
  if (!studentId || !eventType) return null;
  const clampedDuration = Math.max(0, Math.min(eventType === 'quiz_submitted' || eventType === 'quiz_abandoned' ? 7200 : 300, Math.round(Number(durationSeconds) || 0)));
  const entry = {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    student_id: studentId,
    course_id: courseId || '',
    module_id: moduleId || '',
    lesson_id: lessonId || '',
    event_type: eventType,
    duration_seconds: clampedDuration,
    metadata: metadata && typeof metadata === 'object' ? metadata : {},
    created_at: new Date().toISOString(),
  };

  try {
    const raw = localStorage.getItem(ACTIVITY_LOGS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const next = [entry, ...(Array.isArray(list) ? list : [])].slice(0, 2000);
    localStorage.setItem(ACTIVITY_LOGS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }

  if (lessonId && clampedDuration > 0) {
    const store = readPlaylistStore();
    const key = `${studentId}_${lessonId}`;
    const existing = store.progress?.[key] || {
      student_id: studentId,
      course_id: courseId || '',
      playlist_item_id: lessonId,
    };
    const updated = {
      ...existing,
      time_spent_seconds: Number(existing.time_spent_seconds || 0) + clampedDuration,
      updated_at: entry.created_at,
    };
    store.progress = { ...(store.progress || {}), [key]: updated };
    writePlaylistStore(store, { emitEvent: false });
  }

  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LEARNING_REVIEW_CHANGED));
  queueLearningActivitySync(studentId, ['quiz_started', 'quiz_submitted', 'quiz_abandoned'].includes(eventType));

  return entry;
}

export function listLearnerActivityLogs({
  studentId = '',
  courseId = '',
  moduleId = '',
  eventType = '',
} = {}) {
  try {
    const raw = localStorage.getItem(ACTIVITY_LOGS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    const aliasSet = studentId ? new Set(getStudentAliasIds(studentId)) : null;
    return list.filter((log) => {
      if (aliasSet && !aliasSet.has(log.student_id)) return false;
      if (courseId && String(log.course_id) !== String(courseId)) return false;
      if (moduleId && String(log.module_id) !== String(moduleId)) return false;
      if (eventType && String(log.event_type) !== String(eventType)) return false;
      return true;
    });
  } catch {
    return [];
  }
}

export function computeTimeSpentRollups({ studentId = '', courseId = '', modules = [] } = {}) {
  const logs = listLearnerActivityLogs({ studentId, courseId });
  const byLesson = {};
  const byModule = {};
  let courseTotalSeconds = 0;

  for (const log of logs) {
    const dur = Math.max(0, Number(log.duration_seconds || 0));
    courseTotalSeconds += dur;
    if (log.lesson_id) {
      byLesson[log.lesson_id] = (byLesson[log.lesson_id] || 0) + dur;
    }
    if (log.module_id) {
      byModule[log.module_id] = (byModule[log.module_id] || 0) + dur;
    }
  }

  for (const mod of Array.isArray(modules) ? modules : []) {
    const mid = mod?.id || mod?._id;
    if (!mid) continue;
    let modSum = byModule[mid] || 0;
    for (const lec of mod.lectures || []) {
      const lid = lec?.id || lec?._id;
      if (lid && byLesson[lid] && !byModule[mid]) {
        modSum += byLesson[lid];
      }
    }
    byModule[mid] = modSum;
  }

  return { byLesson, byModule, courseTotalSeconds };
}

const BRANDING_FALLBACK_KEY = 'cognira_branding_config_v1';

export const DEFAULT_BRANDING_CONFIG = {
  logoDataUrl: '',
  logoPosition: 'top-left',
  watermarkText: 'cogniraAI',
  watermarkPosition: 'center',
  opacity: 0.16,
  apply_to_certificate: true,
  apply_to_content: true,
};

export function normalizeBrandingConfig(raw = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawOpacity = Number(src.opacity);
  const clampedOpacity = Number.isFinite(rawOpacity)
    ? Math.max(0.12, Math.min(0.25, Number(rawOpacity.toFixed(2))))
    : DEFAULT_BRANDING_CONFIG.opacity;
  return {
    logoDataUrl: String(src.logoDataUrl || ''),
    logoPosition: ['top-left', 'top-right', 'center', 'bottom-right'].includes(src.logoPosition)
      ? src.logoPosition
      : 'top-left',
    watermarkText: String(src.watermarkText ?? DEFAULT_BRANDING_CONFIG.watermarkText).trim(),
    watermarkPosition: ['center', 'bottom-right', 'top-right', 'top-left'].includes(
      src.watermarkPosition
    )
      ? src.watermarkPosition
      : 'center',
    opacity: clampedOpacity,
    apply_to_certificate:
      src.apply_to_certificate !== undefined ? Boolean(src.apply_to_certificate) : true,
    apply_to_content:
      src.apply_to_content !== undefined ? Boolean(src.apply_to_content) : true,
  };
}

export function getCourseBrandingConfig(courseId = '') {
  const store = readPlaylistStore();
  const course = (store.playlists || []).find((p) => (p.id || p._id) === courseId);
  if (course?.branding_config) {
    return normalizeBrandingConfig(course.branding_config);
  }
  try {
    const raw = localStorage.getItem(BRANDING_FALLBACK_KEY);
    if (raw) {
      const map = JSON.parse(raw);
      return normalizeBrandingConfig(map?.[courseId] || map?.__default__);
    }
  } catch {
    // ignore
  }
  return normalizeBrandingConfig(DEFAULT_BRANDING_CONFIG);
}

export async function saveCourseBrandingConfig(courseId = '', config = {}, userRole = 'teacher') {
  const normalized = normalizeBrandingConfig(config);
  try {
    const raw = localStorage.getItem(BRANDING_FALLBACK_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[courseId || '__default__'] = normalized;
    if (!courseId) map.__default__ = normalized;
    localStorage.setItem(BRANDING_FALLBACK_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }

  if (courseId) {
    const store = readPlaylistStore();
    store.playlists = (store.playlists || []).map((p) =>
      (p.id || p._id) === courseId
        ? { ...p, branding_config: normalized, brandingConfig: normalized }
        : p
    );
    writePlaylistStore(store);
    await postPlaylistApi(
      `/api/playlists/${encodeURIComponent(courseId)}/update`,
      { branding_config: normalized },
      userRole
    ).catch(() => null);
  }
  return normalized;
}

export function resizeBrandLogoImage(file, maxHeight = 200) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No logo file selected.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.height > maxHeight ? maxHeight / img.height : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        try {
          const webp = canvas.toDataURL('image/webp', 0.88);
          resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png'));
        } catch {
          resolve(canvas.toDataURL('image/png'));
        }
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read logo file.'));
    reader.readAsDataURL(file);
  });
}

const LAST_ACCESSED_KEY = 'cognira_last_accessed_v1';

export function getLastAccessedLesson(studentId = '', courseId = '') {
  if (!studentId || !courseId) return '';
  try {
    const raw = localStorage.getItem(LAST_ACCESSED_KEY);
    if (!raw) return '';
    const map = JSON.parse(raw);
    return String(map?.[`${studentId}::${courseId}`] || '');
  } catch {
    return '';
  }
}

export function setLastAccessedLesson(studentId = '', courseId = '', lessonId = '') {
  if (!studentId || !courseId || !lessonId) return;
  try {
    const raw = localStorage.getItem(LAST_ACCESSED_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[`${studentId}::${courseId}`] = String(lessonId);
    localStorage.setItem(LAST_ACCESSED_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export async function removeDocumentFromLecture({ itemId, document, userRole = 'teacher' }) {
  if (userRole !== 'teacher' && userRole !== 'admin') {
    return { ok: false, error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const item = (store.items || []).find((it) => String(it.id || it._id) === String(itemId));
  if (!item) return { ok: false, error: 'Lesson not found.' };
  const primary = item.primary_document || item.primaryDocument;
  const ids = new Set(documentIds(document || primary));
  if (item.attached_pdf_id && !ids.size) {
    ids.add(String(item.attached_pdf_id));
  }
  if (!ids.size) return { ok: false, error: 'This attachment has no document ID.' };

  // Unlink here. A library copy may still be used by another lesson.
  const scoped = stripDocumentReferences({
    items: [item],
    itemChunks: (store.itemChunks || []).filter((chunk) => String(chunk.playlist_item_id) === String(itemId)),
  }, ids);
  const updatedItem = { ...scoped.items[0], updated_at: new Date().toISOString() };
  const next = {
    ...store,
    items: store.items.map((it) => it === item ? updatedItem : it),
    itemChunks: (store.itemChunks || []).filter((chunk) => String(chunk.playlist_item_id) !== String(itemId))
      .concat(scoped.itemChunks),
  };
  writePlaylistStore(next);
  try {
    const sync = await postPlaylistApi('/api/playlists/sync', next, userRole);
    if (!sync?.synced) return { ok: true, item: updatedItem, syncError: 'Attachment removal has not synced.' };
    return { ok: true, item: updatedItem };
  } catch (error) {
    return { ok: true, item: updatedItem, syncError: error.message || 'Attachment removal has not synced.' };
  }
}

const LEGACY_DEMO_TEACHER_IDS = new Set(['usr-teacher-aris']);
const LEGACY_DEMO_TEACHER_EMAILS = new Set(['aris.thorne@cognira.ai']);

export function matchesTeacherCourseOwnership(course, teacherUser = null) {
  if (!course || !teacherUser) return true;
  const role = String(teacherUser.role || '').toLowerCase();
  if (role === 'admin' || role === 'co_admin') return true;
  const uid = String(teacherUser.id || teacherUser.sub || '').trim();
  const uEmail = String(teacherUser.email || '').trim().toLowerCase();
  const ownerId = String(course.teacherId || course.createdBy || course.ownerId || '').trim();
  const ownerEmail = String(course.instructorEmail || course.teacherEmail || '').trim().toLowerCase();
  if (
    (!ownerId && !ownerEmail) ||
    LEGACY_DEMO_TEACHER_IDS.has(ownerId) ||
    LEGACY_DEMO_TEACHER_EMAILS.has(ownerEmail)
  ) {
    return true;
  }
  if (uid && ownerId && uid === ownerId) return true;
  if (uEmail && ownerEmail && uEmail === ownerEmail) return true;
  if (Array.isArray(course.coInstructors) && uid && course.coInstructors.includes(uid)) return true;
  return false;
}

export async function reassignCourseTeacher({
  courseId,
  teacherId,
  teacherName = '',
  instructorEmail = '',
  userRole = 'admin',
}) {
  if (userRole !== 'admin' && userRole !== 'co_admin') {
    return { ok: false, error: 'Forbidden: Admin role required.' };
  }
  const cleanCourseId = String(courseId || '').trim();
  const cleanTeacherId = String(teacherId || '').trim();
  const cleanEmail = String(instructorEmail || '').trim().toLowerCase();
  if (!cleanCourseId || !cleanTeacherId) {
    return { ok: false, error: 'courseId and teacherId are required.' };
  }
  const store = readPlaylistStore();
  const now = new Date().toISOString();
  store.playlists = (store.playlists || []).map((pl) => {
    const pid = String(pl.id || pl._id || '');
    if (pid !== cleanCourseId) return pl;
    return {
      ...pl,
      teacherId: cleanTeacherId,
      teacherName: teacherName || pl.teacherName || 'Instructor',
      instructor: teacherName || pl.instructor || 'Instructor',
      instructorEmail: cleanEmail,
      updated_at: now,
    };
  });
  writePlaylistStore(store);
  try {
    const token =
      typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('cogniraai_jwt_token') || '' : '';
    await fetch('/api/db-gateway', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': userRole,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        action: 'reassign_course_teacher',
        courseId: cleanCourseId,
        teacherId: cleanTeacherId,
        teacherName,
        instructorEmail: cleanEmail,
      }),
    }).catch(() => null);
    await postPlaylistApi('/api/playlists/sync', store, userRole).catch(() => null);
  } catch {
    // ignore network errors; local store updated
  }
  return { ok: true, courseId: cleanCourseId, teacherId: cleanTeacherId };
}
