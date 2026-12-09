// src/services/documentExtractor.js
// Lossless Multi-Format Document Extractor (.pdf, .docx, .txt, .md) & Overlapping Semantic Chunker

import { stripBoilerplateText } from './aiClient';

export const DEFAULT_CHUNK_TARGET_CHARS = 1900;
export const DEFAULT_CHUNK_OVERLAP_CHARS = 150;

export function normalizeUnicodeAndLigatures(raw = '') {
  return String(raw || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/\uFB05/g, 'ft')
    .replace(/\uFB06/g, 'st');
}

function preserveLinesWithoutFlattening(rawText = '') {
  const normalized = normalizeUnicodeAndLigatures(rawText);
  if (!normalized.trim()) return '';
  const cleanedLines = normalized
    .split('\n')
    .map((line) => {
      const leading = line.match(/^[ \t]*/)?.[0] || '';
      const trimmed = line.trim();
      if (!trimmed) return '';
      const cleaned = stripBoilerplateText(trimmed);
      return cleaned ? `${leading}${cleaned}` : '';
    })
    .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));
  return cleanedLines.join('\n').replace(/\n+$/, '');
}

/**
 * Reconstruct clean reading order from PDF.js textContent items:
 * sort top-to-bottom by Y (transform[5]) within a 3px line tolerance,
 * then left-to-right by X (transform[4]), preserving line breaks and indentation.
 */
export function reconstructPageTextFromItems(items = []) {
  if (!Array.isArray(items) || items.length === 0) return { text: '', headings: [] };

  const normalized = items
    .map((item) => {
      const str = normalizeUnicodeAndLigatures(typeof item?.str === 'string' ? item.str : '');
      const tr = Array.isArray(item?.transform) ? item.transform : [1, 0, 0, 1, 0, 0];
      return {
        str,
        x: Number(tr[4] || 0),
        y: Number(tr[5] || 0),
        height: Math.abs(Number(tr[3] || item?.height || 10)),
      };
    })
    .filter((it) => it.str.trim().length > 0);

  if (normalized.length === 0) return { text: '', headings: [] };

  // Sort top-to-bottom (descending PDF Y), then left-to-right (ascending X) within 3px tolerance
  normalized.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 3) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const minX = Math.min(...normalized.map((it) => it.x));
  const lines = [];
  let currentLine = [];
  let currentY = normalized[0].y;

  for (const item of normalized) {
    if (Math.abs(item.y - currentY) > 3) {
      lines.push(currentLine);
      currentLine = [item];
      currentY = item.y;
    } else {
      currentLine.push(item);
    }
  }
  if (currentLine.length > 0) lines.push(currentLine);

  const headings = [];
  const lineTexts = lines.map((lineItems) => {
    lineItems.sort((a, b) => a.x - b.x);
    const indentSpaces = Math.max(
      0,
      Math.min(16, Math.round((lineItems[0].x - minX) / 8))
    );
    const indentPrefix = ' '.repeat(indentSpaces);

    let lineOut = '';
    let prevEndX = null;
    for (const part of lineItems) {
      const txt = part.str;
      if (
        prevEndX !== null &&
        part.x - prevEndX > 4 &&
        !lineOut.endsWith(' ') &&
        !txt.startsWith(' ')
      ) {
        lineOut += ' ';
      }
      lineOut += txt;
      prevEndX = part.x + txt.length * 4;
    }

    const collapsed = lineOut.replace(/[ \t]{2,}/g, ' ').trim();
    const maxHeight = Math.max(...lineItems.map((i) => i.height || 10));
    if (collapsed.length >= 3 && collapsed.length <= 90 && maxHeight >= 13) {
      headings.push(collapsed);
    }
    return `${indentPrefix}${collapsed}`;
  });

  const joined = lineTexts
    .filter((l) => l.trim().length > 0)
    .join('\n')
    .replace(/\n+$/, '');

  return {
    text: preserveLinesWithoutFlattening(joined),
    headings,
  };
}

