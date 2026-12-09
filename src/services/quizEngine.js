// src/services/quizEngine.js
import { sanitizeStudyText } from '../utils/sanitizeStudyText.js';

export const MAX_PDF_BANK_CHARS = 36000;
export const DEFAULT_CHUNK_SIZE = 9500;
export const DEFAULT_CHUNK_OVERLAP = 400;

/**
 * Recursive text splitter (chunkSize=9500, chunkOverlap=400) splitting by chapter/section/paragraph/sentence.
 * Ensures every processed chunk stays safely under 12,000 characters regardless of total PDF length.
 */
export function recursiveChunkPages(
  pages = [],
  {
    chunkSize = 1900,
    chunkOverlap = 150,
    maxPagesPerChunk = 3,
    maxChunks = 120,
  } = {}
) {
  const cleanPages = [];
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    const pageNumber = p.pageNumber || i + 1;
    const text = String(p.text || '').replace(/\r\n/g, '\n').trim();
    if (text) cleanPages.push({ pageNumber, text });
  }
  if (cleanPages.length === 0) return [];

  // Dynamically scale page window for huge books (e.g. 490 pages -> ~6-7 pages/chunk) so full book is covered safely
  const effectiveMaxPages =
    cleanPages.length > maxChunks * maxPagesPerChunk
      ? Math.ceil(cleanPages.length / maxChunks)
      : maxPagesPerChunk;

  const chunks = [];
  let buffer = '';
  let startPage = cleanPages[0].pageNumber;
  let endPage = cleanPages[0].pageNumber;
  let pagesInCurrentChunk = 0;

  const flushBuffer = (nextStartPage) => {
    const trimmed = buffer.trim();
    if (!trimmed) return;
    const pageRef = startPage === endPage ? `Page ${startPage}` : `Pages ${startPage}â€“${endPage}`;
    const headingMatch = trimmed
      .replace(/\[Page\s+\d+\]\s*/gi, '')
      .match(/^(?:Chapter\s+\d+[:\s-]*[^\n.]{3,60}|Section\s+\d+(?:\.\d+)*[:\s-]*[^\n.]{3,60}|\d+\.\d+\s+[A-Z][^\n.]{3,60})/i);
    const topicHeading = headingMatch ? headingMatch[0].trim() : `Section (${pageRef})`;
    chunks.push({
      chunkIndex: chunks.length,
      chunk_index: chunks.length,
      pageNumber: startPage,
      page_number: startPage,
      pageRef,
      startPage,
      endPage,
      topicHeading,
      text: trimmed,
    });
    const overlapTail =
      chunkOverlap > 0 && trimmed.length > chunkOverlap
        ? trimmed.slice(trimmed.length - chunkOverlap)
        : '';
    buffer = overlapTail;
    startPage = nextStartPage;
    pagesInCurrentChunk = 0;
  };

  const splitLargeUnit = (unit, limit) => {
    if (unit.length <= limit) return [unit];
    const parts = [];
    // Split by paragraph, then sentence, then hard slice
    const paragraphs = unit.split(/\n\s*\n/);
    let acc = '';
    for (const para of paragraphs) {
      if ((acc ? acc.length + 2 : 0) + para.length <= limit) {
        acc = acc ? `${acc}\n\n${para}` : para;
      } else {
        if (acc) {
          parts.push(acc);
          acc = '';
        }
        if (para.length <= limit) {
          acc = para;
        } else {
          const sentences = para.split(/(?<=[.!?])\s+/);
          for (const s of sentences) {
            if ((acc ? acc.length + 1 : 0) + s.length <= limit) {
              acc = acc ? `${acc} ${s}` : s;
            } else {
              if (acc) {
                parts.push(acc);
                acc = '';
              }
              if (s.length <= limit) {
                acc = s;
              } else {
                for (let k = 0; k < s.length; k += limit) {
                  parts.push(s.slice(k, k + limit));
                }
              }
            }
          }
        }
      }
    }
    if (acc) parts.push(acc);
    return parts;
  };

  for (const page of cleanPages) {
    const startsNewChapter = /^(?:Chapter\s+\d+|Section\s+\d+|\d+\.\d+\s+[A-Z])/i.test(
      page.text.trim()
    );
    if (
      buffer.trim().length > 0 &&
      (pagesInCurrentChunk >= effectiveMaxPages ||
        (startsNewChapter && pagesInCurrentChunk >= 2))
    ) {
      flushBuffer(page.pageNumber);
    }

    const taggedPage = `[Page ${page.pageNumber}] ${page.text}`;
    const subUnits = splitLargeUnit(taggedPage, chunkSize - Math.min(chunkOverlap, 600));

    for (const unit of subUnits) {
      if (buffer.length + unit.length + 2 > chunkSize && buffer.trim().length > 0) {
        flushBuffer(page.pageNumber);
      }
      buffer = buffer ? `${buffer}\n\n${unit}` : unit;
      endPage = page.pageNumber;
    }
    pagesInCurrentChunk += 1;
  }

  if (buffer.trim().length > 0) {
    flushBuffer(endPage);
  }

  return chunks;
}

