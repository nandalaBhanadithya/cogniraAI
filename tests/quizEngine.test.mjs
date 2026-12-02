// tests/quizEngine.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkPdfPages,
  recursiveChunkPages,
  deduplicateQuestionBank,
  drawStratifiedSixQuestions,
  evaluateQuizTelemetry,
} from '../src/services/quizEngine.js';
import { validateDocumentTopicOnce } from '../src/services/aiClient.js';
import documentsHandler from '../netlify/functions/documents.mjs';
import aiGatewayHandler from '../netlify/functions/ai-gateway.mjs';
import playlistsHandler from '../netlify/functions/playlists.mjs';
import {
  generateGroundedLessonMcqsFallback,
  gradeLessonQuiz,
  getEmbedVideoUrl,
} from '../src/services/playlistClient.js';

// Sample 8-page Computer Science PDF covering 4 distinct topics
const SAMPLE_CS_PAGES = [
  {
    pageNumber: 1,
    text: 'B-Tree Indexing and Leftmost Prefix Rule: Composite indexes order equality predicates before range predicates to maximize selectivity and avoid full index scans.',
  },
  {
    pageNumber: 2,
    text: 'Partial Indexes & NULL Selectivity: Filtering sparse columns with WHERE archived_at IS NULL reduces index bloat and improves cache hit ratios.',
  },
  {
    pageNumber: 3,
    text: 'Transactions & ACID Guarantees: Write-Ahead Logging (WAL) ensures durability and atomicity by flushing log records before dirty heap pages.',
  },
  {
    pageNumber: 4,
    text: 'MVCC & Isolation Levels: Snapshot Isolation prevents dirty reads and non-repeatable reads, while Serializable Snapshot Isolation detects write skew.',
  },
  {
    pageNumber: 5,
    text: 'Normalization & Functional Dependencies: BCNF eliminates transitive and partial dependencies to prevent update, insertion, and deletion anomalies.',
  },
  {
    pageNumber: 6,
    text: 'Lossless Join Decomposition: Decomposing relation R into R1 and R2 is lossless if (R1 ∩ R2) is a superkey of R1 or R2.',
  },
  {
    pageNumber: 7,
    text: 'Query Optimization & Cost Models: Hash joins excel for large unsorted inputs, whereas merge joins exploit pre-sorted B-Tree index streams.',
  },
  {
    pageNumber: 8,
    text: 'Predicate Pushdown & Partition Pruning: Pushing filters below joins reduces intermediate tuple cardinality and skips irrelevant table partitions.',
  },
];

function buildSimulatedBankFromChunks(chunks) {
  const topicsByChunk = [
    ['B-Tree Indexing', 'Leftmost Prefix Rule', 'Partial Indexes', 'NULL Selectivity', 'Covering Indexes', 'Expression Indexes'],
    ['Write-Ahead Logging', 'MVCC Snapshots', 'Write Skew Detection', 'Deadlock Avoidance', 'Row-Level Locking', 'Two-Phase Commit'],
    ['BCNF Decomposition', 'Functional Dependencies', 'Lossless Joins', 'Update Anomalies', 'Surrogate Keys', 'Denormalization'],
    ['Cost-Based Optimizer', 'Hash vs Merge Join', 'Predicate Pushdown', 'Partition Pruning', 'Histogram Selectivity', 'Top-N Heapsort'],
  ];

  const raw = [];
  chunks.forEach((ch, cIdx) => {
    const concepts = topicsByChunk[cIdx % topicsByChunk.length];
    concepts.forEach((concept, qIdx) => {
      raw.push({
        id: `chunk${cIdx}_q${qIdx}`,
        pageRef: ch.pageRef,
        question: `[${ch.pageRef}] In ${concept}, which execution strategy prevents correctness or latency degradation under skewed workloads?`,
        options: [
          `Ignore ${concept} invariants`,
          `Apply ${concept} constraints with bounded state transitions`,
          `Use global table locks for ${concept}`,
          `Disable validation checks for ${concept}`,
        ],
        correct_index: 1,
        metadata: {
          concept_tag: concept,
          subtopic: `${concept} (${ch.pageRef})`,
          difficulty_score: 5 + ((cIdx + qIdx) % 4), // 5..8
          bloom_level: 'Analyze',
          expected_time_sec: 45,
          distractor_diagnosis: {
            '0': `Violates ${concept} correctness`,
            '2': `Causes lock contention in ${concept}`,
            '3': `Introduces silent corruption in ${concept}`,
          },
          remediation_hint: `Review ${concept} in ${ch.pageRef}.`,
        },
      });
    });
  });

  // Intentionally inject a duplicate question to verify deduplication
  if (raw.length > 0) {
    raw.push({ ...raw[0], id: 'duplicate_injected' });
  }

  return deduplicateQuestionBank(raw, 'mat-cs-sample');
}

