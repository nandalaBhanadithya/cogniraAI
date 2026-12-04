// src/components/StudySideDrawer.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  BookOpen,
  FileText,
  Clock,
  PenTool,
  Highlighter,
  Eraser,
  ChevronLeft,
  ChevronRight,
  Video,
  Check,
  PanelRightOpen,
  Sparkles,
} from 'lucide-react';
import {
  getPdfByMaterial,
  getPdfBinaryFromVault,
  savePdfAnnotations,
  getCachedMaterials,
  DEFAULT_STUDENT_ID,
} from '../services/dbClient';
import {
  getPdfFromVault,
  auditAndPurgeInvalidPdfs,
} from '../services/pdfVaultService';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { markPdfPageRead } from '../services/theaterSync';
import { recordActivityEvent } from '../services/streakEngine';

const HIGHLIGHT_COLORS = [
  { id: 'yellow', rgba: 'rgba(250, 204, 21, 0.38)', swatch: '#facc15', label: 'Yellow' },
  { id: 'mint', rgba: 'rgba(52, 211, 153, 0.35)', swatch: '#34d399', label: 'Mint' },
  { id: 'pink', rgba: 'rgba(244, 114, 182, 0.35)', swatch: '#f472b6', label: 'Pink' },
];

const PEN_COLORS = [
  { id: 'ink-dark', color: '#0f172a', label: 'Ink' },
  { id: 'ink-indigo', color: '#4f46e5', label: 'Indigo' },
  { id: 'ink-rose', color: '#e11d48', label: 'Rose' },
];

