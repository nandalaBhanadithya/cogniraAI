import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import StudySideDrawer from '../StudySideDrawer';
import {
  buildSemanticChunks,
  extractDocxLossless,
} from '../../services/documentExtractor';
import {
  savePdfToVault,
  getPdfFromVault,
  auditAndPurgeInvalidPdfs,
} from '../../services/pdfVaultService';
import * as dbClient from '../../services/dbClient';

describe('Lossless Multi-Page PDF Vault, Invalid PDF Purge & 1->100 Study Drawer Navigation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('persists all 150 pages and overlapping semantic chunks in IndexedDB without localStorage truncation, and extracts .docx cleanly', async () => {
    const pages150 = Array.from({ length: 150 }, (_, idx) => ({
      pageNumber: idx + 1,
      text: `Page ${idx + 1} content: Distributed consensus algorithms ensure fault tolerance across ${idx + 1} replicas. Boundary sentence ${idx + 1}.`,
      headings: [`Chapter ${idx + 1}`],
    }));

    const chunks = buildSemanticChunks(pages150, {
      targetChars: 1900,
      overlapChars: 150,
    });
    expect(chunks.length).toBeGreaterThanOrEqual(5);
    expect(chunks[0].startPage).toBe(1);
    expect(chunks[0].endPage).toBeGreaterThanOrEqual(1);

    await dbClient.saveCourseMaterial({
      documentId: 'mat-150-pages',
      title: 'Distributed Systems 150',
      sourceType: 'pdf',
      pageCount: 150,
      extractedText: pages150[0].text,
      pages: pages150,
      chunks,
      userRole: 'teacher',
    });

    // Full 150 pages stored in IndexedDB vault
    const vaultRecord = await getPdfFromVault('mat-150-pages');
    expect(vaultRecord).toBeTruthy();
    expect(vaultRecord.pages).toHaveLength(150);
    expect(vaultRecord.pages[99].pageNumber).toBe(100);
    expect(vaultRecord.pages[99].text).toContain('Page 100 content');

    // localStorage fallback must NOT hold the full pages[] array
    const fallbackRaw = JSON.parse(localStorage.getItem('cogniraai_pdf_vault_v1') || '{}');
    if (fallbackRaw['mat-150-pages']) {
      expect(fallbackRaw['mat-150-pages'].pages).toBeUndefined();
    }

    // Browser-native .docx extraction (plain XML fallback blob)
    const xmlBlob = new Blob(
      [
        '<w:document><w:body><w:p><w:t>Operating Systems Lecture Notes</w:t></w:p><w:p><w:t>Virtual memory maps virtual pages to physical frames.</w:t></w:p></w:body></w:document>',
      ],
      { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }
    );
    xmlBlob.name = 'os-notes.docx';
    if (!xmlBlob.arrayBuffer) {
      xmlBlob.arrayBuffer = async () => new TextEncoder().encode(await xmlBlob.text()).buffer;
    }
    const docxRes = await extractDocxLossless(xmlBlob);
    expect(docxRes.fileType).toBe('docx');
    expect(docxRes.pages.length).toBeGreaterThanOrEqual(1);
    expect(docxRes.pages[0].text).toContain('Virtual memory maps virtual pages');
  });

  it('purges invalid/broken 1-page PDF stubs while strictly preserving valid 91-page ReactNativeNotesForProfessionals', async () => {
    // 1. Seed valid 91-page PDF
    const pages91 = Array.from({ length: 91 }, (_, i) => ({
      pageNumber: i + 1,
      text: `React Native Guide Page ${i + 1}: Bridge architecture and native modules.`,
      headings: [],
    }));
    await dbClient.saveCourseMaterial({
      documentId: 'mat-rn-valid',
      title: 'ReactNativeNotesForProfessionals',
      sourceType: 'pdf',
      pageCount: 91,
      extractedText: pages91[0].text,
      pages: pages91,
      chunks: buildSemanticChunks(pages91),
      userRole: 'teacher',
    });

    // 2. Seed broken 229-page stub with only 1 stored page
    await dbClient.saveCourseMaterial({
      documentId: 'mat-alg-broken',
      title: 'AlgorithmsNotesForProfessionals',
      sourceType: 'pdf',
      pageCount: 229,
      extractedText: 'Partial page 1',
      pages: [{ pageNumber: 1, text: 'Partial page 1', headings: [] }],
      chunks: [],
      userRole: 'teacher',
    });

    // 3. Seed broken ReactJS stub with missing IndexedDB vault record
    await dbClient.saveCourseMaterial({
      documentId: 'mat-reactjs-missing',
      title: 'ReactJSNotesForProfessionals',
      sourceType: 'pdf',
      pageCount: 120,
      extractedText: 'Stub text',
      pdfBase64: 'data:application/pdf;base64,JVBERi0xLjQ=',
      userRole: 'teacher',
    });
    await dbClient.idbDeletePdfVault('mat-reactjs-missing');
    const vaultFallback = JSON.parse(localStorage.getItem('cogniraai_pdf_vault_v1') || '{}');
    delete vaultFallback['mat-reactjs-missing'];
    localStorage.setItem('cogniraai_pdf_vault_v1', JSON.stringify(vaultFallback));

    const audit = await auditAndPurgeInvalidPdfs();
    expect(audit.purged.map((p) => p.title)).toEqual(
      expect.arrayContaining(['AlgorithmsNotesForProfessionals', 'ReactJSNotesForProfessionals'])
    );
    expect(audit.purged.map((p) => p.title)).not.toContain('ReactNativeNotesForProfessionals');

    const remaining = dbClient.getCachedMaterials();
    expect(remaining.some((m) => m.title === 'ReactNativeNotesForProfessionals')).toBe(true);
    expect(remaining.some((m) => m.title === 'AlgorithmsNotesForProfessionals')).toBe(false);
    expect(remaining.some((m) => m.title === 'ReactJSNotesForProfessionals')).toBe(false);
  });

  it('navigates cleanly from page 1 to page 100 in StudySideDrawer and isolates annotations per page', async () => {
    const pages150 = Array.from({ length: 150 }, (_, idx) => ({
      pageNumber: idx + 1,
      text: `Exact extracted text for Page ${idx + 1} of 150.`,
      headings: [],
    }));
    await dbClient.saveCourseMaterial({
      documentId: 'mat-nav-150',
      title: 'Mega Reference Book',
      sourceType: 'pdf',
      pageCount: 150,
      extractedText: pages150[0].text,
      pages: pages150,
      chunks: buildSemanticChunks(pages150),
      userRole: 'teacher',
    });
    await savePdfToVault({
      id: 'mat-nav-150',
      title: 'Mega Reference Book',
      pages: pages150,
      chunks: buildSemanticChunks(pages150),
    });

    const materials = dbClient.getCachedMaterials();

    render(
      <StudySideDrawer
        isOpen={true}
        onClose={vi.fn()}
        activeTab="cheatsheets"
        onTabChange={vi.fn()}
        materials={materials}
        initialMaterialId="mat-nav-150"
        initialPage={1}
        formatTime={(s) => `${s}s`}
      />
    );

    // Hydrates page 1 cleanly
    await waitFor(() => {
      expect(screen.getByTestId('study-drawer-page-text')).toHaveTextContent(
        'Exact extracted text for Page 1 of 150.'
      );
    });

    // Jump directly from page 1 to page 100
    const pageInput = screen.getByLabelText('Jump to page number');
    fireEvent.change(pageInput, { target: { value: '100' } });
    fireEvent.submit(pageInput.closest('form'));

    await waitFor(() => {
      expect(screen.getByTestId('study-drawer-page-text')).toHaveTextContent(
        'Exact extracted text for Page 100 of 150.'
      );
    });
    expect(pageInput).toHaveValue(100);

    // Draw an annotation on page 100
    const inkCanvas = screen.getByTestId('study-drawer-ink-canvas');
    inkCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 620, height: 780 });
    fireEvent.pointerDown(inkCanvas, { clientX: 50, clientY: 50, pointerType: 'pen' });
    fireEvent.pointerMove(inkCanvas, { clientX: 120, clientY: 120, pointerType: 'pen' });
    fireEvent.pointerUp(inkCanvas);

    expect(screen.getByTestId('page-annotation-count')).toHaveTextContent('1 annotations on page 100');

    // Step to page 101 -> 0 annotations on page 101
    fireEvent.click(screen.getByLabelText('Next page'));
    await waitFor(() => {
      expect(screen.getByTestId('study-drawer-page-text')).toHaveTextContent(
        'Exact extracted text for Page 101 of 150.'
      );
    });
    expect(screen.getByTestId('page-annotation-count')).toHaveTextContent('0 annotations on page 101');

    // Step back to page 100 -> annotation persists
    fireEvent.click(screen.getByLabelText('Previous page'));
    await waitFor(() => {
      expect(screen.getByTestId('study-drawer-page-text')).toHaveTextContent(
        'Exact extracted text for Page 100 of 150.'
      );
    });
    expect(screen.getByTestId('page-annotation-count')).toHaveTextContent('1 annotations on page 100');
  });
});
