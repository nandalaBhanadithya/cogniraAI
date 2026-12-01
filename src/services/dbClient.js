// src/services/dbClient.js
const DB_GATEWAY_URL = '/.netlify/functions/db-gateway';
const FALLBACK_STORAGE_KEY = 'cogniraai_db_fallback_v2';
const PDF_VAULT_STORAGE_KEY = 'cogniraai_pdf_vault_v1';
export const DEFAULT_STUDENT_ID = 'student-alex-liu-2026';

export const SRS_INTERVAL_DAYS = {
  1: 4,
  2: 7,
  3: 30,
};

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getInitialFallbackDb() {
  const materialId = 'mat-btree-adamw-001';
  const quizId = 'quiz-btree-adamw-001';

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
        questions: [
          {
            id: 'q1',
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
        ],
      },
    ],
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
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (!raw) {
      const seeded = getInitialFallbackDb();
      localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!parsed.savedNotes) parsed.savedNotes = getInitialFallbackDb().savedNotes;
    return parsed;
  } catch {
    return getInitialFallbackDb();
  }
}

function writeFallbackDb(db) {
  try {
    localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore quota errors
  }
}

function readPdfVaultFallback() {
  try {
    const raw = localStorage.getItem(PDF_VAULT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writePdfVaultFallback(vault) {
  try {
    localStorage.setItem(PDF_VAULT_STORAGE_KEY, JSON.stringify(vault));
  } catch {
    // ignore quota errors for large binary PDFs in localStorage
  }
}

async function postDbGateway(body) {
  const isGitHubPages =
    typeof window !== 'undefined' && window.location.hostname.includes('github.io');
  if (isGitHubPages || navigator.onLine === false) return null;

  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(3000)
        : undefined;
    const res = await fetch(DB_GATEWAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
  const srsStage = f.srsStage ?? (typeof f.mastery_level === 'number' ? Math.max(0, f.mastery_level - 1) : 0);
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

// --- Synchronous LocalStorage Cache Getters (Frame-1 Hydrate-First) ---
export function getCachedMaterials() {
  const db = readFallbackDb();
  return (db.materials || []).map((m) => ({ ...m, id: m._id || m.id }));
}

export function getCachedQuizzesWithMaterials() {
  const db = readFallbackDb();
  const materialsById = new Map((db.materials || []).map((m) => [m._id || m.id, m]));
  return (db.quizzes || []).map((q) => normalizeQuiz(q, materialsById));
}

export function getCachedQuizAttempts(studentId = DEFAULT_STUDENT_ID) {
  const db = readFallbackDb();
  return (db.attempts || [])
    .filter((a) => (a.studentId || a.student_id) === studentId)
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

// --- Asynchronous MongoDB Hydration ---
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
  if (remote.attempts?.length) db.attempts = remote.attempts;
  if (remote.flashcards?.length) db.flashcards = remote.flashcards;
  if (remote.savedNotes?.length) db.savedNotes = remote.savedNotes;
  writeFallbackDb(db);

  return {
    source: 'mongodb',
    materials: getCachedMaterials(),
    quizzes: getCachedQuizzesWithMaterials(),
    attempts: getCachedQuizAttempts(studentId),
    flashcards: getCachedFlashcards(studentId),
    savedNotes: getCachedSavedNotes(studentId),
  };
}

// --- Materials & PDF Vault ---
export async function saveCourseMaterial({
  title,
  subject,
  sourceType = 'pdf',
  pageCount = 1,
  extractedText,
  topicIndex = [],
  pdfBase64 = null,
  fileName = null,
  mimeType = 'application/pdf',
}) {
  const id = generateId('mat');
  const record = {
    _id: id,
    id,
    title,
    subject: subject || 'Course Curriculum',
    sourceType,
    pageCount,
    extractedText,
    topicIndex,
    createdAt: new Date().toISOString(),
  };

  const db = readFallbackDb();
  db.materials = [record, ...(db.materials || [])];
  writeFallbackDb(db);

  let pdfVaultDoc = null;
  if (pdfBase64) {
    pdfVaultDoc = {
      _id: generateId('vault'),
      materialId: id,
      fileName: fileName || `${title}.pdf`,
      mimeType,
      pdfBase64,
      annotationsJson: [],
      createdAt: new Date().toISOString(),
    };
    const vault = readPdfVaultFallback();
    vault[id] = pdfVaultDoc;
    writePdfVaultFallback(vault);
  }

  const remote = await postDbGateway({
    action: 'save_material',
    material: record,
    pdfVaultDoc,
  });
  return { data: record, source: remote ? 'mongodb' : 'localStorage' };
}

export async function getPdfByMaterial(materialId) {
  if (!materialId) return null;
  const remote = await postDbGateway({ action: 'get_pdf_by_material', materialId });
  if (remote?.found && remote.pdfVault) {
    const vault = readPdfVaultFallback();
    vault[materialId] = remote.pdfVault;
    writePdfVaultFallback(vault);
    return remote.pdfVault;
  }
  const localVault = readPdfVaultFallback();
  return localVault[materialId] || null;
}

export async function savePdfAnnotations(materialId, annotationsJson) {
  if (!materialId) return;
  const vault = readPdfVaultFallback();
  vault[materialId] = {
    ...(vault[materialId] || { materialId }),
    annotationsJson,
    updatedAt: new Date().toISOString(),
  };
  writePdfVaultFallback(vault);

  await postDbGateway({
    action: 'save_pdf_annotations',
    materialId,
    annotationsJson,
  });
}

// --- Quizzes & Attempts ---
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
  answersTelemetry,
  scorePct,
  aiDiagnosis,
}) {
  const id = generateId('att');
  const record = {
    _id: id,
    id,
    studentId,
    quizId,
    materialId,
    scorePct,
    telemetry: answersTelemetry || {},
    analysisReport: aiDiagnosis || {},
    createdAt: new Date().toISOString(),
  };

  const db = readFallbackDb();
  db.attempts = [record, ...(db.attempts || [])];
  writeFallbackDb(db);

  const remote = await postDbGateway({ action: 'save_attempt', attempt: record });
  return { data: normalizeAttempt(record), source: remote ? 'mongodb' : 'localStorage' };
}

export async function listQuizAttempts(studentId = DEFAULT_STUDENT_ID) {
  return { data: getCachedQuizAttempts(studentId), source: 'localStorage' };
}

// --- Flashcards & 4-7-30 Spaced Repetition ---
export async function saveFlashcards(cards) {
  if (!cards || cards.length === 0) return { data: [], source: 'localStorage' };

  const records = cards.map((c) => {
    const id = generateId('fc');
    return {
      _id: id,
      id,
      studentId: c.studentId || DEFAULT_STUDENT_ID,
      materialId: c.materialId || null,
      sourceSection: c.sourceSection || 'Core Concept Review',
      pageRef: c.pageRef || 'Pages 1–3',
      conceptTag: c.conceptTag,
      frontPrompt: c.frontPrompt,
      backExplanation: c.backExplanation,
      srsStage: 0,
      masteryLevel: 1,
      nextReviewAt: new Date().toISOString(),
    };
  });

  const db = readFallbackDb();
  db.flashcards = [...records, ...(db.flashcards || [])];
  writeFallbackDb(db);

  const remote = await postDbGateway({ action: 'save_flashcards', flashcards: records });
  return { data: records.map(normalizeFlashcard), source: remote ? 'mongodb' : 'localStorage' };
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
      // 'need_review' resets to stage 0 (due immediately)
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

// Demo helper: simulates advancing time by N days so matured hidden flashcards resurface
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

// --- Saved Notes (Linked to Source Video Timestamp or PDF Page) ---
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
