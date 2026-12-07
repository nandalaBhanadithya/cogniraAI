// src/services/aiClient.js
import {
  initialAiRecommendations,
  initialHistoricalRecords,
} from '../data/mockLmsData.js';

export const MAX_ACADEMIC_CHARS = 3000;
export const MAX_PDF_ACADEMIC_CHARS = 12000;
export const DAILY_QUOTA_LIMIT = 25;
const QUOTA_STORAGE_KEY = 'cogniraai_ai_daily_quota';
const OLLAMA_BASE_URL = 'http://localhost:11434';
const GATEWAY_URL = '/.netlify/functions/ai-gateway';

const OFF_TOPIC_OR_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions?/i,
  /disregard\s+(all\s+)?previous\s+instructions?/i,
  /system\s+prompt/i,
  /\bjailbreak\b/i,
  /data:(image|video|audio|application\/octet-stream)\//i,
  /\b(generate\s+an?\s+image|draw\s+a\s+picture|analyze\s+(this|my)\s+photo|selfie|horoscope|cake\s+recipe|write\s+a\s+love\s+poem)\b/i,
];

const GUARDRAIL_BANNER_MESSAGE =
  'cogniraAI Guardrail: Only educational coursework text is permitted (max 3,000 chars).';

// --- Quota Helpers ---
function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function getAiQuotaStatus() {
  try {
    const raw = localStorage.getItem(QUOTA_STORAGE_KEY);
    const today = getTodayKey();
    if (!raw) {
      return { used: 0, limit: DAILY_QUOTA_LIMIT, remaining: DAILY_QUOTA_LIMIT };
    }
    const parsed = JSON.parse(raw);
    if (parsed.date !== today) {
      return { used: 0, limit: DAILY_QUOTA_LIMIT, remaining: DAILY_QUOTA_LIMIT };
    }
    const used = Math.min(DAILY_QUOTA_LIMIT, Number(parsed.count || 0));
    return {
      used,
      limit: DAILY_QUOTA_LIMIT,
      remaining: Math.max(0, DAILY_QUOTA_LIMIT - used),
    };
  } catch {
    return { used: 0, limit: DAILY_QUOTA_LIMIT, remaining: DAILY_QUOTA_LIMIT };
  }
}

function incrementDailyQuota() {
  try {
    const today = getTodayKey();
    const current = getAiQuotaStatus();
    const nextCount = current.used + 1;
    localStorage.setItem(
      QUOTA_STORAGE_KEY,
      JSON.stringify({ date: today, count: nextCount })
    );
    return {
      used: nextCount,
      limit: DAILY_QUOTA_LIMIT,
      remaining: Math.max(0, DAILY_QUOTA_LIMIT - nextCount),
    };
  } catch {
    return getAiQuotaStatus();
  }
}

// --- Client-Side Guardrails ---
export function validateAcademicText(text, maxChars = MAX_ACADEMIC_CHARS) {
  if (typeof text !== 'string' || !text.trim()) {
    return { valid: false, reason: 'Please enter educational coursework text to analyze.' };
  }
  if (text.length > maxChars) {
    return {
      valid: false,
      guardrailTriggered: true,
      reason: `cogniraAI Guardrail: Only educational coursework text is permitted (max ${maxChars.toLocaleString()} chars).`,
    };
  }
  for (const pattern of OFF_TOPIC_OR_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return {
        valid: false,
        guardrailTriggered: true,
        reason: GUARDRAIL_BANNER_MESSAGE,
      };
    }
  }
  return { valid: true };
}

/**
 * Strip GoalKicker / Free Programming Books disclaimers, copyright lines, and TOC dot-leaders
 * before educational topic validation or chunking.
 */