export default function StudySideDrawer({
  isOpen,
  onOpen,
  onClose,
  activeTab = 'notes', // 'notes' | 'cheatsheets'
  onTabChange,
  savedNotes = [],
  materials = [],
  initialMaterialId = null,
  initialPage = 1,
  onJumpToSource,
  formatTime,
  studentId = DEFAULT_STUDENT_ID,
  isPreviewMode = false,
}) {
  const [selectedMaterialId, setSelectedMaterialId] = useState(initialMaterialId);
  const [currentPage, setCurrentPage] = useState(initialPage || 1);
  const [pageInput, setPageInput] = useState(String(initialPage || 1));
  const [totalPages, setTotalPages] = useState(1);
  const [pdfVaultData, setPdfVaultData] = useState(null);
  const [isLoadingVault, setIsLoadingVault] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState('');
  const [liveMaterials, setLiveMaterials] = useState(() => materials);
  const [annotations, setAnnotations] = useState([]); // [{ pageKey, pageNumber, tool, color, width, points }]
  const [tool, setTool] = useState('highlighter'); // 'pen' | 'highlighter' | 'eraser'
  const [penColor, setPenColor] = useState('#4f46e5');
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0].rgba);
  const [savingStatus, setSavingStatus] = useState('');

  const pdfRenderCanvasRef = useRef(null);
  const inkCanvasRef = useRef(null);
  const activeStrokeRef = useRef(null);
  const isDrawingRef = useRef(false);
  const pdfDocRef = useRef(null);
  const renderTaskRef = useRef(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState('');

  useEffect(() => {
    setLiveMaterials(materials);
  }, [materials]);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Run startup/open PDF integrity audit when Study Drawer opens
  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    auditAndPurgeInvalidPdfs().then((res) => {
      if (!active || !res || res.purged.length === 0) return;
      setLiveMaterials(getCachedMaterials());
      setCleanupNotice('Cleaned up incomplete PDF entries. Re-upload to store all pages.');
      setTimeout(() => {
        if (active) setCleanupNotice('');
      }, 4000);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Keyboard ArrowLeft / ArrowRight navigation (disabled while typing in inputs)
  useEffect(() => {
    if (!isOpen || activeTab !== 'cheatsheets' || !selectedMaterialId) return undefined;
    const onKeyDown = (e) => {
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentPage((p) => Math.max(1, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentPage((p) => Math.min(totalPages, p + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, activeTab, selectedMaterialId, totalPages]);

  // Sync external deep-link requests (e.g. from Flashcards "View Source PDF (Page X)")
  useEffect(() => {
    if (initialMaterialId) {
      setSelectedMaterialId(initialMaterialId);
      setCurrentPage(initialPage || 1);
    }
  }, [initialMaterialId, initialPage]);

  const effectiveMaterials = liveMaterials.length > 0 ? liveMaterials : materials;
  const activeMaterial =
    effectiveMaterials.find((m) => (m._id || m.id) === selectedMaterialId) || null;

  // Lazy-load full pages[] & PDF binary from IndexedDB cognira_pdf_vault
  useEffect(() => {
    if (!selectedMaterialId || activeTab !== 'cheatsheets') return;
    let cancelled = false;
    setIsLoadingVault(true);
    setPdfVaultData(null);

    getPdfFromVault(selectedMaterialId)
      .then((vault) => vault || getPdfBinaryFromVault(selectedMaterialId) || getPdfByMaterial(selectedMaterialId))
      .then((vault) => {
        if (cancelled) return;
        setIsLoadingVault(false);
        setPdfVaultData(vault);
        const derivedTotal = Math.max(
          1,
          Number(
            vault?.pages?.length ||
              vault?.totalPages ||
              activeMaterial?.totalPages ||
              activeMaterial?.pageCount ||
              1
          )
        );
        setTotalPages(derivedTotal);
        setAnnotations(Array.isArray(vault?.annotationsJson) ? vault.annotationsJson : []);
      })
      .catch(() => {
        if (!cancelled) setIsLoadingVault(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedMaterialId, activeTab, activeMaterial?.totalPages, activeMaterial?.pageCount]);

  const docxHtmlContent =
    pdfVaultData?.htmlContent || activeMaterial?.htmlContent || null;

  // Sync pdf_progress on open and every page turn (skip in Teacher Preview Mode)
  useEffect(() => {
    if (!isOpen || !selectedMaterialId || activeTab !== 'cheatsheets' || isPreviewMode) return;
    const pagesCount = Math.max(
      1,
      totalPages || activeMaterial?.pageCount || 1
    );
    markPdfPageRead(selectedMaterialId, currentPage, pagesCount, studentId);
    recordActivityEvent(studentId);
  }, [isOpen, selectedMaterialId, activeTab, currentPage, totalPages, activeMaterial?.pageCount, studentId, isPreviewMode]);

  // Load PDFDocument & Blob URL ONCE per pdfId (never revoke on currentPage changes)
  useEffect(() => {
    pdfDocRef.current = null;
    if (!selectedMaterialId || activeTab !== 'cheatsheets' || !pdfVaultData) {
      setPdfBlobUrl('');
      return undefined;
    }

    let cancelled = false;
    let localBlobUrl = '';

    async function loadPdfDocument() {
      let pdfBytes = null;
      const buf = pdfVaultData.arrayBuffer || pdfVaultData.pdfBuffer;
      if (buf) {
        pdfBytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
      } else if (pdfVaultData.pdfBase64) {
        const base64Part = pdfVaultData.pdfBase64.includes(',')
          ? pdfVaultData.pdfBase64.split(',')[1]
          : pdfVaultData.pdfBase64;
        const binaryStr = atob(base64Part);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        pdfBytes = bytes;
      }

      if (!pdfBytes) return;

      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        localBlobUrl = URL.createObjectURL(new Blob([pdfBytes], { type: 'application/pdf' }));
        if (!cancelled) setPdfBlobUrl(localBlobUrl);
      }

      try {
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc =
          pdfWorkerUrl ||
          new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        const pdf = await pdfjsLib.getDocument({ data: pdfBytes }).promise;
        if (cancelled) return;
        pdfDocRef.current = pdf;
        setTotalPages(Math.max(1, pdf.numPages || activeMaterial?.pageCount || 1));
      } catch {
        if (!cancelled && activeMaterial?.pageCount) {
          setTotalPages(activeMaterial.pageCount);
        }
      }
    }

    loadPdfDocument();
    return () => {
      cancelled = true;
      if (localBlobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(localBlobUrl);
      }
    };
  }, [selectedMaterialId, activeTab, pdfVaultData]);

  // Render active page to canvas, cancelling any in-flight renderTask before rendering
  useEffect(() => {
    if (!activeMaterial || activeTab !== 'cheatsheets') return;
    if (docxHtmlContent && !pdfVaultData?.arrayBuffer && !pdfVaultData?.pdfBuffer && !pdfVaultData?.pdfBase64) {
      setTotalPages(activeMaterial.pageCount || 1);
      return;
    }
    let cancelled = false;

    async function renderPage() {
      const canvas = pdfRenderCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (pdfDocRef.current) {
        try {
          if (renderTaskRef.current?.cancel) {
            renderTaskRef.current.cancel();
          }
          const pdf = pdfDocRef.current;
          const safePage = Math.max(1, Math.min(pdf.numPages || 1, currentPage));
          const page = await pdf.getPage(safePage);
          if (cancelled) return;
          const viewport = page.getViewport({ scale: 1.35 });
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const task = page.render({ canvasContext: ctx, viewport });
          renderTaskRef.current = task;
          await task.promise;
          return;
        } catch (err) {
          if (err?.name === 'RenderingCancelledException') return;
        }
      }

      // Clean Document Sheet fallback for pre-seeded demo PDFs
      const pagesCount = activeMaterial.pageCount || activeMaterial.topicIndex?.length || 1;
      setTotalPages(pagesCount);
      canvas.width = 620;
      canvas.height = 780;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = '#4f46e5';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(`cogniraAI Lecture Cheatsheet • Page ${currentPage} of ${pagesCount}`, 36, 44);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(activeMaterial.title.slice(0, 48), 36, 78);

      ctx.strokeStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(36, 94);
      ctx.lineTo(584, 94);
      ctx.stroke();

      const topics = activeMaterial.topicIndex || [];
      let y = 130;
      topics.forEach((sec, idx) => {
        ctx.fillStyle = '#312e81';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText(`${idx + 1}. ${sec.sectionTitle} (${sec.pageRef})`, 36, y);
        y += 24;

        ctx.fillStyle = '#334155';
        ctx.font = '13px sans-serif';
        const words = (sec.highlightSnippet || '').split(' ');
        let line = '';
        for (const w of words) {
          const test = line ? `${line} ${w}` : w;
          if (ctx.measureText(test).width > 540) {
            ctx.fillText(line, 44, y);
            y += 20;
            line = w;
          } else {
            line = test;
          }
        }
        if (line) {
          ctx.fillText(line, 44, y);
          y += 32;
        }
      });

      if (activeMaterial.extractedText) {
        ctx.fillStyle = '#475569';
        ctx.font = '12px sans-serif';
        const excerptWords = activeMaterial.extractedText.slice(0, 600).split(' ');
        let line = '';
        y += 10;
        for (const w of excerptWords) {
          const test = line ? `${line} ${w}` : w;
          if (ctx.measureText(test).width > 540) {
            ctx.fillText(line, 36, y);
            y += 18;
            line = w;
            if (y > 740) break;
          } else {
            line = test;
          }
        }
        if (line && y <= 740) ctx.fillText(line, 36, y);
      }
    }

    renderPage();
    return () => {
      cancelled = true;
      if (renderTaskRef.current?.cancel) {
        renderTaskRef.current.cancel();
      }
    };
  }, [activeMaterial, pdfVaultData, pdfBlobUrl, currentPage, activeTab, docxHtmlContent]);

  // Draw annotations for current page
  const redrawInkLayer = useCallback(() => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const pageStrokes = annotations.filter((a) => a.pageNumber === currentPage);
    const all = activeStrokeRef.current ? [...pageStrokes, activeStrokeRef.current] : pageStrokes;

    for (const st of all) {
      if (!st.points || st.points.length < 2) continue;
      ctx.save();
      ctx.strokeStyle = st.color;
      if (st.tool === 'highlighter') {
        ctx.lineCap = 'butt';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(st.points[0].x, st.points[0].y);
        for (let i = 1; i < st.points.length; i++) {
          ctx.lineTo(st.points[i].x, st.points[i].y);
        }
        ctx.stroke();
      } else {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < st.points.length; i++) {
          const p0 = st.points[i - 1];
          const p1 = st.points[i];
          const pressureFactor = p1.isPen ? 0.5 + (p1.pressure || 0.5) : 1;
          ctx.lineWidth = (st.width || 2.5) * pressureFactor;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }, [annotations, currentPage]);

  useEffect(() => {
    redrawInkLayer();
  }, [redrawInkLayer, pdfVaultData]);

  const getInkPoint = (e) => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return { x: 0, y: 0, pressure: 0.5, isPen: false };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      pressure: typeof e.pressure === 'number' && e.pressure > 0 ? e.pressure : 0.5,
      isPen: e.pointerType === 'pen',
    };
  };

  const persistUpdatedAnnotations = async (nextList) => {
    setAnnotations(nextList);
    if (selectedMaterialId) {
      setSavingStatus('Saving...');
      await savePdfAnnotations(selectedMaterialId, nextList);
      setSavingStatus('Saved');
      setTimeout(() => setSavingStatus(''), 1500);
    }
  };

  const handleInkPointerDown = (e) => {
    e.preventDefault();
    const pt = getInkPoint(e);

    if (tool === 'eraser') {
      const next = annotations.filter((st) => {
        if (st.pageNumber !== currentPage) return true;
        return !st.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < 18);
      });
      if (next.length !== annotations.length) {
        persistUpdatedAnnotations(next);
      }
      return;
    }

    isDrawingRef.current = true;
    const effectiveTool = e.pointerType === 'pen' ? 'pen' : tool;
    activeStrokeRef.current = {
      pageKey: `${selectedMaterialId}::page_${currentPage}`,
      pageNumber: currentPage,
      tool: effectiveTool,
      color: effectiveTool === 'highlighter' ? highlightColor : penColor,
      width: effectiveTool === 'highlighter' ? 18 : 2.5,
      points: [pt],
      lineAnchorY: pt.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleInkPointerMove = (e) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();
    const pt = getInkPoint(e);
    // Smooth horizontal line snapping for mouse highlighter strokes
    if (activeStrokeRef.current.tool === 'highlighter' && !pt.isPen) {
      const dy = Math.abs(pt.y - activeStrokeRef.current.lineAnchorY);
      if (dy < 14) {
        pt.y = activeStrokeRef.current.lineAnchorY;
      } else {
        activeStrokeRef.current.lineAnchorY = pt.y;
      }
    }
    activeStrokeRef.current.points.push(pt);
    redrawInkLayer();
  };

  const handleInkPointerUp = (e) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    isDrawingRef.current = false;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    if (finished.points.length > 1) {
      const next = [...annotations, finished];
      persistUpdatedAnnotations(next);
    }
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const parseSeconds = (ts) => {
    const parts = ts.split(':').map(Number);
    return parts.length === 2 ? parts[0] * 60 + parts[1] : 0;
  };

  return (
    <>
      {/* Right-Edge Tab Handle when drawer is closed */}
      {!isOpen && (
        <button
          type="button"
          onClick={onOpen}
          title="Open Saved Notes & Lecture Cheatsheets"
          className="fixed right-0 top-28 z-30 flex items-center space-x-1.5 px-2.5 py-3 rounded-l-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-r-0 border-slate-200 dark:border-slate-700 shadow-lg text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer"
        >
          <PanelRightOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <span className="hidden sm:inline [writing-mode:vertical-rl] rotate-180 tracking-wide">
            Study Drawer
          </span>
        </button>
      )}

      {/* Slide-In Right Drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 h-screen w-screen bg-white dark:bg-slate-900 flex flex-col">
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => onTabChange('notes')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  activeTab === 'notes'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Saved Notes ({savedNotes.length})</span>
              </button>

              <button
                type="button"
                onClick={() => onTabChange('cheatsheets')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  activeTab === 'cheatsheets'
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Lecture Notes / Cheatsheets</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Drawer Content */}
          <div className="flex-1 overflow-y-auto p-5">
            {activeTab === 'notes' ? (
              <div className="space-y-4">
                {savedNotes.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-10">
                    No saved notes yet. Use the Floating Notepad and click Save.
                  </p>
                ) : (
                  savedNotes.map((note) => {
                    const origin = note.originContext || {};
                    const isVideo = origin.sourceType !== 'pdf';
                    return (
                      <div
                        key={note._id || note.id}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {note.title}
                          </h3>
                          {note.strokesJson?.length > 0 && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                              + {note.strokesJson.length} ink strokes
                            </span>
                          )}
                        </div>

                        {/* Clickable Source Context Deep-Link Badge */}
                        {origin.title && (
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToSource?.({
                                sourceType: isVideo ? 'video' : 'pdf',
                                materialId: origin.materialId,
                                timestampSeconds: origin.startTimestamp || 0,
                                pageNumber: origin.startPage || 1,
                              })
                            }
                            className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
                          >
                            {isVideo ? (
                              <Video className="w-3.5 h-3.5" />
                            ) : (
                              <BookOpen className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isVideo
                                ? `Video: ${origin.title.slice(0, 28)} • Started at ${formatTime(
                                    origin.startTimestamp || 0
                                  )}`
                                : `PDF: ${origin.title.slice(0, 28)} • Page ${origin.startPage || 1}`}
                            </span>
                          </button>
                        )}

                        <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                          {note.typedText}
                        </p>

                        {/* Clickable Timestamp Chips */}
                        {note.timestamps?.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {note.timestamps.map((ts, i) => (
                              <button
                                key={i}
                                type="button"
                                onClick={() =>
                                  onJumpToSource?.({
                                    sourceType: 'video',
                                    materialId: origin.materialId || 'vid-1',
                                    timestampSeconds: parseSeconds(ts),
                                  })
                                }
                                className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono text-[11px] font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                              >
                                <Clock className="w-3 h-3" />
                                <span>[{ts}]</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              /* Tab 2: Lecture Notes / Cheatsheets + Annotated PDF Reader */
              <div className="space-y-4">
                {cleanupNotice && (
                  <div
                    role="status"
                    className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs font-semibold text-amber-700 dark:text-amber-300"
                  >
                    {cleanupNotice}
                  </div>
                )}
                {!activeMaterial ? (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Select a saved lecture PDF or cheatsheet to view and annotate with Stylus Ink or Mouse Highlighter:
                    </p>
                    {effectiveMaterials.map((mat) => (
                      <button
                        key={mat._id || mat.id}
                        type="button"
                        onClick={() => {
                          setSelectedMaterialId(mat._id || mat.id);
                          setCurrentPage(1);
                        }}
                        className="w-full text-left p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 flex items-center justify-between cursor-pointer"
                      >
                        <div>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {mat.title}
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {mat.totalPages || mat.pageCount || 12} pages • {mat.subject}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                          Annotate →
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Reader Header & Back + Bulletproof 1..N Page Stepper */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedMaterialId(null)}
                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        ← All Cheatsheets
                      </button>
                      <div className="flex items-center space-x-2 text-xs">
                        {savingStatus && (
                          <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center space-x-1">
                            <Check className="w-3 h-3" />
                            <span>{savingStatus}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label="Previous page"
                          disabled={currentPage <= 1}
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const clamped = Math.min(totalPages, Math.max(1, Number(pageInput) || currentPage));
                            setCurrentPage(clamped);
                            setPageInput(String(clamped));
                          }}
                          className="inline-flex items-center gap-1 font-mono font-bold"
                        >
                          <span>Page</span>
                          <input
                            type="number"
                            min={1}
                            max={totalPages}
                            value={pageInput}
                            onChange={(e) => setPageInput(e.target.value)}
                            onBlur={() => {
                              const clamped = Math.min(totalPages, Math.max(1, Number(pageInput) || currentPage));
                              setCurrentPage(clamped);
                              setPageInput(String(clamped));
                            }}
                            aria-label="Jump to page number"
                            className="w-14 px-1.5 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-center text-slate-900 dark:text-slate-100"
                          />
                          <span>of {totalPages}</span>
                        </form>
                        <button
                          type="button"
                          aria-label="Next page"
                          disabled={currentPage >= totalPages}
                          onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                          className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Floating Annotation Toolbar */}
                    <div className="p-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center space-x-1">
                        <button
                          type="button"
                          onClick={() => setTool('highlighter')}
                          className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                            tool === 'highlighter'
                              ? 'bg-amber-400 text-slate-950'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <Highlighter className="w-3.5 h-3.5" />
                          <span>Highlighter</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTool('pen')}
                          className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                            tool === 'pen'
                              ? 'bg-indigo-600 text-white'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <PenTool className="w-3.5 h-3.5" />
                          <span>Stylus Pen</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTool('eraser')}
                          className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                            tool === 'eraser'
                              ? 'bg-rose-600 text-white'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <Eraser className="w-3.5 h-3.5" />
                          <span>Eraser</span>
                        </button>
                      </div>

                      <div className="flex items-center space-x-1.5">
                        {tool === 'highlighter' &&
                          HIGHLIGHT_COLORS.map((hc) => (
                            <button
                              key={hc.id}
                              type="button"
                              onClick={() => setHighlightColor(hc.rgba)}
                              title={hc.label}
                              style={{ backgroundColor: hc.swatch }}
                              className={`w-4 h-4 rounded-full cursor-pointer ${
                                highlightColor === hc.rgba ? 'ring-2 ring-slate-900 dark:ring-white' : ''
                              }`}
                            />
                          ))}
                        {tool === 'pen' &&
                          PEN_COLORS.map((pc) => (
                            <button
                              key={pc.id}
                              type="button"
                              onClick={() => setPenColor(pc.color)}
                              title={pc.label}
                              style={{ backgroundColor: pc.color }}
                              className={`w-4 h-4 rounded-full cursor-pointer ${
                                penColor === pc.color ? 'ring-2 ring-indigo-500' : ''
                              }`}
                            />
                          ))}
                      </div>
                    </div>

                    {/* Dual-Canvas Annotated PDF Page, Extracted Page Text, or Native DOCX HTML Reader */}
                    {isLoadingVault && !docxHtmlContent && !pdfVaultData ? (
                      <div
                        data-testid="study-drawer-loading"
                        className="p-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 animate-pulse text-center text-xs font-semibold text-slate-500 dark:text-slate-400"
                      >
                        Loading full document from IndexedDB vault...
                      </div>
                    ) : (
                      <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm max-w-4xl mx-auto">
                        {docxHtmlContent && !pdfVaultData?.pdfBuffer && !pdfVaultData?.pdfBase64 ? (
                          <div
                            className="p-8 text-slate-900 dark:text-slate-100 text-sm leading-relaxed space-y-3 [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mb-3 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:mt-5 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-6 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_th]:text-left [&_td]:border [&_td]:border-slate-300 [&_td]:p-2"
                            dangerouslySetInnerHTML={{ __html: docxHtmlContent }}
                          />
                        ) : Array.isArray(pdfVaultData?.pages) &&
                          pdfVaultData.pages[currentPage - 1]?.text &&
                          !pdfDocRef.current ? (
                          <div
                            data-testid="study-drawer-page-text"
                            className="p-6 min-h-[420px] text-slate-900 dark:text-slate-100 text-sm leading-relaxed whitespace-pre-wrap"
                          >
                            {pdfVaultData.pages[currentPage - 1].text}
                          </div>
                        ) : (
                          <canvas
                            ref={pdfRenderCanvasRef}
                            width={620}
                            height={780}
                            className="w-full h-auto block"
                          />
                        )}
                        <canvas
                          ref={inkCanvasRef}
                          data-testid="study-drawer-ink-canvas"
                          width={620}
                          height={780}
                          onPointerDown={handleInkPointerDown}
                          onPointerMove={handleInkPointerMove}
                          onPointerUp={handleInkPointerUp}
                          onPointerCancel={handleInkPointerUp}
                          style={{ touchAction: 'none' }}
                          className="absolute inset-0 w-full h-full cursor-crosshair"
                        />
                        <div className="px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 flex items-center justify-between">
                          <span data-testid="page-annotation-count">
                            {annotations.filter((a) => a.pageNumber === currentPage).length} annotations on page {currentPage}
                          </span>
                          <span>
                            {selectedMaterialId}::page_{currentPage}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
