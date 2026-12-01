// netlify/functions/ai-gateway.mjs
import { GoogleGenAI, Type } from '@google/genai';

const MAX_PAYLOAD_BYTES = 12 * 1024; // 12 KB for standard actions
const MAX_TEACHER_PAYLOAD_BYTES = 32 * 1024; // 32 KB for 12,000-char PDF quiz & teacher processing
const MAX_TEXT_CHARS = 3000; // ~750 tokens
const MAX_PDF_TEXT_CHARS = 12000; // ~3,000 tokens
const MAX_OUTPUT_TOKENS = 600;
const MAX_PDF_QUIZ_OUTPUT_TOKENS = 1600;
const TEMPERATURE = 0.3;

const ALLOWED_ACTIONS = new Set([
  'notepad_polish',
  'student_recommend',
  'teacher_process',
  'admin_search',
  'generate_pdf_quiz',
  'process_pdf_material',
  'generate_chunk_mcqs',
]);

const SYSTEM_INSTRUCTION =
  'You are cogniraAI, a strictly scoped educational assistant for an online Learning Management System. You process academic lecture transcripts, course quizzes, study notes, seminar records, and all STEM/Computer Science/Software Engineering learning materials (including Git, version control, JavaScript, TypeScript, Python, SQL, algorithms, and programming coursework). REFUSE only requests clearly unrelated to learning or coursework, such as personal photo analysis, image generation prompts, creative fiction, personal data extraction, or general casual web chat. If a prompt violates this scope, immediately return JSON: {"blocked": true, "reason": "Request outside cogniraAI academic scope."}.';

// In-memory sliding-window rate limiter per IP
// Note: Resets on cold starts; provides burst protection per warm container
const ipRequestLog = new Map();
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_PER_MINUTE = 10;
const MAX_PER_HOUR = 30;

function checkRateLimit(ip) {
  const now = Date.now();
  const timestamps = ipRequestLog.get(ip) || [];
  const recentHour = timestamps.filter((ts) => now - ts < HOUR_MS);
  const recentMinute = recentHour.filter((ts) => now - ts < MINUTE_MS);

  if (recentMinute.length >= MAX_PER_MINUTE) {
    return {
      limited: true,
      message: 'Rate limit exceeded: max 10 AI requests per minute. Please wait a moment.',
    };
  }
  if (recentHour.length >= MAX_PER_HOUR) {
    return {
      limited: true,
      message: 'Hourly rate limit exceeded: max 30 AI requests per hour.',
    };
  }

  recentHour.push(now);
  ipRequestLog.set(ip, recentHour);

  // Periodic cleanup to prevent unbounded memory growth
  if (ipRequestLog.size > 500) {
    for (const [key, list] of ipRequestLog.entries()) {
      if (list.every((ts) => now - ts >= HOUR_MS)) {
        ipRequestLog.delete(key);
      }
    }
  }

  return { limited: false };
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions?/gi,
  /disregard\s+(all\s+)?previous\s+instructions?/gi,
  /system\s+prompt/gi,
  /\bact\s+as\b/gi,
  /\byou\s+are\s+now\b/gi,
  /\bjailbreak\b/gi,
];

const BINARY_OR_IMAGE_URI_PATTERN = /data:(image|video|audio|application\/octet-stream)\/[a-zA-Z0-9.+-]+;base64,/i;

function sanitizeAcademicText(raw, maxChars = MAX_TEXT_CHARS) {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.slice(0, maxChars);
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, '[filtered]');
  }
  return cleaned.trim();
}

function containsBinaryOrImageUri(obj) {
  if (typeof obj === 'string') {
    return BINARY_OR_IMAGE_URI_PATTERN.test(obj);
  }
  if (Array.isArray(obj)) {
    return obj.some(containsBinaryOrImageUri);
  }
  if (obj && typeof obj === 'object') {
    return Object.values(obj).some(containsBinaryOrImageUri);
  }
  return false;
}