test('1. Sample PDF Ingestion & Chunking produces multiple page-range batches', () => {
  const chunks = chunkPdfPages(SAMPLE_CS_PAGES);
  assert.ok(chunks.length >= 3, `Expected >= 3 chunks, got ${chunks.length}`);
  assert.ok(chunks[0].pageRef.includes('Page'), 'Chunk must include pageRef');
  assert.ok(chunks[0].text.includes('[Page 1]'), 'Chunk text must preserve page markers');
});

test('2. Question Bank Volume & Uniqueness (>12 MCQs, diff 5-8, valid diagnosis, unique hashes)', () => {
  const chunks = chunkPdfPages(SAMPLE_CS_PAGES);
  const bank = buildSimulatedBankFromChunks(chunks);

  assert.ok(bank.length > 12, `Expected > 12 unique MCQs, got ${bank.length}`);

  const hashes = new Set();
  for (const q of bank) {
    assert.ok(
      q.difficultyScore >= 5 && q.difficultyScore <= 8,
      `Difficulty ${q.difficultyScore} out of 5-8 range`
    );
    assert.ok(
      q.distractorDiagnosis && Object.keys(q.distractorDiagnosis).length >= 3,
      'Missing distractorDiagnosis metadata'
    );
    assert.ok(!hashes.has(q.questionHash), `Duplicate questionHash found: ${q.questionHash}`);
    hashes.add(q.questionHash);
  }
});

test('3. Non-Repeating 6-Question Rotation across Test #1, #2, and #3 with >= 4 distinct topics', () => {
  const chunks = chunkPdfPages(SAMPLE_CS_PAGES);
  const bank = buildSimulatedBankFromChunks(chunks);

  const seenIds = [];

  const test1 = drawStratifiedSixQuestions({ bank, seenQuestionIds: seenIds, count: 6 });
  assert.equal(test1.selectedQuestions.length, 6);
  assert.equal(test1.bankRecycled, false);
  const topics1 = new Set(test1.selectedQuestions.map((q) => q.conceptTag));
  assert.ok(topics1.size >= 4, `Test #1 covered only ${topics1.size} topics`);
  seenIds.push(...test1.newlyServedIds);

  const test2 = drawStratifiedSixQuestions({ bank, seenQuestionIds: seenIds, count: 6 });
  assert.equal(test2.selectedQuestions.length, 6);
  assert.equal(test2.bankRecycled, false);
  const topics2 = new Set(test2.selectedQuestions.map((q) => q.conceptTag));
  assert.ok(topics2.size >= 4, `Test #2 covered only ${topics2.size} topics`);
  seenIds.push(...test2.newlyServedIds);

  const test3 = drawStratifiedSixQuestions({ bank, seenQuestionIds: seenIds, count: 6 });
  assert.equal(test3.selectedQuestions.length, 6);
  assert.equal(test3.bankRecycled, false);
  const topics3 = new Set(test3.selectedQuestions.map((q) => q.conceptTag));
  assert.ok(topics3.size >= 4, `Test #3 covered only ${topics3.size} topics`);

  // Verify 0 overlapping question IDs across Test #1, #2, and #3
  const ids1 = new Set(test1.selectedQuestions.map((q) => q.id));
  const ids2 = new Set(test2.selectedQuestions.map((q) => q.id));
  const ids3 = new Set(test3.selectedQuestions.map((q) => q.id));

  for (const id of ids2) assert.ok(!ids1.has(id), `Test #2 repeated ID from Test #1: ${id}`);
  for (const id of ids3) {
    assert.ok(!ids1.has(id), `Test #3 repeated ID from Test #1: ${id}`);
    assert.ok(!ids2.has(id), `Test #3 repeated ID from Test #2: ${id}`);
  }
});

