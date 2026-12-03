// src/components/__tests__/ZeroDepPdfDocxAndFlashcards.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

import {
  saveCourseMaterial,
  getPdfByMaterial,
  saveFlashcards,
  getCachedFlashcards,
  buildTopicWiseFlashcardsFromQuestions,
} from '../../services/dbClient';
import { extractDocxToHtml } from '../../services/pdfExtractor';
import { markPdfPageRead, getCachedPdfPageProgress } from '../../services/theaterSync';
import FlashcardsView from '../student/FlashcardsView';
import StudySideDrawer from '../StudySideDrawer';
import ModuleMatrix from '../student/ModuleMatrix';

function buildStoredZip(entries) {
  const encoder = new TextEncoder();
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, content } of entries) {
    const nameBytes = encoder.encode(name);
    const dataBytes = typeof content === 'string' ? encoder.encode(content) : content;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lfhView = new DataView(lfh.buffer);
    lfhView.setUint32(0, 0x04034b50, true);
    lfhView.setUint16(4, 20, true);
    lfhView.setUint16(8, 0, true); // stored (no compression)
    lfhView.setUint32(18, dataBytes.length, true);
    lfhView.setUint32(22, dataBytes.length, true);
    lfhView.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, dataBytes);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cdView = new DataView(cdh.buffer);
    cdView.setUint32(0, 0x02014b50, true);
    cdView.setUint16(4, 20, true);
    cdView.setUint16(6, 20, true);
    cdView.setUint16(10, 0, true);
    cdView.setUint32(20, dataBytes.length, true);
    cdView.setUint32(24, dataBytes.length, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    cdParts.push(cdh);

    offset += lfh.length + dataBytes.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, offset, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...cdParts, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out.buffer;
}

