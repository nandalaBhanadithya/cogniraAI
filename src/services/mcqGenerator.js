// src/services/mcqGenerator.js
import { executeAiAction, stripBoilerplateText } from './aiClient';
import { deduplicateQuestionBank } from './quizEngine';
import { sanitizeStudyText } from '../utils/sanitizeStudyText';

function cleanChunkText(raw = '') {
  return stripBoilerplateText(
    String(raw || '')
      .replace(/\[\s*Pages?\s*\d+(?:\s*[–-]\s*\d+)?\s*\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function splitSentences(text = '') {
  const parts = String(text || '')
    .split(/(?<=[.!?])\s+|;\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
  if (parts.length >= 2) return parts;
  // Split single long text into 2+ clauses if needed
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length >= 10) {
    const mid = Math.ceil(words.length / 2);
    return [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
  }
  return text ? [text, `${text} (application and edge cases)`] : [];
}

function buildDeterministicChunkItems({
  chunk,
  titleClean,
  courseId,
  moduleId,
  lectureId,
  pdfId,
}) {
  const idx = Number(chunk.chunkIndex ?? chunk.chunk_index ?? 0);
  const cleaned = cleanChunkText(chunk.text || '');
  const sentences = splitSentences(cleaned);
  const heading = sanitizeStudyText(chunk.topicHeading || `${titleClean} Concept ${idx + 1}`);

  const mcqs = [];
  const flashcards = [];
  const count = Math.min(3, Math.max(2, sentences.length));

  for (let i = 0; i < count; i++) {
    const s = sentences[i % sentences.length] || `${heading} defines core runtime behavior.`;
    const other = sentences[(i + 1) % sentences.length] || 'Default behavior without explicit checks.';
    const concept = `${heading} (${i + 1})`;
    const keyClause = s.split(/[.,:;]/)[0].split(/\s+/).slice(0, 6).join(' ').trim();
    const cleanStem = sanitizeStudyText(
      `In ${titleClean}, regarding "${keyClause}" (${heading}), which statement is accurate?`
    );
    const correctAns = sanitizeStudyText(s.length > 130 ? `${s.slice(0, 127).trim()}...` : s);

    mcqs.push({
      id: `${pdfId || 'pdf'}_c${idx}_m${i + 1}`,
      courseId: courseId || null,
      moduleId: moduleId || null,
      lectureId: lectureId || null,
      pdfId: pdfId || null,
      topic: heading,
      difficulty: 5 + ((idx + i) % 4),
      question: cleanStem,
      options: [
        sanitizeStudyText(`Unrelated rule: ${other.slice(0, 80)}`),
        correctAns,
        sanitizeStudyText(`Reverses ${heading}: always bypasses validation.`),
        sanitizeStudyText(`Restricts ${heading} to synchronous static blocks only.`),
      ],
      correctIndex: 1,
      explanation: sanitizeStudyText(s),
      metadata: {
        concept_tag: heading,
        subtopic: concept,
      },
    });

    flashcards.push({
      id: `fc_${pdfId || 'pdf'}_c${idx}_${i + 1}`,
      courseId: courseId || null,
      playlistId: courseId || null,
      moduleId: moduleId || null,
      lectureId: lectureId || null,
      materialId: pdfId || null,
      pdfId: pdfId || null,
      topicTitle: heading,
      conceptTag: heading,
      summaryPoints: [sanitizeStudyText(s), ...(other !== s ? [sanitizeStudyText(other)] : [])],
      question: sanitizeStudyText(`What are the key rules and behavior of ${heading}?`),
      answer: sanitizeStudyText(s),
      frontPrompt: sanitizeStudyText(`What are the key rules and behavior of ${heading}?`),
      backExplanation: sanitizeStudyText(s),
      srsStage: 0,
      nextReviewAt: new Date().toISOString(),
    });
  }

  return { mcqs, flashcards };
}

/**
 * Stage 3: Processes every chunk in batches of 3 via Promise.allSettled,
 * generating 2-3 Topic-Wise Flashcards and 2-3 unique MCQs per chunk.
 */
export async function generateKnowledgeFromChunks({
  chunks = [],
  title = 'Course Material',
  courseId = null,
  moduleId = null,
  lectureId = null,
  pdfId = null,
  onProgress = null,
}) {
  const titleClean = stripBoilerplateText(String(title || 'Course Material').replace(/\.[^/.]+$/, '')) || 'Course Material';
  const totalChunks = chunks.length;
  const rawMcqs = [];
  const allFlashcards = [];
  const allTopicIndex = [];

  const batchSize = 3;
  for (let b = 0; b < chunks.length; b += batchSize) {
    const batch = chunks.slice(b, b + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (ch) => {
        const aiRes = await executeAiAction('generate_chunk_mcqs', {
          topic: titleClean,
          pageRef: ch.pageRef || `Page ${ch.startPage || 1}`,
          chunkIndex: ch.chunkIndex ?? ch.chunk_index ?? 0,
          extracted_text: ch.text,
        });
        const deterministic = buildDeterministicChunkItems({
          chunk: ch,
          titleClean,
          courseId,
          moduleId,
          lectureId,
          pdfId,
        });
        const aiQuestions = Array.isArray(aiRes?.questions)
          ? aiRes.questions.map((q, qi) => ({
              ...q,
              id: q.id || `${pdfId || 'pdf'}_c${ch.chunkIndex ?? 0}_q${qi + 1}`,
              courseId: courseId || null,
              moduleId: moduleId || null,
              lectureId: lectureId || null,
              pdfId: pdfId || null,
              topic: q.metadata?.concept_tag || ch.topicHeading || titleClean,
              difficulty: q.metadata?.difficulty_score || 6,
              correctIndex: q.correct_index ?? q.correctIndex ?? 1,
              explanation: q.metadata?.remediation_hint || q.explanation || '',
            }))
          : [];

        // Guarantee >= 2 MCQs per chunk even if AI returned < 2
        const chunkMcqs =
          aiQuestions.length >= 2
            ? aiQuestions.slice(0, 3)
            : [...aiQuestions, ...deterministic.mcqs].slice(0, 3);

        return {
          mcqs: chunkMcqs,
          flashcards: deterministic.flashcards,
          topicIndex: Array.isArray(aiRes?.topicIndex) ? aiRes.topicIndex : [],
        };
      })
    );

    settled.forEach((res, idx) => {
      const ch = batch[idx];
      if (res.status === 'fulfilled' && res.value) {
        rawMcqs.push(...res.value.mcqs);
        allFlashcards.push(...res.value.flashcards);
        allTopicIndex.push(...res.value.topicIndex);
      } else {
        const fallback = buildDeterministicChunkItems({
          chunk: ch,
          titleClean,
          courseId,
          moduleId,
          lectureId,
          pdfId,
        });
        rawMcqs.push(...fallback.mcqs);
        allFlashcards.push(...fallback.flashcards);
      }
    });

    onProgress?.({
      completedChunks: Math.min(totalChunks, b + batch.length),
      totalChunks,
      mcqCount: rawMcqs.length,
      flashcardCount: allFlashcards.length,
    });
  }

  const mcqs = deduplicateQuestionBank(rawMcqs);
  return {
    mcqs,
    flashcards: allFlashcards,
    topicIndex: allTopicIndex,
  };
}