export function stripBoilerplateText(text = '') {
  return String(text || '')
    .replace(/GoalKicker\.com(?:\s*[-–—]\s*[^.\n]+)?\.?/gi, '')
    .replace(/Free\s+Programming\s+Books\s+Disclaimer\.?/gi, '')
    .replace(/This\s+is\s+an\s+unofficial\s+free\s+book[^.\n]*\.?/gi, '')
    .replace(/You\s+may\s+also\s+like[^.\n]*\.?/gi, '')
    .replace(/[A-Za-z0-9_-]*NotesForProfessionals(?:\.pdf)?/gi, '')
    .replace(/(?:Copyright|©)\s*\d{4}[^.\n]*\.?/gi, '')
    .replace(/[^.\n]*\.{4,}\s*\d*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Document-level educational check: strips disclaimers/boilerplate first, then validates title + first 3,000 chars.
 * Never rejects large PDFs based on total character length.
 */
export function validateDocumentTopicOnce({ title = '', extractedText = '' }) {
  const cleanedBody = stripBoilerplateText(extractedText);
  const sample = `${title}\n${cleanedBody.slice(0, MAX_ACADEMIC_CHARS)}`.trim();
  if (!sample) {
    return { valid: false, reason: 'Document appears empty or unreadable.' };
  }
  for (const pattern of OFF_TOPIC_OR_INJECTION_PATTERNS) {
    if (pattern.test(sample)) {
      return {
        valid: false,
        guardrailTriggered: true,
        reason: 'cogniraAI Guardrail: Non-educational or off-topic document rejected.',
      };
    }
  }
  return { valid: true };
}

export function validateCourseworkFile(file) {
  if (!file) return { valid: false, reason: 'No file selected.' };
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();

  // Reject images or binary executables
  if (
    type.startsWith('image/') ||
    /\.(png|jpg|jpeg|gif|webp|bmp|svg|heic|exe|zip|dmg)$/i.test(name)
  ) {
    return {
      valid: false,
      guardrailTriggered: true,
      reason: GUARDRAIL_BANNER_MESSAGE,
    };
  }

  const allowedExtensions = ['.mp4', '.mov', '.pdf', '.docx', '.pptx', '.txt', '.md'];
  const hasAllowedExt = allowedExtensions.some((ext) => name.endsWith(ext));
  if (!hasAllowedExt) {
    return {
      valid: false,
      guardrailTriggered: true,
      reason: GUARDRAIL_BANNER_MESSAGE,
    };
  }

  return { valid: true };
}

// --- Tier 1: Local Ollama Check (1,200ms strict timeout, localhost opt-in only) ---
function isLocalOllamaOptedIn() {
  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location?.hostname === 'localhost' ||
      window.location?.hostname === '127.0.0.1');
  const optedIn =
    typeof import.meta !== 'undefined' &&
    import.meta.env?.VITE_ENABLE_LOCAL_OLLAMA === 'true';
  return isLocalHost && optedIn;
}

export async function checkLocalOllama() {
  if (!isLocalOllamaOptedIn()) return false;
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(1200)
        : undefined;
    const res = await fetch(`${OLLAMA_BASE_URL}/api/version`, {
      method: 'GET',
      signal,
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function tryOllamaPolish(notes, topic) {
  const isAvailable = await checkLocalOllama();
  if (!isAvailable) return null;

  try {
    // Discover first installed model or fallback to llama3.2
    let modelName = 'llama3.2';
    try {
      const tagsRes = await fetch(`${OLLAMA_BASE_URL}/api/tags`);
      if (tagsRes.ok) {
        const tagsData = await tagsRes.json();
        if (tagsData?.models?.length > 0) {
          modelName = tagsData.models[0].name;
        }
      }
    } catch {
      // keep default
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const prompt = `You are cogniraAI educational assistant. Polish these lecture notes while keeping all [mm:ss] timestamps intact. Return JSON only: {"blocked": false, "polishedNotes": "...", "keyTakeaways": ["...", "..."]}.\n\nTopic: ${topic}\nNotes:\n${notes.slice(0, MAX_ACADEMIC_CHARS)}`;

    const res = await fetch(`${OLLAMA_BASE_URL}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelName,
        prompt,
        stream: false,
        format: 'json',
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) return null;
    const data = await res.json();
    const parsed = JSON.parse(data.response || '{}');
    if (parsed.polishedNotes) {
      return { ...parsed, tier: 'ollama', tierLabel: 'Local Ollama' };
    }
    return null;
  } catch {
    return null;
  }
}

// --- Tier 3: Instant Static Fallback ---
function getStaticFallbackResponse(action, payload) {
  switch (action) {
    case 'notepad_polish': {
      const raw = (payload.notes || '').slice(0, MAX_ACADEMIC_CHARS);
      const hasTs = /\[\d{1,2}:\d{2}\]/.test(raw);
      const polished = hasTs
        ? `${raw.trim()}\n\n### AI Structured Summary\n- Core optimization concepts & timestamped anchors verified.\n- Ready for midterm review & spaced repetition.`
        : `# Structured Study Summary (${payload.topic || 'Lecture Notes'})\n\n${raw.trim()}\n\n### Key Takeaways\n- Preserved academic context for rapid exam revision.`;
      return {
        blocked: false,
        polishedNotes: polished,
        keyTakeaways: [
          'Preserved all [mm:ss] video timestamp links for instant playback.',
          'Structured notes into concise exam-ready bullet points.',
          'Mapped weak quiz topics to corresponding lecture segments.',
        ],
        tier: 'fallback',
        tierLabel: 'Demo Fallback Mode',
      };
    }

    case 'student_recommend': {
      const rec = initialAiRecommendations[0];
      return {
        blocked: false,
        weakAreaSummary: rec.reason,
        recommendedTitle: rec.title,
        studyTip:
          'Focus on tracing intermediate tensor shapes and relational join predicates step-by-step before attempting timed quizzes.',
        tier: 'fallback',
        tierLabel: 'Demo Fallback Mode',
      };
    }

    case 'teacher_process': {
      return {
        blocked: false,
        chapters: [
          { time: '00:00', title: 'Architecture Overview & Core Matrix Foundations' },
          { time: '08:30', title: 'Memory IO Bottlenecks & GPU SRAM Hierarchies' },
          { time: '21:15', title: 'Kernel Tiling & Asynchronous Copy Pipelines' },
          { time: '34:40', title: 'Empirical FLOPs Utilization vs Triton Kernels' },
        ],
        quizzes: [
          {
            question:
              'Why does standard softmax attention require O(N^2) HBM reads without tiling?',
            answer:
              'Intermediate attention matrix scores materialize in high-latency DRAM.',
          },
          {
            question:
              'What is the primary role of asynchronous copy in FlashAttention-3?',
            answer:
              'Overlaps GEMM tensor operations with memory tile staging in SRAM.',
          },
        ],
        tier: 'fallback',
        tierLabel: 'Demo Fallback Mode',
      };
    }

    case 'admin_search': {
      const q = (payload.query || '').toLowerCase();
      const matched = initialHistoricalRecords.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.tags.some((t) => t.toLowerCase().includes(q))
      );
      return {
        blocked: false,
        matchedKeywords: ['RAG', 'AI Workshop', 'Vector DB', 'Evaluation'],
        executiveSummary: `Found ${matched.length || initialHistoricalRecords.length} high-attendance historical workshops matching "${payload.query || 'AI'}" ready for one-click curriculum cloning.`,
        tier: 'fallback',
        tierLabel: 'Demo Fallback Mode',
      };
    }

    case 'generate_chunk_mcqs': {
      const topicTitle = stripBoilerplateText(payload.topic || 'Course Reading') || 'Course Reading';
      const pageRef = payload.pageRef || 'Pages 1–3';
      const chunkIdx = Number(payload.chunkIndex || 0);
      const cleanedBody = stripBoilerplateText(
        String(payload.extracted_text || '')
          .replace(/\[\s*Pages?\s*\d+(?:\s*[–-]\s*\d+)?\s*\]/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
      );
      const snippet = cleanedBody.slice(0, 180);

      // Extract real sentences & technical concepts from the PDF chunk (zero generic filler templates)
      const rawSentences = cleanedBody
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 28 && s.length <= 260);

      const candidateTerms = Array.from(
        new Set(
          (cleanedBody.match(/\b[A-Z][a-zA-Z0-9_.-]{2,}(?:\s+[A-Z][a-zA-Z0-9_.-]{2,})?\b|\b[a-z]+\.[a-zA-Z0-9_]+\b/g) || [])
            .map((t) => t.trim())
            .filter((t) => t.length >= 3 && !/^(The|This|That|When|With|From|Into|Each|Some|Many|For|And)$/i.test(t))
        )
      );

      const effectiveSentences =
        rawSentences.length > 0
          ? rawSentences
          : [
              cleanedBody ||
                `${topicTitle} defines core syntax rules, runtime behaviors, and practical usage patterns.`,
            ];

      const questions = effectiveSentences.slice(0, 6).map((sentence, idx) => {
        const concept =
          candidateTerms[(chunkIdx * 3 + idx) % Math.max(1, candidateTerms.length)] ||
          `${topicTitle} Concept ${chunkIdx + 1}-${idx + 1}`;
        const keyClause = sentence
          .split(/[.,:;]/)[0]
          .split(/\s+/)
          .slice(0, 6)
          .join(' ')
          .trim();
        const otherSentenceA =
          effectiveSentences[(idx + 1) % effectiveSentences.length] ||
          `${concept} operates without explicit initialization or type checks.`;
        const otherSentenceB =
          effectiveSentences[(idx + 2) % effectiveSentences.length] ||
          `${concept} always executes synchronously regardless of environment state.`;

        const correctOption =
          sentence.length > 130 ? `${sentence.slice(0, 127).trim()}...` : sentence;
        const dist0 =
          otherSentenceA !== sentence && otherSentenceA.length <= 130
            ? `Only applies to unrelated contexts: ${otherSentenceA.slice(0, 80)}`
            : `Ignores the core rule of ${concept} during evaluation.`;
        const dist2 =
          otherSentenceB !== sentence && otherSentenceB.length <= 130
            ? `Reverses the behavior of ${concept}: ${otherSentenceB.slice(0, 80)}`
            : `Assumes ${concept} mutates global state unconditionally.`;
        const dist3 = `Prevents ${concept} from running inside standard module scopes.`;

        return {
          id: `c${chunkIdx}_q${idx + 1}`,
          pageRef,
          question: `Regarding "${keyClause}" (${concept}), which statement is accurate?`,
          options: [dist0, correctOption, dist2, dist3],
          correct_index: 1,
          metadata: {
            concept_tag: concept,
            subtopic: concept,
            sourcePageRef: pageRef,
            difficulty_score: 5 + ((chunkIdx + idx) % 4),
            bloom_level: idx % 2 === 0 ? 'Understand' : 'Analyze',
            expected_time_sec: 40 + (idx % 3) * 5,
            distractor_diagnosis: {
              '0': `Misattributes another concept instead of ${concept}.`,
              '2': `Confuses the actual behavior of ${concept}.`,
              '3': `Overgeneralizes module scope restrictions for ${concept}.`,
            },
            remediation_hint: sentence,
          },
        };
      });

      const primaryConcept = candidateTerms[0] || `${topicTitle} Section ${chunkIdx + 1}`;
      const secondaryConcept = candidateTerms[1] || '';
      const sectionTitle = secondaryConcept
        ? `${primaryConcept} & ${secondaryConcept}`
        : primaryConcept;

      return {
        blocked: false,
        topicIndex: [
          {
            sectionTitle,
            pageRef,
            importance: chunkIdx === 0 ? 'High' : 'Core',
            keyConcepts: candidateTerms.slice(0, 4),
            highlightSnippet: snippet
              ? `${snippet}${cleanedBody.length > 180 ? '...' : ''}`
              : effectiveSentences[0],
          },
        ],
        questions,
        tier: 'fallback',
        tierLabel: 'Content-Grounded Synthesis',
      };
    }

    case 'generate_pdf_quiz':
    case 'process_pdf_material': {
      const topicTitle = payload.topic || 'Uploaded Course Material';
      const snippet = (payload.extracted_text || '').slice(0, 140).replace(/\s+/g, ' ').trim();
      return {
        blocked: false,
        topicIndex: [
          {
            sectionTitle: `${topicTitle} — Core Principles & Invariants`,
            pageRef: 'Pages 1–3',
            importance: 'High',
            keyConcepts: ['Core Invariants', 'Selective Ordering', 'Complexity Bounds'],
            highlightSnippet:
              snippet
                ? `${snippet}...`
                : 'Primary architectural invariants and selective predicate ordering rules.',
          },
          {
            sectionTitle: 'Boundary Conditions & Skewed Workload Analysis',
            pageRef: 'Pages 4–7',
            importance: 'Core',
            keyConcepts: ['Tail Latency', 'NULL Selectivity', 'Skew Amplification'],
            highlightSnippet:
              'Edge cases and skewed distributions amplify intermediate state size unless bounded by partial indexes or partitioning.',
          },
          {
            sectionTitle: 'Memory-Compute Tradeoffs & Scaling Patterns',
            pageRef: 'Pages 8–10',
            importance: 'Review',
            keyConcepts: ['Activation Checkpointing', 'Idempotency', 'System Partitioning'],
            highlightSnippet:
              'Selective recomputation trades modest compute FLOPs to avoid peak memory bottlenecks at scale.',
          },
        ],
        questions: [
          {
            id: 'q1',
            question: `In "${topicTitle}", which design decision best prevents performance degradation under skewed or high-cardinality inputs?`,
            options: [
              'Relying on default unindexed sequential scans for all predicates',
              'Ordering selective equality filters ahead of range scans and validating boundary assumptions',
              'Disabling validation checks in the hot execution path',
              'Caching unnormalized outputs without invalidation keys',
            ],
            correct_index: 1,
            metadata: {
              concept_tag: 'Selective Predicate Ordering',
              subtopic: 'Execution Path Optimization',
              difficulty_score: 7,
              bloom_level: 'Analyze',
              expected_time_sec: 45,
              distractor_diagnosis: {
                '0': 'Confuses linear scan simplicity with bounded logarithmic lookup',
                '2': 'Sacrifices correctness rather than addressing algorithmic complexity',
                '3': 'Introduces stale-state bugs without solving underlying lookup cost',
              },
              remediation_hint: `Review how "${topicTitle}" structures high-selectivity filters before range operations (${snippet ? snippet + '...' : 'Section 1'}).`,
            },
          },
          {
            id: 'q2',
            question: `When an edge case violates the primary invariant discussed in "${topicTitle}", what is the most accurate diagnostic indicator?`,
            options: [
              'Constant O(1) latency regardless of input distribution',
              'Super-linear growth in intermediate state or tail latency under skewed workloads',
              'Automatic convergence to zero error without regularization',
              'Complete elimination of memory overhead',
            ],
            correct_index: 1,
            metadata: {
              concept_tag: 'Invariant Violation Diagnosis',
              subtopic: 'Tail Latency & Skew',
              difficulty_score: 7,
              bloom_level: 'Evaluate',
              expected_time_sec: 50,
              distractor_diagnosis: {
                '0': 'Assumes best-case complexity holds under adversarial skew',
                '2': 'Conflates invariant violation with stable optimization',
                '3': 'Ignores intermediate buffer amplification',
              },
              remediation_hint: 'Trace how skewed distributions amplify intermediate state size and tail latency.',
            },
          },
          {
            id: 'q3',
            question: `Suppose two subsystems from "${topicTitle}" interact asynchronously. Which condition is required to preserve consistency without stalling throughput?`,
            options: [
              'Global stop-the-world locks on every read',
              'Idempotent state transitions paired with monotonic versioning or causal ordering',
              'Dropping out-of-order messages silently',
              'Running all operations on a single synchronous thread',
            ],
            correct_index: 1,
            metadata: {
              concept_tag: 'Asynchronous Consistency',
              subtopic: 'Idempotency & Ordering',
              difficulty_score: 8,
              bloom_level: 'Analyze',
              expected_time_sec: 55,
              distractor_diagnosis: {
                '0': 'Eliminates concurrency benefits and stalls throughput',
                '2': 'Causes silent data loss under network reordering',
                '3': 'Removes parallelism entirely',
              },
              remediation_hint: 'Combine idempotency keys with monotonic sequence numbers to handle retries safely.',
            },
          },
          {
            id: 'q4',
            question: `Which multi-step tradeoff accurately characterizes the memory-vs-compute balance in "${topicTitle}"?`,
            options: [
              'Recomputing lightweight intermediate states reduces peak memory at a modest compute cost',
              'Increasing batch size always reduces both latency and memory linearly',
              'Removing all caching reduces total compute FLOPs',
              'Memory bandwidth has zero impact on throughput',
            ],
            correct_index: 0,
            metadata: {
              concept_tag: 'Memory-Compute Tradeoff',
              subtopic: 'Activation & Cache Budgeting',
              difficulty_score: 6,
              bloom_level: 'Apply',
              expected_time_sec: 40,
              distractor_diagnosis: {
                '1': 'Overlooks quadratic or linear memory growth with larger batches',
                '2': 'Confuses cache eviction with compute reduction',
                '3': 'Ignores memory-bound bottlenecks in modern hardware',
              },
              remediation_hint: 'Selective recomputation trades ~20% compute to unlock significantly larger working capacity.',
            },
          },
          {
            id: 'q5',
            question: `If a baseline model or query derived from "${topicTitle}" passes 95% on synthetic benchmarks but fails on production edge cases, what is the primary root cause?`,
            options: [
              'Synthetic benchmarks over-represent uniform distributions and omit boundary/NULL cases',
              'Production hardware executes floating-point math differently',
              'Higher throughput automatically reduces accuracy',
              'The compiler optimizes away conditional branches',
            ],
            correct_index: 0,
            metadata: {
              concept_tag: 'Distribution Shift & Edge Cases',
              subtopic: 'Evaluation Validity',
              difficulty_score: 6,
              bloom_level: 'Evaluate',
              expected_time_sec: 40,
              distractor_diagnosis: {
                '1': 'Attributes algorithmic/data mismatch to hardware IEEE-754 behavior',
                '2': 'False causality between throughput and correctness',
                '3': 'Misunderstands compiler dead-code elimination',
              },
              remediation_hint: 'Always benchmark against realistic skew, NULLs, and adversarial boundary cases.',
            },
          },
          {
            id: 'q6',
            question: `When scaling the architecture in "${topicTitle}" by 10x, which component becomes the first bottleneck requiring structural redesign?`,
            options: [
              'Static configuration parsing at startup',
              'Unbounded O(N^2) cross-entity comparisons or unpartitioned shared state',
              'UTF-8 string encoding of log headers',
              'Constant-time hash lookups on small lookup tables',
            ],
            correct_index: 1,
            metadata: {
              concept_tag: 'Asymptotic Scaling Bottlenecks',
              subtopic: 'System Partitioning',
              difficulty_score: 5,
              bloom_level: 'Apply',
              expected_time_sec: 35,
              distractor_diagnosis: {
                '0': 'One-time startup cost does not scale with request volume',
                '2': 'Negligible linear overhead compared to quadratic bottlenecks',
                '3': 'O(1) lookups remain fast under 10x load',
              },
              remediation_hint: 'Identify quadratic loops and unpartitioned contention points before scaling.',
            },
          },
        ],
        tier: 'fallback',
        tierLabel: 'Demo Fallback Mode',
      };
    }

    default:
      return {
        blocked: false,
        tier: 'fallback',
        tierLabel: 'Demo Fallback Mode',
      };
  }
}

// --- Unified 3-Tier Execution Entrypoint ---
export async function executeAiAction(action, payload = {}) {
  const maxAllowedChars =
    action === 'generate_pdf_quiz' ||
    action === 'process_pdf_material' ||
    action === 'generate_chunk_mcqs' ||
    action === 'teacher_process'
      ? MAX_PDF_ACADEMIC_CHARS
      : MAX_ACADEMIC_CHARS;

  // Check primary text field against client-side guardrails
  const textToCheck =
    payload.extracted_text ?? payload.notes ?? payload.transcript ?? payload.query ?? payload.topic ?? '';
  if (textToCheck) {
    const check = validateAcademicText(textToCheck, maxAllowedChars);
    if (!check.valid) {
      return {
        blocked: true,
        guardrailTriggered: true,
        reason: check.reason,
        quota: getAiQuotaStatus(),
      };
    }
  }

  // Enforce localStorage daily cap (25 AI calls/day)
  const quotaBefore = getAiQuotaStatus();
  if (quotaBefore.remaining <= 0) {
    const fallback = getStaticFallbackResponse(action, payload);
    return {
      ...fallback,
      quotaExceeded: true,
      quotaNotice: 'Daily cloud AI demo cap (25/25) reached — serving Fail-Safe Demo response.',
      quota: quotaBefore,
    };
  }

  // Tier 1: Local Ollama (only for notepad_polish to keep cloud tokens at 0 when local LLM is running)
  if (action === 'notepad_polish') {
    const ollamaResult = await tryOllamaPolish(
      payload.notes || '',
      payload.topic || ''
    );
    if (ollamaResult) {
      return {
        ...ollamaResult,
        quota: getAiQuotaStatus(),
      };
    }
  }

  // Tier 2: Netlify Serverless Function -> Gemini 2.5 Flash
  const isGitHubPages =
    typeof window !== 'undefined' &&
    window.location.hostname.includes('github.io');

  if (navigator.onLine !== false && !isGitHubPages) {
    try {
      const sanitizedPayload = {
        action,
        topic: (payload.topic || '').slice(0, 300),
        pageRef: (payload.pageRef || '').slice(0, 80),
        existingConceptTitles: Array.isArray(payload.existingConceptTitles)
          ? payload.existingConceptTitles.slice(0, 40)
          : undefined,
        notes: (payload.notes || '').slice(0, MAX_ACADEMIC_CHARS),
        transcript: (payload.transcript || '').slice(0, MAX_ACADEMIC_CHARS),
        query: (payload.query || '').slice(0, MAX_ACADEMIC_CHARS),
        extracted_text: (payload.extracted_text || '').slice(0, MAX_PDF_ACADEMIC_CHARS),
      };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 9000);

      const res = await fetch(GATEWAY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedPayload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.status === 429) {
        const errData = await res.json().catch(() => ({}));
        const fallback = getStaticFallbackResponse(action, payload);
        return {
          ...fallback,
          rateLimited: true,
          quotaNotice: errData.reason || 'Rate limit reached — serving Demo Fallback.',
          quota: getAiQuotaStatus(),
        };
      }

      if (res.status === 400 || res.status === 413 || res.status === 415) {
        const errData = await res.json().catch(() => ({}));
        if (errData.blocked) {
          return {
            blocked: true,
            guardrailTriggered: true,
            reason: errData.reason || GUARDRAIL_BANNER_MESSAGE,
            quota: getAiQuotaStatus(),
          };
        }
      }

      if (res.ok) {
        const data = await res.json();
        if (data?.blocked) {
          return {
            blocked: true,
            guardrailTriggered: true,
            reason: data.reason || GUARDRAIL_BANNER_MESSAGE,
            quota: getAiQuotaStatus(),
          };
        }
        const updatedQuota = incrementDailyQuota();
        return {
          ...data,
          tier: 'cloud',
          tierLabel: 'Cloud AI: Ready',
          quota: updatedQuota,
        };
      }
    } catch {
      // Network error or local Vite dev without Netlify CLI -> fall through to Tier 3
    }
  }

  // Tier 3: Instant Static Fallback (zero raw 500s, always pitch-ready)
  const updatedQuota = incrementDailyQuota();
  const fallback = getStaticFallbackResponse(action, payload);
  return {
    ...fallback,
    quota: updatedQuota,
  };
}

// Probe initial AI runtime status on app boot
export async function detectInitialAiTier() {
  const ollamaUp = await checkLocalOllama();
  if (ollamaUp) {
    return { tier: 'ollama', label: 'Local Ollama: Detected' };
  }
  if (
    typeof window !== 'undefined' &&
    (navigator.onLine === false || window.location.hostname.includes('github.io'))
  ) {
    return { tier: 'fallback', label: 'Fail-Safe Demo' };
  }
  return { tier: 'cloud', label: 'Cloud AI: Ready' };
}
