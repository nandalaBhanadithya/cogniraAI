// src/components/__tests__/PdfMultiPageAndAccumulationRegression.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import {
  saveCourseMaterial,
  savePdfBinaryToVault,
  getPdfBinaryFromVault,
} from '../../services/dbClient';
import { chunkCleanedPages } from '../../services/pdfExtractor';
import { generateKnowledgeFromChunks } from '../../services/mcqGenerator';
import { getCachedPdfPageProgress } from '../../services/theaterSync';
import PDFReferenceReader from '../student/PDFReferenceReader';

describe('Multi-Page PDF Rendering & Full-Corpus MCQ/Flashcard Accumulation Regressions', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('loads totalPages === 15 from IndexedDB vault, navigates Page 1 -> Page 2 -> Page 10 without revoking Blob URL, and tracks readPages', async () => {
    const rawPdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const pdfId = 'doc-15p-reg';

    await saveCourseMaterial({
      documentId: pdfId,
      title: 'Distributed Consensus Manual',
      courseId: 'pl_dist_15',
      pageCount: 15,
      pdfBuffer: rawPdfBytes.buffer,
      userRole: 'teacher',
    });

    await savePdfBinaryToVault(pdfId, rawPdfBytes.buffer, {
      title: 'Distributed Consensus Manual',
      totalPages: 15,
      courseId: 'pl_dist_15',
    });

    const vault = await getPdfBinaryFromVault(pdfId);
    expect(vault.totalPages).toBe(15);

    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const createSpy = vi.fn(() => 'blob:mock-15p-pdf');
    const revokeSpy = vi.fn();
    URL.createObjectURL = createSpy;
    URL.revokeObjectURL = revokeSpy;

    const conceptIndex = Array.from({ length: 15 }, (_, idx) => ({
      sectionTitle: `Section ${idx + 1}`,
      pageRef: `Page ${idx + 1}`,
      startPage: idx + 1,
      highlightSnippet: `Key concept on page ${idx + 1}`,
    }));

    const { unmount } = render(
      <PDFReferenceReader
        pdfId={pdfId}
        title="Distributed Consensus Manual"
        totalPages={15}
        conceptIndex={conceptIndex}
        userId="stu-15p"
        courseId="pl_dist_15"
        onBack={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('pdf-binary-viewer')).toBeInTheDocument();
    });
    expect(screen.getByText('Page 1 of 15')).toBeInTheDocument();
    expect(createSpy).toHaveBeenCalledTimes(1);

    // Navigate to Page 2 via Next
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    await waitFor(() => {
      expect(screen.getByText('Page 2 of 15')).toBeInTheDocument();
    });

    // Jump directly to Page 10 via Concept Index
    fireEvent.click(screen.getByText('Section 10'));
    await waitFor(() => {
      expect(screen.getByText('Page 10 of 15')).toBeInTheDocument();
    });

    // Blob URL must NOT be revoked on page navigation
    expect(revokeSpy).not.toHaveBeenCalled();

    const prog = getCachedPdfPageProgress(pdfId, 15, 'stu-15p');
    expect(prog.readPages).toEqual(expect.arrayContaining([1, 2, 10]));
    expect(prog.lastPage).toBe(10);

    unmount();
    expect(revokeSpy).toHaveBeenCalledTimes(1);

    URL.createObjectURL = origCreateObjectUrl;
    URL.revokeObjectURL = origRevokeObjectUrl;
  });

  it('accumulates >= 25 unique MCQs and >= 25 Flashcards across a 15-chunk corpus with zero [Page X], (Case 1), or disclaimer leaks', async () => {
    const pages = Array.from({ length: 30 }, (_, idx) => ({
      pageNumber: idx + 1,
      text: `GoalKicker.com Free Programming Books Disclaimer. Chapter ${idx + 1}: ConceptModule${idx + 1} explains asynchronous callbacks, event loop phases, and deterministic state transitions. WeakMap${idx + 1} holds weak object references without preventing garbage collection.`,
    }));

    const chunks = chunkCleanedPages(pages, {
      targetChars: 1800,
      overlapChars: 150,
      maxPagesPerChunk: 2,
    });
    expect(chunks.length).toBeGreaterThanOrEqual(15);

    const knowledge = await generateKnowledgeFromChunks({
      chunks: chunks.slice(0, 15),
      title: 'JavaScript Deep Dive',
      courseId: 'pl_js_deep',
      pdfId: 'doc-js-deep',
    });

    expect(knowledge.mcqs.length).toBeGreaterThanOrEqual(25);
    expect(knowledge.flashcards.length).toBeGreaterThanOrEqual(25);

    const serialized = JSON.stringify(knowledge);
    expect(serialized).not.toMatch(/\[Page\s+\d+\]/i);
    expect(serialized).not.toContain('(Case 1)');
    expect(serialized).not.toContain('GoalKicker.com');
    expect(serialized).not.toContain('high-skew production workloads');
  });
});
