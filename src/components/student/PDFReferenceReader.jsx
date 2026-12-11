import SinglePagePdf from './SinglePagePdf';
// src/components/student/PDFReferenceReader.jsx
import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  BookOpen,
  FileText,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  PenLine,
  CheckCircle2,
  Download,
} from 'lucide-react';
import FloatingNotepad from '../FloatingNotepad';
import { getPdfPageProgress, markPdfPageRead } from '../../services/theaterSync';
import {
  getOrFetchPdfBinary,
  DEFAULT_STUDENT_ID,
} from '../../services/dbClient';
import { sanitizeStudyText } from '../../utils/sanitizeStudyText';
import DocumentChunkInspector from './DocumentChunkInspector';
import { getCourseBrandingConfig, getDocumentChunks } from '../../services/playlistClient';

function parseStartPage(pageRef = '') {
  const m = String(pageRef).match(/(\d+)/);
  return m ? Math.max(1, Number(m[1])) : 1;
}

function formatReadablePageText(raw = '') {
  if (!raw) return '';
  return String(raw)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const leading = line.match(/^[ \t]*/)?.[0] || '';
      const trimmed = line.trim();
      if (!trimmed) return '';
      const cleaned = trimmed
        .replace(/GoalKicker\.com(?:\s*[-–—]\s*[^\n]+)?/gi, '')
        .replace(/[A-Za-z0-9_-]*NotesForProfessionals(?:\.pdf)?/gi, '')
        .replace(/\.{4,}\s*\d*/g, '')
        .trim();
      return cleaned ? `${leading}${cleaned}` : '';
    })
    .filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''))
    .join('\n')
    .trim();
}