describe('Zero-Dependency PDF Vault, DOCX Parser, 3D Flashcards & PDF Progress Sync', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores intact PDF ArrayBuffer in IndexedDB vault and generates non-empty topic-wise flashcards', async () => {
    const rawBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]); // %PDF-1.7
    const docId = 'doc-idb-test-1';
    const matRes = await saveCourseMaterial({
      documentId: docId,
      title: 'Graphs & Trees',
      sourceType: 'pdf',
      pageCount: 24,
      pdfBuffer: rawBytes.buffer,
      mimeType: 'application/pdf',
      userRole: 'teacher',
    });

    expect(matRes?.data?.id).toBe(docId);
    const vaultEntry = await getPdfByMaterial(docId);
    expect(vaultEntry).not.toBeNull();
    expect(vaultEntry.pdfBuffer).toBeDefined();
    expect(new Uint8Array(vaultEntry.pdfBuffer).slice(0, 4)).toEqual(new Uint8Array([37, 80, 68, 70]));

    const questions = [
      {
        conceptTag: 'Binary Search Trees',
        question: 'What is the average search complexity in a balanced BST?',
        explanation: 'A balanced BST halves the search space at each level, giving O(log n) lookup.',
      },
      {
        conceptTag: 'Binary Search Trees',
        question: 'Which traversal yields sorted keys from a BST?',
        explanation: 'Inorder traversal visits left subtree, root, then right subtree in ascending order.',
      },
      {
        conceptTag: 'Dijkstra Algorithm',
        question: 'Why does Dijkstra require non-negative edge weights?',
        explanation: 'Greedy relaxation assumes finalized vertices cannot be improved by later paths.',
      },
    ];

    const topicCards = buildTopicWiseFlashcardsFromQuestions({
      questions,
      materialId: docId,
      fallbackTitle: 'Graphs & Trees',
    });
    expect(topicCards.length).toBe(2);
    expect(topicCards[0].topicTitle).toBe('Binary Search Trees');
    expect(topicCards[0].summaryPoints.length).toBe(2);
    expect(topicCards[0].frontPrompt).toContain('balanced BST');
    expect(topicCards[0].backExplanation.length).toBeGreaterThan(10);

    await saveFlashcards(topicCards);
    const cached = getCachedFlashcards();
    const savedBst = cached.find((c) => c.topicTitle === 'Binary Search Trees');
    expect(savedBst).toBeDefined();
    expect(savedBst.front_prompt).toBeTruthy();
    expect(savedBst.back_explanation).toBeTruthy();
  });

  it('renders FlashcardsView as a 3-column grid with centered 3D flip modal and no View Source PDF clutter', () => {
    const onReviewDecision = vi.fn();
    const cards = [
      {
        id: 'fc-1',
        topicTitle: 'Dynamic Programming',
        concept_tag: 'Dynamic Programming',
        front_prompt: 'When does a problem exhibit optimal substructure?',
        back_explanation: 'When an optimal solution can be built from optimal solutions to subproblems.',
        summaryPoints: [
          'Optimal substructure allows recursive decomposition.',
          'Overlapping subproblems justify memoization or tabulation.',
        ],
        srsStage: 0,
      },
    ];

    render(
      <FlashcardsView
        dueFlashcards={cards}
        hiddenScheduledCount={0}
        maturedDueCount={0}
        onReviewDecision={onReviewDecision}
      />
    );

    expect(screen.queryByText(/View Source PDF/i)).not.toBeInTheDocument();
    const cardTile = screen.getByText('When does a problem exhibit optimal substructure?');
    fireEvent.click(cardTile);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText(/Reveal Explanation/i)).toBeInTheDocument();

    // Flip with Space key
    fireEvent.keyDown(window, { key: ' ' });
    expect(
      screen.getByText('Overlapping subproblems justify memoization or tabulation.')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Got It' }));
    expect(onReviewDecision).toHaveBeenCalledWith(expect.objectContaining({ id: 'fc-1' }), 'got_it');
  });

  it('parses .docx word/document.xml using zero-dependency ZIP + DOMParser preserving headings, lists, bold, italic, and tables', async () => {
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p>
            <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
            <w:r><w:t>Operating Systems Notes</w:t></w:r>
          </w:p>
          <w:p>
            <w:r><w:rPr><w:b/></w:rPr><w:t>Scheduling</w:t></w:r>
            <w:r><w:t> balances </w:t></w:r>
            <w:r><w:rPr><w:i/></w:rPr><w:t>throughput</w:t></w:r>
          </w:p>
          <w:p>
            <w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>
            <w:r><w:t>Round Robin uses a fixed time quantum</w:t></w:r>
          </w:p>
          <w:tbl>
            <w:tr>
              <w:tc><w:p><w:r><w:t>Algorithm</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>Preemptive</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:p><w:r><w:t>FCFS</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>No</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
        </w:body>
      </w:document>`;

    const zipBuffer = buildStoredZip([{ name: 'word/document.xml', content: documentXml }]);
    const parsed = await extractDocxToHtml(zipBuffer);

    expect(parsed.htmlContent).toContain('<h1>Operating Systems Notes</h1>');
    expect(parsed.htmlContent).toContain('<strong>Scheduling</strong>');
    expect(parsed.htmlContent).toContain('<em>throughput</em>');
    expect(parsed.htmlContent).toContain('<ul>\n<li>Round Robin uses a fixed time quantum</li>\n</ul>');
    expect(parsed.htmlContent).toContain('<table><tbody><tr><th><p>Algorithm</p></th>');
    expect(parsed.text).toContain('Operating Systems Notes');
  });

  it('renders StudySideDrawer in full-viewport mode, syncs pdf_progress on open/page turn, and updates ModuleMatrix', async () => {
    const materials = [
      {
        id: 'mat-docx-1',
        title: 'Concurrency Guide',
        pageCount: 2,
        htmlContent: '<h1>Mutex Locks</h1><p>Ensure mutual exclusion.</p>',
      },
    ];

    const { container, rerender } = render(
      <StudySideDrawer
        isOpen={true}
        onOpen={vi.fn()}
        onClose={vi.fn()}
        activeTab="cheatsheets"
        onTabChange={vi.fn()}
        materials={materials}
        initialMaterialId="mat-docx-1"
        initialPage={1}
        studentId="stu-sync-1"
      />
    );

    expect(screen.getByText('Mutex Locks')).toBeInTheDocument();
    const drawerContainer = container.querySelector('.fixed');
    expect(drawerContainer).toHaveClass('inset-0', 'h-screen', 'w-screen');

    await waitFor(() => {
      const prog = getCachedPdfPageProgress('mat-docx-1', 2, 'stu-sync-1');
      expect(prog.readPages).toEqual([1]);
      expect(prog.lastPage).toBe(1);
    });

    // Simulate turning to page 2 -> 100% Completed
    await markPdfPageRead('mat-docx-1', 2, 2, 'stu-sync-1');
    const prog2 = getCachedPdfPageProgress('mat-docx-1', 2, 'stu-sync-1');
    expect(prog2.readPages).toEqual([1, 2]);
    expect(prog2.lastPage).toBe(2);

    // Teacher Preview Mode must NOT write to pdf_progress for another student
    rerender(
      <StudySideDrawer
        isOpen={true}
        onOpen={vi.fn()}
        onClose={vi.fn()}
        activeTab="cheatsheets"
        onTabChange={vi.fn()}
        materials={materials}
        initialMaterialId="mat-docx-1"
        initialPage={1}
        studentId="stu-preview-should-not-write"
        isPreviewMode={true}
      />
    );
    const previewProg = getCachedPdfPageProgress('mat-docx-1', 2, 'stu-preview-should-not-write');
    expect(previewProg.readPages).toEqual([]);

    // ModuleMatrix Reference Material tab reflects X / Total Pages Read, Continue (Page N), and Completed
    render(
      <ModuleMatrix
        modules={[
          {
            id: 'mat-docx-1',
            type: 'pdf',
            code: 'PDF 1',
            title: 'Concurrency Guide',
            subtitle: '2 pages',
            passivePct: 50,
            readPagesCount: 1,
            totalPages: 2,
            lastPage: 2,
            activePct: null,
          },
          {
            id: 'mat-pdf-done',
            type: 'pdf',
            code: 'PDF 2',
            title: 'Completed Notes',
            subtitle: '4 pages',
            passivePct: 100,
            readPagesCount: 4,
            totalPages: 4,
            lastPage: 4,
            activePct: 90,
          },
        ]}
      />
    );

    fireEvent.click(screen.getByRole('tab', { name: /Reference Material/i }));
    expect(screen.getByText('1 / 2 Pages Read')).toBeInTheDocument();
    expect(screen.getByText('Continue (Page 2)')).toBeInTheDocument();
    expect(screen.getByText('4 / 4 Pages Read')).toBeInTheDocument();
    expect(screen.getByText('Completed')).toBeInTheDocument();
  });
});
