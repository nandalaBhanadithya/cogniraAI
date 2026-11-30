// src/services/dbClient.js
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY || '';
const FALLBACK_STORAGE_KEY = 'cogniar_db_fallback';
export const DEFAULT_STUDENT_ID = 'student-alex-liu-2026';

let supabase = null;
if (SUPABASE_URL && SUPABASE_ANON_KEY) {
  try {
    supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: {
        fetch: (url, options = {}) =>
          fetch(url, {
            ...options,
            signal:
              options.signal ||
              (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                ? AbortSignal.timeout(1200)
                : undefined),
          }),
      },
    });
  } catch {
    supabase = null;
  }
}

export function isSupabaseConfigured() {
  return Boolean(supabase);
}

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// Pre-seeded realistic 5-8/10 complexity data for instant executive demo
function getInitialFallbackDb() {
  const materialId = '11111111-1111-4111-8111-111111111101';
  const quizId = '22222222-2222-4222-8222-222222222201';

  return {
    courses_materials: [
      {
        id: materialId,
        title: 'Composite B-Tree Indexing & Neural Optimization Notes',
        subject: 'Database Systems & Scalable AI',
        extracted_text:
          'Composite B-Tree indexes follow the leftmost prefix rule. Placing high-cardinality columns with equality predicates before range predicates maximizes index selectivity. NULL selectivity must be accounted for in partial indexes. In deep learning, AdamW decouples L2 weight decay from adaptive gradient momentum updates.',
        chapters_json: [
          { time: '00:00', title: 'Leftmost Prefix Rule & Composite Key Ordering' },
          { time: '04:15', title: 'Selectivity, Cardinality & NULL Handling' },
          { time: '08:42', title: 'Decoupled Weight Decay (AdamW) vs L2 Regularization' },
        ],
        created_at: new Date().toISOString(),
      },
    ],
    quizzes: [
      {
        id: quizId,
        material_id: materialId,
        difficulty_target: '5-8/10',
        created_at: new Date().toISOString(),
        questions_json: [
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
                '0': 'Confuses full table/index scan with leftmost prefix match when leading column is omitted',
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
                '0': 'Confuses AdamW with memory-efficient optimizers like Adafactor or 8-bit Adam',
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
                'Filtering a nullable right-table column in WHERE eliminates NULL-padded rows; move it to the ON clause to preserve unmatched left rows.',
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
    quiz_attempts: [],
    flashcards: [
      {
        id: 'fc-1',
        student_id: DEFAULT_STUDENT_ID,
        material_id: materialId,
        concept_tag: 'B-Tree Index Cardinality',
        front_prompt: 'What is the optimal column order in a composite B-Tree index for equality + range predicates?',
        back_explanation:
          'Equality predicates go first, followed by range predicates (e.g., (status, created_at)). This satisfies the leftmost prefix rule and bounds the range scan.',
        mastery_level: 2,
        next_review_at: new Date().toISOString(),
      },
      {
        id: 'fc-2',
        student_id: DEFAULT_STUDENT_ID,
        material_id: materialId,
        concept_tag: 'Vectorized Backpropagation',
        front_prompt: 'Given Y = X @ W with X:(B,D), W:(D,H), and dL/dY:(B,H), what is dL/dW?',
        back_explanation: 'dL/dW = X.T @ dL/dY, resulting in shape (D, H) matching W.',
        mastery_level: 1,
        next_review_at: new Date().toISOString(),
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
    return JSON.parse(raw);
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

// --- Materials ---
export async function saveCourseMaterial({ title, subject, extractedText, chapters }) {
  const record = {
    id: generateId('mat'),
    title,
    subject: subject || 'Computer Science & AI',
    extracted_text: extractedText,
    chapters_json: chapters || [],
    created_at: new Date().toISOString(),
  };

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('courses_materials')
        .insert([record])
        .select()
        .single();
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through to localStorage
    }
  }

  const db = readFallbackDb();
  db.courses_materials = [record, ...(db.courses_materials || [])];
  writeFallbackDb(db);
  return { data: record, source: 'localStorage' };
}

export async function listCourseMaterials() {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('courses_materials')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through
    }
  }
  const db = readFallbackDb();
  return { data: db.courses_materials || [], source: 'localStorage' };
}

// --- Synchronous LocalStorage Cache Getters (Frame-1 Hydrate-First) ---
export function getCachedQuizzesWithMaterials() {
  const db = readFallbackDb();
  const materialsById = new Map((db.courses_materials || []).map((m) => [m.id, m]));
  return (db.quizzes || []).map((q) => ({
    ...q,
    courses_materials: materialsById.get(q.material_id) || {
      id: q.material_id,
      title: 'Course Assessment Module',
      subject: 'AI & Systems',
    },
  }));
}

export function getCachedQuizAttempts(studentId = DEFAULT_STUDENT_ID) {
  const db = readFallbackDb();
  return (db.quiz_attempts || []).filter((a) => a.student_id === studentId);
}

export function getCachedFlashcards(studentId = DEFAULT_STUDENT_ID) {
  const db = readFallbackDb();
  return (db.flashcards || []).filter((f) => f.student_id === studentId);
}

// --- Quizzes ---
export async function saveQuiz({ materialId, difficultyTarget = '5-8/10', questions }) {
  const record = {
    id: generateId('quiz'),
    material_id: materialId,
    difficulty_target: difficultyTarget,
    questions_json: questions || [],
    created_at: new Date().toISOString(),
  };

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('quizzes')
        .insert([record])
        .select()
        .single();
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through
    }
  }

  const db = readFallbackDb();
  db.quizzes = [record, ...(db.quizzes || [])];
  writeFallbackDb(db);
  return { data: record, source: 'localStorage' };
}

export async function listQuizzesWithMaterials() {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('quizzes')
        .select('*, courses_materials(id, title, subject)')
        .order('created_at', { ascending: false });
      if (!error && data) {
        const db = readFallbackDb();
        db.quizzes = data;
        writeFallbackDb(db);
        return { data, source: 'supabase' };
      }
    } catch {
      // fall through
    }
  }

  return { data: getCachedQuizzesWithMaterials(), source: 'localStorage' };
}

