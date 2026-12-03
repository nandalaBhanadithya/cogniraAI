// src/components/LectureEditorModal.jsx
import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Save,
  Check,
  Sparkles,
  Trash2,
  FileText,
  UploadCloud,
  Loader2,
  ShieldAlert,
  Pencil,
  Eye,
  Link2,
} from 'lucide-react';
import {
  getLectureById,
  normalizeLectureRecord,
  updateLectureItem,
  deleteLectureItem,
  generateLectureMcqBank,
  attachExistingPdfToLecture,
  detachPdfFromLecture,
} from '../services/playlistClient';
import {
  getCachedMaterials,
  saveCourseMaterial,
  renameUploadedPdf,
} from '../services/dbClient';
import { extractTextFromPdf } from '../services/pdfExtractor';
import { chunkPdfPages } from '../services/quizEngine';
import {
  transcribeVideoToVtt,
  srtToVtt,
} from '../services/transcriptionService';
import { parseVttToCues } from '../utils/vttParser';
import CrushDeleteButton from './CrushDeleteButton';

const EMPTY_CHUNKS = [];

export default function LectureEditorModal({
  isOpen = false,
  onClose,
  lectureId: propLectureId = null,
  lecture: propLecture = null,
  initialTab = 'details',
  itemChunks = EMPTY_CHUNKS,
  userRole = 'teacher',
  onSaved,
  onDeleted,
  onReviewMcqs,
  onPreviewLecture,
}) {
  const effectiveLectureId = propLectureId || propLecture?.id || propLecture?._id || '';

  const resolveLiveLecture = useCallback(() => {
    const fromStore = effectiveLectureId ? getLectureById(effectiveLectureId) : null;
    if (fromStore) return fromStore;
    return propLecture
      ? normalizeLectureRecord(propLecture, itemChunks, getCachedMaterials())
      : null;
  }, [effectiveLectureId, propLecture, itemChunks]);

  const [liveLecture, setLiveLecture] = useState(() => resolveLiveLecture());
  const [materials, setMaterials] = useState(() => getCachedMaterials());
  const [activeTab, setActiveTab] = useState(initialTab);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [summary, setSummary] = useState('');
  const [notesText, setNotesText] = useState('');
  const [transcriptText, setTranscriptText] = useState('');
  const [subtitlesVtt, setSubtitlesVtt] = useState('');
  const [transcriptSegments, setTranscriptSegments] = useState([]);
  const [transcriptionStatus, setTranscriptionStatus] = useState('idle');
  const [transcribing, setTranscribing] = useState(false);
  const [selectedExistingPdfId, setSelectedExistingPdfId] = useState('');
  const [renamingPdfId, setRenamingPdfId] = useState(null);
  const [renamePdfDraft, setRenamePdfDraft] = useState('');

  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [confirmDeleteStep, setConfirmDeleteStep] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, effectiveLectureId]);

  const syncFromStore = useCallback(() => {
    const next = resolveLiveLecture();
    setLiveLecture(next);
    setMaterials(getCachedMaterials());
    if (next) {
      setCode(next.code || '');
      setTitle(next.title || '');
      setVideoUrl(next.videoUrl || next.video_url || '');
      setSummary(next.summary || '');
      setNotesText(next.lectureNotes || next.attached_notes || '');
      setTranscriptText(next.transcriptText || '');
      setSubtitlesVtt(next.subtitlesVtt || '');
      setTranscriptSegments(Array.isArray(next.transcriptSegments) ? next.transcriptSegments : []);
      setTranscriptionStatus(next.transcriptionStatus || 'idle');
    }
  }, [resolveLiveLecture]);

  useEffect(() => {
    if (!isOpen) return;
    syncFromStore();
    setStatusMsg('');
    setConfirmDeleteStep(false);
    setRenamingPdfId(null);

    const onStoreChange = () => syncFromStore();
    window.addEventListener('cognira-playlist-updated', onStoreChange);
    return () => window.removeEventListener('cognira-playlist-updated', onStoreChange);
  }, [isOpen, syncFromStore]);

  if (!isOpen || !liveLecture) return null;

  const attachedPdfs = Array.isArray(liveLecture.attachedPdfs)
    ? liveLecture.attachedPdfs
    : [];
  const mcqCount = Array.isArray(liveLecture.mcqBank)
    ? liveLecture.mcqBank.length
    : Array.isArray(liveLecture.cached_mcqs)
    ? liveLecture.cached_mcqs.length
    : 0;

  const handleRegenerateTranscript = async () => {
    setTranscribing(true);
    setTranscriptionStatus('processing');
    const result = await transcribeVideoToVtt({
      videoUrl,
      lectureTitle: title,
      existingNotes: notesText,
    });
    setTranscriptText(result.transcriptText || '');
    setSubtitlesVtt(result.subtitlesVtt || '');
    setTranscriptSegments(result.transcriptSegments || []);
    setTranscriptionStatus(result.status || 'ready');
    await updateLectureItem({
      itemId: effectiveLectureId,
      transcriptText: result.transcriptText || '',
      subtitlesVtt: result.subtitlesVtt || '',
      transcriptSegments: result.transcriptSegments || [],
      transcriptionStatus: result.status || 'ready',
      userRole,
    });
    setTranscribing(false);
    syncFromStore();
    setStatusMsg('Transcript & WebVTT subtitles generated.');
    onSaved?.();
  };

  const handleSubtitleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = typeof file.text === 'function' ? await file.text() : '';
    const isSrt = file.name.toLowerCase().endsWith('.srt');
    let nextVtt = '';
    let nextText = '';
    let nextSegments = [];
    if (isSrt) {
      const parsed = srtToVtt(raw);
      nextVtt = parsed.subtitlesVtt;
      nextText = parsed.transcriptText;
      nextSegments = parsed.transcriptSegments || [];
    } else {
      nextVtt = raw.startsWith('WEBVTT') ? raw : `WEBVTT\n\n${raw}`;
      const cues = parseVttToCues(nextVtt);
      nextSegments = cues.map((c) => ({ start: c.startSeconds, end: c.endSeconds, text: c.text }));
      nextText = cues.map((c) => c.text).join(' ').trim();
    }
    setSubtitlesVtt(nextVtt);
    setTranscriptText(nextText);
    setTranscriptSegments(nextSegments);
    setTranscriptionStatus('ready');
    await updateLectureItem({
      itemId: effectiveLectureId,
      subtitlesVtt: nextVtt,
      transcriptText: nextText,
      transcriptSegments: nextSegments,
      transcriptionStatus: 'ready',
      userRole,
    });
    syncFromStore();
    setStatusMsg(`Uploaded subtitle override "${file.name}".`);
    onSaved?.();
  };

  const handleSaveDetails = async () => {
    setSaving(true);
    let nextTranscriptText = transcriptText;
    let nextSubtitlesVtt = subtitlesVtt;
    let nextSegments = transcriptSegments;
    let nextStatus = transcriptionStatus;

    if (videoUrl.trim() && !subtitlesVtt.trim()) {
      setTranscriptionStatus('processing');
      const auto = await transcribeVideoToVtt({
        videoUrl: videoUrl.trim(),
        lectureTitle: title,
        existingNotes: notesText,
      });
      nextTranscriptText = auto.transcriptText || '';
      nextSubtitlesVtt = auto.subtitlesVtt || '';
      nextSegments = auto.transcriptSegments || [];
      nextStatus = auto.status || 'ready';
      setTranscriptText(nextTranscriptText);
      setSubtitlesVtt(nextSubtitlesVtt);
      setTranscriptSegments(nextSegments);
      setTranscriptionStatus(nextStatus);
    }

    await updateLectureItem({
      itemId: effectiveLectureId,
      code,
      title,
      videoUrl,
      summary,
      attachedNotes: notesText,
      transcriptText: nextTranscriptText,
      subtitlesVtt: nextSubtitlesVtt,
      transcriptSegments: nextSegments,
      transcriptionStatus: nextStatus,
      userRole,
    });
    setSaving(false);
    setStatusMsg('Lecture details saved.');
    onSaved?.();
  };

  const handleAttachPdfFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMsg('Extracting & chunking PDF...');
    let rawText = '';
    let pageList = [];
    if (file.name.toLowerCase().endsWith('.pdf')) {
      const extracted = await extractTextFromPdf(file).catch(() => null);
      rawText = extracted?.text || '';
      pageList = extracted?.pages || [];
    } else if (typeof file.text === 'function') {
      rawText = await file.text();
    }

    const pageBatches =
      pageList.length > 0
        ? chunkPdfPages(pageList, 10000)
        : [{ pageRange: 'Page 1', text: rawText.slice(0, 10000) }];

    const matRes = await saveCourseMaterial({
      title: file.name.replace(/\.[^.]+$/, ''),
      rawText: rawText || file.name,
      topicIndex: pageBatches.map((b, idx) => ({
        sectionTitle: b.pageRange || `Section ${idx + 1}`,
        pageRef: b.pageRange || `Page ${idx + 1}`,
        highlightSnippet: String(b.text || '').slice(0, 300),
      })),
      pageCount: pageList.length || pageBatches.length || 1,
    });

    if (matRes?.data) {
      await attachExistingPdfToLecture({
        itemId: effectiveLectureId,
        material: matRes.data,
        userRole,
      });
    }
    if (!notesText && rawText) {
      await updateLectureItem({
        itemId: effectiveLectureId,
        attachedNotes: rawText.slice(0, 12000),
        userRole,
      });
    }
    syncFromStore();
    setStatusMsg(`Attached "${file.name}".`);
    onSaved?.();
  };

  const handleAttachExisting = async () => {
    const mat = materials.find((m) => (m._id || m.id) === selectedExistingPdfId);
    if (!mat) return;
    await attachExistingPdfToLecture({
      itemId: effectiveLectureId,
      material: mat,
      userRole,
    });
    setSelectedExistingPdfId('');
    syncFromStore();
    setStatusMsg(`Linked "${mat.title}" to lecture.`);
    onSaved?.();
  };

  const handleDetachPdf = async (pdfId) => {
    await detachPdfFromLecture({ itemId: effectiveLectureId, pdfId, userRole });
    syncFromStore();
    setStatusMsg('Detached PDF from lecture.');
    onSaved?.();
  };

  const handleSavePdfRename = async (pdfId) => {
    if (!renamePdfDraft.trim()) return;
    await renameUploadedPdf({ materialId: pdfId, newTitle: renamePdfDraft.trim() });
    setRenamingPdfId(null);
    syncFromStore();
    setStatusMsg(`Renamed PDF to "${renamePdfDraft.trim()}".`);
    onSaved?.();
  };

  const handleGenerateMcqBank = async () => {
    setGenerating(true);
    setStatusMsg('');
    await updateLectureItem({
      itemId: effectiveLectureId,
      code,
      title,
      attachedNotes: notesText,
      transcriptText,
      userRole,
    });
    const allAttachedChunks = attachedPdfs.flatMap((p) => p.chunks || []);
    const res = await generateLectureMcqBank({
      itemId: effectiveLectureId,
      notesText: [notesText, transcriptText].filter(Boolean).join('\n\n'),
      attachedChunks: allAttachedChunks,
      targetCount: 18,
      userRole,
    });
    setGenerating(false);
    syncFromStore();
    const count = res?.count ?? res?.mcqs?.length ?? 0;
    setStatusMsg(`Generated & cached ${count} unique MCQs.`);
    onSaved?.();
  };

  const handleConfirmDeleteLecture = async () => {
    await deleteLectureItem({ itemId: effectiveLectureId, userRole });
    onDeleted?.(effectiveLectureId);
    onClose?.();
  };

  return (
    <div
      data-testid="lecture-editor-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Lecture Editor & Notes-to-MCQ Studio
            </p>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {code ? `${code} ` : ''}
              {title || 'Untitled Lecture'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onPreviewLecture && (
              <button
                type="button"
                onClick={() => onPreviewLecture(effectiveLectureId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-400 text-xs font-bold cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Preview Lecture</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close lecture editor"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 2-Tab Switcher */}
        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'details'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400'
            }`}
          >
            Lecture Details & Media
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notes')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'notes'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400'
            }`}
          >
            Notes & Auto-MCQ Generator ({mcqCount} MCQs)
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {activeTab === 'details' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-1">
                  <label
                    htmlFor="lec-code-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Module Code
                  </label>
                  <input
                    id="lec-code-input"
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="1.1"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label
                    htmlFor="lec-title-input"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Lecture Title
                  </label>
                  <input
                    id="lec-title-input"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Lecture Title"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="lec-video-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Video URL / Google Drive Embed Link
                </label>
                <input
                  id="lec-video-input"
                  type="url"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or Google Drive link"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="lec-summary-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Summary
                </label>
                <textarea
                  id="lec-summary-input"
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Concise lecture overview..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>

              {userRole === 'teacher' && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  {!confirmDeleteStep ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteStep(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-500 text-xs font-bold cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Lecture</span>
                    </button>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-rose-500 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        <span>Permanently delete this lecture and its MCQ bank?</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteStep(false)}
                          className="px-3 py-1 rounded-lg text-xs text-slate-400 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <CrushDeleteButton
                          previewTitle={title}
                          onDelete={handleConfirmDeleteLecture}
                          className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirm Permanent Delete
                        </CrushDeleteButton>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'notes' && (
            <div className="space-y-4">
              {/* Attached PDFs List with Inline Rename, Preview & Detach */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Attached PDFs ({attachedPdfs.length})
                  </span>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-400 text-xs font-bold cursor-pointer">
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>Upload New PDF</span>
                    <input
                      type="file"
                      accept=".pdf,.txt,.md"
                      className="hidden"
                      onChange={handleAttachPdfFile}
                    />
                  </label>
                </div>

                {attachedPdfs.length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No PDF attached to this lecture yet.</p>
                ) : (
                  <div className="space-y-2">
                    {attachedPdfs.map((pdf) => (
                      <div
                        key={pdf.id}
                        className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FileText className="w-4 h-4 text-amber-500 shrink-0" />
                          {renamingPdfId === pdf.id ? (
                            <div className="flex items-center gap-1.5 flex-1">
                              <input
                                type="text"
                                value={renamePdfDraft}
                                onChange={(e) => setRenamePdfDraft(e.target.value)}
                                aria-label="Rename attached PDF"
                                className="flex-1 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-indigo-500 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => handleSavePdfRename(pdf.id)}
                                className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                {pdf.title}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {pdf.totalPages} pages • {pdf.chunks?.length || 0} chunks
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingPdfId(pdf.id);
                              setRenamePdfDraft(pdf.title);
                            }}
                            aria-label={`Rename ${pdf.title}`}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          {onPreviewLecture && (
                            <button
                              type="button"
                              onClick={() => onPreviewLecture(effectiveLectureId, 'pdf')}
                              aria-label={`Preview ${pdf.title}`}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-indigo-400 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                          )}
                          <CrushDeleteButton
                            previewTitle={pdf.title}
                            onDelete={() => handleDetachPdf(pdf.id)}
                            className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-500 text-[11px] font-semibold cursor-pointer"
                          >
                            Detach
                          </CrushDeleteButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Attach from Existing Uploaded PDFs */}
                {materials.length > 0 && (
                  <div className="flex items-center gap-2 pt-1">
                    <select
                      aria-label="Attach from Existing Uploaded PDFs"
                      value={selectedExistingPdfId}
                      onChange={(e) => setSelectedExistingPdfId(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <option value="">Attach from Existing Uploaded PDFs...</option>
                      {materials.map((m) => (
                        <option key={m._id || m.id} value={m._id || m.id}>
                          {m.title} ({m.pageCount || 1} pages)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedExistingPdfId}
                      onClick={handleAttachExisting}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Attach</span>
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="lec-notes-textarea"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Lecture Notes (Used to Auto-Generate Cached MCQ Pool)
                </label>
                <textarea
                  id="lec-notes-textarea"
                  rows={4}
                  value={notesText}
                  onChange={(e) => setNotesText(e.target.value)}
                  placeholder="Paste or type lecture notes, key definitions, and theorems here..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                />
              </div>

              {/* Subtitles & Transcript Section */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Subtitles &amp; Transcript
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20">
                      {transcriptionStatus}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                      <UploadCloud className="w-3 h-3" />
                      <span>Upload .vtt / .srt</span>
                      <input
                        type="file"
                        accept=".vtt,.srt"
                        className="hidden"
                        onChange={handleSubtitleFileUpload}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={transcribing}
                      onClick={handleRegenerateTranscript}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{transcribing ? 'Transcribing...' : '✨ Re-Generate Transcript'}</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={3}
                  aria-label="Spoken Lecture Transcript"
                  value={transcriptText}
                  onChange={(e) => setTranscriptText(e.target.value)}
                  placeholder="Auto-generated or uploaded spoken transcript appears here (feeds into MCQ & Flashcard generation even with 0 PDFs)..."
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={generating}
                  onClick={handleGenerateMcqBank}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                >
                  {generating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>✨ Generate MCQ Bank</span>
                </button>

                {mcqCount > 0 && onReviewMcqs && (
                  <button
                    type="button"
                    onClick={() => onReviewMcqs(effectiveLectureId)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Review / Edit Generated MCQs ({mcqCount})</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-semibold text-emerald-500">{statusMsg}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving || !title.trim()}
              onClick={handleSaveDetails}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving...' : 'Save Lecture'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
