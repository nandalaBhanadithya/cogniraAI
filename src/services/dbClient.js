import { normalizeDocumentChunk } from '../utils/documentChunks';
import { buildSemanticChunks } from './documentExtractor';
import { documentIds, expandDocumentIds, lessonDocumentRecords, stripDocumentReferences } from '../utils/documentReferences.js';
import { getStoredToken } from './authService.js';
import { getStudentAliasIds } from './apiClient.js';
// src/services/dbClient.js
import {
  deduplicateQuestionBank,
  drawStratifiedSixQuestions,
} from './quizEngine.js';
import { enqueueOfflineMutation } from './offlineSyncQueue.js';

const DB_GATEWAY_URL = '/.netlify/functions/db-gateway';
const FALLBACK_STORAGE_KEY = 'cogniraai_db_fallback_v2';
const PLAYLIST_STORAGE_KEY = 'cogniraai_playlists_v1';
const PDF_VAULT_STORAGE_KEY = 'cogniraai_pdf_vault_v1';
const QUIZ_ATTEMPTS_KEY = 'cognira_quiz_attempts';
const PDF_IDB_NAME = 'cognira_pdf_vault';
const PDF_IDB_STORE = 'pdfs';
const memoryPdfIdbFallback = new Map();

export const DEFAULT_STUDENT_ID = 'student-alex-liu-2026';
export const USERS_STORAGE_KEY = 'cognira_users';

export const SRS_INTERVAL_DAYS = {
  1: 4,
  2: 7,
  3: 30,
};

function safeGetItem(key) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key, value) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    // ignore storage quota or privacy mode errors
  }
}

function openPdfIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(PDF_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PDF_IDB_STORE)) {
        db.createObjectStore(PDF_IDB_STORE, { keyPath: 'materialId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function idbPutPdfVault(materialId, record) {
  if (!materialId || !record) return;
  const entry = { ...record, materialId };
  memoryPdfIdbFallback.set(materialId, entry);
  try {
    const db = await openPdfIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      tx.objectStore(PDF_IDB_STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback to memoryPdfIdbFallback
  }
}

export async function idbGetPdfVault(materialId) {
  if (!materialId) return null;
  try {
    const db = await openPdfIdb();
    const res = await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readonly');
      const req = tx.objectStore(PDF_IDB_STORE).get(materialId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (res) return res;
  } catch {
    // fallback to memory map
  }
  return memoryPdfIdbFallback.get(materialId) || null;
}

export const getPdfFromVault = idbGetPdfVault;

export async function idbDeletePdfVault(materialId) {
  if (!materialId) return;
  memoryPdfIdbFallback.delete(materialId);
  try {
    const db = await openPdfIdb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(PDF_IDB_STORE, 'readwrite');
      tx.objectStore(PDF_IDB_STORE).delete(materialId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getInitialFallbackDb() {
  const materialId = 'mat-btree-adamw-001';
  const quizId = 'quiz-btree-adamw-001';

  const seedQuestions = [
    {
      id: 'q1',
      pageRef: 'Pages 1–4',
      question:
        'A Postgres table `events(tenant_id, status, created_at)` serves queries filtering `WHERE status = \'active\' AND created_at > NOW() - INTERVAL \'7 days\'` without `tenant_id`. Which composite B-Tree index ordering avoids a full index scan?',
      options: [
        '(tenant_id, status, created_at)',
        '(created_at, status, tenant_id)',
        '(status, created_at, tenant_id)',
        '(tenant_id, created_at, status)',
      ],
      correct_index: 2,
      metadata: {
        concept_tag: 'B-Tree Index Cardinality',
        subtopic: 'Composite Index Ordering',
        difficulty_score: 7,
        bloom_level: 'Analyze',
        expected_time_sec: 45,
        distractor_diagnosis: {
          '0': 'Confuses full index scan with leftmost prefix match when leading column is omitted',
          '1': 'Places range predicate (created_at) before equality predicate (status), breaking sorted range scan',
          '3': 'Omits equality predicate from leading position and puts range column before status',
        },
        remediation_hint:
          'Place equality predicates (status) first, followed by range predicates (created_at) to satisfy the leftmost prefix rule.',
      },
    },
    {
      id: 'q2',
      pageRef: 'Pages 9–12',
      question:
        'Why does AdamW produce better generalization than standard Adam with L2 regularization added directly to the loss function?',
      options: [
        'AdamW removes the first moment estimate to reduce GPU memory',
        'Standard Adam scales L2 gradients inversely by the second-moment running variance, weakening decay on large-gradient weights',
        'AdamW converts all weight matrices to FP16 before applying momentum',
        'Standard Adam cannot compute gradients for bias terms in LayerNorm',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'Decoupled Weight Decay',
        subtopic: 'AdamW vs L2 Regularization',
        difficulty_score: 8,
        bloom_level: 'Evaluate',
        expected_time_sec: 50,
        distractor_diagnosis: {
          '0': 'Confuses AdamW with memory-efficient optimizers like Adafactor',
          '2': 'Conflates mixed-precision training with optimizer weight decay formulation',
          '3': 'Incorrectly assumes LayerNorm bias gradients are unsupported in Adam',
        },
        remediation_hint:
          'In standard Adam, L2 penalty enters the gradient and gets divided by sqrt(v_t); AdamW applies decay directly to weights.',
      },
    },
    {
      id: 'q3',
      pageRef: 'Pages 1–4',
      question:
        'In a `LEFT JOIN orders o ON u.id = o.user_id`, a student adds `AND o.status = \'paid\'` inside the `WHERE` clause instead of the `ON` clause. What happens to users with zero orders?',
      options: [
        'They are preserved with NULL columns for `o.*`',
        'They are duplicated once per distinct status value',
        'They are silently filtered out, turning the query into an effective INNER JOIN',
        'Postgres raises an ambiguous column reference error',
      ],
      correct_index: 2,
      metadata: {
        concept_tag: 'Relational Join Semantics',
        subtopic: 'LEFT JOIN Predicate Placement',
        difficulty_score: 6,
        bloom_level: 'Apply',
        expected_time_sec: 40,
        distractor_diagnosis: {
          '0': 'Overlooks that WHERE executes after the outer join materializes NULL-extended rows',
          '1': 'Confuses predicate filtering with 1-to-many Cartesian expansion',
          '3': 'Misunderstands SQL name resolution scope',
        },
        remediation_hint:
          'Filtering a nullable right-table column in WHERE eliminates NULL-padded rows; move it to the ON clause.',
      },
    },
    {
      id: 'q4',
      pageRef: 'Pages 9–12',
      question:
        'During reverse-mode automatic differentiation of `Y = X @ W` where `X` is `(B, D)` and `W` is `(D, H)`, given upstream gradient `dL/dY` of shape `(B, H)`, what is the exact shape and formula for `dL/dW`?',
      options: [
        'dL/dY @ X of shape (B, D)',
        'X.T @ dL/dY of shape (D, H)',
        'W.T @ dL/dY of shape (H, D)',
        'dL/dY.T @ X.T of shape (H, D)',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'Vectorized Backpropagation',
        subtopic: 'Jacobian Matrix Dimensions',
        difficulty_score: 7,
        bloom_level: 'Apply',
        expected_time_sec: 45,
        distractor_diagnosis: {
          '0': 'Incompatible inner dimensions (B, H) @ (B, D)',
          '2': 'Computes wrong dimensions and ignores input activation X',
          '3': 'Produces transposed gradient (H, D) instead of matching W shape (D, H)',
        },
        remediation_hint:
          'The gradient dL/dW must always match the shape of W (D, H): (D, B) @ (B, H) -> (D, H).',
      },
    },
    {
      id: 'q5',
      pageRef: 'Pages 5–8',
      question:
        'A table has 10M rows where 98% have `archived_at IS NULL`. Which index design minimizes storage and maximizes lookup speed for active-only queries (`WHERE archived_at IS NULL AND org_id = $1`)?',
      options: [
        'Full composite index on (archived_at, org_id)',
        'Partial index on (org_id) WHERE archived_at IS NULL',
        'Hash index on (archived_at)',
        'BRIN index on (org_id) with pages_per_range = 128',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'Partial Index Selectivity',
        subtopic: 'NULL Selectivity Optimization',
        difficulty_score: 7,
        bloom_level: 'Analyze',
        expected_time_sec: 45,
        distractor_diagnosis: {
          '0': 'Stores 98% redundant NULL keys in the B-Tree, bloating index size',
          '2': 'Hash index on low-cardinality archived_at cannot filter org_id efficiently',
          '3': 'BRIN is ineffective when org_id is not physically correlated with heap page order',
        },
        remediation_hint:
          'A partial index excludes archived rows and omits the constant predicate column from the B-Tree key.',
      },
    },
    {
      id: 'q6',
      pageRef: 'Pages 9–12',
      question:
        'When fine-tuning a 7B LLM with QLoRA (4-bit NF4 base weights + BF16 LoRA adapters), why does gradient checkpointing reduce peak VRAM at the cost of ~20–30% extra compute?',
      options: [
        'It offloads optimizer states to CPU NVMe SSDs',
        'It discards intermediate forward activations and recomputes them during the backward pass',
        'It quantizes attention KV caches to INT2 during training',
        'It freezes all layer norms and skips backward pass for attention heads',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'Memory-Compute Tradeoffs',
        subtopic: 'Activation Checkpointing',
        difficulty_score: 6,
        bloom_level: 'Understand',
        expected_time_sec: 35,
        distractor_diagnosis: {
          '0': 'Confuses activation checkpointing with DeepSpeed ZeRO-Offload',
          '2': 'Conflates inference KV cache quantization with training activation memory',
          '3': 'Incorrectly assumes attention heads skip backpropagation',
        },
        remediation_hint:
          'Activation checkpointing trades forward recomputation FLOPs to avoid storing O(L) layer activations in VRAM.',
      },
    },
    {
      id: 'q7',
      pageRef: 'Pages 1–4',
      question:
        'Why can a covering B-Tree index (`INCLUDE (amount)`) still trigger heap fetches in PostgreSQL right after a bulk insert?',
      options: [
        'PostgreSQL B-Trees never store included columns in leaf pages',
        'The Visibility Map has not yet marked all heap pages as all-visible via VACUUM',
        'Covering indexes disable MVCC transaction snapshots',
        'INCLUDE columns force a sequential scan on tables over 1M rows',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'B-Tree Index Cardinality',
        subtopic: 'Index-Only Scans & Visibility Map',
        difficulty_score: 8,
        bloom_level: 'Analyze',
        expected_time_sec: 50,
        distractor_diagnosis: {
          '0': 'Misunderstands INCLUDE leaf payload storage',
          '2': 'MVCC snapshots remain active during index-only scans',
          '3': 'Table size alone does not disable index-only scans',
        },
        remediation_hint:
          'Index-only scans skip heap lookups only when the Visibility Map confirms every tuple on the page is visible to all transactions.',
      },
    },
    {
      id: 'q8',
      pageRef: 'Pages 5–8',
      question:
        'When a query uses `ORDER BY created_at DESC LIMIT 20` on an unindexed timestamp column, why does memory usage spike compared to an indexed scan?',
      options: [
        'The executor performs a top-N heapsort or external disk sort across all matching rows',
        'PostgreSQL converts B-Tree pages into hash buckets',
        'LIMIT 20 disables parallel query workers permanently',
        'Timestamps require 64-byte string comparisons per row',
      ],
      correct_index: 0,
      metadata: {
        concept_tag: 'Query Execution Plans',
        subtopic: 'Top-N Sort vs Index Scan',
        difficulty_score: 6,
        bloom_level: 'Apply',
        expected_time_sec: 40,
        distractor_diagnosis: {
          '1': 'Confuses sort nodes with hash joins',
          '2': 'Parallel workers can still run partial sorts',
          '3': 'Timestamps are fixed 8-byte integers internally',
        },
        remediation_hint:
          'Without an index providing pre-sorted order, the planner must scan and sort all qualifying rows before taking the top 20.',
      },
    },
    {
      id: 'q9',
      pageRef: 'Pages 5–8',
      question:
        'Under `READ COMMITTED` isolation, two concurrent transactions read `balance = 100` and each executes `UPDATE accounts SET balance = balance - 60`. What prevents a lost update?',
      options: [
        'The second transaction automatically aborts with a serialization error',
        'The second transaction waits for the first row lock, then re-evaluates the latest committed row version',
        'MVCC creates two independent balances and merges them later',
        'READ COMMITTED uses table-level exclusive locks on SELECT',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'Concurrency & Isolation',
        subtopic: 'Row Locks & MVCC Re-Evaluation',
        difficulty_score: 7,
        bloom_level: 'Analyze',
        expected_time_sec: 45,
        distractor_diagnosis: {
          '0': 'Serialization errors occur in REPEATABLE READ / SERIALIZABLE, not READ COMMITTED',
          '2': 'MVCC does not merge conflicting numeric updates',
          '3': 'Plain SELECT never acquires table-level exclusive locks',
        },
        remediation_hint:
          'In READ COMMITTED, an UPDATE waits for the row lock and re-reads the newly committed tuple before applying the arithmetic.',
      },
    },
    {
      id: 'q10',
      pageRef: 'Pages 9–12',
      question:
        'Why do Pre-LN Transformers (`x + Attn(LN(x))`) train more stably without long learning-rate warmup compared to Post-LN Transformers (`LN(x + Attn(x))`)?',
      options: [
        'Pre-LN removes all residual connections from the backward pass',
        'Pre-LN preserves an unimpeded identity gradient highway through the residual stream, preventing gradient explosion near output layers',
        'Post-LN forces all attention weights to zero at initialization',
        'Pre-LN halves the parameter count of feed-forward layers',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'Vectorized Backpropagation',
        subtopic: 'Pre-LN vs Post-LN Gradient Flow',
        difficulty_score: 8,
        bloom_level: 'Evaluate',
        expected_time_sec: 50,
        distractor_diagnosis: {
          '0': 'Residual connections are central to Pre-LN',
          '2': 'Attention weights are initialized normally in both',
          '3': 'LayerNorm placement does not change FFN parameter count',
        },
        remediation_hint:
          'In Pre-LN, gradients flow directly through the unnormalized residual path without passing through LayerNorm Jacobians at every block.',
      },
    },
    {
      id: 'q11',
      pageRef: 'Pages 1–4',
      question:
        'Why does wrapping an indexed column in a function (`WHERE LOWER(email) = $1`) bypass a standard B-Tree index on `email`?',
      options: [
        'B-Tree keys store raw `email` bytes, so the planner cannot map `LOWER(email)` ranges unless an expression index exists',
        'PostgreSQL forbids string functions inside WHERE clauses',
        'LOWER() converts B-Tree pages to sequential heap pages',
        'Parameter binding ($1) disables index usage for text columns',
      ],
      correct_index: 0,
      metadata: {
        concept_tag: 'Partial Index Selectivity',
        subtopic: 'Expression Indexes & SARGability',
        difficulty_score: 5,
        bloom_level: 'Apply',
        expected_time_sec: 35,
        distractor_diagnosis: {
          '1': 'String functions are valid in WHERE clauses',
          '2': 'Functions do not alter stored index pages',
          '3': 'Prepared statement parameters work with indexes',
        },
        remediation_hint:
          'Create an expression index `ON users (LOWER(email))` so the B-Tree stores pre-lowercased keys.',
      },
    },
    {
      id: 'q12',
      pageRef: 'Pages 9–12',
      question:
        'During mixed-precision (BF16/FP16) training, why are optimizer master weights and momentum buffers kept in FP32?',
      options: [
        'GPUs cannot multiply FP16 matrices in tensor cores',
        'Small gradient updates (`lr * grad`) underflow to zero in 16-bit mantissas when added to large weights',
        'FP32 weights double the effective batch size automatically',
        'BF16 cannot represent negative numbers',
      ],
      correct_index: 1,
      metadata: {
        concept_tag: 'Memory-Compute Tradeoffs',
        subtopic: 'Mixed-Precision Master Weights',
        difficulty_score: 7,
        bloom_level: 'Analyze',
        expected_time_sec: 45,
        distractor_diagnosis: {
          '0': 'Tensor cores are specifically optimized for 16-bit matrix multiplies',
          '2': 'Precision does not alter batch size',
          '3': 'BF16 is a signed floating-point format',
        },
        remediation_hint:
          '16-bit formats lack mantissa precision for tiny weight updates, so FP32 master copies prevent update underflow.',
      },
    },
  ];

  const questionBank = deduplicateQuestionBank(seedQuestions, materialId);

  return {
    materials: [
      {
        _id: materialId,
        id: materialId,
        title: 'Composite B-Tree Indexing & Neural Optimization Notes',
        subject: 'Database Systems & Scalable AI',
        sourceType: 'pdf',
        pageCount: 12,
        extractedText:
          'Composite B-Tree indexes follow the leftmost prefix rule. Placing high-cardinality columns with equality predicates before range predicates maximizes index selectivity. Partial indexes exclude NULLs to reduce B-Tree bloat. In deep learning, AdamW decouples L2 weight decay from adaptive gradient momentum updates.',
        topicIndex: [
          {
            sectionTitle: 'Leftmost Prefix Rule & Composite Key Ordering',
            pageRef: 'Pages 1–4',
            importance: 'High',
            keyConcepts: ['B-Tree Cardinality', 'Equality vs Range Predicates', 'Index-Only Scans'],
            highlightSnippet:
              'Place equality predicates (status = active) ahead of range predicates (created_at > NOW()) to keep index bounds tight and avoid full index scans.',
          },
          {
            sectionTitle: 'NULL Selectivity & Partial Index Optimization',
            pageRef: 'Pages 5–8',
            importance: 'High',
            keyConcepts: ['Partial Indexes', 'NULL Selectivity', 'Heap Page Correlation'],
            highlightSnippet:
              'When 98% of rows have archived_at IS NULL, a partial index on (org_id) WHERE archived_at IS NULL eliminates redundant index keys.',
          },
          {
            sectionTitle: 'Decoupled Weight Decay (AdamW) & Checkpointing',
            pageRef: 'Pages 9–12',
            importance: 'Core',
            keyConcepts: ['AdamW', 'Second-Moment Variance', 'Activation Checkpointing'],
            highlightSnippet:
              'Standard Adam scales L2 gradients inversely by sqrt(v_t); AdamW applies decay directly to parameters for stronger generalization.',
          },
        ],
        createdAt: new Date().toISOString(),
      },
    ],
    quizzes: [
      {
        _id: quizId,
        id: quizId,
        materialId,
        material_id: materialId,
        title: 'Composite B-Tree Indexing & Neural Optimization Assessment',
        difficulty_target: '5-8/10',
        createdAt: new Date().toISOString(),
        questions: questionBank.slice(0, 6),
      },
    ],
    questionBank,
    studentProgress: {},
    attempts: [],
    flashcards: [
      {
        _id: 'fc-1',
        id: 'fc-1',
        studentId: DEFAULT_STUDENT_ID,
        materialId,
        sourceSection: 'Leftmost Prefix Rule & Composite Key Ordering',
        pageRef: 'Pages 1–4',
        conceptTag: 'B-Tree Index Cardinality',
        frontPrompt: 'What is the optimal column order in a composite B-Tree index for equality + range predicates?',
        backExplanation:
          'Equality predicates go first, followed by range predicates (e.g., (status, created_at)). This satisfies the leftmost prefix rule and bounds the range scan.',
        srsStage: 0,
        masteryLevel: 1,
        nextReviewAt: new Date().toISOString(),
      },
      {
        _id: 'fc-2',
        id: 'fc-2',
        studentId: DEFAULT_STUDENT_ID,
        materialId,
        sourceSection: 'Decoupled Weight Decay (AdamW) & Checkpointing',
        pageRef: 'Pages 9–12',
        conceptTag: 'Decoupled Weight Decay',
        frontPrompt: 'Why does AdamW generalize better than standard Adam with L2 loss regularization?',
        backExplanation:
          'Standard Adam divides L2 gradients by sqrt(v_t), shrinking decay on high-gradient weights; AdamW decouples weight decay directly onto parameters.',
        srsStage: 0,
        masteryLevel: 1,
        nextReviewAt: new Date().toISOString(),
      },
    ],
    savedNotes: [
      {
        _id: 'sn-1',
        id: 'sn-1',
        studentId: DEFAULT_STUDENT_ID,
        title: 'Optimization & Weight Decay Derivation',
        typedText:
          'Weight decay keeps parameters inside a stable hypersphere.\n- [03:15] Gradient descent oscillates in ill-conditioned ravines.\n- [08:42] AdamW decouples L2 decay from adaptive variance.',
        strokesJson: [],
        originContext: {
          sourceType: 'video',
          materialId: 'vid-1',
          title: 'Module 4: Neural Network Optimization & Backpropagation Dynamics',
          startTimestamp: 522,
          startPage: null,
        },
        timestamps: ['03:15', '08:42'],
        createdAt: new Date().toISOString(),
      },
    ],
  };
}

function readFallbackDb() {
  try {
    const raw = safeGetItem(FALLBACK_STORAGE_KEY);
    if (!raw) {
      const seeded = getInitialFallbackDb();
      safeSetItem(FALLBACK_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!parsed.savedNotes) parsed.savedNotes = getInitialFallbackDb().savedNotes;
    if (!parsed.questionBank) parsed.questionBank = getInitialFallbackDb().questionBank;
    if (!parsed.studentProgress) parsed.studentProgress = {};
    return parsed;
  } catch {
    return getInitialFallbackDb();
  }
}

function writeFallbackDb(db) {
  safeSetItem(FALLBACK_STORAGE_KEY, JSON.stringify(db));
}

function readPdfVaultFallback() {
  try {
    const raw = safeGetItem(PDF_VAULT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writePdfVaultFallback(vault) {
  safeSetItem(PDF_VAULT_STORAGE_KEY, JSON.stringify(vault));
}

async function postDbGateway(body) {
  const isGitHubPages =
    typeof window !== 'undefined' && window.location.hostname.includes('github.io');
  if (isGitHubPages || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return null;
  }

  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(4000)
        : undefined;
    const token = ['save_attempt', 'save_material', 'list_course_materials', 'get_pdf_by_material'].includes(body.action) ? getStoredToken() : '';
    const res = await fetch(DB_GATEWAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.configured ? data : null;
  } catch {
    return null;
  }
}

function normalizeQuiz(q, materialsById) {
  const matId = q.materialId || q.material_id;
  const mat = materialsById.get(matId);
  const questions = q.questions || q.questions_json || [];
  return {
    ...q,
    id: q._id || q.id,
    materialId: matId,
    material_id: matId,
    questions,
    questions_json: questions,
    courses_materials: mat || {
      id: matId,
      title: q.title || 'Course Assessment Module',
      subject: 'AI & Systems',
    },
  };
}

function normalizeAttempt(a) {
  return {
    ...a,
    id: a._id || a.id,
    score_pct: a.scorePct ?? a.score_pct ?? 0,
    ai_diagnosis_json: a.analysisReport || a.ai_diagnosis_json || {},
    answers_telemetry_json: a.telemetry || a.answers_telemetry_json || {},
    created_at: a.createdAt || a.created_at,
  };
}

function normalizeFlashcard(f) {
  const srsStage =
    f.srsStage ??
    (typeof f.mastery_level === 'number' ? Math.max(0, f.mastery_level - 1) : 0);
  return {
    ...f,
    id: f._id || f.id,
    materialId: f.materialId || f.material_id || null,
    sourceSection: f.sourceSection || 'Core Concept Review',
    pageRef: f.pageRef || 'Pages 1–3',
    concept_tag: f.conceptTag || f.concept_tag,
    conceptTag: f.conceptTag || f.concept_tag,
    front_prompt: f.frontPrompt || f.front_prompt,
    back_explanation: f.backExplanation || f.back_explanation,
    srsStage,
    mastery_level: f.masteryLevel ?? f.mastery_level ?? srsStage + 1,
    nextReviewAt: f.nextReviewAt || f.next_review_at || new Date().toISOString(),
  };
}

export function getCachedMaterials() {
  const db = readFallbackDb();
  return (db.materials || []).map((m) => ({ ...m, id: m._id || m.id }));
}

export function getCachedQuizzesWithMaterials() {
  const db = readFallbackDb();
  const materialsById = new Map((db.materials || []).map((m) => [m._id || m.id, m]));
  return (db.quizzes || []).map((q) => normalizeQuiz(q, materialsById));
}

function readDedicatedQuizAttempts() {
  try {
    const raw = safeGetItem(QUIZ_ATTEMPTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeDedicatedQuizAttempts(attempts = []) {
  safeSetItem(QUIZ_ATTEMPTS_KEY, JSON.stringify(attempts));
}

function mergeDedupeAttempts(...lists) {
  const map = new Map();
  for (const list of lists) {
    for (const item of list || []) {
      if (!item) continue;
      const key = item.id || item._id || `${item.quizId || 'q'}_${item.createdAt || ''}`;
      if (!map.has(key)) {
        map.set(key, item);
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime()
  );
}

export function getCachedQuizAttempts(studentId = DEFAULT_STUDENT_ID) {
  const db = readFallbackDb();
  const merged = mergeDedupeAttempts(db.attempts || [], readDedicatedQuizAttempts());
  const aliases = studentId ? getStudentAliasIds(studentId) : null;
  return merged
    .filter((a) => !aliases || aliases.has(a.studentId || a.student_id || a.userId || a.user_id || DEFAULT_STUDENT_ID))
    .map(normalizeAttempt);
}

export function getCachedFlashcards(studentId = DEFAULT_STUDENT_ID) {
  const db = readFallbackDb();
  return (db.flashcards || [])
    .filter((f) => (f.studentId || f.student_id) === studentId)
    .map(normalizeFlashcard);
}

export function getCachedSavedNotes(studentId = DEFAULT_STUDENT_ID) {
  const db = readFallbackDb();
  return (db.savedNotes || []).filter((n) => (n.studentId || n.student_id) === studentId);
}

function syncHydratedPlaylistsToLocalStorage(remote) {
  if (typeof window === 'undefined' || !remote) return;
  const hasRemoteCourses = Array.isArray(remote.playlists) && remote.playlists.length > 0;
  if (!hasRemoteCourses) return;

  try {
    const raw = safeGetItem(PLAYLIST_STORAGE_KEY);
    const current = raw ? JSON.parse(raw) : {};
    const nextStore = {
      ...current,
      playlists: remote.playlists,
      ...(Array.isArray(remote.modules) && remote.modules.length > 0
        ? { modules: remote.modules }
        : {}),
      ...(Array.isArray(remote.items) && remote.items.length > 0
        ? { items: remote.items }
        : {}),
      ...(Array.isArray(remote.itemChunks) && remote.itemChunks.length > 0
        ? { itemChunks: remote.itemChunks }
        : {}),
      ...(Array.isArray(remote.enrollments) && remote.enrollments.length > 0
        ? {
            assignments: remote.enrollments.map((e) => ({
              _id: e.id || `${e.courseId}_${e.studentId}`,
              id: e.id || `${e.courseId}_${e.studentId}`,
              playlist_id: e.courseId,
              student_id: e.studentId,
              assigned_by: e.assignedBy || 'teacher',
              assigned_at: e.assignedAt || new Date().toISOString(),
            })),
          }
        : {}),
    };
    safeSetItem(PLAYLIST_STORAGE_KEY, JSON.stringify(nextStore));
    window.dispatchEvent(new CustomEvent('cognira-playlist-updated'));
  } catch {
    // ignore storage errors
  }
}

export async function initHydrateFromDb(studentId = DEFAULT_STUDENT_ID) {
  const remote = await postDbGateway({ action: 'init_hydrate', studentId });
  if (!remote) {
    return {
      source: 'localStorage',
      materials: getCachedMaterials(),
      quizzes: getCachedQuizzesWithMaterials(),
      attempts: getCachedQuizAttempts(studentId),
      flashcards: getCachedFlashcards(studentId),
      savedNotes: getCachedSavedNotes(studentId),
    };
  }

  const db = readFallbackDb();
  if (remote.materials?.length) db.materials = remote.materials;
  if (remote.quizzes?.length) db.quizzes = remote.quizzes;
  if (remote.attempts?.length) {
    db.attempts = mergeDedupeAttempts(
      db.attempts || [],
      readDedicatedQuizAttempts(),
      remote.attempts
    );
    writeDedicatedQuizAttempts(db.attempts);
  }
  if (remote.flashcards?.length) db.flashcards = remote.flashcards;
  if (remote.savedNotes?.length) db.savedNotes = remote.savedNotes;
  writeFallbackDb(db);
  syncHydratedPlaylistsToLocalStorage(remote);

  return {
    source: 'mongodb',
    materials: getCachedMaterials(),
    quizzes: getCachedQuizzesWithMaterials(),
    attempts: getCachedQuizAttempts(studentId),
    flashcards: getCachedFlashcards(studentId),
    savedNotes: getCachedSavedNotes(studentId),
  };
}

export async function saveCourseMaterial({
  documentId = null,
  replaceOriginal = false,
  title,
  subject,
  sourceType = 'pdf',
  pageCount = 1,
  extractedText,
  topicIndex = [],
  pdfBase64 = null,
  pdfBuffer = null,
  htmlContent = null,
  fileName = null,
  mimeType = 'application/pdf',
  fileSize = 0,
  uploadedBy = 'teacher',
  pages = [],
  chunks = [],
  userRole = 'teacher',
  courseId = null,
  playlistId = null,
  moduleId = null,
  lectureId = null,
}) {
  if (userRole !== 'teacher' && !(replaceOriginal && userRole === 'admin')) {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }

  const id = documentId || generateId('mat');
  const resolvedCourseId = courseId || playlistId || null;
  const prior = replaceOriginal ? await getPdfBinaryFromVault(id) : null;
  const normalizedPages = Array.isArray(pages) && pages.length ? pages : prior?.pages || [];
  const scope = { document_id: id, courseId: resolvedCourseId, moduleId, lectureId };
  const sourceChunks = normalizedPages.length && sourceType === 'pdf'
    ? buildSemanticChunks(normalizedPages) : chunks;
  chunks = (sourceChunks || []).map((chunk, index) => normalizeDocumentChunk(chunk, index, scope));
  const resolvedPageCount = Math.max(1, Number(pageCount || normalizedPages.length || 1));
  const record = {
    _id: id,
    id,
    document_id: id,
    filename: fileName || `${title}.pdf`,
    uploaded_by: uploadedBy,
    title,
    subject: subject || 'Course Curriculum',
    sourceType,
    pageCount: resolvedPageCount,
    totalPages: resolvedPageCount,
    storedPageCount: normalizedPages.length,
    fileSize: Number(fileSize || 0),
    chunkCount: chunks.length,
    mimeType,
    courseId: resolvedCourseId,
    playlistId: resolvedCourseId,
    moduleId: moduleId || null,
    lectureId: lectureId || null,
    hasBinary: Boolean(pdfBuffer || pdfBase64 || htmlContent || normalizedPages.length > 0),
    isValid: true,
    extractedText: String(extractedText || '').slice(0, 6000),
    topicIndex,
    createdAt: new Date().toISOString(),
  };

  const db = readFallbackDb();
  db.materials = [record, ...(db.materials || []).filter((m) => (m._id || m.id) !== id)];
  db.libraryPdfs = [record, ...(db.libraryPdfs || []).filter((p) => (p._id || p.id) !== id)];
  if (resolvedCourseId) {
    db.coursePdfs = [record, ...(db.coursePdfs || []).filter((p) => (p._id || p.id) !== id)];
  }
  if (!replaceOriginal || normalizedPages.length) {
    const existingChunks = (db.documentChunks || []).filter((c) => c.document_id !== id);
    db.documentChunks = [...chunks.map((chunk, idx) => ({
      ...chunk, _id: id + '_chunk_' + idx, filename: record.filename, uploaded_by: uploadedBy,
    })), ...existingChunks];
  }
  writeFallbackDb(db);

  let resolvedPdfUrl = null;
  if (pdfBuffer) {
    const cloudRes = await uploadPdfBinaryToCloud(id, pdfBuffer, {
      fileName: record.filename,
      mimeType,
    });
    resolvedPdfUrl = cloudRes?.pdfUrl || null;
    if (resolvedPdfUrl) {
      record.pdfUrl = resolvedPdfUrl;
      const latestDb = readFallbackDb();
      for (const key of ['materials', 'libraryPdfs', 'coursePdfs']) {
        latestDb[key] = (latestDb[key] || []).map((record) =>
          (record.id || record._id) === id ? { ...record, pdfUrl: resolvedPdfUrl } : record);
      }
      writeFallbackDb(latestDb);
    }
  }

  let pdfVaultDoc = null;
  if (pdfBuffer || pdfBase64 || htmlContent || normalizedPages.length > 0) {
    pdfVaultDoc = await savePdfBinaryToVault(id, pdfBuffer, {
      title,
      fileName: record.filename,
      mimeType,
      totalPages: resolvedPageCount,
      storedPageCount: normalizedPages.length,
      pages: normalizedPages,
      chunks: Array.isArray(chunks) ? chunks : [],
      courseId: resolvedCourseId,
      moduleId,
      lectureId,
      pdfUrl: resolvedPdfUrl,
      pdfBase64,
      htmlContent,
      annotationsJson: [],
      isValid: true,
    });
    if (normalizedPages.length > 0) {
      const verified = await idbGetPdfVault(id);
      if (
        !verified ||
        !Array.isArray(verified.pages) ||
        verified.pages.length !== normalizedPages.length ||
        !verified.pages.every((p) => typeof p.text === 'string')
      ) {
        throw new Error(`Post-write IndexedDB verification failed for "${title}".`);
      }
    }
    if (!pdfBase64 || pdfBase64.length < 1_500_000) {
      const vault = readPdfVaultFallback();
      vault[id] = {
        ...pdfVaultDoc,
        pdfBuffer: undefined,
        arrayBuffer: undefined,
        pages: undefined,
        chunks: undefined,
      };
      writePdfVaultFallback(vault);
    }
  }

  // Store the original in Supabase/IndexedDB and send serializable page data to the shared store.
  const remoteVault = pdfVaultDoc && { ...pdfVaultDoc, arrayBuffer: undefined, pdfBuffer: undefined,
    pdfBase64: !resolvedPdfUrl && pdfBase64?.length < 3_000_000 ? pdfBase64 : undefined };
  let remote = await postDbGateway({
    action: 'save_material', material: record, pdfVaultDoc: remoteVault,
    chunks: replaceOriginal && !normalizedPages.length ? null : chunks, userRole,
  });
  if (replaceOriginal && record.pdfUrl) {
    try {
      const token = getStoredToken();
      const response = await fetch('/api/documents/upload', {
        method: 'POST', headers: {
          'Content-Type': 'application/json', 'x-user-role': userRole,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          document_id: id, filename: record.filename, material: record, replaceOriginal: true,
        }),
        signal: AbortSignal.timeout(5000),
      });
      const result = await response.json();
      if (response.ok && result.status === 'uploaded') remote = result;
    } catch {
      // The original stays in the local vault until the remote record can sync.
    }
  }
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('cognira-materials-updated', { detail: { materialId: id } })
    );
  }
  return { data: record, source: remote ? 'mongodb' : 'localStorage' };
}

export function getCachedLibraryPdfs() {
  const db = readFallbackDb();
  return Array.isArray(db.libraryPdfs) && db.libraryPdfs.length > 0
    ? db.libraryPdfs
    : db.materials || [];
}

export function getCachedCoursePdfs(courseId) {
  const db = readFallbackDb();
  const base =
    Array.isArray(db.coursePdfs) && db.coursePdfs.length > 0
      ? db.coursePdfs
      : db.materials || [];
  return courseId
    ? base.filter((m) => (m.courseId || m.playlistId) === courseId)
    : base;
}

const DOCUMENT_DELETIONS_KEY = 'cogniraai_document_deletions_v1';

function getDocumentDeletions() {
  try {
    return JSON.parse(safeGetItem(DOCUMENT_DELETIONS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function getDeletedDocumentIds() {
  return new Set(Object.keys(getDocumentDeletions()));
}

const documentReferenceFields = ['materialId', 'material_id', 'documentId', 'document_id'];
function purgeCachedDocuments(ids) {
  const db = readFallbackDb();
  for (const key of ['materials', 'libraryPdfs', 'coursePdfs']) {
    db[key] = (db[key] || []).filter((record) => !documentIds(record).some((id) => ids.has(id)));
  }
  for (const key of ['documentChunks', 'quizzes', 'questionBank', 'flashcards']) {
    db[key] = (db[key] || []).filter((record) =>
      !documentReferenceFields.some((field) => ids.has(String(record[field] ?? '').trim())));
  }
  writeFallbackDb(db);
}

export function applySyncedDocumentDeletions(ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  const deletions = getDocumentDeletions();
  const newlyDeleted = new Set(ids.filter((id) => !Object.hasOwn(deletions, id)));
  if (!newlyDeleted.size) return;
  for (const id of newlyDeleted) deletions[id] = '';
  safeSetItem(DOCUMENT_DELETIONS_KEY, JSON.stringify(deletions));
  purgeCachedDocuments(newlyDeleted);
  const vault = readPdfVaultFallback();
  for (const id of newlyDeleted) {
    delete vault[id];
    void idbDeletePdfVault(id);
  }
  writePdfVaultFallback(vault);
  window.dispatchEvent(new Event('cognira-materials-updated'));
}

const documentDeletesInFlight = new Map();
function syncDocumentDeletion(targetId, userRole) {
  if (documentDeletesInFlight.has(targetId)) return documentDeletesInFlight.get(targetId);
  const request = (async () => {
    try {
      const token = getStoredToken();
      const res = await fetch(`/api/documents/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
        headers: { 'x-user-role': userRole, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        signal: AbortSignal.timeout(5000),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok || result?.status !== 'deleted') {
        throw new Error(result?.error || (result?.configured === false
          ? 'Document sync is unavailable.' : `Document server did not confirm deletion (HTTP ${res.status}).`));
      }
      applySyncedDocumentDeletions(result.deleted_ids);
      const latest = getDocumentDeletions();
      for (const id of Object.keys(latest)) if (latest[id] === targetId) latest[id] = '';
      safeSetItem(DOCUMENT_DELETIONS_KEY, JSON.stringify(latest));
      return { remoteSynced: true };
    } catch (error) {
      return { remoteSynced: false, syncError: error.message || 'Document sync failed.' };
    }
  })().finally(() => documentDeletesInFlight.delete(targetId));
  documentDeletesInFlight.set(targetId, request);
  return request;
}

export function retryDocumentDeletions(userRole) {
  if (userRole !== 'teacher' && userRole !== 'admin') return Promise.resolve([]);
  return Promise.all([...new Set(Object.values(getDocumentDeletions()).filter(Boolean))]
    .map((id) => syncDocumentDeletion(id, userRole)));
}

export async function deleteDocumentCascade({ documentId, userRole = 'teacher' }) {
  if (userRole !== 'teacher' && userRole !== 'admin') {
    return { error: 'Forbidden: Teacher role required.', status: 403 };
  }
  const targetId = String(documentId ?? '').trim();
  if (!targetId) return { error: 'Missing document ID.', status: 400 };

  const db = readFallbackDb();
  let playlist;
  try {
    playlist = JSON.parse(safeGetItem(PLAYLIST_STORAGE_KEY) || 'null');
  } catch {
    // The deletion can still proceed when the cached playlist is unreadable.
  }
  const ids = expandDocumentIds(new Set([targetId]), [
    ...(db.materials || []), ...(db.libraryPdfs || []), ...(db.coursePdfs || []),
    ...(playlist?.items || []).flatMap(lessonDocumentRecords),
  ]);
  const deletions = getDocumentDeletions();
  for (const id of ids) deletions[id] = targetId;
  if (!safeSetItem(DOCUMENT_DELETIONS_KEY, JSON.stringify(deletions))) {
    return { error: 'Could not save the deletion locally. Free browser storage and try again.', status: 500 };
  }
  const chunksRemoved = (db.documentChunks || []).filter((chunk) => ids.has(String(chunk.document_id))).length;
  purgeCachedDocuments(ids);

  const vault = readPdfVaultFallback();
  for (const id of ids) delete vault[id];
  writePdfVaultFallback(vault);
  if (playlist) safeSetItem(PLAYLIST_STORAGE_KEY, JSON.stringify(stripDocumentReferences(playlist, ids)));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cognira-materials-updated', { detail: { documentId: targetId } }));
    window.dispatchEvent(new Event('cognira-playlist-updated'));
  }
  const [sync] = await Promise.all([
    syncDocumentDeletion(targetId, userRole),
    Promise.all([...ids].map((id) => idbDeletePdfVault(id))),
  ]);
  return { status: 'deleted', document_id: targetId, chunks_removed: chunksRemoved, ...sync };
}

export async function uploadPdfBinaryToCloud(pdfId, arrayBuffer, meta = {}) {
  if (!pdfId || !arrayBuffer) return { pdfUrl: meta.pdfUrl || null };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { pdfUrl: meta.pdfUrl || null };
  }

  const r2Endpoint =
    meta.cloudUploadUrl ||
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_R2_UPLOAD_URL) ||
    '';
  const supaUrl =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_URL) || '';
  const supaKey =
    (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SUPABASE_ANON_KEY) || '';

  if (r2Endpoint) {
    try {
      const res = await fetch(
        `${r2Endpoint.replace(/\/$/, '')}/${encodeURIComponent(pdfId)}.pdf`,
        {
          method: 'PUT',
          headers: { 'Content-Type': meta.mimeType || 'application/pdf' },
          body: arrayBuffer,
        }
      );
      if (res.ok) {
        const data = await res.json().catch(() => null);
        return { pdfUrl: data?.pdfUrl || data?.url || res.url };
      }
    } catch {
      // ignore and fall through
    }
  }

  if (supaUrl && supaKey) {
    try {
      const cleanBase = supaUrl.replace(/\/$/, '');
      const objectPath = `${encodeURIComponent(pdfId)}.pdf`;
      const res = await fetch(`${cleanBase}/storage/v1/object/course-pdfs/${objectPath}`, {
        method: 'POST',
        headers: {
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
          'Content-Type': meta.mimeType || 'application/pdf',
          'x-upsert': 'true',
        },
        body: arrayBuffer,
      });
      if (res.ok) {
        return {
          pdfUrl: `${cleanBase}/storage/v1/object/public/course-pdfs/${objectPath}`,
        };
      }
    } catch {
      // ignore and fall through
    }
  }

  return { pdfUrl: meta.pdfUrl || null };
}

export async function savePdfBinaryToVault(pdfId, arrayBuffer, meta = {}) {
  if (!pdfId) return null;
  const record = {
    _id: meta._id || generateId('vault'),
    pdfId,
    materialId: pdfId,
    title: meta.title || meta.fileName || 'Course PDF',
    fileName: meta.fileName || `${meta.title || 'Course'}.pdf`,
    mimeType: meta.mimeType || 'application/pdf',
    totalPages: Math.max(1, Number(meta.totalPages || 1)),
    courseId: meta.courseId || null,
    moduleId: meta.moduleId || null,
    lectureId: meta.lectureId || null,
    ...(meta.pdfUrl ? { pdfUrl: meta.pdfUrl } : {}),
    ...(arrayBuffer ? { arrayBuffer, pdfBuffer: arrayBuffer } : {}),
    ...(meta.pdfBase64 ? { pdfBase64: meta.pdfBase64 } : {}),
    ...(meta.htmlContent ? { htmlContent: meta.htmlContent } : {}),
    ...(Array.isArray(meta.pages)
      ? { pages: meta.pages, storedPageCount: meta.pages.length }
      : {}),
    ...(Array.isArray(meta.chunks) ? { chunks: meta.chunks } : {}),
    ...(meta.isValid !== undefined ? { isValid: meta.isValid } : {}),
    annotationsJson: Array.isArray(meta.annotationsJson) ? meta.annotationsJson : [],
    createdAt: meta.createdAt || new Date().toISOString(),
  };
  await idbPutPdfVault(pdfId, record);
  return record;
}

export async function getPdfBinaryFromVault(pdfId) {
  if (!pdfId) return null;
  const idbDoc = await idbGetPdfVault(pdfId);
  if (idbDoc) return idbDoc;
  const vault = readPdfVaultFallback();
  return vault[pdfId] || idbDoc || null;
}

export async function getOrFetchPdfBinary(pdfId, pdfUrlFallback = null, meta = {}) {
  if (!pdfId) return null;
  const local = await getPdfBinaryFromVault(pdfId);
  if (
    local &&
    (local.arrayBuffer || local.pdfBuffer || local.pdfBase64 || local.htmlContent)
  ) {
    return { record: local, source: 'indexeddb' };
  }

  const mat = getCachedMaterials().find((m) => (m.id || m._id) === pdfId);
  const remoteUrl = pdfUrlFallback || local?.pdfUrl || mat?.pdfUrl || null;
  if (!remoteUrl) {
    const shared = await getPdfByMaterial(pdfId);
    return { record: shared || local || null, source: shared ? 'shared' : 'none' };
  }

  const res = await fetch(remoteUrl);
  if (!res.ok) {
    throw new Error(`Failed to download PDF (${res.status})`);
  }
  const arrayBuffer = await res.arrayBuffer();
  const cached = await savePdfBinaryToVault(pdfId, arrayBuffer, {
    ...local,
    ...meta,
    title: meta.title || local?.title || mat?.title || 'Course PDF',
    totalPages: meta.totalPages || local?.totalPages || mat?.pageCount || 1,
    pdfUrl: remoteUrl,
  });
  return { record: cached, source: 'cloud_cached' };
}

export async function hydrateCourseMaterials(courseIds) {
  if (!courseIds.length) return [];
  const remote = await postDbGateway({ action: 'list_course_materials', courseIds });
  if (!Array.isArray(remote?.materials)) return [];
  const db = readFallbackDb();
  const deleted = getDeletedDocumentIds();
  const incoming = new Map(remote.materials.filter((record) => !deleted.has(String(record.id || record._id)))
    .map((record) => [record.id || record._id, record]));
  for (const key of ['materials', 'libraryPdfs', 'coursePdfs']) {
    db[key] = [...(db[key] || []).filter((record) => !incoming.has(record.id || record._id)), ...incoming.values()];
  }
  writeFallbackDb(db);
  return remote.materials;
}

export async function getPdfByMaterial(materialId) {
  if (!materialId) return null;
  const idbDoc = await idbGetPdfVault(materialId);
  if (idbDoc?.arrayBuffer || idbDoc?.pdfBuffer || idbDoc?.pdfBase64 || idbDoc?.htmlContent) return idbDoc;

  const remote = await postDbGateway({ action: 'get_pdf_by_material', materialId });
  if (remote?.found && remote.pdfVault) {
    await idbPutPdfVault(materialId, remote.pdfVault);
    return remote.pdfVault;
  }
  const localVault = readPdfVaultFallback();
  return idbDoc || localVault[materialId] || null;
}

export async function savePdfAnnotations(materialId, annotationsJson) {
  if (!materialId) return;
  const existingIdb = await idbGetPdfVault(materialId);
  const vault = readPdfVaultFallback();
  const base = existingIdb || vault[materialId] || { materialId };
  const updated = {
    ...base,
    annotationsJson,
    updatedAt: new Date().toISOString(),
  };
  await idbPutPdfVault(materialId, updated);
  vault[materialId] = { ...updated, pdfBuffer: undefined };
  writePdfVaultFallback(vault);

  await postDbGateway({
    action: 'save_pdf_annotations',
    materialId,
    annotationsJson,
  });
}

export async function listQuizzesWithMaterials() {
  const hydrated = await initHydrateFromDb(DEFAULT_STUDENT_ID);
  return { data: hydrated.quizzes, source: hydrated.source };
}

export async function saveQuiz({ materialId, title, difficultyTarget = '5-8/10', questions }) {
  const id = generateId('quiz');
  const record = {
    _id: id,
    id,
    materialId,
    material_id: materialId,
    title: title || 'Course Assessment',
    difficulty_target: difficultyTarget,
    questions: questions || [],
    createdAt: new Date().toISOString(),
  };

  const db = readFallbackDb();
  db.quizzes = [record, ...(db.quizzes || [])];
  writeFallbackDb(db);

  const remote = await postDbGateway({ action: 'save_quiz', quiz: record });
  return { data: record, source: remote ? 'mongodb' : 'localStorage' };
}

export async function saveQuizAttempt({
  studentId = DEFAULT_STUDENT_ID,
  quizId,
  materialId = null,
  playlistId = null,
  answersTelemetry,
  scorePct,
  aiDiagnosis,
  weakTopics = [],
  review = {},
}) {
  const id = generateId('att');
  const record = {
    _id: id,
    id,
    studentId,
    quizId,
    materialId,
    ...(playlistId ? { playlistId } : {}),
    scorePct,
    review,
    telemetry: answersTelemetry || {},
    analysisReport: aiDiagnosis || {},
    weakTopics: Array.isArray(weakTopics) ? weakTopics : [],
    createdAt: new Date().toISOString(),
  };

  const db = readFallbackDb();
  db.attempts = mergeDedupeAttempts([record], db.attempts || [], readDedicatedQuizAttempts());
  writeFallbackDb(db);
  writeDedicatedQuizAttempts(db.attempts);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cognira-quiz-telemetry-updated'));
  }

  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const remote = isOffline ? null : await postDbGateway({ action: 'save_attempt', attempt: record });
  if (!remote) {
    enqueueOfflineMutation({
      type: 'quiz_attempt',
      dedupeKey: `quiz_attempt:${id}`,
      payload: { action: 'save_attempt', attempt: record },
      endpoint: DB_GATEWAY_URL,
    });
  }
  return { data: normalizeAttempt(record), source: remote ? 'mongodb' : 'localStorage' };
}

export async function listQuizAttempts(studentId = DEFAULT_STUDENT_ID) {
  return { data: getCachedQuizAttempts(studentId), source: 'localStorage' };
}

export async function saveFlashcards(cards) {
  if (!cards || cards.length === 0) return { data: [], source: 'localStorage' };

  const records = cards
    .map((c) => {
      const id = c.id || generateId('fc');
      const topic =
        String(c.topicTitle || c.conceptTag || c.concept_tag || 'Key Topic').trim() ||
        'Key Topic';
      const prompt =
        String(c.frontPrompt || c.front_prompt || c.question || '').trim() ||
        `Explain the core principles of ${topic}.`;
      const answer =
        String(c.backExplanation || c.back_explanation || c.answer || '').trim() ||
        (Array.isArray(c.summaryPoints) && c.summaryPoints.length > 0
          ? c.summaryPoints.join(' ')
          : `Review the key invariants of ${topic}.`);

      return {
        _id: id,
        id,
        studentId: c.studentId || DEFAULT_STUDENT_ID,
        playlistId: c.playlistId || c.courseId || null,
        materialId: c.materialId || null,
        topicTitle: topic,
        conceptTag: topic,
        concept_tag: topic,
        summaryPoints: Array.isArray(c.summaryPoints) ? c.summaryPoints.filter(Boolean) : [],
        frontPrompt: prompt,
        front_prompt: prompt,
        question: prompt,
        backExplanation: answer,
        back_explanation: answer,
        answer,
        srsStage: Number(c.srsStage ?? 0),
        masteryLevel: Number(c.masteryLevel ?? 1),
        nextReviewAt: c.nextReviewAt || new Date().toISOString(),
      };
    })
    .filter((r) => Boolean(r.frontPrompt && r.backExplanation));

  const db = readFallbackDb();
  db.flashcards = [...records, ...(db.flashcards || [])];
  writeFallbackDb(db);

  const remote = await postDbGateway({ action: 'save_flashcards', flashcards: records });
  return { data: records.map(normalizeFlashcard), source: remote ? 'mongodb' : 'localStorage' };
}

export function buildTopicWiseFlashcardsFromQuestions({
  questions = [],
  materialId = null,
  courseId = null,
  studentId = DEFAULT_STUDENT_ID,
  fallbackTitle = 'Course Topic',
}) {
  const grouped = new Map();
  for (const q of Array.isArray(questions) ? questions : []) {
    const rawConcept =
      q.metadata?.concept_tag || q.conceptTag || fallbackTitle || 'Topic Summary';
    const topicTitle =
      String(rawConcept).replace(/\s*\(Pages?\s*[\d–-]+\)/gi, '').trim() || 'Topic Summary';
    const existing = grouped.get(topicTitle) || {
      topicTitle,
      questions: [],
      points: [],
    };
    if (q.question) existing.questions.push(q.question);
    const ans =
      q.options?.[q.correctIndex ?? q.correct_index ?? 1] ||
      q.metadata?.remediation_hint ||
      q.explanation;
    if (ans) existing.points.push(String(ans).trim());
    grouped.set(topicTitle, existing);
  }

  return Array.from(grouped.values()).map((grp, idx) => {
    const uniquePoints = Array.from(new Set(grp.points)).slice(0, 5);
    const front = grp.questions[0] || `What are the core takeaways for ${grp.topicTitle}?`;
    const back =
      uniquePoints[0] || `Master the key architectural trade-offs in ${grp.topicTitle}.`;
    return {
      id: `fc-topic-${materialId || 'mat'}-${idx}-${Date.now()}`,
      studentId,
      playlistId: courseId,
      materialId,
      topicTitle: grp.topicTitle,
      conceptTag: grp.topicTitle,
      summaryPoints: uniquePoints,
      frontPrompt: front,
      backExplanation: back,
      srsStage: 0,
      nextReviewAt: new Date().toISOString(),
    };
  });
}

export async function listFlashcards(studentId = DEFAULT_STUDENT_ID) {
  return { data: getCachedFlashcards(studentId), source: 'localStorage' };
}

export async function updateFlashcardSrs(cardId, outcome) {
  const db = readFallbackDb();
  let updatedRecord = null;

  db.flashcards = (db.flashcards || []).map((c) => {
    if ((c._id || c.id) !== cardId) return c;
    const currentStage = c.srsStage ?? 0;
    let nextStage = 0;
    let nextReviewMs = Date.now();

    if (outcome === 'got_it') {
      nextStage = Math.min(3, currentStage + 1);
      const days = SRS_INTERVAL_DAYS[nextStage] || 30;
      nextReviewMs = Date.now() + days * 24 * 3600 * 1000;
    } else {
      nextStage = 0;
      nextReviewMs = Date.now();
    }

    const nextReviewAt = new Date(nextReviewMs).toISOString();
    updatedRecord = {
      ...c,
      srsStage: nextStage,
      masteryLevel: nextStage + 1,
      nextReviewAt,
    };
    return updatedRecord;
  });

  writeFallbackDb(db);

  if (updatedRecord) {
    await postDbGateway({
      action: 'update_flashcard_srs',
      cardId,
      srsStage: updatedRecord.srsStage,
      masteryLevel: updatedRecord.masteryLevel,
      nextReviewAt: updatedRecord.nextReviewAt,
    });
  }

  return {
    data: updatedRecord ? normalizeFlashcard(updatedRecord) : null,
    source: 'localStorage',
  };
}

export function simulateSrsTimeJump(days, studentId = DEFAULT_STUDENT_ID) {
  const db = readFallbackDb();
  const shiftMs = days * 24 * 3600 * 1000;
  db.flashcards = (db.flashcards || []).map((c) => {
    if ((c.studentId || c.student_id) !== studentId) return c;
    const currentDue = new Date(c.nextReviewAt || Date.now()).getTime();
    return {
      ...c,
      nextReviewAt: new Date(currentDue - shiftMs).toISOString(),
    };
  });
  writeFallbackDb(db);
  return getCachedFlashcards(studentId);
}

export function getQuestionBankCount(materialId) {
  const db = readFallbackDb();
  return (db.questionBank || []).filter((q) => q.materialId === materialId).length;
}

export function getQuestionBank(materialId) {
  const db = readFallbackDb();
  const bankItems = (db.questionBank || []).filter((q) => q.materialId === materialId);
  if (bankItems.length > 0) return bankItems;
  const quiz = (db.quizzes || []).find(
    (q) => q.materialId === materialId || q.material_id === materialId
  );
  return Array.isArray(quiz?.questions_json)
    ? quiz.questions_json
    : Array.isArray(quiz?.questions)
    ? quiz.questions
    : [];
}

export async function updatePublishedQuizAndMaterial({
  quizId,
  materialId,
  title,
  description = '',
  linkedCourseId = '',
  questions = null,
}) {
  const cleanTitle = String(title || '').trim();
  const db = readFallbackDb();

  if (materialId) {
    db.materials = (db.materials || []).map((m) =>
      m._id === materialId || m.id === materialId
        ? {
            ...m,
            title: cleanTitle || m.title,
            description: description ?? m.description,
            linkedCourseId: linkedCourseId ?? m.linkedCourseId,
          }
        : m
    );
  }

  db.quizzes = (db.quizzes || []).map((qz) => {
    const matches =
      (quizId && (qz.id === quizId || qz._id === quizId)) ||
      (materialId && (qz.materialId === materialId || qz.material_id === materialId));
    if (!matches) return qz;
    return {
      ...qz,
      title: cleanTitle || qz.title,
      description: description ?? qz.description,
      linkedCourseId: linkedCourseId ?? qz.linkedCourseId,
      courses_materials: qz.courses_materials
        ? {
            ...qz.courses_materials,
            title: cleanTitle || qz.courses_materials.title,
            description: description ?? qz.courses_materials.description,
          }
        : qz.courses_materials,
      ...(Array.isArray(questions) ? { questions, questions_json: questions } : {}),
    };
  });

  if (Array.isArray(questions) && materialId) {
    const others = (db.questionBank || []).filter((q) => q.materialId !== materialId);
    const updatedForMat = questions.map((q, idx) => ({
      ...q,
      id: q.id || `mcq-${materialId}-${idx}`,
      materialId,
      options: Array.isArray(q.options) ? q.options.slice(0, 4) : ['', '', '', ''],
      correctIndex: Number(q.correctIndex ?? 0),
    }));
    db.questionBank = [...updatedForMat, ...others];
  }

  writeFallbackDb(db);

  await postDbGateway({
    action: 'update_published_quiz',
    quizId,
    materialId,
    title: cleanTitle,
    description,
    linkedCourseId,
    questions,
  });

  return {
    ok: true,
    quizzes: db.quizzes,
    materials: db.materials,
  };
}

export async function renameUploadedPdf({ materialId, newTitle }) {
  const cleanTitle = String(newTitle || '').trim();
  if (!materialId || !cleanTitle) return { ok: false };

  const res = await updatePublishedQuizAndMaterial({
    materialId,
    title: cleanTitle,
  });

  try {
    const raw = safeGetItem(PLAYLIST_STORAGE_KEY);
    if (raw) {
      const store = JSON.parse(raw);
      store.items = (store.items || []).map((it) => {
        const nextPdfs = (Array.isArray(it.attachedPdfs) ? it.attachedPdfs : []).map((p) =>
          p.id === materialId ? { ...p, title: cleanTitle } : p
        );
        const matchesDirect = it.attached_pdf_id === materialId;
        return {
          ...it,
          ...(nextPdfs.length > 0 ? { attachedPdfs: nextPdfs } : {}),
          ...(matchesDirect ? { attached_pdf_title: cleanTitle } : {}),
        };
      });
      safeSetItem(PLAYLIST_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // ignore
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cognira-playlist-updated'));
  }

  return res;
}

export function getPublishedQuizAnalytics({ materialId, quizId }) {
  const db = readFallbackDb();
  const attempts = (db.attempts || []).filter(
    (a) =>
      (quizId && a.quizId === quizId) ||
      (materialId && (a.materialId === materialId || a.material_id === materialId))
  );
  const totalAttempts = attempts.length;
  if (totalAttempts === 0) {
    return {
      totalAttempts: 0,
      averageScore: null,
      passRatePct: null,
      highestConfusionQuestions: [],
    };
  }
  const scores = attempts.map((a) => Math.round(Number(a.scorePercentage ?? 0)));
  const averageScore = Math.round(scores.reduce((s, v) => s + v, 0) / totalAttempts);
  const passCount = scores.filter((s) => s > 60).length;
  const passRatePct = Math.round((passCount / totalAttempts) * 100);

  const confusionCounts = {};
  for (const att of attempts) {
    for (const wt of att.weakTopics || []) {
      confusionCounts[wt] = (confusionCounts[wt] || 0) + 1;
    }
  }
  const highestConfusionQuestions = Object.entries(confusionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([topic, count]) => ({ topic, count }));

  return {
    totalAttempts,
    averageScore,
    passRatePct,
    highestConfusionQuestions,
  };
}

export async function saveQuestionBank(materialId, rawQuestions = []) {
  const deduped = deduplicateQuestionBank(rawQuestions, materialId);
  const db = readFallbackDb();
  const existingForMat = (db.questionBank || []).filter((q) => q.materialId === materialId);
  const existingHashes = new Set(existingForMat.map((q) => q.questionHash));
  const fresh = deduped.filter((q) => !existingHashes.has(q.questionHash));

  db.questionBank = [...fresh, ...(db.questionBank || [])];
  writeFallbackDb(db);

  const remote = await postDbGateway({
    action: 'save_question_bank',
    materialId,
    questions: deduped,
  });

  const totalBankCount = remote?.totalBankCount ?? getQuestionBankCount(materialId);
  return {
    insertedCount: remote?.insertedCount ?? fresh.length,
    totalBankCount,
    source: remote ? 'mongodb' : 'localStorage',
  };
}

export async function drawUniqueTest({ studentId = DEFAULT_STUDENT_ID, materialId }) {
  const remote = await postDbGateway({
    action: 'draw_unique_test',
    studentId,
    materialId,
  });

  if (remote?.selectedQuestions?.length > 0) {
    return {
      selectedQuestions: remote.selectedQuestions,
      newlyServedIds: remote.newlyServedIds || [],
      bankRecycled: Boolean(remote.bankRecycled),
      totalBankCount: remote.totalBankCount || remote.selectedQuestions.length,
      source: 'mongodb',
    };
  }

  const db = readFallbackDb();
  const bank = (db.questionBank || []).filter((q) => q.materialId === materialId);
  const progress = db.studentProgress?.[studentId] || {
    seenQuestionIds: [],
    weakQuestionIds: [],
  };

  const { selectedQuestions, newlyServedIds, bankRecycled } = drawStratifiedSixQuestions({
    bank,
    seenQuestionIds: progress.seenQuestionIds || [],
    weakQuestionIds: progress.weakQuestionIds || [],
    count: 6,
  });

  const updatedSeen = Array.from(
    new Set([...(progress.seenQuestionIds || []), ...newlyServedIds])
  );
  db.studentProgress = {
    ...(db.studentProgress || {}),
    [studentId]: {
      ...progress,
      seenQuestionIds: updatedSeen,
    },
  };
  writeFallbackDb(db);

  return {
    selectedQuestions,
    newlyServedIds,
    bankRecycled,
    totalBankCount: bank.length,
    source: 'localStorage',
  };
}

export async function recordWeakQuestions(studentId = DEFAULT_STUDENT_ID, weakQuestionIds = []) {
  if (!weakQuestionIds || weakQuestionIds.length === 0) return;
  const db = readFallbackDb();
  const progress = db.studentProgress?.[studentId] || {
    seenQuestionIds: [],
    weakQuestionIds: [],
  };
  db.studentProgress = {
    ...(db.studentProgress || {}),
    [studentId]: {
      ...progress,
      weakQuestionIds: Array.from(
        new Set([...(progress.weakQuestionIds || []), ...weakQuestionIds])
      ),
    },
  };
  writeFallbackDb(db);
  await postDbGateway({ action: 'record_weak_questions', studentId, weakQuestionIds });
}

export async function saveLinkedNote({
  studentId = DEFAULT_STUDENT_ID,
  title,
  typedText,
  strokesJson = [],
  originContext,
  timestamps = [],
}) {
  const id = generateId('sn');
  const record = {
    _id: id,
    id,
    studentId,
    title: title || originContext?.title || 'Study Note',
    typedText: typedText || '',
    strokesJson,
    originContext: originContext || null,
    timestamps,
    createdAt: new Date().toISOString(),
  };

  const db = readFallbackDb();
  db.savedNotes = [record, ...(db.savedNotes || [])];
  writeFallbackDb(db);

  const remote = await postDbGateway({ action: 'save_saved_note', note: record });
  return { data: record, source: remote ? 'mongodb' : 'localStorage' };
}

function mergeUniqueReplies(existingReplies = [], incomingReplies = []) {
  const map = new Map();
  const addReply = (rep) => {
    if (!rep || typeof rep !== 'object') return;
    const key =
      rep.id ||
      `${String(rep.senderRole || 'teacher')}::${String(rep.text || '').trim()}::${String(
        rep.createdAt || ''
      )}`;
    if (!map.has(key)) {
      map.set(key, rep);
    }
  };
  (Array.isArray(existingReplies) ? existingReplies : []).forEach(addReply);
  (Array.isArray(incomingReplies) ? incomingReplies : []).forEach(addReply);
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );
}

const DOUBT_STATUS_RANK = { open: 1, answered: 2, resolved: 3 };

function mergeDoubtRecords(primary, duplicate) {
  const pTime = new Date(primary.createdAt || 0).getTime();
  const dTime = new Date(duplicate.createdAt || 0).getTime();
  const earliest = dTime > 0 && (pTime === 0 || dTime < pTime) ? duplicate : primary;
  const other = earliest === primary ? duplicate : primary;

  const mergedReplies = mergeUniqueReplies(earliest.replies, other.replies);
  const pRank = DOUBT_STATUS_RANK[earliest.status] || 1;
  const oRank = DOUBT_STATUS_RANK[other.status] || 1;
  let status = oRank > pRank ? other.status : earliest.status || 'open';
  if (mergedReplies.length > 0 && status === 'open') {
    status = 'answered';
  }

  const eUpdated = new Date(earliest.updatedAt || earliest.createdAt || 0).getTime();
  const oUpdated = new Date(other.updatedAt || other.createdAt || 0).getTime();

  return {
    ...other,
    ...earliest,
    studentCode: earliest.studentCode || other.studentCode || '',
    studentName: earliest.studentName || other.studentName || 'Student',
    lectureId: earliest.lectureId || other.lectureId || '',
    lectureTitle: earliest.lectureTitle || other.lectureTitle || '',
    status,
    replies: mergedReplies,
    updatedAt:
      oUpdated > eUpdated ? other.updatedAt : earliest.updatedAt || earliest.createdAt,
  };
}

export function dedupeDoubts(doubtsList) {
  if (!Array.isArray(doubtsList) || doubtsList.length === 0) return [];

  const byId = new Map();
  const withoutId = [];
  for (const item of doubtsList) {
    if (!item || typeof item !== 'object') continue;
    const id = item.id || item._id;
    if (!id) {
      withoutId.push(item);
      continue;
    }
    if (byId.has(id)) {
      byId.set(id, mergeDoubtRecords(byId.get(id), item));
    } else {
      byId.set(id, {
        ...item,
        replies: mergeUniqueReplies(item.replies, []),
      });
    }
  }

  const byFingerprint = new Map();
  for (const item of [...byId.values(), ...withoutId]) {
    const role = String(item.senderRole || 'student').trim().toLowerCase();
    const actor = String(item.studentId || item.studentCode || item.senderName || 'anon')
      .trim()
      .toLowerCase();
    const cid = String(item.courseId || 'general').trim().toLowerCase();
    const lid = String(item.lectureId || '').trim().toLowerCase();
    const body = String(item.questionText ?? item.question ?? item.text ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    const fingerprint = `${role}::${actor}::${cid}::${lid}::${body}`;

    if (byFingerprint.has(fingerprint)) {
      byFingerprint.set(fingerprint, mergeDoubtRecords(byFingerprint.get(fingerprint), item));
    } else {
      byFingerprint.set(fingerprint, item);
    }
  }

  return Array.from(byFingerprint.values());
}

export function cleanStoredDoubtKeys(
  keys = [
    'cognira_doubts',
    'cognira_course_doubts',
    'cogniraai_doubt_threads',
    'cogniraai_doubt_messages',
  ]
) {
  for (const key of keys) {
    try {
      const raw = safeGetItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      const cleaned = dedupeDoubts(parsed);
      if (cleaned.length !== parsed.length) {
        safeSetItem(key, JSON.stringify(cleaned));
      }
    } catch {
      // ignore storage errors
    }
  }
}

export async function syncUserToCloud(userRecord) {
  if (!userRecord || !userRecord.email) return { ok: false, error: 'Invalid user record.' };
  try {
    const res = await fetch(DB_GATEWAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'upsert_user',
        user: {
          ...userRecord,
          email: String(userRecord.email).trim().toLowerCase(),
        },
      }),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (!contentType.includes('application/json')) return { ok: false, fallback: true };
    const data = await res.json();
    return { ok: Boolean(data?.saved || data?.ok), ...data };
  } catch {
    return { ok: false, fallback: true };
  }
}

export async function fetchCloudUsers() {
  try {
    const res = await fetch(DB_GATEWAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get_users' }),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (!contentType.includes('application/json')) return [];
    const data = await res.json();
    return Array.isArray(data?.users) ? data.users : [];
  } catch {
    return [];
  }
}

export async function findCloudUserByEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  try {
    const res = await fetch(DB_GATEWAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'find_user_by_email', email: cleanEmail }),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = await res.json();
    return data?.user || null;
  } catch {
    return null;
  }
}