/**
 * Extracts every page (1..N) sequentially from a PDF File/Blob with zero truncation.
 */
export async function extractPdfLossless(file, { onProgress } = {}) {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pageCount = Math.max(0, Number(pdf.numPages || 0));
  const pages = [];
  let totalRawChars = 0;
  let fullExtractedText = '';

  for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const { text, headings } = reconstructPageTextFromItems(textContent?.items || []);
    const pageObj = {
      pageNumber: pageNum,
      text: text || '',
      headings,
    };
    pages.push(pageObj);
    totalRawChars += pageObj.text.length;
    if (pageObj.text) {
      fullExtractedText += `${fullExtractedText ? '\n\n' : ''}[Page ${pageNum}]\n${pageObj.text}`;
    }
    onProgress?.({
      pageNumber: pageNum,
      totalPages: pageCount,
      label: `Extracting page ${pageNum} of ${pageCount}...`,
    });
  }

  const hasText = totalRawChars > 0;
  const chunks = hasText ? buildSemanticChunks(pages) : [];
  return {
    fileType: 'pdf',
    arrayBuffer,
    text: fullExtractedText.trim(),
    pages,
    chunks,
    pageCount,
    totalRawChars,
    extractedChars: totalRawChars,
    truncated: false,
    extractionStatus: hasText ? 'extracted' : 'empty_text',
    extractionError: hasText
      ? ''
      : 'No selectable text layer found in PDF; chunking skipped to prevent empty/summary fallback.',
  };
}

function findZipEocdOffset(bytes) {
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return i;
    }
  }
  return -1;
}

async function inflateRawBytes(compressed) {
  if (typeof DecompressionStream === 'function') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }
  throw new Error('DecompressionStream unavailable in this environment');
}

function paginateTextIntoPages(rawText, charsPerPage = 1800) {
  const clean = normalizeUnicodeAndLigatures(rawText).replace(/\n+$/, '');
  if (!clean.trim()) return [{ pageNumber: 1, text: '', headings: [] }];

  const pages = [];
  let cursor = 0;
  while (cursor < clean.length) {
    let end = Math.min(clean.length, cursor + charsPerPage);
    if (end < clean.length) {
      const nl = clean.lastIndexOf('\n', end);
      const sp = clean.lastIndexOf(' ', end);
      const breakAt = nl > cursor + 400 ? nl : sp > cursor + 400 ? sp : end;
      end = breakAt;
    }
    const slice = clean.slice(cursor, end).replace(/^\n+|\n+$/g, '');
    if (slice.trim()) {
      const headings = slice
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('#') || (l.length >= 3 && l.length <= 70 && !l.endsWith('.')))
        .slice(0, 3);
      pages.push({
        pageNumber: pages.length + 1,
        text: slice,
        headings,
      });
    }
    cursor = Math.max(end + 1, cursor + 1);
  }
  return pages.length > 0 ? pages : [{ pageNumber: 1, text: clean.trim(), headings: [] }];
}

/**
 * Browser-native .docx extractor using DecompressionStream on word/document.xml.
 */