test('4. Behavioural Answer Verifier accurately classifies Rushed Guess vs Conceptual Confusion', () => {
  const chunks = chunkPdfPages(SAMPLE_CS_PAGES);
  const bank = buildSimulatedBankFromChunks(chunks);
  const sampleSix = bank.slice(0, 4);

  const answers = {
    [sampleSix[0].id]: 0, // wrong + fast (6s) -> Rushed Guess
    [sampleSix[1].id]: 2, // wrong + slow (38s) + 2 switches -> Conceptual Confusion
    [sampleSix[2].id]: 1, // right + fast (5s) -> Lucky Guess
    [sampleSix[3].id]: 1, // right + normal (35s) -> Solid Mastery
  };

  const telemetry = {
    [sampleSix[0].id]: { time_spent_sec: 6, option_switches: 0 },
    [sampleSix[1].id]: { time_spent_sec: 38, option_switches: 2 },
    [sampleSix[2].id]: { time_spent_sec: 5, option_switches: 0 },
    [sampleSix[3].id]: { time_spent_sec: 35, option_switches: 0 },
  };

  const report = evaluateQuizTelemetry({ questions: sampleSix, answers, telemetry });
  assert.equal(report.scorePct, 50);
  assert.equal(report.behavioralCounts.rushedGuess, 1);
  assert.equal(report.behavioralCounts.conceptualConfusion, 1);
  assert.equal(report.behavioralCounts.luckyGuess, 1);
  assert.equal(report.behavioralCounts.solidMastery, 1);
  assert.equal(report.itemResults[0].classification, 'Rushed Guess');
  assert.equal(report.itemResults[1].classification, 'Conceptual Confusion');
  assert.equal(report.itemResults[2].classification, 'Lucky Guess');
  assert.equal(report.itemResults[3].classification, 'Solid Mastery');
});

test('5. Large PDF (>50,000 chars) recursive chunking keeps every chunk < 12,000 chars', () => {
  const longParagraph =
    'JavaScript event loop microtasks and Git branching workflows are core software engineering concepts. '.repeat(
      30
    );
  const largePages = Array.from({ length: 20 }, (_, i) => ({
    pageNumber: i + 1,
    text: `${longParagraph}\n\nSection ${i + 1} details on async promises and rebase history.`,
  }));

  const totalChars = largePages.reduce((sum, p) => sum + p.text.length, 0);
  assert.ok(totalChars > 50000, `Expected > 50,000 chars, got ${totalChars}`);

  const chunks = recursiveChunkPages(largePages, { chunkSize: 9500, chunkOverlap: 400 });
  assert.ok(chunks.length >= 5, `Expected >= 5 chunks, got ${chunks.length}`);
  for (const ch of chunks) {
    assert.ok(ch.text.length <= 12000, `Chunk ${ch.chunk_index} exceeded 12,000 chars: ${ch.text.length}`);
    assert.ok(typeof ch.page_number === 'number');
    assert.ok(typeof ch.chunk_index === 'number');
  }
});

test('6. Document-level guardrail allows Git/JavaScript textbooks and rejects off-topic prompts', () => {
  const validTech = validateDocumentTopicOnce({
    title: 'Pro Git & Modern JavaScript',
    extractedText: 'Chapter 1: Git branching, rebase, and JavaScript async/await promises.',
  });
  assert.equal(validTech.valid, true);

  const invalidOffTopic = validateDocumentTopicOnce({
    title: 'Personal Photo',
    extractedText: 'Analyze this photo selfie and write a love poem.',
  });
  assert.equal(invalidOffTopic.valid, false);
});

test('7. Teacher-only RBAC rejects student upload and delete requests with 403 Forbidden', async () => {
  const uploadReq = new Request('http://localhost/api/documents/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-role': 'student' },
    body: JSON.stringify({ document_id: 'doc-1', filename: 'test.pdf', chunks: [] }),
  });
  const uploadRes = await documentsHandler(uploadReq);
  assert.equal(uploadRes.status, 403);

  const deleteReq = new Request('http://localhost/api/documents/doc-1', {
    method: 'DELETE',
    headers: { 'x-user-role': 'student' },
  });
  const deleteRes = await documentsHandler(deleteReq);
  assert.equal(deleteRes.status, 403);
});

test('8. Gemini AI gateway returns 503 when GEMINI_KEY_EXPIRES_AT is missing or expired', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevExp = process.env.GEMINI_KEY_EXPIRES_AT;

  try {
    process.env.GEMINI_API_KEY = 'test-key-placeholder';
    process.env.GEMINI_KEY_EXPIRES_AT = '2020-01-01T00:00:00Z';

    const req = new Request('http://localhost/.netlify/functions/ai-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-nf-client-connection-ip': '127.0.0.99' },
      body: JSON.stringify({ action: 'admin_search', query: 'RAG workshop' }),
    });
    const res = await aiGatewayHandler(req, {});
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /6 hours.*expired/i);

    delete process.env.GEMINI_KEY_EXPIRES_AT;
    const reqMissing = new Request('http://localhost/.netlify/functions/ai-gateway', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-nf-client-connection-ip': '127.0.0.100' },
      body: JSON.stringify({ action: 'admin_search', query: 'RAG workshop' }),
    });
    const resMissing = await aiGatewayHandler(reqMissing, {});
    assert.equal(resMissing.status, 503);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    else delete process.env.GEMINI_API_KEY;
    if (prevExp !== undefined) process.env.GEMINI_KEY_EXPIRES_AT = prevExp;
    else delete process.env.GEMINI_KEY_EXPIRES_AT;
  }
});

