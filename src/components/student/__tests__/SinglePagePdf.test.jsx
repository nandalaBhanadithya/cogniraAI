import React from 'react';
import { test, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import PDFReferenceReader from '../PDFReferenceReader';

const { getPage, getDocument } = vi.hoisted(() => {
  const getPage = vi.fn(async () => ({
    getViewport: () => ({ width: 600, height: 800 }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
  }));
  const getDocument = vi.fn(() => ({
    promise: Promise.resolve({ numPages: 8, getPage }),
    destroy: async () => {},
  }));
  return { getPage, getDocument };
});
vi.mock('pdfjs-dist', () => ({ getDocument, GlobalWorkerOptions: {} }));

test('uses the PDF page count and renders one canvas page at a time', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  try {
    render(<PDFReferenceReader title="Eight pages" pdfUrl="https://example.test/lecture.pdf" totalPages={1} />);
    await screen.findByText('Page 1 of 8');
    for (let page = 1; page <= 8; page++) {
      await waitFor(() => {
        expect(screen.getByRole('img', { name: 'Eight pages, page ' + page })).toBeVisible();
        expect(getPage).toHaveBeenLastCalledWith(page);
      });
      expect(screen.getByTestId('pdf-binary-viewer').querySelectorAll('canvas')).toHaveLength(1);
      if (page < 8) fireEvent.click(screen.getByRole('button', { name: 'Next Page' }));
    }
    expect(screen.getByRole('button', { name: 'Next Page' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous Page' }));
    await waitFor(() => expect(getPage).toHaveBeenLastCalledWith(7));
    expect(getDocument).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