export function stripRawXmlMarkup(raw = '') {
  if (!raw) return '';
  return String(raw)
    .replace(/<w:p\b[^>]*>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n')
    .replace(/<w:br\b[^>]*\/?>/gi, '\n')
    .replace(/<w:tab\b[^>]*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractDocxLossless(file) {
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let xmlText = '';

  const eocdOffset = findZipEocdOffset(bytes);
  if (eocdOffset >= 0) {
    const view = new DataView(arrayBuffer);
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder();
    let ptr = cdOffset;

    while (ptr < cdOffset + cdSize && ptr + 46 <= bytes.length) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);
      const entryName = decoder.decode(bytes.slice(ptr + 46, ptr + 46 + nameLen));

      if (entryName === 'word/document.xml') {
        const lhNameLen = view.getUint16(localOffset + 26, true);
        const lhExtraLen = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
        const payload = bytes.slice(dataStart, dataStart + compSize);
        if (method === 0) {
          xmlText = decoder.decode(payload);
        } else if (method === 8) {
          const inflated = await inflateRawBytes(payload);
          xmlText = decoder.decode(inflated);
        }
        break;
      }
      ptr += 46 + nameLen + extraLen + commentLen;
    }
  }

  if (!xmlText) {
    xmlText = new TextDecoder().decode(bytes);
  }

  const paragraphs = [];
  const pMatches = xmlText.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g);
  if (pMatches && pMatches.length > 0) {
    for (const pXml of pMatches) {
      const runs = pXml.match(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g) || [];
      const line = stripRawXmlMarkup(
        runs
          .map((r) => r.replace(/<w:t[^>]*>/, '').replace(/<\/w:t>/, ''))
          .join('')
      );
      if (line.trim()) paragraphs.push(line);
    }
  } else {
    const stripped = stripRawXmlMarkup(xmlText).replace(/[ \t]+/g, ' ').trim();
    if (stripped) paragraphs.push(stripped);
  }

  const fullText = paragraphs.join('\n\n').replace(/\n+$/, '');
  const pages = paginateTextIntoPages(fullText, 1800);
  const chunks = fullText.trim() ? buildSemanticChunks(pages) : [];
  const htmlContent = paragraphs.map((p) => `<p>${p}</p>`).join('\n');

  return {
    fileType: 'docx',
    arrayBuffer,
    text: fullText,
    htmlContent,
    pages,
    chunks,
    pageCount: pages.length,
    totalRawChars: fullText.length,
    extractedChars: fullText.length,
    truncated: false,
    extractionStatus: fullText.trim() ? 'extracted' : 'empty_text',
  };
}

export async function extractPptxSlidesLossless(file) {
  const arrayBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const slideEntries = [];

  const eocdOffset = findZipEocdOffset(bytes);
  if (eocdOffset >= 0) {
    const view = new DataView(arrayBuffer);
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder();
    let ptr = cdOffset;

    while (ptr < cdOffset + cdSize && ptr + 46 <= bytes.length) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);
      const entryName = decoder.decode(bytes.slice(ptr + 46, ptr + 46 + nameLen));

      const m = entryName.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      if (m) {
        const lhNameLen = view.getUint16(localOffset + 26, true);
        const lhExtraLen = view.getUint16(localOffset + 28, true);
        const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
        const payload = bytes.slice(dataStart, dataStart + compSize);
        let xmlText = '';
        if (method === 0) {
          xmlText = decoder.decode(payload);
        } else if (method === 8) {
          const inflated = await inflateRawBytes(payload);
          xmlText = decoder.decode(inflated);
        }
        const texts = (xmlText.match(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g) || [])
          .map((t) => t.replace(/<a:t[^>]*>/, '').replace(/<\/a:t>/, '').trim())
          .filter(Boolean);
        slideEntries.push({
          slideNumber: Number(m[1]),
          title: texts[0] || `Slide ${m[1]}`,
          body: texts.slice(1).join('\n') || texts[0] || '',
        });
      }
      ptr += 46 + nameLen + extraLen + commentLen;
    }
  }

  slideEntries.sort((a, b) => a.slideNumber - b.slideNumber);
  const slides =
    slideEntries.length > 0
      ? slideEntries.map((s, idx) => ({
          slideNumber: idx + 1,
          title: s.title,
          body: s.body || 'Slide content',
        }))
      : [
          {
            slideNumber: 1,
            title: file?.name || 'Presentation',
            body: 'Binary .ppt deck loaded for controlled in-app slide preview.',
          },
        ];

  const pages = slides.map((s) => ({
    pageNumber: s.slideNumber,
    text: `${s.title}\n${s.body}`.trim(),
    headings: [s.title],
  }));
  const fullText = pages.map((p) => `[Slide ${p.pageNumber}]\n${p.text}`).join('\n\n');
  const chunks = fullText.trim() ? buildSemanticChunks(pages) : [];

  return {
    fileType: 'ppt',
    arrayBuffer,
    text: fullText,
    slides,
    pages,
    chunks,
    pageCount: slides.length,
    totalRawChars: fullText.length,
    extractedChars: fullText.length,
    truncated: false,
    extractionStatus: slideEntries.length > 0 ? 'extracted' : 'metadata_only',
    extractionError: '',
  };
}