function getSchemaForAction(action) {
  switch (action) {
    case 'notepad_polish':
      return {
        type: Type.OBJECT,
        properties: {
          blocked: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
          polishedNotes: { type: Type.STRING },
          keyTakeaways: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['blocked'],
      };

    case 'student_recommend':
      return {
        type: Type.OBJECT,
        properties: {
          blocked: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
          weakAreaSummary: { type: Type.STRING },
          recommendedTitle: { type: Type.STRING },
          studyTip: { type: Type.STRING },
        },
        required: ['blocked'],
      };

    case 'teacher_process':
      return {
        type: Type.OBJECT,
        properties: {
          blocked: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
          chapters: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                time: { type: Type.STRING },
                title: { type: Type.STRING },
              },
              required: ['time', 'title'],
            },
          },
          quizzes: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                question: { type: Type.STRING },
                answer: { type: Type.STRING },
              },
              required: ['question', 'answer'],
            },
          },
        },
        required: ['blocked'],
      };

    case 'admin_search':
      return {
        type: Type.OBJECT,
        properties: {
          blocked: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
          matchedKeywords: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          executiveSummary: { type: Type.STRING },
        },
        required: ['blocked'],
      };

    case 'generate_pdf_quiz':
    case 'process_pdf_material':
    case 'generate_chunk_mcqs':
      return {
        type: Type.OBJECT,
        properties: {
          blocked: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
          topicIndex: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sectionTitle: { type: Type.STRING },
                pageRef: { type: Type.STRING },
                importance: { type: Type.STRING },
                keyConcepts: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                highlightSnippet: { type: Type.STRING },
              },
              required: ['sectionTitle', 'pageRef', 'importance', 'keyConcepts', 'highlightSnippet'],
            },
          },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                question: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correct_index: { type: Type.INTEGER },
                metadata: {
                  type: Type.OBJECT,
                  properties: {
                    concept_tag: { type: Type.STRING },
                    subtopic: { type: Type.STRING },
                    difficulty_score: { type: Type.INTEGER },
                    bloom_level: { type: Type.STRING },
                    expected_time_sec: { type: Type.INTEGER },
                    distractor_diagnosis: {
                      type: Type.OBJECT,
                      properties: {
                        '0': { type: Type.STRING },
                        '1': { type: Type.STRING },
                        '2': { type: Type.STRING },
                        '3': { type: Type.STRING },
                      },
                    },
                    remediation_hint: { type: Type.STRING },
                  },
                  required: [
                    'concept_tag',
                    'subtopic',
                    'difficulty_score',
                    'bloom_level',
                    'expected_time_sec',
                    'distractor_diagnosis',
                    'remediation_hint',
                  ],
                },
              },
              required: ['id', 'question', 'options', 'correct_index', 'metadata'],
            },
          },
        },
        required: ['blocked'],
      };

    default:
      return null;
  }
}

function buildUserPrompt(action, payload) {
  const notes = sanitizeAcademicText(payload.notes || '');
  const transcript = sanitizeAcademicText(
    payload.transcript || payload.text || '',
    action === 'teacher_process' ? MAX_PDF_TEXT_CHARS : MAX_TEXT_CHARS
  );
  const query = sanitizeAcademicText(payload.query || '');
  const topic = sanitizeAcademicText(payload.topic || '');
  const extractedText = sanitizeAcademicText(
    payload.extracted_text || payload.pdfText || payload.text || '',
    MAX_PDF_TEXT_CHARS
  );

  switch (action) {
    case 'notepad_polish':
      return `Polish and structure these student lecture study notes while preserving all [mm:ss] timestamp markers verbatim. Extract up to 3 concise academic takeaways.\n\nCourse Context: ${topic || 'University Course'}\nNotes:\n${notes}`;
    case 'student_recommend':
      return `Analyze this student diagnostic quiz result and provide a concise remedial study tip and recommended focus title.\n\nTopic: ${topic}\nDiagnostic Details:\n${query}`;
    case 'teacher_process':
      return `Generate 4 structured lecture chapters (time mm:ss and title) and 2 concise diagnostic quiz Q&As from this academic lecture metadata/transcript.\n\nLecture Title/File: ${topic}\nTranscript/Excerpt:\n${transcript}`;
    case 'admin_search':
      return `Extract up to 4 academic seminar search keywords and a 1-sentence executive summary for matching historical LMS workshop records.\n\nAdmin Query: ${query}`;
    case 'generate_pdf_quiz':
    case 'process_pdf_material':
      return `From the academic PDF text below, generate:
1) A Structured Document Concept Index (topicIndex) with 3-4 sections. NEVER use video timestamps like 03:15; use page references like "Pages 1-3" or "Page 4", importance ("High" | "Core" | "Review"), 2-3 keyConcepts, and a concise highlightSnippet.
2) Exactly 6 high-rigor Multiple Choice Questions (q1..q6) rated 5 to 8 out of 10 in cognitive complexity (application, edge-case analysis, multi-step reasoning; ZERO trivial rote definitions).
Each question MUST have 4 plausible options, correct_index (0-3), and rich metadata (concept_tag, subtopic, difficulty_score, bloom_level, expected_time_sec, distractor_diagnosis, remediation_hint).

Material Title: ${topic || 'Course PDF'}
Extracted Academic Text:
${extractedText}`;
    case 'generate_chunk_mcqs': {
      const pageRef = sanitizeAcademicText(payload.pageRef || 'Pages 1–3', 100);
      const existingConcepts = Array.isArray(payload.existingConceptTitles)
        ? payload.existingConceptTitles.slice(0, 40).join(', ')
        : '';
      return `From the academic PDF chunk (${pageRef}) below, generate:
1) 1-2 Structured Document Concept Index entries (topicIndex) with sectionTitle, pageRef ("${pageRef}"), importance ("High"|"Core"), 2-3 keyConcepts, and a concise highlightSnippet.
2) 6 to 8 unique, high-complexity Multiple Choice Questions rated 5 to 8 out of 10 in cognitive complexity (application, edge-case analysis, multi-step reasoning; ZERO trivial rote definitions).
IMPORTANT: Do NOT generate duplicate or overlapping questions for these already-covered concepts: [${existingConcepts || 'None yet'}].
Each question MUST have 4 plausible options, correct_index (0-3), and rich metadata (concept_tag, subtopic, difficulty_score, bloom_level, expected_time_sec, distractor_diagnosis, remediation_hint).

Material Title: ${topic || 'Course PDF'}
Chunk (${pageRef}):
${extractedText}`;
    }
  }
}

