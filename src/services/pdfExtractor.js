// src/services/pdfExtractor.js
import { chunkPdfPages, recursiveChunkPages } from './quizEngine';
import { stripBoilerplateText } from './aiClient';

export const MAX_PDF_EXTRACTED_CHARS = 36000;
export const CHUNK_TARGET_CHARS = 1900;
export const CHUNK_OVERLAP_CHARS = 150;

/**
 * Deterministic windowed slicer for cleaned pages (1,500–2,200 chars or 2–3 pages per chunk, 150-char overlap).
 */
export function chunkCleanedPages(
  pages = [],
  {
    targetChars = CHUNK_TARGET_CHARS,
    overlapChars = CHUNK_OVERLAP_CHARS,
    maxPagesPerChunk = 3,
    maxChunks = 120,
  } = {}
) {
  const cleanedPages = (Array.isArray(pages) ? pages : [])
    .map((p, idx) => ({
      pageNumber: p.pageNumber || idx + 1,
      text: stripBoilerplateText(String(p.text || '').replace(/\s+/g, ' ').trim()),
    }))
    .filter((p) => p.text.length > 0);

  return recursiveChunkPages(cleanedPages, {
    chunkSize: targetChars,
    chunkOverlap: overlapChars,
    maxPagesPerChunk,
    maxChunks,
  });
}