// --- Quiz Attempts ---
export async function saveQuizAttempt({
  studentId = DEFAULT_STUDENT_ID,
  quizId,
  answersTelemetry,
  scorePct,
  aiDiagnosis,
}) {
  const record = {
    id: generateId('att'),
    student_id: studentId,
    quiz_id: quizId,
    answers_telemetry_json: answersTelemetry || {},
    score_pct: scorePct,
    ai_diagnosis_json: aiDiagnosis || {},
    created_at: new Date().toISOString(),
  };

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('quiz_attempts')
        .insert([record])
        .select()
        .single();
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through
    }
  }

  const db = readFallbackDb();
  db.quiz_attempts = [record, ...(db.quiz_attempts || [])];
  writeFallbackDb(db);
  return { data: record, source: 'localStorage' };
}

export async function listQuizAttempts(studentId = DEFAULT_STUDENT_ID) {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('quiz_attempts')
        .select('*')
        .eq('student_id', studentId)
        .order('created_at', { ascending: false });
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through
    }
  }

  const db = readFallbackDb();
  const filtered = (db.quiz_attempts || []).filter((a) => a.student_id === studentId);
  return { data: filtered, source: 'localStorage' };
}

// --- Flashcards ---
export async function saveFlashcards(cards) {
  if (!cards || cards.length === 0) return { data: [], source: 'localStorage' };

  const records = cards.map((c) => ({
    id: generateId('fc'),
    student_id: c.studentId || DEFAULT_STUDENT_ID,
    material_id: c.materialId || null,
    concept_tag: c.conceptTag,
    front_prompt: c.frontPrompt,
    back_explanation: c.backExplanation,
    mastery_level: c.masteryLevel || 1,
    next_review_at: new Date().toISOString(),
  }));

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('flashcards')
        .insert(records)
        .select();
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through
    }
  }

  const db = readFallbackDb();
  db.flashcards = [...records, ...(db.flashcards || [])];
  writeFallbackDb(db);
  return { data: records, source: 'localStorage' };
}

export async function listFlashcards(studentId = DEFAULT_STUDENT_ID) {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('flashcards')
        .select('*')
        .eq('student_id', studentId)
        .order('next_review_at', { ascending: true });
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through
    }
  }

  const db = readFallbackDb();
  const filtered = (db.flashcards || []).filter((f) => f.student_id === studentId);
  return { data: filtered, source: 'localStorage' };
}

export async function updateFlashcardMastery(cardId, nextLevel) {
  const clamped = Math.max(1, Math.min(5, nextLevel));
  const hoursOffset = clamped * 12;
  const nextReviewAt = new Date(Date.now() + hoursOffset * 3600 * 1000).toISOString();

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('flashcards')
        .update({ mastery_level: clamped, next_review_at: nextReviewAt })
        .eq('id', cardId)
        .select()
        .single();
      if (!error && data) return { data, source: 'supabase' };
    } catch {
      // fall through
    }
  }

  const db = readFallbackDb();
  db.flashcards = (db.flashcards || []).map((c) =>
    c.id === cardId ? { ...c, mastery_level: clamped, next_review_at: nextReviewAt } : c
  );
  writeFallbackDb(db);
  return {
    data: db.flashcards.find((c) => c.id === cardId),
    source: 'localStorage',
  };
}
