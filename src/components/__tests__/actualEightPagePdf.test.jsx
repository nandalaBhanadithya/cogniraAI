import React from 'react';
import { test, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { extractPdfLossless } from '../../services/documentExtractor';
import { saveCourseMaterial } from '../../services/dbClient';
import StudySideDrawer from '../StudySideDrawer';

vi.mock('pdfjs-dist', async () => {
  const { pathToFileURL } = await import('node:url');
  const { resolve } = await import('node:path');
  const { Buffer } = await import('node:buffer');
  const NodeUint8Array = Object.getPrototypeOf(Buffer.prototype).constructor;
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return { GlobalWorkerOptions: {}, getDocument: (options) => {
    lib.GlobalWorkerOptions.workerSrc = pathToFileURL(resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
    return lib.getDocument({ ...options, data: NodeUint8Array.from(new Uint8Array(options.data)), useSystemFonts: true });
  } };
});

function eightPagePdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 8 /Kids [4 0 R 6 0 R 8 0 R 10 0 R 12 0 R 14 0 R 16 0 R 18 0 R] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (let n = 1; n <= 8; n++) {
    const stream = 'BT /F1 18 Tf 40 730 Td (Lecture chapter ' + n + ') Tj /F1 11 Tf 0 -30 Td (Verify page marker ' + n + ') Tj ET';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (n * 2 + 3) + ' 0 R >>');
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
  }
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  const xref = pdf.length;
  pdf += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return new TextEncoder().encode(pdf);
}

test('stores a real eight-page teacher PDF and opens all pages from a fresh student material session', async () => {
  const bytes = eightPagePdf();
  const extracted = await extractPdfLossless({ arrayBuffer: async () => bytes.slice().buffer });
  expect(extracted.pageCount).toBe(8);
  expect(extracted.chunks).toHaveLength(8);
  let remote;
  vi.stubGlobal('fetch', vi.fn(async (url, request) => {
    if (request?.body && String(url).includes('db-gateway')) {
      const payload = JSON.parse(request.body);
      if (payload.action === 'save_material') { remote = payload; return Response.json({ configured: true }); }
      if (payload.action === 'get_pdf_by_material') return Response.json({ configured: true, found: true, pdfVault: { ...remote.pdfVaultDoc, pdfId: payload.materialId, materialId: payload.materialId } });
    }
    return new Response(null, { status: 404 });
  }));
  try {
    const { idbDeletePdfVault } = await import('../../services/dbClient');
    await saveCourseMaterial({ documentId: 'actual-eight-page-pdf', title: 'Eight-page lecture PDF', courseId: 'qa-course',
      pageCount: 8, pages: extracted.pages, chunks: extracted.chunks, pdfBuffer: bytes.slice().buffer });
    expect(remote.chunks.map((chunk) => chunk.pageStart)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    await idbDeletePdfVault('actual-eight-page-pdf');
    localStorage.clear();
    sessionStorage.clear();
    render(<StudySideDrawer isOpen activeTab="cheatsheets" materials={[remote.material]} studentId="student-qa" />);
    fireEvent.click(screen.getByRole('button', { name: /Eight-page lecture PDF/ }));
    for (let page = 1; page <= 8; page++) {
      await waitFor(() => expect(screen.getByTestId('study-drawer-page-text').textContent).toContain('Verify page marker ' + page));
      if (page < 8) fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