/**
 * Deterministic normalized hash for deduplicating MCQs across PDF chunks.
 */
export function computeQuestionHash(questionText = '') {
  const normalized = String(questionText)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `qh_${(hash >>> 0).toString(16)}`;
}

/**
 * Groups page-by-page PDF text into 3 to 5 logical page-range chunks (capped at 36,000 chars).
 */
export function chunkPdfPages(pages = [], maxTotalChars = MAX_PDF_BANK_CHARS) {
  const cleanPages = [];
  let runningChars = 0;

  for (let i = 0; i < pages.length; i++) {
    const pageObj = pages[i];
    const pageNum = pageObj.pageNumber || i + 1;
    const rawText = String(pageObj.text || '').replace(/\s+/g, ' ').trim();
    if (!rawText) continue;

    const remaining = maxTotalChars - runningChars;
    if (remaining <= 0) break;

    const clipped = rawText.slice(0, remaining);
    runningChars += clipped.length;
    cleanPages.push({ pageNumber: pageNum, text: clipped });
  }

  if (cleanPages.length === 0) return [];

  // Target 3 to 5 chunks depending on page count
  const targetChunkCount =
    cleanPages.length <= 2
      ? cleanPages.length
      : cleanPages.length <= 6
      ? 3
      : cleanPages.length <= 12
      ? 4
      : 5;

  const pagesPerChunk = Math.ceil(cleanPages.length / targetChunkCount);
  const chunks = [];

  for (let i = 0; i < cleanPages.length; i += pagesPerChunk) {
    const slice = cleanPages.slice(i, i + pagesPerChunk);
    const firstPage = slice[0].pageNumber;
    const lastPage = slice[slice.length - 1].pageNumber;
    const pageRef = firstPage === lastPage ? `Page ${firstPage}` : `Pages ${firstPage}â€“${lastPage}`;
    const text = slice.map((p) => `[Page ${p.pageNumber}] ${p.text}`).join('\n\n');
    chunks.push({
      chunkIndex: chunks.length,
      pageRef,
      startPage: firstPage,
      endPage: lastPage,
      text,
    });
  }

  return chunks;
}

/**
 * Normalizes and deduplicates an array of MCQ objects by questionHash.
 */
export function deduplicateQuestionBank(questions = [], materialId = null) {
  const seenHashes = new Set();
  const result = [];

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    if (!q || !q.question || !Array.isArray(q.options) || q.options.length < 2) continue;

    const questionHash = q.questionHash || computeQuestionHash(q.question);
    if (seenHashes.has(questionHash)) continue;
    seenHashes.add(questionHash);

    const meta = q.metadata || {};
    const conceptTag = q.conceptTag || meta.concept_tag || 'Core Concept';
    const subtopic = q.subtopic || meta.subtopic || conceptTag;
    const difficultyScore = Number(q.difficultyScore ?? meta.difficulty_score ?? 6);
    const expectedTimeSec = Number(q.expectedTimeSec ?? meta.expected_time_sec ?? 45);
    const correctIndex = Number(q.correctIndex ?? q.correct_index ?? 0);
    const distractorDiagnosis = q.distractorDiagnosis || meta.distractor_diagnosis || {};
    const remediationHint = q.remediationHint || meta.remediation_hint || '';
    const pageRef = q.pageRef || 'Pages 1â€“3';
    const id = q._id || q.id || `${materialId || 'mat'}_${questionHash}`;

    result.push({
      _id: id,
      id,
      materialId: q.materialId || materialId,
      pageRef,
      conceptTag,
      subtopic,
      difficultyScore,
      expectedTimeSec,
      question: q.question,
      options: q.options,
      correctIndex,
      correct_index: correctIndex,
      distractorDiagnosis,
      remediationHint,
      questionHash,
      metadata: {
        concept_tag: conceptTag,
        subtopic,
        difficulty_score: difficultyScore,
        bloom_level: meta.bloom_level || 'Analyze',
        expected_time_sec: expectedTimeSec,
        distractor_diagnosis: distractorDiagnosis,
        remediation_hint: remediationHint,
      },
    });
  }

  return result;
}

/**
 * Stratified Round-Robin 6-Question Sampler.
 * Guarantees widest topic spread across unseen questions; recycles weak concepts if bank < 6 unseen.
 */
