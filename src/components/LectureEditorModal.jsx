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
  Plus,
  ChevronDown,
  ChevronUp,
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
  const [videoSourceMode, setVideoSourceMode] = useState('url'); // 'upload' | 'url'
  const [uploadedVideoName, setUploadedVideoName] = useState('');
  const [autoGenerateVtt, setAutoGenerateVtt] = useState(false);
  const [isDraggingVideo, setIsDraggingVideo] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customQText, setCustomQText] = useState('');
  const [customOpts, setCustomOpts] = useState(['', '', '', '']);
  const [customCorrectIdx, setCustomCorrectIdx] = useState(0);
  const [customExplanation, setCustomExplanation] = useState('');
  const [csvImportText, setCsvImportText] = useState('');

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

  const handleRegenerateTranscript = async (overrideUrl = videoUrl, overrideTitle = title) => {
    setTranscribing(true);
    setTranscriptionStatus('processing');
    try {
      const result = await transcribeVideoToVtt({
        videoUrl: overrideUrl,
        lectureTitle: overrideTitle,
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
      syncFromStore();
      setStatusMsg('Transcript & WebVTT subtitles generated.');
      onSaved?.();
    } catch {
      setTranscriptionStatus('idle');
      setStatusMsg('Unable to generate transcript right now.');
    } finally {
      setTranscribing(false);
    }
  };

  const handleAutoTranscribe = async (overrideUrl = videoUrl, overrideTitle = title) => {
    await handleRegenerateTranscript(overrideUrl, overrideTitle);
  };

  const handleVideoFileSelected = async (file) => {
    if (!file) return;
    const isVideo = /\.(mp4|mov|webm|m4v)$/i.test(file.name) || (file.type || '').startsWith('video/');
    if (!isVideo) {
      setStatusMsg('Please select a valid .mp4, .mov, or .webm video file.');
      return;
    }
    const objectUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : `local-video://${file.name}`;
    const nextTitle = title.trim() || file.name.replace(/\.[^.]+$/, '');
    setVideoUrl(objectUrl);
    setUploadedVideoName(file.name);
    if (!title.trim()) {
      setTitle(nextTitle);
    }
    setStatusMsg(`Video ready: "${file.name}"`);
    if (autoGenerateVtt) {
      await handleAutoTranscribe(objectUrl, nextTitle);
    }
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
        highlightSnippet: String(b.text || '').slice(0, 600),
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

  const handleAddCustomMcq = async () => {
    const stem = customQText.trim();
    const opts = customOpts.map((o) => o.trim());
    if (!stem || opts.some((o) => !o)) {
      setStatusMsg('Please enter the question and all 4 options.');
      return;
    }
    const currentLecture = getLectureById(effectiveLectureId);
    const existing = Array.isArray(currentLecture?.cached_mcqs) ? currentLecture.cached_mcqs : [];
    const newMcq = {
      id: `mcq-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      question: stem,
      options: opts,
      correctIndex: customCorrectIdx,
      correct_index: customCorrectIdx,
      explanation: customExplanation.trim() || 'Added by course instructor.',
      lectureId: effectiveLectureId,
    };
    const next = [...existing, newMcq];
    await updateLectureItem({
      itemId: effectiveLectureId,
      cached_mcqs: next,
      userRole,
    });
    setCustomQText('');
    setCustomOpts(['', '', '', '']);
    setCustomCorrectIdx(0);
    setCustomExplanation('');
    syncFromStore();
    setStatusMsg(`Added question! Total MCQs: ${next.length}`);
    onSaved?.();
  };

  const handleImportCsvMcqs = async () => {
    const lines = csvImportText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const parsed = [];
    for (const line of lines) {
      const parts = line.split('|').length >= 5 ? line.split('|') : line.split(',');
      if (parts.length < 5) continue;
      const [q, a, b, c, d, corr] = parts.map((p) => p.trim());
      if (!q || !a || !b || !c || !d) continue;
      const corrIdx = Math.min(3, Math.max(0, Number(corr ?? 0) || 0));
      parsed.push({
        id: `mcq-csv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        question: q,
        options: [a, b, c, d],
        correctIndex: corrIdx,
        correct_index: corrIdx,
        explanation: 'Imported by instructor.',
        lectureId: effectiveLectureId,
      });
    }
    if (parsed.length === 0) {
      setStatusMsg('No valid rows found. Format: Question, OptA, OptB, OptC, OptD, CorrectIndex(0-3)');
      return;
    }
    const currentLecture = getLectureById(effectiveLectureId);
    const existing = Array.isArray(currentLecture?.cached_mcqs) ? currentLecture.cached_mcqs : [];
    const next = [...existing, ...parsed];
    await updateLectureItem({
      itemId: effectiveLectureId,
      cached_mcqs: next,
      userRole,
    });
    setCsvImportText('');
    syncFromStore();
    setStatusMsg(`Imported ${parsed.length} custom MCQs! Total: ${next.length}`);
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
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl overflow-hidden">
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

        {/* Guided 3-Step Navigation */}
        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'details'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400'
            }`}
          >
            1. Basics &amp; Video
          </button>
          <button
            type="button"
            aria-label="Notes & Auto-MCQ Generator"
            onClick={() => setActiveTab('notes')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'notes'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400'
            }`}
          >
            2. Notes &amp; Subtitles
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('quiz')}
            className={`px-4 py-2.5 text-xs sm:text-sm font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'quiz'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400'
            }`}
          >
            3. Quiz &amp; Publish ({mcqCount} MCQs)
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {activeTab === 'details' && (
            <div className="space-y-5">
              {/* Clean Header Inputs: Module Code + Lecture Title */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-1">
                  <label
                    htmlFor="lec-code-input"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5"
                  >
                    Module Code
                  </label>
                  <input
                    id="lec-code-input"
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="1.1"
                    className="w-full px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label
                    htmlFor="lec-title-input"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5"
                  >
                    Lecture Title
                  </label>
                  <input
                    id="lec-title-input"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Introduction to Neural Networks"
                    className="w-full px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-semibold text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Primary Video Upload Card with Upload / Hosted URL Toggle */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Lecture Video Source
                  </span>
                  <div className="inline-flex p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setVideoSourceMode('upload')}
                      className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                        videoSourceMode === 'upload'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Upload .mp4 / .mov
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoSourceMode('url')}
                      className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
                        videoSourceMode === 'url'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      Paste Hosted URL
                    </button>
                  </div>
                </div>

                {videoSourceMode === 'upload' ? (
                  <label
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingVideo(true);
                    }}
                    onDragLeave={() => setIsDraggingVideo(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingVideo(false);
                      const file = e.dataTransfer?.files?.[0];
                      handleVideoFileSelected(file);
                    }}
                    className={`flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed transition-colors cursor-pointer text-center ${
                      isDraggingVideo
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : 'border-slate-300 dark:border-slate-700 hover:border-indigo-400 bg-white dark:bg-slate-900/60'
                    }`}
                  >
                    <UploadCloud className="w-7 h-7 text-indigo-500 mb-2" />
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {uploadedVideoName
                        ? `Selected: ${uploadedVideoName}`
                        : 'Drag & drop .mp4 or .mov video here, or click to browse'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {videoUrl && uploadedVideoName
                        ? 'Instant local preview ready for Course Theater'
                        : 'Supports MP4, MOV, WebM'}
                    </p>
                    <input
                      type="file"
                      accept=".mp4,.mov,.webm,video/*"
                      className="hidden"
                      onChange={(e) => handleVideoFileSelected(e.target.files?.[0])}
                    />
                  </label>
                ) : (
                  <div>
                    <label
                      htmlFor="lec-video-input"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
                    >
                      Video Link (YouTube, Google Drive, or MP4)
                    </label>
                    <input
                      id="lec-video-input"
                      type="url"
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=... or Google Drive link"
                      className="w-full px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                {/* Single Auto-Generate Subtitles (.vtt) Switch */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Auto-Generate Subtitles (.vtt)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Automatically generate clickable WebVTT transcript cues
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoGenerateVtt}
                    onClick={() => {
                      const next = !autoGenerateVtt;
                      setAutoGenerateVtt(next);
                      if (next && !subtitlesVtt && !transcribing) {
                        handleAutoTranscribe();
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      autoGenerateVtt ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        autoGenerateVtt ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Collapsible Advanced Options */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <span>Advanced Options (Lesson Code &amp; Overview)</span>
                  {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showAdvanced && (
                  <div className="p-4 space-y-4 bg-white dark:bg-slate-900">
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
                  </div>
                )}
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
                      onClick={() => handleRegenerateTranscript()}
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

          {activeTab === 'quiz' && (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Card-Based Question Creator
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add custom multiple-choice questions to this lesson&apos;s quiz bank ({mcqCount} MCQs currently stored).
                </p>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Question Stem
                  </label>
                  <input
                    type="text"
                    value={customQText}
                    onChange={(e) => setCustomQText(e.target.value)}
                    placeholder="Enter your question..."
                    className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {customOpts.map((opt, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <input
                        type="radio"
                        name="custom-correct-opt"
                        checked={customCorrectIdx === idx}
                        onChange={() => setCustomCorrectIdx(idx)}
                        aria-label={`Mark option ${String.fromCharCode(65 + idx)} correct`}
                      />
                      <span className="text-xs font-bold text-indigo-500">
                        {String.fromCharCode(65 + idx)}.
                      </span>
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) =>
                          setCustomOpts((prev) =>
                            prev.map((v, i) => (i === idx ? e.target.value : v))
                          )
                        }
                        placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                        className="flex-1 bg-transparent text-xs outline-none"
                      />
                    </div>
                  ))}
                </div>

                <input
                  type="text"
                  value={customExplanation}
                  onChange={(e) => setCustomExplanation(e.target.value)}
                  placeholder="Optional explanation shown after answer..."
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                />

                <button
                  type="button"
                  onClick={handleAddCustomMcq}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Question Card</span>
                </button>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  CSV / Text Question Importer
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Paste one question per line: <code className="font-mono">Question, OptA, OptB, OptC, OptD, CorrectIndex(0-3)</code>
                </p>
                <textarea
                  rows={3}
                  value={csvImportText}
                  onChange={(e) => setCsvImportText(e.target.value)}
                  placeholder="What is 2+2?, 3, 4, 5, 6, 1"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={handleImportCsvMcqs}
                  className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
                >
                  Import Questions
                </button>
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
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              aria-label="Save Lecture"
              disabled={saving || !title.trim()}
              onClick={handleSaveDetails}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving...' : 'Save & Publish Lecture'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
