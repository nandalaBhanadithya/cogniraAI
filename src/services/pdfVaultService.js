// src/services/pdfVaultService.js
// Zero-Data-Loss IndexedDB Vault (cognira_pdf_vault), Post-Write Verification & Invalid PDF Purge

import {
  idbPutPdfVault,
  idbGetPdfVault,
  idbDeletePdfVault,
  getCachedMaterials,
  getPdfBinaryFromVault,
} from './dbClient';

function normalizeNewlines(str = '') {
  return String(str || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Saves full binary, 1..N pages[], and chunks[] exclusively into IndexedDB (cognira_pdf_vault)
 * and verifies post-write integrity before returning.
 */
export async function savePdfToVault({
  id,
  title,
  fileName,
  fileType = 'pdf',
  courseId = null,
  moduleId = null,
  lectureId = null,
  arrayBuffer = null,
  pages = [],
  chunks = [],
  htmlContent = null,
  pdfBase64 = null,
  pdfUrl = null,
  annotationsJson = [],
}) {
  if (!id) throw new Error('Missing PDF vault document id.');
  const normalizedPages = (Array.isArray(pages) ? pages : []).map((p, idx) => ({
    pageNumber: Number(p?.pageNumber || idx + 1),
    text: normalizeNewlines(typeof p?.text === 'string' ? p.text : String(p?.text || '')),
    headings: Array.isArray(p?.headings) ? p.headings : [],
  }));
  const normalizedChunks = (Array.isArray(chunks) ? chunks : []).map((ch, idx) => ({
    ...ch,
    chunkIndex: Number(ch?.chunkIndex ?? idx),
    text: normalizeNewlines(typeof ch?.text === 'string' ? ch.text : String(ch?.text || '')),
  }));
  const totalPages = Math.max(1, normalizedPages.length || 1);

  const record = {
    materialId: id,
    id,
    title: title || fileName || 'Document',
    fileName: fileName || `${title || 'document'}.${fileType || 'pdf'}`,
    fileType,
    courseId,
    moduleId,
    lectureId,
    totalPages,
    storedPageCount: normalizedPages.length,
    chunkCount: normalizedChunks.length,
    pages: normalizedPages,
    chunks: normalizedChunks,
    arrayBuffer: arrayBuffer || null,
    pdfBuffer: arrayBuffer || null,
    pdfBase64: pdfBase64 || null,
    htmlContent: htmlContent || null,
    pdfUrl: pdfUrl || null,
    annotationsJson: Array.isArray(annotationsJson) ? annotationsJson : [],
    isValid: true,
    createdAt: new Date().toISOString(),
  };

  await idbPutPdfVault(id, record);

  // Post-write verification
  const verified = await idbGetPdfVault(id);
  const pagesOk =
    verified &&
    Array.isArray(verified.pages) &&
    verified.pages.length === normalizedPages.length &&
    verified.pages.every((p) => typeof p.text === 'string');

  if (!pagesOk) {
    throw new Error(
      `Post-write IndexedDB verification failed for "${record.title}" (expected ${normalizedPages.length} pages).`
    );
  }

  return { ok: true, record: verified };
}

export async function getPdfFromVault(pdfId) {
  if (!pdfId) return null;
  const fromIdb = await idbGetPdfVault(pdfId);
  if (fromIdb) return fromIdb;
  return getPdfBinaryFromVault(pdfId);
}

function cleanOrphanedPdfProgress(documentId) {
  try {
    if (typeof localStorage === 'undefined') return;
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('cognira_pdf_progress') && k.includes(documentId)) {
        localStorage.removeItem(k);
      }
    }
    const progKey = 'cognira_pdf_page_progress_v1';
    const raw = localStorage.getItem(progKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        let dirty = false;
        for (const key of Object.keys(parsed)) {
          if (key.includes(documentId)) {
            delete parsed[key];
            dirty = true;
          }
        }
        if (dirty) localStorage.setItem(progKey, JSON.stringify(parsed));
      }
    }
  } catch {
    // ignore storage errors
  }
}

function isVaultRecordInvalid(mat, vaultRecord) {
  const expectedTotal = Math.max(
    1,
    Number(mat?.totalPages || mat?.pageCount || vaultRecord?.totalPages || 1)
  );

  // Only audit records that explicitly claim binary/vault storage or are marked invalid
  const claimsBinaryVault =
    Boolean(mat?.hasBinary) ||
    Boolean(mat?.pdfBase64) ||
    Boolean(mat?.pdfBuffer) ||
    mat?.isValid === false ||
    vaultRecord?.isValid === false;

  if (!claimsBinaryVault) return false;
  if (vaultRecord?.isValid === false || mat?.isValid === false) return true;
  if (!vaultRecord) return true;

  const hasBinaryOrHtml = Boolean(
    vaultRecord.arrayBuffer ||
      vaultRecord.pdfBuffer ||
      vaultRecord.pdfBase64 ||
      vaultRecord.pdfUrl ||
      vaultRecord.htmlContent
  );
  const hasExtractedTextPages =
    Array.isArray(vaultRecord.pages) &&
    vaultRecord.pages.some((p) => String(p?.text || '').trim().length > 0);
  const hasExtractedChunks =
    Array.isArray(vaultRecord.chunks) &&
    vaultRecord.chunks.some((c) => String(c?.text || '').trim().length > 0);

  if (!hasBinaryOrHtml && !hasExtractedTextPages && !hasExtractedChunks) {
    return true;
  }

  const storedPages = Array.isArray(vaultRecord.pages) ? vaultRecord.pages : null;
  if (storedPages && expectedTotal > 1 && storedPages.length < expectedTotal && !hasBinaryOrHtml) {
    return true;
  }

  return false;
}

/**
 * Startup Integrity Audit & Automatic Cleanup:
 * Cross-checks binary/flagged PDF entries against IndexedDB cognira_pdf_vault,
 * deletes broken/corrupted vault entries, and strictly preserves valid PDFs and reference text.
 */
export async function auditAndPurgeInvalidPdfs({ onPurged } = {}) {
  const materials = getCachedMaterials();
  const purged = [];
  let keptCount = 0;

  for (const mat of materials) {
    const id = mat?._id || mat?.id;
    if (!id) continue;
    const vaultRecord = await getPdfFromVault(id);
    if (isVaultRecordInvalid(mat, vaultRecord)) {
      await idbDeletePdfVault(id);
      cleanOrphanedPdfProgress(id);
      purged.push({ id, title: mat.title || mat.filename || id });
    } else {
      keptCount += 1;
    }
  }

  if (purged.length > 0) {
    onPurged?.(purged);
  }
  return { purged, keptCount };
}

export const purgeInvalidStoredPdfs = auditAndPurgeInvalidPdfs;