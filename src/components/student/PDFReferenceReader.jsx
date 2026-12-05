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
} from 'lucide-react';
import FloatingNotepad from '../FloatingNotepad';
import { getPdfPageProgress, markPdfPageRead } from '../../services/theaterSync';
import {
  getOrFetchPdfBinary,
  DEFAULT_STUDENT_ID,
} from '../../services/dbClient';
import { sanitizeStudyText } from '../../utils/sanitizeStudyText';

function parseStartPage(pageRef = '') {
  const m = String(pageRef).match(/(\d+)/);
  return m ? Math.max(1, Number(m[1])) : 1;
}

export default function PDFReferenceReader({
  pdfId = 'pdf-ref',
  title = 'Course Reference PDF',
  pdfUrl: propPdfUrl = '',
  totalPages = 4,
  conceptIndex = [],
  initialPage = 1,
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  onBack,
}) {
  const [vaultTotalPages, setVaultTotalPages] = useState(0);
  const [vaultBlobUrl, setVaultBlobUrl] = useState('');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfLoadError, setPdfLoadError] = useState('');
  const [reloadAttempt, setReloadAttempt] = useState(0);
  const pdfUrl = vaultBlobUrl || propPdfUrl;
  const safeTotal = Math.max(
    1,
    Number(vaultTotalPages || totalPages || conceptIndex.length || 1)
  );
  const [activePage, setActivePage] = useState(
    Math.min(safeTotal, Math.max(1, Number(initialPage || 1)))
  );
  const [zoomPct, setZoomPct] = useState(100);
  const [readPages, setReadPages] = useState([1]);
  const [notepadOpen, setNotepadOpen] = useState(false);

  const cleanTitle = sanitizeStudyText(title) || title || 'Reference Material';

  useEffect(() => {
    setActivePage((prev) => Math.min(safeTotal, Math.max(1, prev)));
  }, [safeTotal]);

  // Hybrid PDF loader: IndexedDB O(1) cache first, then HTTPS fetch + local IndexedDB caching
  useEffect(() => {
    if (!pdfId) {
      setVaultBlobUrl('');
      return undefined;
    }
    let active = true;
    let createdUrl = '';
    setPdfLoadError('');
    if (propPdfUrl) {
      setIsDownloadingPdf(true);
    }

    getOrFetchPdfBinary(pdfId, propPdfUrl || null, { title, totalPages, courseId })
      .then((res) => {
        if (!active) return;
        setIsDownloadingPdf(false);
        const vault = res?.record;
        if (!vault) return;
        if (vault.totalPages) setVaultTotalPages(Number(vault.totalPages));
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
  }, [pdfId, safeTotal, userId]);

  const jumpToPage = async (pageNum) => {
    const clamped = Math.min(safeTotal, Math.max(1, Number(pageNum || 1)));
    setActivePage(clamped);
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
      const startPage = c.startPage || parseStartPage(pageRef);
      return {
        id: c.chunk_id || c.id || `concept-${idx}`,
        title: sanitizeStudyText(c.sectionTitle || c.title || `Section ${idx + 1}`),
        pageRef,
        startPage,
        summary: sanitizeStudyText(
          c.highlightSnippet || c.preview || c.text || 'Core concepts and architectural tradeoffs.'
        ),
        keyConcepts: Array.isArray(c.keyConcepts) ? c.keyConcepts : [],
      };
    }
  );

  const activeConcept =
    normalizedConcepts.find((c) => c.startPage === activePage) ||
    normalizedConcepts[Math.min(activePage - 1, Math.max(0, normalizedConcepts.length - 1))] ||
    null;

  return (
    <div
      data-testid="pdf-reference-reader"
      className="fixed inset-0 z-50 w-screen h-screen bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden"
    >
      {/* Slim Full-Screen Header */}
      <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#090d16] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              Reference Material Reader
            </p>
            <h1 className="text-xs sm:text-sm font-extrabold truncate">{cleanTitle}</h1>
          </div>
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
                Retry Download
              </button>
            </div>
          )}

          {pdfUrl ? (
            <div
              data-testid="pdf-binary-viewer"
              className="flex-1 min-h-[480px] rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
            >
              <iframe
                title={cleanTitle}
                src={`${pdfUrl}#page=${activePage}&zoom=${zoomPct}`}
                className="w-full h-full min-h-[520px] border-0"
              />
            </div>
          ) : (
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
                <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">
                  {activeConcept?.summary ||
                    'Structured concept summary extracted for distraction-free reading.'}
                </p>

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
