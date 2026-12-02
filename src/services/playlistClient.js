// src/services/playlistClient.js

const PLAYLIST_STORAGE_KEY = 'cogniraai_playlists_v1';
const DB_FALLBACK_STORAGE_KEY = 'cogniraai_db_fallback_v2';

export const DEMO_STUDENTS = [
  { id: 'student-alex-liu-2026', name: 'Alex Liu', cohort: 'Fall 2026' },
  { id: 'student-maya-patel-2026', name: 'Maya Patel', cohort: 'Fall 2026' },
  { id: 'student-liam-chen-2026', name: 'Liam Chen', cohort: 'Spring 2027' },
];

/**
 * Normalizes Google Drive share links, YouTube URLs, and direct MP4/WebM URLs for embedded playback.
 * Returns { type: 'iframe' | 'video' | 'none', embedUrl: string, provider: 'gdrive' | 'youtube' | 'direct' | 'none' }.
 */
export function getEmbedVideoUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { type: 'none', embedUrl: '', provider: 'none' };
  }

  // Google Drive formats: /file/d/<ID>/view, /open?id=<ID>, /uc?id=<ID>
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch) {
    return {
      type: 'iframe',
      embedUrl: `https://drive.google.com/file/d/${driveFileMatch[1]}/preview`,
      provider: 'gdrive',
    };
  }
  const driveParamMatch = trimmed.match(
    /drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i
  );
  if (driveParamMatch) {
    return {
      type: 'iframe',
      embedUrl: `https://drive.google.com/file/d/${driveParamMatch[1]}/preview`,
      provider: 'gdrive',
    };
  }

  // YouTube formats
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/i
  );
  if (ytMatch) {
    return {
      type: 'iframe',
      embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}`,
      provider: 'youtube',
    };
  }

  // Direct HTML5 video or other URL
  return {
    type: 'video',
    embedUrl: trimmed,
    provider: 'direct',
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

  return {
    playlists: [
      {
        _id: plId,
        id: plId,
        title: 'Python',
        description:
          'Structured Python fundamentals covering core data structures, complexity, and modular design.',
        created_by: 'teacher',
        created_at: new Date().toISOString(),
      },
    ],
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
        created_at: new Date().toISOString(),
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
    ],
    progress: {},
  };
}

function readPlaylistStore() {
  try {
    const raw = localStorage.getItem(PLAYLIST_STORAGE_KEY);
    if (!raw) {
      const seeded = getInitialPlaylistStore();
      localStorage.setItem(PLAYLIST_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return JSON.parse(raw);
  } catch {
    return getInitialPlaylistStore();
  }
}

function writePlaylistStore(store) {
  try {
    localStorage.setItem(PLAYLIST_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

/**
 * Pure helper: generates 4-5 high-retention MCQs strictly grounded in lesson video_metadata + attached PDF chunks.
 */
export function generateGroundedLessonMcqsFallback({ item, attachedChunks = [] }) {
  const meta = item?.video_metadata || {};
  const lessonTitle = meta.title || item?.title || 'Lesson Module';
  const tags = Array.isArray(meta.tags) && meta.tags.length > 0 ? meta.tags : ['Core Concept', 'Implementation'];
  const chunkTexts = attachedChunks.map((c) => `${c.pageRef || 'Section'}: ${c.preview || c.text || ''}`);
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
    explanation: `Grounded in ${lessonTitle} (${combinedHint}${combinedHint.length >= 180 ? '...' : ''}).`,
  }));
}

/**
 * Pure helper: grades lesson MCQ submission. Active Completion requires strictly > 60%.
 */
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

// --- API + LocalStorage Operations ---

export async function getDocumentChunks({ documentId, userRole = 'teacher' }) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403, chunks: [] };
  }
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(documentId)}/chunks`, {
      method: 'GET',
      headers: { 'x-user-role': userRole },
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
    const raw = localStorage.getItem(DB_FALLBACK_STORAGE_KEY);
    if (raw) {
      const db = JSON.parse(raw);
      const storedChunks = (db.documentChunks || []).filter((c) => c.document_id === documentId);
      if (storedChunks.length > 0) {
        return { chunks: storedChunks };
      }
      const mat = (db.materials || []).find((m) => (m._id || m.id) === documentId);
      if (mat?.topicIndex?.length > 0) {
        return {
          chunks: mat.topicIndex.map((sec, idx) => ({
            _id: `${documentId}_chunk_${idx}`,
            document_id: documentId,
            chunk_index: idx,
            page_number: idx + 1,
            pageRef: sec.pageRef || `Page ${idx + 1}`,
            text: `${sec.sectionTitle}: ${sec.highlightSnippet || ''}`,
            preview: `${sec.sectionTitle}: ${sec.highlightSnippet || ''}`,
          })),
        };
      }
    }
  } catch {
    // ignore
  }
  return { chunks: [] };
}

export function listTeacherPlaylists() {
  const store = readPlaylistStore();
  return {
    playlists: store.playlists || [],
    items: store.items || [],
    itemChunks: store.itemChunks || [],
    assignments: store.assignments || [],
  };
}