export default function PDFReferenceReader({
  pdfId = 'pdf-ref',
  title = 'Course Reference PDF',
  pdfUrl: propPdfUrl = '',
  totalPages = 4,
  conceptIndex = [],
  documentChunks,
  initialPage = 1,
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  userRole = 'student',
  assetType = 'pdf',
  slides = [],
  downloadUrl = '',
  allowStudentDownload = false,
  downloadOnly = false,
  previewOnly = false,
  embedded = false,
  onBack,
  onReportIssue,
  recoveryActions,
}) {
  const isPrivileged = userRole === 'teacher' || userRole === 'admin';
  const isNotes = ['notes', 'txt', 'text', 'md'].includes(assetType);
  const courseBranding = getCourseBrandingConfig(courseId);
  const [inspectChunks, setInspectChunks] = useState(false);
  const [indexedChunks, setIndexedChunks] = useState([]);
  useEffect(() => {
    if (!inspectChunks || !isPrivileged || documentChunks?.length) return undefined;
    let active = true;
    getDocumentChunks({ documentId: pdfId, userRole }).then(({ chunks }) => {
      if (active) setIndexedChunks(chunks || []);
    });
    return () => { active = false; };
  }, [inspectChunks, isPrivileged, documentChunks, pdfId, userRole]);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [vaultTotalPages, setVaultTotalPages] = useState(0);
  const [vaultPages, setVaultPages] = useState([]);
  const [vaultBlobUrl, setVaultBlobUrl] = useState('');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfLoadError, setPdfLoadError] = useState('');
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const pdfUrl = vaultBlobUrl || propPdfUrl;
  const safeTotal = Math.max(
    1,
    assetType === 'ppt' || assetType === 'docx'
      ? Number(slides?.length || totalPages || 1)
      : Number(pdfPageCount || vaultTotalPages || totalPages || conceptIndex.length || 1)
  );
  const [activePage, setActivePage] = useState(
    Math.max(1, Number(initialPage || 1))
  );
  const [zoomPct, setZoomPct] = useState(100);
  const [readPages, setReadPages] = useState([1]);
  const [notepadOpen, setNotepadOpen] = useState(false);

  const cleanTitle = sanitizeStudyText(title) || title || 'Reference Material';

  useEffect(() => {
    if (!pdfUrl || pdfPageCount) setActivePage((prev) => Math.min(safeTotal, Math.max(1, prev)));
  }, [safeTotal, pdfUrl, pdfPageCount]);

  useEffect(() => {
    if (isPrivileged) return undefined;
    const blockPrintSave = (e) => {
      if ((e.ctrlKey || e.metaKey) && ['p', 's'].includes(String(e.key || '').toLowerCase())) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', blockPrintSave);
    return () => window.removeEventListener('keydown', blockPrintSave);
  }, [isPrivileged]);

  // Hybrid PDF loader: IndexedDB O(1) cache first, then HTTPS fetch + local IndexedDB caching
  useEffect(() => {
    if (!pdfId) {
      setVaultBlobUrl('');
      return undefined;
    }
    let active = true;
    let createdUrl = '';
    setPdfLoadError('');
    setVaultBlobUrl('');

    // Convert embedded PDFs into object URLs for the page renderer.
    if (propPdfUrl && String(propPdfUrl).startsWith('data:')) {
      try {
        const parts = String(propPdfUrl).split(',');
        const mimeMatch = parts[0].match(/data:([^;]+);/i);
        const mime = mimeMatch ? mimeMatch[1] : 'application/pdf';
        const bin = atob(parts[1] || '');
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          createdUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
          setVaultBlobUrl(createdUrl);
        }
      } catch {
        setPdfLoadError('Unable to decode embedded document.');
      }
      setIsDownloadingPdf(false);
      return () => {
        active = false;
        if (createdUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(createdUrl);
        }
      };
    }

    if (propPdfUrl) {
      setIsDownloadingPdf(true);
    }

    getOrFetchPdfBinary(pdfId, propPdfUrl || null, { title, totalPages, courseId })
      .then((res) => {
        if (!active) return;
        setIsDownloadingPdf(false);
        const vault = res?.record;
        if (!vault) return;
        const targetPages = Math.max(1, Number(vault.totalPages || totalPages || 1));
        if (vault.totalPages) setVaultTotalPages(Number(vault.totalPages));
        const rawSource = String(vault.rawText || vault.extractedText || '').replace(/\r\n?/g, '\n');

        const parsedByPage = new Map();
        if (Array.isArray(vault.pages)) {
          vault.pages.forEach((p, idx) => {
            const pNum = Number(p?.pageNumber || idx + 1);
            const txt = typeof p === 'string' ? p.trim() : String(p?.text || '').trim();
            if (txt) parsedByPage.set(pNum, txt);
          });
        }
        if (rawSource) {
          const rx = /\[Page\s+(\d+)\]\s*\n([\s\S]*?)(?=\n\[Page\s+\d+\]|$)/gi;
          let m;
          while ((m = rx.exec(rawSource)) !== null) {
            const pNum = Number(m[1]);
            const body = String(m[2] || '').trim();
            if (pNum >= 1 && body && !parsedByPage.has(pNum)) {
              parsedByPage.set(pNum, body);
            }
          }
        }

        // Distribute rawText across missing pages along line boundaries when [Page N] markers are absent/incomplete
        if (rawSource && parsedByPage.size < targetPages) {
          const cleanRaw = rawSource.replace(/\[Page\s+\d+\]\s*\n?/gi, '\n').trim();
          const lines = cleanRaw.split('\n');
          const targetPerPage = Math.max(120, Math.ceil(cleanRaw.length / targetPages));
          let cursor = 0;
          for (let p = 1; p <= targetPages && cursor < lines.length; p += 1) {
            const slice = [];
            let acc = 0;
            while (cursor < lines.length) {
              const line = lines[cursor];
              if (slice.length > 0 && acc + line.length > targetPerPage && p < targetPages) break;
              slice.push(line);
              acc += line.length + 1;
              cursor += 1;
            }
            const joined = slice.join('\n').trim();
            if (joined && !parsedByPage.has(p)) {
              parsedByPage.set(p, joined);
            }
          }
        }

        if (parsedByPage.size > 0) {
          const filled = Array.from({ length: targetPages }, (_, idx) => ({
            pageNumber: idx + 1,
            text: parsedByPage.get(idx + 1) || '',
          })).filter((p) => p.text);
          if (filled.length > 0) setVaultPages(filled);
        }
        const buf = vault.arrayBuffer || vault.pdfBuffer;
        let bytes = null;
        if (buf) {
          bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
        } else if (vault.pdfBase64) {
          const b64 = vault.pdfBase64.includes(',')
            ? vault.pdfBase64.split(',')[1]
            : vault.pdfBase64;
          const bin = atob(b64);
          bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        }
        if (bytes && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          createdUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
          setVaultBlobUrl(createdUrl);
        }
      })
      .catch((err) => {
        if (!active) return;
        setIsDownloadingPdf(false);
        setPdfLoadError(err?.message || 'Unable to download PDF for offline caching.');
      });

    return () => {
      active = false;
      if (createdUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [pdfId, propPdfUrl, title, totalPages, courseId, reloadAttempt]);

  useEffect(() => {
    if (previewOnly) return undefined;
    let active = true;
    getPdfPageProgress(pdfId, safeTotal, userId)
      .then((prog) => {
        if (!active) return;
        const pages = Array.isArray(prog?.readPages) ? prog.readPages : [];
        if (pages.length > 0) setReadPages(pages);
      })
      .catch(() => {});
    markPdfPageRead(pdfId, activePage, safeTotal, userId)
      .then((prog) => {
        if (!active) return;
        const pages = Array.isArray(prog?.readPages) ? prog.readPages : [];
        if (pages.length > 0) setReadPages(pages);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pdfId, safeTotal, userId, previewOnly]);

  const jumpToPage = async (pageNum) => {
    const clamped = Math.min(safeTotal, Math.max(1, Number(pageNum || 1)));
    setActivePage(clamped);
    if (previewOnly) return;
    const updated = await markPdfPageRead(pdfId, clamped, safeTotal, userId).catch(
      () => null
    );
    if (updated?.readPages) {
      setReadPages(updated.readPages);
    } else {
      setReadPages((prev) =>
        Array.from(new Set([...prev, clamped])).sort((a, b) => a - b)
      );
    }
  };

  // Curated summary sections for heavy/legacy PDFs without a binary URL
  const normalizedConcepts = (Array.isArray(conceptIndex) ? conceptIndex : []).map(
    (c, idx) => {
      const pageRef = c.pageRef || `Page ${idx + 1}`;
      const startPage = c.pageStart || c.startPage || c.pageNumber || c.page_number || parseStartPage(pageRef);
      const rawBody = c.highlightSnippet || c.preview || c.text || '';
      return {
        id: c.chunk_id || c.id || `concept-${idx}`,
        title: sanitizeStudyText(c.sectionTitle || c.heading || c.title || `Section ${idx + 1}`),
        pageRef,
        startPage,
        summary: formatReadablePageText(rawBody),
        keyConcepts: Array.isArray(c.keyConcepts) ? c.keyConcepts : [],
      };
    }
  );

  const vaultPageEntry =
    vaultPages.find((p) => Number(p?.pageNumber) === activePage) ||
    vaultPages[activePage - 1] ||
    null;
  const vaultPageText = formatReadablePageText(
    typeof vaultPageEntry === 'string' ? vaultPageEntry : vaultPageEntry?.text || ''
  );

  const matchedConcept =
    normalizedConcepts.find((c) => c.startPage === activePage) ||
    normalizedConcepts[activePage - 1] ||
    null;

  const activeConcept = vaultPageText
    ? {
        id: `vault-page-${activePage}`,
        title: matchedConcept?.title || `Page ${activePage}`,
        pageRef: `Page ${activePage}`,
        startPage: activePage,
        summary: vaultPageText,
        keyConcepts: matchedConcept?.keyConcepts || [],
      }
    : matchedConcept;

  return (
    <div
      data-testid="pdf-reference-reader"
      onContextMenu={(e) => {
        if (!isPrivileged) e.preventDefault();
      }}
      className={`${embedded ? 'relative h-[65vh] rounded-2xl border border-slate-700' : 'fixed inset-0 z-50 w-full h-dvh'} bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden ${
        !isPrivileged ? 'select-none' : ''
      }`}
    >
      {!isPrivileged && (
        <style>{`@media print { [data-testid="pdf-reference-reader"] { display: none !important; } }`}</style>
      )}
      {!isPrivileged && courseBranding.apply_to_content && (
        <div
          aria-hidden="true"
          style={{ opacity: courseBranding.opacity }}
          className={`pointer-events-none select-none ${embedded ? 'absolute' : 'fixed'} z-[55] flex items-center gap-2 ${
            courseBranding.watermarkPosition === 'top-left'
              ? 'top-16 left-6'
              : courseBranding.watermarkPosition === 'top-right'
              ? 'top-16 right-6'
              : courseBranding.watermarkPosition === 'bottom-right'
              ? 'bottom-6 right-6'
              : 'inset-0 justify-center'
          }`}
        >
          {courseBranding.logoDataUrl && (
            <img src={courseBranding.logoDataUrl} alt="" className="h-12 object-contain" />
          )}
          {courseBranding.watermarkText && (
            <span className="font-mono font-extrabold text-base text-slate-900 dark:text-white">
              {courseBranding.watermarkText}
            </span>
          )}
        </div>
      )}
      {/* Slim Full-Screen Header */}
      <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#090d16] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {!embedded && <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>}
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              {assetType === 'ppt'
                ? 'Slide Deck Viewer'
                : assetType === 'docx'
                ? 'Document Viewer (Read-Only)'
                : isNotes ? 'Lecture Notes' : 'Reference Material Reader'}
            </p>
            <h1 className="text-xs sm:text-sm font-extrabold truncate">{cleanTitle}</h1>
          </div>
          {(isPrivileged || allowStudentDownload) && (downloadUrl || pdfUrl) && (
            <a
              href={downloadUrl || pdfUrl}
              download={cleanTitle}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </a>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span
            data-testid="pdf-pages-read-pill"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              {readPages.length} / {safeTotal} Pages Read
            </span>
          </span>

          <button
            type="button"
            onClick={() => setNotepadOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              notepadOpen
                ? 'bg-indigo-600 text-white border-indigo-500'
                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-indigo-500'
            }`}
          >
            <PenLine className="w-3.5 h-3.5" />
            <span>Annotate / Notes</span>
          </button>
        </div>
      </header>

      {/* Main 70% Reader / 30% Concept Index Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT STAGE (70%): Authentic PDF Viewer OR Clean Curated Summary */}
        <div className="w-full lg:w-[70%] flex flex-col p-4 sm:p-6 overflow-y-auto gap-4">
          <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={activePage <= 1}
                onClick={() => jumpToPage(activePage - 1)}
                aria-label="Previous Page"
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs font-bold">
                Page {activePage} of {safeTotal}
              </span>
              <button
                type="button"
                disabled={activePage >= safeTotal}
                onClick={() => jumpToPage(activePage + 1)}
                aria-label="Next Page"
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.max(75, z - 25))}
                aria-label="Zoom out"
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-xs font-bold w-12 text-center">
                {zoomPct}%
              </span>
              <button
                type="button"
                onClick={() => setZoomPct((z) => Math.min(150, z + 25))}
                aria-label="Zoom in"
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {isDownloadingPdf && (
            <div
              role="status"
              data-testid="pdf-downloading-banner"
              className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
            >
              Downloading PDF for offline caching...
            </div>
          )}

          {onReportIssue && <button type="button" onClick={() => onReportIssue(activePage)}
            className="self-start text-xs font-semibold text-indigo-600 underline dark:text-indigo-300">
            Report a document issue
          </button>}
          {recoveryActions && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
            {(pdfLoadError || (!pdfUrl && !slides.length && !isNotes)) && (
              <p className="mb-2 text-sm font-semibold">Original file unavailable for inline preview.</p>
            )}
            {recoveryActions}
          </div>}

          {pdfLoadError && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <span>{pdfLoadError}</span>
              <button
                type="button"
                onClick={() => setReloadAttempt((n) => n + 1)}
                className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
              >
                {isPrivileged ? 'Retry Download' : 'Retry Loading'}
              </button>
            </div>
          )}

          {isDownloadingPdf && !pdfUrl && (
            <div className="p-6 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs font-semibold text-slate-500">
              Loading document...
            </div>
          )}

          {isPrivileged && assetType === 'pdf' && <details className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
            onToggle={(event) => setInspectChunks(event.currentTarget.open)}>
            <summary className="cursor-pointer text-sm font-semibold">Inspect indexed text for MCQs</summary>
            {inspectChunks && <div className="mt-3"><DocumentChunkInspector key={pdfId} chunks={documentChunks?.length ? documentChunks : indexedChunks} /></div>}
          </details>}
          {downloadOnly && !slides.length ? (
            <p className="rounded-xl border border-slate-200 p-4 text-sm dark:border-slate-800">
              This document is available as an original download.
            </p>
          ) : assetType === 'ppt' || assetType === 'docx' ? (
            <div
              data-testid={assetType === 'docx' ? 'docx-readonly-viewer' : 'ppt-slide-viewer'}
              style={{ fontSize: `${Math.round((zoomPct / 100) * 15)}px` }}
              className="flex-1 min-h-[480px] rounded-3xl border border-amber-500/25 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-6 sm:p-8 flex flex-col justify-center space-y-4 overflow-y-auto"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  {assetType === 'docx' ? 'Section' : 'Slide'} {activePage} of {safeTotal}
                </span>
                {isPrivileged && downloadUrl && (
                  <a
                    href={downloadUrl}
                    download={`${cleanTitle}.${assetType === 'docx' ? 'docx' : 'pptx'}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                  >
                    Open Original {assetType.toUpperCase()}
                  </a>
                )}
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-amber-200">
                {slides[activePage - 1]?.title || `${cleanTitle} — ${assetType === 'docx' ? 'Section' : 'Slide'} ${activePage}`}
              </h2>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                {slides[activePage - 1]?.body || `No content available for ${assetType === 'docx' ? 'Section' : 'Slide'} ${activePage}.`}
              </p>
            </div>
          ) : pdfUrl ? (
            <SinglePagePdf key={pdfUrl} url={pdfUrl} title={cleanTitle}
              pageNumber={activePage} zoom={zoomPct} onPageCount={setPdfPageCount} />
          ) : assetType === 'notes' ? (
            <div
              data-testid="pdf-curated-summary"
              style={{ fontSize: `${Math.round((zoomPct / 100) * 14)}px` }}
              className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-5 overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Curated Lecture Notes Summary
                  </span>
                  <h2 className="text-lg font-extrabold mt-0.5">
                    {activeConcept?.title || cleanTitle}
                  </h2>
                </div>
                <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
                  {activeConcept?.pageRef || `Page ${activePage}`}
                </span>
              </div>

              <div className="space-y-4">
                <div className="whitespace-pre-wrap font-sans text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeConcept?.summary ||
                    `No extracted text available for Page ${activePage}.`}
                </div>

                {activeConcept?.keyConcepts?.length > 0 && (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-indigo-500">
                      Key Takeaways
                    </p>
                    <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                      {activeConcept.keyConcepts.map((kc, idx) => (
                        <li key={idx} className="whitespace-pre-wrap">
                          {sanitizeStudyText(kc)}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div
              data-testid="pdf-original-unavailable"
              className="flex-1 min-h-[420px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-4 overflow-y-auto"
            >
              <div className="space-y-1.5 max-w-md">
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  Original PDF binary is not cached in this browser/session.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {recoveryActions
                    ? 'Re-upload or replace the PDF below to restore inline binary preview and sync it.'
                    : 'You can inspect available section metadata in the Concept Index or ask your instructor to re-upload the original file.'}
                </p>
              </div>
              {recoveryActions && <div className="w-full max-w-md text-left">{recoveryActions}</div>}
              {activeConcept && (
                <div className="w-full max-w-lg text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">
                      {activeConcept.title || `Section ${activePage}`}
                    </span>
                    <span className="font-mono text-[11px] text-amber-600 dark:text-amber-300">
                      {activeConcept.pageRef || `Page ${activePage}`}
                    </span>
                  </div>
                  {activeConcept.summary && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap line-clamp-6">
                      {activeConcept.summary}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT SIDEBAR (30%): Interactive Concept Index Rail */}
        <aside className="w-full lg:w-[30%] border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-500" />
            <h2 className="text-sm font-extrabold">Concept Index ({normalizedConcepts.length})</h2>
          </div>

          {normalizedConcepts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Use Next/Previous page controls to track reading progress.
            </p>
          ) : (
            <div className="space-y-2.5">
              {normalizedConcepts.map((c) => {
                const isActive = c.startPage === activePage;
                return (
                  <div
                    key={c.id}
                    className={`p-3.5 rounded-2xl border transition-colors space-y-2 ${
                      isActive
                        ? 'bg-indigo-500/10 border-indigo-500/50'
                        : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 hover:border-indigo-400/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => jumpToPage(c.startPage)}
                      className="w-full text-left flex items-start justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {c.title}
                      </span>
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-300 shrink-0">
                        {c.pageRef}
                      </span>
                    </button>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <FileText className="w-3 h-3" />
                        <span>Jump to p. {c.startPage}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          jumpToPage(c.startPage);
                          setNotepadOpen(true);
                        }}
                        className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        Annotate
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Shared FloatingNotepad for PDF Page Annotations */}
      <FloatingNotepad
        isOpen={notepadOpen}
        onClose={() => setNotepadOpen(false)}
        onRequestOpen={() => setNotepadOpen(true)}
        currentVideoTime={0}
        formatTime={() => `p.${activePage}`}
        onJumpToTime={() => {}}
        activeVideoTitle={`${cleanTitle} • Page ${activePage}`}
        theme="dark"
        userId={userId}
        courseId={courseId}
        lectureId={`${pdfId}::page-${activePage}`}
      />
    </div>
  );
}