export async function extractTextDocumentLossless(file, fileType = 'txt') {
  const raw = await file.text();
  const clean = normalizeUnicodeAndLigatures(raw).replace(/\n+$/, '');
  const pages = paginateTextIntoPages(clean, 1800);
  const chunks = clean.trim() ? buildSemanticChunks(pages) : [];
  return {
    fileType,
    arrayBuffer: await file.arrayBuffer(),
    text: clean,
    pages,
    chunks,
    pageCount: pages.length,
    totalRawChars: clean.length,
    extractedChars: clean.length,
    truncated: false,
    extractionStatus: clean.trim() ? 'extracted' : 'empty_text',
  };
}

/**
 * Overlapping Semantic Chunker:
 * Partitions extracted pages into { chunkIndex, pageNumber, startPage, endPage, pageRef, heading, text, tokenEstimate }
 * with overlap across boundaries while preserving line breaks and indentation.
 */
export function buildSemanticChunks(
  pages = [],
  {
    targetChars = DEFAULT_CHUNK_TARGET_CHARS,
    overlapChars = DEFAULT_CHUNK_OVERLAP_CHARS,
  } = {}
) {
  const validPages = (Array.isArray(pages) ? pages : [])
    .map((p, idx) => ({
      pageNumber: Number(p.pageNumber || idx + 1),
      text: normalizeUnicodeAndLigatures(p.text || '').replace(/\n+$/, ''),
      heading:
        (Array.isArray(p.headings) && p.headings[0]) ||
        p.heading ||
        `Page ${Number(p.pageNumber || idx + 1)}`,
    }))
    .filter((p) => p.text.trim().length > 0);

  if (validPages.length === 0) return [];

  const chunks = [];
  let bufferText = '';
  let startPage = validPages[0].pageNumber;
  let endPage = validPages[0].pageNumber;
  let currentHeading = validPages[0].heading;

  const flushChunk = () => {
    const trimmed = bufferText.replace(/\n+$/, '');
    if (!trimmed.trim()) return;
    const chunkIndex = chunks.length;
    chunks.push({
      chunkIndex,
      pageNumber: startPage,
      startPage,
      endPage,
      pageRef: startPage === endPage ? `Page ${startPage}` : `Pages ${startPage}–${endPage}`,
      heading: currentHeading,
      text: trimmed,
      tokenEstimate: Math.max(1, Math.ceil(trimmed.length / 4)),
    });
  };

  for (const page of validPages) {
    if (!bufferText) {
      startPage = page.pageNumber;
      currentHeading = page.heading;
    }

    if (bufferText && bufferText.length + page.text.length + 2 > targetChars) {
      flushChunk();
      const tail = overlapChars > 0 ? bufferText.slice(-overlapChars).replace(/^\n+|\n+$/g, '') : '';
      bufferText = tail.trim() ? `${tail}\n${page.text}` : page.text;
      startPage = page.pageNumber;
      endPage = page.pageNumber;
      currentHeading = page.heading;
    } else {
      bufferText = bufferText ? `${bufferText}\n\n${page.text}` : page.text;
      endPage = page.pageNumber;
    }
  }

  flushChunk();
  return chunks;
}

export async function extractDocumentLossless(file, options = {}) {
  const name = String(file?.name || '').toLowerCase();
  if (name.endsWith('.docx')) {
    return extractDocxLossless(file);
  }
  if (name.endsWith('.ppt') || name.endsWith('.pptx')) {
    return extractPptxSlidesLossless(file);
  }
  if (name.endsWith('.md')) {
    return extractTextDocumentLossless(file, 'md');
  }
  if (name.endsWith('.txt')) {
    return extractTextDocumentLossless(file, 'txt');
  }
  return extractPdfLossless(file, options);
}
