// src/services/pdfVaultService.js
// Zero-Data-Loss IndexedDB Vault (cognira_pdf_vault), Post-Write Verification & Invalid PDF Purge

import {
  idbPutPdfVault,
  idbGetPdfVault,
  idbDeletePdfVault,
  getCachedMaterials,
  getPdfBinaryFromVault,
  deleteDocumentCascade,
} from './dbClient';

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
    text: typeof p?.text === 'string' ? p.text : String(p?.text || ''),
    headings: Array.isArray(p?.headings) ? p.headings : [],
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
    chunkCount: Array.isArray(chunks) ? chunks.length : 0,
    pages: normalizedPages,
    chunks: Array.isArray(chunks) ? chunks : [],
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
  const expectedTotal = Math.max(1, Number(mat?.totalPages || mat?.pageCount || vaultRecord?.totalPages || 1));

  // Only audit materials that claim to be stored PDFs/documents or have a vault record
  const isStoredDoc =
    Boolean(mat?.hasBinary) ||
    Number(mat?.storedPageCount || 0) > 0 ||
    mat?.isValid === false ||
    vaultRecord !== null;

  if (!isStoredDoc) return false;
  if (!vaultRecord) return true;
  if (vaultRecord.isValid === false || mat?.isValid === false) return true;

  const storedPages = Array.isArray(vaultRecord.pages) ? vaultRecord.pages : null;
  if (storedPages) {
    if (expectedTotal > 1 && storedPages.length < expectedTotal) {
      return true;
    }
    if (storedPages.length > 0 && storedPages.every((p) => !String(p?.text || '').trim())) {
      return true;
    }
  } else if (typeof vaultRecord.storedPageCount === 'number' && expectedTotal > 1 && vaultRecord.storedPageCount < expectedTotal) {
    return true;
  } else if (
    expectedTotal > 1 &&
    !vaultRecord.arrayBuffer &&
    !vaultRecord.pdfBuffer &&
    !vaultRecord.pdfBase64 &&
    !vaultRecord.htmlContent
  ) {
    return true;
  }

  return false;
}

/**
 * Startup Integrity Audit & Automatic Cleanup:
 * Cross-checks every PDF metadata entry against IndexedDB cognira_pdf_vault,
 * deletes broken/partial stubs, and strictly preserves complete valid PDFs.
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
      await deleteDocumentCascade({ documentId: id, userRole: 'teacher' });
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