test('9. Grounded lesson MCQs reflect only the metadata and PDF chunks linked to that lesson node', () => {
  const item1 = {
    id: 'item_1_1',
    code: '1.1',
    title: 'Intro to Python Lists',
    video_metadata: { title: 'Intro to Python Lists', tags: ['Dynamic Arrays', 'Slicing'] },
  };
  const chunks1 = [{ pageRef: 'Pages 1–2', preview: 'List slicing and O(1) append operations.' }];
  const mcqs1 = generateGroundedLessonMcqsFallback({ item: item1, attachedChunks: chunks1 });
  assert.ok(mcqs1.length >= 4);
  assert.ok(mcqs1[0].question.includes('Intro to Python Lists'));
  assert.ok(mcqs1[0].question.includes('Pages 1–2'));

  const item2 = {
    id: 'item_1_2',
    code: '1.2',
    title: 'Python Generators',
    video_metadata: { title: 'Python Generators', tags: ['Yield', 'Lazy Evaluation'] },
  };
  const chunks2 = [{ pageRef: 'Pages 5–6', preview: 'Generator expressions stream items lazily.' }];
  const mcqs2 = generateGroundedLessonMcqsFallback({ item: item2, attachedChunks: chunks2 });
  assert.ok(mcqs2[0].question.includes('Python Generators'));
  assert.ok(mcqs2[0].question.includes('Pages 5–6'));
  assert.ok(!mcqs2[0].question.includes('Pages 1–2'));
});

test('10. Active Completion requires strictly > 60% quiz score (<= 60% stays incomplete)', () => {
  const mcqs = [
    { id: 'q1', correctIndex: 1, conceptTag: 'A', explanation: 'Exp A' },
    { id: 'q2', correctIndex: 1, conceptTag: 'B', explanation: 'Exp B' },
    { id: 'q3', correctIndex: 1, conceptTag: 'C', explanation: 'Exp C' },
    { id: 'q4', correctIndex: 1, conceptTag: 'D', explanation: 'Exp D' },
    { id: 'q5', correctIndex: 1, conceptTag: 'E', explanation: 'Exp E' },
  ];

  // 3/5 = 60% -> NOT Active Completion
  const res60 = gradeLessonQuiz({
    mcqs,
    answers: { q1: 1, q2: 1, q3: 1, q4: 0, q5: 0 },
  });
  assert.equal(res60.score_percentage, 60);
  assert.equal(res60.active_learning_completed, false);
  assert.equal(res60.weak_concepts.length, 2);

  // 4/5 = 80% -> Active Completion Unlocked
  const res80 = gradeLessonQuiz({
    mcqs,
    answers: { q1: 1, q2: 1, q3: 1, q4: 1, q5: 0 },
  });
  assert.equal(res80.score_percentage, 80);
  assert.equal(res80.active_learning_completed, true);
});

test('11. Teacher-only RBAC rejects student POST /api/playlists with 403 Forbidden', async () => {
  const req = new Request('http://localhost/api/playlists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-role': 'student' },
    body: JSON.stringify({ title: 'Unauthorized Playlist' }),
  });
  const res = await playlistsHandler(req);
  assert.equal(res.status, 403);
});

test('12. getEmbedVideoUrl normalizes Google Drive share links to /preview iframe and handles empty URLs', () => {
  const f1 = getEmbedVideoUrl('https://drive.google.com/file/d/1AbCDefGhIjK_99/view?usp=sharing');
  assert.equal(f1.type, 'iframe');
  assert.equal(f1.embedUrl, 'https://drive.google.com/file/d/1AbCDefGhIjK_99/preview');

  const f2 = getEmbedVideoUrl('https://drive.google.com/open?id=1AbCDefGhIjK_99');
  assert.equal(f2.type, 'iframe');
  assert.equal(f2.embedUrl, 'https://drive.google.com/file/d/1AbCDefGhIjK_99/preview');

  const f3 = getEmbedVideoUrl('https://drive.google.com/uc?export=download&id=1AbCDefGhIjK_99');
  assert.equal(f3.type, 'iframe');
  assert.equal(f3.embedUrl, 'https://drive.google.com/file/d/1AbCDefGhIjK_99/preview');

  const mp4 = getEmbedVideoUrl('https://cdn.example.com/lecture.mp4');
  assert.equal(mp4.type, 'video');
  assert.equal(mp4.embedUrl, 'https://cdn.example.com/lecture.mp4');

  const empty = getEmbedVideoUrl('');
  assert.equal(empty.type, 'none');
});
