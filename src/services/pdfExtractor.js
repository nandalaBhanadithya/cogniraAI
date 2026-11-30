// src/services/pdfExtractor.js
export const MAX_PDF_EXTRACTED_CHARS = 12000;

/**
 * Extracts clean UTF-8 text from a File/Blob PDF entirely in the browser.
 * Dynamically imports pdfjs-dist so student/admin views never pay the parser bundle cost.
 * Caps output at MAX_PDF_EXTRACTED_CHARS (12,000 chars) to protect API token budgets.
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
  let combinedText = '';
  let totalRawChars = 0;

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageStrings = textContent.items
      .map((item) => (typeof item.str === 'string' ? item.str : ''))
      .filter(Boolean);
    const cleanPageText = pageStrings.join(' ').replace(/\s+/g, ' ').trim();

    if (cleanPageText) {
      const formatted = `[Page ${pageNum}] ${cleanPageText}\n\n`;
      totalRawChars += formatted.length;
      if (combinedText.length < MAX_PDF_EXTRACTED_CHARS) {
        combinedText += formatted;
      }
    }
  }

  const truncated = combinedText.length > MAX_PDF_EXTRACTED_CHARS;
  const finalText = combinedText.slice(0, MAX_PDF_EXTRACTED_CHARS).trim();

  return {
    text: finalText,
    pageCount,
    totalRawChars,
    extractedChars: finalText.length,
    truncated,
  };
}
