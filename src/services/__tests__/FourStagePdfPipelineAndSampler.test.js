// src/services/__tests__/FourStagePdfPipelineAndSampler.test.js
import { describe, it, expect, beforeEach } from 'vitest';
import { chunkCleanedPages } from '../pdfExtractor';
import { generateKnowledgeFromChunks } from '../mcqGenerator';
import { saveCourseMaterial, saveQuestionBank, getPdfByMaterial } from '../dbClient';
import { sampleQuizQuestions, recordCorrectlyAnsweredQuestions } from '../quizSampler';

describe('Decoupled 4-Stage 110-Page PDF Pipeline & Fisher-Yates Quiz Sampler', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves intact PDF first, splits 110 pages into >=30 chunks, and generates >=50 Flashcards & >=50 MCQs', async () => {
    const rawPdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const docId = 'doc-110p-1';

    // Stage 1: Immediate intact binary save
    const saved = await saveCourseMaterial({
      documentId: docId,
      title: 'Systems Architecture Handbook',
      courseId: 'pl_sys_110',
      pageCount: 110,
      fileSize: 8200000,
      pdfBuffer: rawPdfBytes.buffer,
      userRole: 'teacher',
    });
    expect(saved?.data?.id).toBe(docId);
    const vault = await getPdfByMaterial(docId);
    expect(vault?.pdfBuffer).toBeDefined();

    // Stage 2: 110 pages -> >= 30 deterministic chunks
    const pages = Array.from({ length: 110 }, (_, idx) => ({
      pageNumber: idx + 1,
      text: `Chapter ${Math.floor(idx / 3) + 1}: Topic ${idx + 1} explains deterministic state replication, consensus quorums, and bounded retry backoff. Checkpoints persist snapshots safely to durable logs.`,
    }));

    const chunks = chunkCleanedPages(pages, {
      targetChars: 1900,
      overlapChars: 150,
      maxPagesPerChunk: 3,
    });
    expect(chunks.length).toBeGreaterThanOrEqual(30);

    // Stage 3: Batches of 3 -> >= 50 Flashcards & >= 50 MCQs
    const knowledge = await generateKnowledgeFromChunks({
      chunks,
      title: 'Systems Architecture Handbook',
      courseId: 'pl_sys_110',
      pdfId: docId,
    });

    expect(knowledge.flashcards.length).toBeGreaterThanOrEqual(50);
    expect(knowledge.mcqs.length).toBeGreaterThanOrEqual(50);
    const serialized = JSON.stringify(knowledge.mcqs);
    expect(serialized).not.toContain('high-skew production workloads');
    expect(serialized).not.toMatch(/\[Page\s+\d+\]/i);
  });

  it('samples 6 unseen randomized questions per test attempt without repeating correctly answered IDs until exhausted', async () => {
    const pool = Array.from({ length: 12 }, (_, idx) => ({
      id: `q_pool_${idx + 1}`,
      courseId: 'pl_sys_110',
      lectureId: 'lec_1_1',
      question: `Question ${idx + 1} about consensus`,
      options: ['Wrong A', 'Correct B', 'Wrong C', 'Wrong D'],
      correctIndex: 1,
    }));
    await saveQuestionBank('mat-sampler-1', pool);

    const run1 = sampleQuizQuestions({
      userId: 'stu-sampler-1',
      courseId: 'pl_sys_110',
      lectureId: 'lec_1_1',
      materialId: 'mat-sampler-1',
      count: 6,
      poolOverride: pool,
    });
    expect(run1).toHaveLength(6);

    // Mark run1 questions as answered correctly
    recordCorrectlyAnsweredQuestions({
      userId: 'stu-sampler-1',
      courseId: 'pl_sys_110',
      questionIds: run1.map((q) => q.id),
    });

    // Run 2 must return the remaining 6 unseen questions with zero overlap
    const run2 = sampleQuizQuestions({
      userId: 'stu-sampler-1',
      courseId: 'pl_sys_110',
      lectureId: 'lec_1_1',
      materialId: 'mat-sampler-1',
      count: 6,
      poolOverride: pool,
    });
    expect(run2).toHaveLength(6);
    const run1Ids = new Set(run1.map((q) => q.id));
    expect(run2.some((q) => run1Ids.has(q.id))).toBe(false);
  });
});