export function drawStratifiedSixQuestions({
  bank = [],
  seenQuestionIds = [],
  weakQuestionIds = [],
  count = 6,
}) {
  if (!Array.isArray(bank) || bank.length === 0) {
    return { selectedQuestions: [], newlyServedIds: [], bankRecycled: false };
  }

  const seenSet = new Set(seenQuestionIds);
  const weakSet = new Set(weakQuestionIds);
  const unseen = bank.filter((q) => !seenSet.has(q._id || q.id));

  // Round-robin pick from topic buckets
  const pickRoundRobin = (pool, maxCount, excludeIds = new Set()) => {
    const buckets = new Map();
    for (const q of pool) {
      const qId = q._id || q.id;
      if (excludeIds.has(qId)) continue;
      const bucketKey = `${q.conceptTag || q.pageRef || 'General'}`;
      if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
      buckets.get(bucketKey).push(q);
    }

    const picked = [];
    const bucketKeys = Array.from(buckets.keys());
    let exhausted = false;

    while (picked.length < maxCount && !exhausted) {
      exhausted = true;
      for (const key of bucketKeys) {
        if (picked.length >= maxCount) break;
        const arr = buckets.get(key);
        if (arr && arr.length > 0) {
          const item = arr.shift();
          picked.push(item);
          excludeIds.add(item._id || item.id);
          exhausted = false;
        }
      }
    }
    return picked;
  };

  const usedIds = new Set();
  const selected = pickRoundRobin(unseen, count, usedIds);
  let bankRecycled = false;

  if (selected.length < count && bank.length > selected.length) {
    bankRecycled = true;
    const needed = count - selected.length;
    const priorityWeakPool = bank.filter(
      (q) => !usedIds.has(q._id || q.id) && weakSet.has(q._id || q.id)
    );
    const weakPicked = pickRoundRobin(priorityWeakPool, needed, usedIds);
    selected.push(...weakPicked);

    if (selected.length < count) {
      const remainingPool = bank.filter((q) => !usedIds.has(q._id || q.id));
      const extraPicked = pickRoundRobin(remainingPool, count - selected.length, usedIds);
      selected.push(...extraPicked);
    }
  }

  const newlyServedIds = selected.map((q) => q._id || q.id);
  return {
    selectedQuestions: selected,
    newlyServedIds,
    bankRecycled,
  };
}

/**
 * Evaluates student answers and silent timing/switch telemetry into behavioural classifications.
 */
export function evaluateQuizTelemetry({ questions = [], answers = {}, telemetry = {} }) {
  let correctCount = 0;
  const behavioralCounts = {
    solidMastery: 0,
    conceptualConfusion: 0,
    rushedGuess: 0,
    luckyGuess: 0,
  };
  const weakQuestionIds = [];
  const missedDiagnoses = [];
  const itemResults = [];

  questions.forEach((q, idx) => {
    const qId = q._id || q.id;
    const correctIdx = q.correctIndex ?? q.correct_index ?? 0;
    const selectedIdx = answers[qId];
    const isCorrect = selectedIdx === correctIdx;
    if (isCorrect) correctCount += 1;

    const t = telemetry[qId] || {};
    const timeSpentSec = Number(t.time_spent_sec ?? q.expectedTimeSec ?? 40);
    const switches = Number(t.option_switches ?? 0);

    let classification = 'Solid Mastery';
    if (isCorrect) {
      if (timeSpentSec < 10 || switches >= 2) {
        classification = 'Lucky Guess';
        behavioralCounts.luckyGuess += 1;
      } else {
        classification = 'Solid Mastery';
        behavioralCounts.solidMastery += 1;
      }
    } else {
      weakQuestionIds.push(qId);
      if (timeSpentSec < 15) {
        classification = 'Rushed Guess';
        behavioralCounts.rushedGuess += 1;
      } else {
        classification = 'Conceptual Confusion';
        behavioralCounts.conceptualConfusion += 1;
      }

      const diagMap = q.distractorDiagnosis || q.metadata?.distractor_diagnosis || {};
      const diagMsg =
        selectedIdx !== undefined && diagMap[String(selectedIdx)]
          ? diagMap[String(selectedIdx)]
          : 'Concept skipped or needs focused review.';

      missedDiagnoses.push({
        questionId: qId,
        questionNum: idx + 1,
        conceptTag: q.conceptTag || q.metadata?.concept_tag || 'Core Concept',
        subtopic: q.subtopic || q.metadata?.subtopic || '',
        pageRef: q.pageRef || 'Pages 1â€“3',
        classification,
        diagnosis: diagMsg,
        remediationHint: q.remediationHint || q.metadata?.remediation_hint || '',
      });
    }

    itemResults.push({
      questionId: qId,
      isCorrect,
      classification,
      timeSpentSec,
      optionSwitches: switches,
    });
  });

  const scorePct = questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
  return {
    scorePct,
    correctCount,
    totalQuestions: questions.length,
    behavioralCounts,
    weakQuestionIds,
    missedDiagnoses,
    itemResults,
  };
}

/**
 * Strips internal RAG/chunking metadata (PDF filenames, page numbers, concept section counts,
 * and chunk IDs) from student-facing quiz stems, options, and explanations.
 */
export function stripQuizMetadata(text = '') {
  return sanitizeStudyText(text);
}