export function listAssignedPlaylistsForStudent(studentId) {
  const store = readPlaylistStore();
  const assignedPlaylistIds = new Set(
    (store.assignments || [])
      .filter((a) => a.student_id === studentId)
      .map((a) => a.playlist_id)
  );
  const playlists = (store.playlists || []).filter((p) =>
    assignedPlaylistIds.has(p.id || p._id)
  );
  const items = (store.items || []).filter((it) => assignedPlaylistIds.has(it.playlist_id));
  const itemIds = new Set(items.map((it) => it.id || it._id));
  const itemChunks = (store.itemChunks || []).filter((c) => itemIds.has(c.playlist_item_id));
  return { playlists, items, itemChunks };
}

export async function createPlaylist({ title, description, userRole = 'teacher' }) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const id = `pl_${Date.now()}`;
  const playlist = {
    _id: id,
    id,
    title: String(title || 'Untitled Playlist').trim(),
    description: String(description || '').trim(),
    created_by: 'teacher',
    created_at: new Date().toISOString(),
  };

  const store = readPlaylistStore();
  store.playlists = [playlist, ...(store.playlists || [])];
  writePlaylistStore(store);

  fetch('/api/playlists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
    body: JSON.stringify({ ...playlist, userRole }),
  }).catch(() => {});

  return { playlist };
}

export async function addPlaylistItem({
  playlistId,
  code,
  title,
  videoUrl,
  videoMetadata,
  selectedChunks = [],
  userRole = 'teacher',
}) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const store = readPlaylistStore();
  const existingForPl = (store.items || []).filter((it) => it.playlist_id === playlistId);
  const id = `item_${Date.now()}`;
  const normalizedUrl = getEmbedVideoUrl(videoUrl).embedUrl;
  const item = {
    _id: id,
    id,
    playlist_id: playlistId,
    parent_item_id: null,
    order_index: existingForPl.length + 1,
    code: String(code || `1.${existingForPl.length + 1}`),
    title: String(title || 'Untitled Lesson'),
    video_url: normalizedUrl,
    video_metadata: videoMetadata || {
      title: title || 'Lesson Video',
      description: '',
      tags: [],
      duration: '10:00',
    },
    cached_mcqs: [],
    created_at: new Date().toISOString(),
  };

  const chunkLinks = selectedChunks.map((ch, idx) => ({
    _id: `${id}_chk_${idx}`,
    id: `${id}_chk_${idx}`,
    playlist_item_id: id,
    document_id: ch.document_id,
    chunk_id: ch.chunk_id || ch._id,
    pageRef: ch.pageRef || `Page ${ch.page_number || 1}`,
    chunk_index: ch.chunk_index ?? idx,
    preview: String(ch.preview || ch.text || '').slice(0, 260),
  }));

  store.items = [...(store.items || []), item];
  store.itemChunks = [...(store.itemChunks || []), ...chunkLinks];
  writePlaylistStore(store);

  fetch(`/api/playlists/${encodeURIComponent(playlistId)}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
    body: JSON.stringify({
      ...item,
      selected_chunks: chunkLinks,
      userRole,
    }),
  }).catch(() => {});

  return { item, chunkLinks };
}

export async function updatePlaylistItemVideo({ itemId, videoUrl, userRole = 'teacher' }) {
  if (userRole !== 'teacher') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const normalizedUrl = getEmbedVideoUrl(videoUrl).embedUrl;
  const store = readPlaylistStore();
  store.items = (store.items || []).map((it) =>
    (it.id || it._id) === itemId ? { ...it, video_url: normalizedUrl } : it
  );
  writePlaylistStore(store);

  fetch(`/api/playlists/items/${encodeURIComponent(itemId)}/update-video`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
    body: JSON.stringify({ video_url: normalizedUrl, userRole }),
  }).catch(() => {});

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

  fetch(`/api/playlists/${encodeURIComponent(playlistId)}/assign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
    body: JSON.stringify({ student_ids: studentIds, userRole }),
  }).catch(() => {});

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
      headers: { 'Content-Type': 'application/json', 'x-user-role': userRole },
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

export function getStudentLessonProgress(studentId) {
  const store = readPlaylistStore();
  const map = {};
  for (const [key, val] of Object.entries(store.progress || {})) {
    if (key.startsWith(`${studentId}_`)) {
      map[val.playlist_item_id] = val;
    }
  }
  return map;
}

export async function markLessonVideoCompleted({ itemId, studentId }) {
  const store = readPlaylistStore();
  const key = `${studentId}_${itemId}`;
  const existing = store.progress?.[key] || {
    student_id: studentId,
    playlist_item_id: itemId,
  };
  const updated = {
    ...existing,
    video_completed: true,
    passive_learning_completed_at: new Date().toISOString(),
  };
  store.progress = { ...(store.progress || {}), [key]: updated };
  writePlaylistStore(store);

  fetch(`/api/progress/${encodeURIComponent(itemId)}/video-complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ student_id: studentId }),
  }).catch(() => {});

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

  fetch(`/api/progress/${encodeURIComponent(itemId)}/submit-quiz`, {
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