/**
 * Extracts clean UTF-8 text page-by-page from a File/Blob PDF in the browser.
 * Strips disclaimers/boilerplate before chunking into 2,500–2,800 char chunks.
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
    const cleanPageText = stripBoilerplateText(
      pageStrings.join(' ').replace(/\s+/g, ' ').trim()
    );

    if (cleanPageText) {
      pages.push({ pageNumber: pageNum, text: cleanPageText });
      const formatted = `[Page ${pageNum}] ${cleanPageText}\n\n`;
      totalRawChars += formatted.length;
      if (previewText.length < 6000) {
        previewText += formatted;
      }
    }
  }

  // Multi-chapter / windowed chunking across ALL pages (never collapses multi-page book into 1 chunk)
  const chunks = chunkCleanedPages(pages, {
    targetChars: CHUNK_TARGET_CHARS,
    overlapChars: CHUNK_OVERLAP_CHARS,
    maxPagesPerChunk: 3,
  });

  return {
    text: previewText.trim(),
    pages,
    chunks: chunks.length > 0 ? chunks : chunkPdfPages(pages, CHUNK_TARGET_CHARS),
    pageCount,
    totalRawChars,
    extractedChars: totalRawChars,
    truncated: false,
  };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function findZipEntryBytes(uint8, targetPath) {
  const view = new DataView(uint8.buffer, uint8.byteOffset, uint8.byteLength);
  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, uint8.length - 65557);
  for (let i = uint8.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid DOCX/ZIP archive: EOCD not found.');
  }

  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const cdEnd = Math.min(uint8.length, cdOffset + cdSize);
  const decoder = new TextDecoder('utf-8');
  const wanted = targetPath.toLowerCase();

  let ptr = cdOffset;
  while (ptr + 46 <= cdEnd) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const nameBytes = uint8.subarray(ptr + 46, ptr + 46 + fileNameLen);
    const entryName = decoder.decode(nameBytes).toLowerCase();

    if (entryName === wanted) {
      if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
        throw new Error('Invalid local file header in DOCX archive.');
      }
      const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
      const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      return {
        compressionMethod,
        bytes: uint8.subarray(dataStart, dataStart + compressedSize),
      };
    }

    ptr += 46 + fileNameLen + extraLen + commentLen;
  }

  throw new Error(`Entry "${targetPath}" not found in DOCX archive.`);
}

async function decompressZipEntry(entry) {
  if (entry.compressionMethod === 0) {
    return new TextDecoder('utf-8').decode(entry.bytes);
  }
  if (entry.compressionMethod === 8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browser DecompressionStream is unavailable for DOCX parsing.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(entry.bytes);
    writer.close();
    const buffer = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder('utf-8').decode(buffer);
  }
  throw new Error(`Unsupported ZIP compression method: ${entry.compressionMethod}`);
}

function getElementsByLocalName(node, localName) {
  const results = [];
  if (!node || !node.childNodes) return results;
  for (let i = 0; i < node.childNodes.length; i += 1) {
    const child = node.childNodes[i];
    if (child.nodeType === 1) {
      const name = child.localName || (child.nodeName || '').split(':').pop();
      if (name === localName) results.push(child);
    }
  }
  return results;
}

function findDescendantByLocalName(node, localName) {
  if (!node || !node.childNodes) return null;
  for (let i = 0; i < node.childNodes.length; i += 1) {
    const child = node.childNodes[i];
    if (child.nodeType === 1) {
      const name = child.localName || (child.nodeName || '').split(':').pop();
      if (name === localName) return child;
      const nested = findDescendantByLocalName(child, localName);
      if (nested) return nested;
    }
  }
  return null;
}

function renderDocxParagraph(pNode) {
  const pPr = getElementsByLocalName(pNode, 'pPr')[0];
  const pStyleNode = pPr ? getElementsByLocalName(pPr, 'pStyle')[0] : null;
  const styleVal =
    pStyleNode?.getAttribute('w:val') || pStyleNode?.getAttribute('val') || '';
  const numPr = pPr ? getElementsByLocalName(pPr, 'numPr')[0] : null;

  const runs = getElementsByLocalName(pNode, 'r');
  let inlineHtml = '';
  let plainText = '';

  runs.forEach((rNode) => {
    const rPr = getElementsByLocalName(rNode, 'rPr')[0];
    const isBold = Boolean(rPr && getElementsByLocalName(rPr, 'b').length > 0);
    const isItalic = Boolean(rPr && getElementsByLocalName(rPr, 'i').length > 0);

    let runText = '';
    for (let i = 0; i < rNode.childNodes.length; i += 1) {
      const child = rNode.childNodes[i];
      if (child.nodeType !== 1) continue;
      const name = child.localName || (child.nodeName || '').split(':').pop();
      if (name === 't') {
        runText += child.textContent || '';
      } else if (name === 'tab') {
        runText += '  ';
      } else if (name === 'br') {
        runText += '\n';
      }
    }

    if (!runText) return;
    plainText += runText;
    let formatted = escapeHtml(runText).replace(/\n/g, '<br/>');
    if (isBold) formatted = `<strong>${formatted}</strong>`;
    if (isItalic) formatted = `<em>${formatted}</em>`;
    inlineHtml += formatted;
  });

  if (!plainText.trim()) {
    return { html: '', text: '', isListItem: false };
  }

  if (numPr) {
    return { html: `<li>${inlineHtml}</li>`, text: `• ${plainText.trim()}`, isListItem: true };
  }

  const headingMatch = styleVal.match(/Heading([1-6])/i);
  if (headingMatch) {
    const level = headingMatch[1];
    return {
      html: `<h${level}>${inlineHtml}</h${level}>`,
      text: plainText.trim(),
      isListItem: false,
    };
  }
  if (/^title$/i.test(styleVal)) {
    return { html: `<h1>${inlineHtml}</h1>`, text: plainText.trim(), isListItem: false };
  }
  if (/^subtitle$/i.test(styleVal)) {
    return { html: `<h2>${inlineHtml}</h2>`, text: plainText.trim(), isListItem: false };
  }

  return { html: `<p>${inlineHtml}</p>`, text: plainText.trim(), isListItem: false };
}

function renderDocxTable(tblNode) {
  const rows = getElementsByLocalName(tblNode, 'tr');
  const rowHtml = [];
  const rowText = [];

  rows.forEach((trNode, rowIdx) => {
    const cells = getElementsByLocalName(trNode, 'tc');
    const cellHtml = [];
    const cellText = [];
    cells.forEach((tcNode) => {
      const paragraphs = getElementsByLocalName(tcNode, 'p');
      const innerParts = [];
      const innerTexts = [];
      paragraphs.forEach((pNode) => {
        const rendered = renderDocxParagraph(pNode);
        if (rendered.html) innerParts.push(rendered.html);
        if (rendered.text) innerTexts.push(rendered.text);
      });
      const tag = rowIdx === 0 ? 'th' : 'td';
      cellHtml.push(`<${tag}>${innerParts.join('')}</${tag}>`);
      cellText.push(innerTexts.join(' '));
    });
    rowHtml.push(`<tr>${cellHtml.join('')}</tr>`);
    rowText.push(cellText.join(' | '));
  });

  return {
    html: `<table><tbody>${rowHtml.join('')}</tbody></table>`,
    text: rowText.join('\n'),
  };
}

/**
 * Zero-dependency browser-native .docx parser.
 * Extracts word/document.xml via ZIP central directory + DecompressionStream('deflate-raw')
 * and converts headings, paragraphs, lists, tables, bold, and italic into semantic HTML.
 */