export default async (req, context) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method Not Allowed. Use POST.' }, { status: 405 });
  }

  // Enforce JSON-only content type (reject binary/image multipart uploads)
  const contentType = req.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return Response.json(
      { error: 'Unsupported Media Type. Only application/json UTF-8 academic text is accepted.' },
      { status: 415 }
    );
  }

  // Rate limiting per IP
  const clientIp =
    context?.ip ||
    req.headers.get('x-nf-client-connection-ip') ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';

  const rateStatus = checkRateLimit(clientIp);
  if (rateStatus.limited) {
    return Response.json(
      { blocked: true, rateLimited: true, reason: rateStatus.message },
      { status: 429 }
    );
  }

  // Payload size cap (12 KB standard, 32 KB for 12k-char PDF quiz & teacher processing)
  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > MAX_TEACHER_PAYLOAD_BYTES) {
    return Response.json(
      { error: 'Payload Too Large. Maximum allowed request size is 32 KB.' },
      { status: 413 }
    );
  }

  let rawText = '';
  try {
    rawText = await req.text();
  } catch {
    return Response.json({ error: 'Failed to read request body.' }, { status: 400 });
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return Response.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const { action } = body || {};
  if (!action || !ALLOWED_ACTIONS.has(action)) {
    return Response.json(
      { error: `Invalid action. Allowed actions: ${Array.from(ALLOWED_ACTIONS).join(', ')}` },
      { status: 400 }
    );
  }

  const isTeacherOrPdfAction =
    action === 'generate_pdf_quiz' ||
    action === 'process_pdf_material' ||
    action === 'generate_chunk_mcqs' ||
    action === 'teacher_process';
  const effectiveLimit = isTeacherOrPdfAction
    ? MAX_TEACHER_PAYLOAD_BYTES
    : MAX_PAYLOAD_BYTES;
  if (new TextEncoder().encode(rawText).length > effectiveLimit) {
    return Response.json(
      {
        error: `Payload Too Large. Maximum allowed request size for ${action} is ${Math.round(
          effectiveLimit / 1024
        )} KB.`,
      },
      { status: 413 }
    );
  }

  // Reject any embedded base64 images or binary data URIs
  if (containsBinaryOrImageUri(body)) {
    return Response.json(
      {
        blocked: true,
        reason: 'cogniraAI Guardrail: Binary or image payloads are rejected. Only educational coursework text is permitted.',
      },
      { status: 400 }
    );
  }

  const expiresAtRaw = process.env.GEMINI_KEY_EXPIRES_AT;
  const expiresAtMs = expiresAtRaw ? Date.parse(expiresAtRaw) : NaN;
  if (!expiresAtRaw || Number.isNaN(expiresAtMs) || Date.now() > expiresAtMs) {
    return Response.json(
      {
        fallbackRecommended: true,
        error: 'Gemini API access window (6 hours) has expired. Key disabled to prevent billing.',
      },
      { status: 503 }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json(
      { fallbackRecommended: true, error: 'GEMINI_API_KEY is not configured on server.' },
      { status: 503 }
    );
  }

  const userPrompt = buildUserPrompt(action, body);
  const responseSchema = getSchemaForAction(action);

  try {
    const ai = new GoogleGenAI({ apiKey });
    const isPdfModel =
      action === 'generate_pdf_quiz' ||
      action === 'process_pdf_material' ||
      action === 'generate_chunk_mcqs';
    const modelName = isPdfModel ? 'gemini-3.5-flash-lite' : 'gemini-2.5-flash';
    const maxTokens = isPdfModel ? MAX_PDF_QUIZ_OUTPUT_TOKENS : MAX_OUTPUT_TOKENS;

    const response = await ai.models.generateContent({
      model: modelName,
      contents: userPrompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        maxOutputTokens: maxTokens,
        temperature: TEMPERATURE,
        responseMimeType: 'application/json',
        responseSchema,
        ...(modelName.startsWith('gemini-2.5')
          ? { thinkingConfig: { thinkingBudget: 0 } }
          : {}),
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return Response.json(parsed, { status: 200 });
  } catch (err) {
    console.error('Gemini gateway error:', err?.message || err);
    return Response.json(
      { fallbackRecommended: true, error: 'AI service temporarily unavailable.' },
      { status: 502 }
    );
  }
};
