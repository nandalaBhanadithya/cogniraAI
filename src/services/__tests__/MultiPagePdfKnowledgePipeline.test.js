// src/services/__tests__/MultiPagePdfKnowledgePipeline.test.js
import { describe, it, expect, beforeEach } from 'vitest';
import { recursiveChunkPages, deduplicateQuestionBank } from '../quizEngine';
import { executeAiAction } from '../aiClient';
import {
  saveCourseMaterial,
  saveQuestionBank,
  saveFlashcards,
  buildTopicWiseFlashcardsFromQuestions,
  drawUniqueTest,
  getPdfByMaterial,
  getCachedLibraryPdfs,
  getCachedCoursePdfs,
} from '../dbClient';

describe('Multi-Page PDF Chunking, Real-Content MCQ Bank (>6) & Student Library Persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('produces multiple distinct topic chunks across pages and saves intact PDF to Course & Student Library', async () => {
    const pages = Array.from({ length: 16 }, (_, idx) => ({
      pageNumber: idx + 1,
      text: `Chapter ${idx + 1}: JavaScript Closures and EventLoop.${idx + 1} explains lexical scope bindings and microtask queue scheduling in detail. Promises resolve asynchronously via Promise.then handlers.`,
    }));

    const chunks = recursiveChunkPages(pages, { chunkSize: 2700, chunkOverlap: 250, maxPagesPerChunk: 4 });
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(chunks[0].pageRef).toContain('Page');

    const rawPdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const matRes = await saveCourseMaterial({
      documentId: 'mat-js-490',
      title: 'JavaScript Guide',
      courseId: 'pl_js_001',
      pageCount: 16,
      fileSize: 4096000,
      pdfBuffer: rawPdfBytes.buffer,
      chunks,
      userRole: 'teacher',
    });

    expect(matRes?.data?.fileSize).toBe(4096000);
    expect(getCachedCoursePdfs('pl_js_001').some((m) => m.id === 'mat-js-490')).toBe(true);
    expect(getCachedLibraryPdfs().some((m) => m.id === 'mat-js-490')).toBe(true);

    const vault = await getPdfByMaterial('mat-js-490');
    expect(vault?.pdfBuffer).toBeDefined();
  });

  it('generates an uncapped >6 MCQ bank with zero generic filler or [Page X] leaks and samples 6 unseen per student run', async () => {
    const chunkTexts = [
      'Lexical scoping binds inner functions to outer environment variables. Closures retain access to outer variables even after the parent function returns. Memory leaks can occur if unused references stay captured.',
      'JavaScript EventLoop processes synchronous call stack frames before draining the microtask queue. Promise.all rejects immediately if any input promise rejects. Async functions always return a Promise.',
      'Prototypal inheritance delegates property lookups along the prototype chain. Object.create establishes a direct prototype link without invoking a constructor function.',
    ];

    const rawQuestions = [];
    for (let i = 0; i < chunkTexts.length; i++) {
      const res = await executeAiAction('generate_chunk_mcqs', {
        topic: 'JavaScript Fundamentals',
        pageRef: `Pages ${i * 4 + 1}–${i * 4 + 4}`,
        chunkIndex: i,
        extracted_text: chunkTexts[i],
      });
      rawQuestions.push(...(res.questions || []));
    }

    const bank = deduplicateQuestionBank(rawQuestions);
    expect(bank.length).toBeGreaterThan(6);

    const serialized = JSON.stringify(bank);
    expect(serialized).not.toContain('high-skew production workloads');
    expect(serialized).not.toMatch(/\[Page\s+\d+\]/i);

    await saveQuestionBank('mat-js-bank', bank);

    const topicCards = buildTopicWiseFlashcardsFromQuestions({
      questions: bank,
      materialId: 'mat-js-bank',
      courseId: 'pl_js_001',
      fallbackTitle: 'JavaScript Fundamentals',
    });
    expect(topicCards.length).toBeGreaterThanOrEqual(3);
    await saveFlashcards(topicCards);

    // Student quiz runtime samples 6 unseen questions per run
    const run1 = await drawUniqueTest({ materialId: 'mat-js-bank', studentId: 'stu-1' });
    expect(run1.selectedQuestions).toHaveLength(6);
  });
});