export async function extractDocxToHtml(fileOrBuffer) {
  let arrayBuffer;
  if (fileOrBuffer instanceof ArrayBuffer) {
    arrayBuffer = fileOrBuffer;
  } else if (ArrayBuffer.isView(fileOrBuffer)) {
    arrayBuffer = fileOrBuffer.buffer.slice(
      fileOrBuffer.byteOffset,
      fileOrBuffer.byteOffset + fileOrBuffer.byteLength
    );
  } else if (fileOrBuffer && typeof fileOrBuffer.arrayBuffer === 'function') {
    arrayBuffer = await fileOrBuffer.arrayBuffer();
  } else {
    throw new Error('Unsupported DOCX input');
  }

  const uint8 = new Uint8Array(arrayBuffer);
  const docEntry = findZipEntryBytes(uint8, 'word/document.xml');
  const xmlText = await decompressZipEntry(docEntry);

  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
  const body = findDescendantByLocalName(xmlDoc.documentElement, 'body');
  if (!body) {
    return { htmlContent: '', text: '', pageCount: 1, chunks: [] };
  }

  const htmlBlocks = [];
  const textBlocks = [];
  let inList = false;

  const closeListIfOpen = () => {
    if (inList) {
      htmlBlocks.push('</ul>');
      inList = false;
    }
  };

  for (let i = 0; i < body.childNodes.length; i += 1) {
    const child = body.childNodes[i];
    if (child.nodeType !== 1) continue;
    const name = child.localName || (child.nodeName || '').split(':').pop();

    if (name === 'p') {
      const rendered = renderDocxParagraph(child);
      if (!rendered.html) continue;
      if (rendered.isListItem) {
        if (!inList) {
          htmlBlocks.push('<ul>');
          inList = true;
        }
        htmlBlocks.push(rendered.html);
      } else {
        closeListIfOpen();
        htmlBlocks.push(rendered.html);
      }
      textBlocks.push(rendered.text);
    } else if (name === 'tbl') {
      closeListIfOpen();
      const renderedTable = renderDocxTable(child);
      htmlBlocks.push(renderedTable.html);
      if (renderedTable.text) textBlocks.push(renderedTable.text);
    }
  }
  closeListIfOpen();

  const plainText = textBlocks.join('\n').trim();
  const htmlContent = `<article class="cognira-docx-article">${htmlBlocks.join('\n')}</article>`;
  const pageCount = Math.max(1, Math.ceil(plainText.length / 2200));

  const pseudoPages = [];
  const sliceSize = Math.max(800, Math.ceil(Math.max(1, plainText.length) / pageCount));
  for (let i = 0; i < plainText.length; i += sliceSize) {
    pseudoPages.push({
      pageNumber: pseudoPages.length + 1,
      text: plainText.slice(i, i + sliceSize),
    });
  }

  return {
    htmlContent,
    text: plainText,
    pageCount,
    chunks: recursiveChunkPages(pseudoPages, {
      chunkSize: CHUNK_TARGET_CHARS,
      chunkOverlap: CHUNK_OVERLAP_CHARS,
    }),
    extractedChars: plainText.length,
    truncated: false,
  };
}
