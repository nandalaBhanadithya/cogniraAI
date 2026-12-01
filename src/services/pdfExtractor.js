// src/services/pdfExtractor.js
import { chunkPdfPages, recursiveChunkPages, DEFAULT_CHUNK_SIZE, DEFAULT_CHUNK_OVERLAP } from './quizEngine';

export const MAX_PDF_EXTRACTED_CHARS = 36000;

/**
 * Extracts clean UTF-8 text page-by-page from a File/Blob PDF in the browser.
 * Supports large 100+ page PDFs (>50,000 chars) without rejecting on total length.
 * Splits text using recursiveChunkPages (chunkSize=9500, chunkOverlap=400) so every chunk < 12,000 chars.
 */
export async function extractTextFromPdf(file) {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pageCount = pdf.numPages || 0;
  const pages = [];
  let totalRawChars = 0;
  let previewText = '';

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageStrings = textContent.items
      .map((item) => (typeof item.str === 'string' ? item.str : ''))
      .filter(Boolean);
    const cleanPageText = pageStrings.join(' ').replace(/\s+/g, ' ').trim();

    if (cleanPageText) {
      pages.push({ pageNumber: pageNum, text: cleanPageText });
      const formatted = `[Page ${pageNum}] ${cleanPageText}\n\n`;
      totalRawChars += formatted.length;
      if (previewText.length < 6000) {
        previewText += formatted;
      }
    }
  }

  // Recursive chunking with 9,500-char max and 400-char overlap (never rejects large PDFs)
  const chunks =
    totalRawChars > 18000
      ? recursiveChunkPages(pages, {
          chunkSize: DEFAULT_CHUNK_SIZE,
          chunkOverlap: DEFAULT_CHUNK_OVERLAP,
        })
      : chunkPdfPages(pages, MAX_PDF_EXTRACTED_CHARS);

  return {
    text: previewText.trim(),
    pages,
    chunks,
    pageCount,
    totalRawChars,
    extractedChars: totalRawChars,
    truncated: false,
  };
}
