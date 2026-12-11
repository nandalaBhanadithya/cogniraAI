import { extractPdfLossless } from '../services/documentExtractor';
import { documentIds } from '../utils/documentReferences';
// src/components/LecturePreviewModal.jsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Eye,
  X,
  Video,
  BookOpen,
  ClipboardCheck,
  CheckCircle2,
  Pencil,
  FileText,
  Sparkles,
  Link2,
} from 'lucide-react';
import {
  getEmbedVideoUrl,
  getLectureById,
  normalizeLectureRecord,
  attachExistingPdfToLecture,
  updateLectureItem,
} from '../services/playlistClient';
import { getCachedMaterials, getQuestionBank, renameUploadedPdf, saveCourseMaterial, savePdfBinaryToVault } from '../services/dbClient';
import { getLessonDocument } from '../services/gatingEngine';
import { stripQuizMetadata } from '../services/quizEngine';
import FloatingNotepad from './FloatingNotepad';
import PDFReferenceReader from './student/PDFReferenceReader';
import FullViewQuizArena from './student/FullViewQuizArena';
import { parseVttToCues } from '../utils/vttParser';

const EMPTY_CHUNKS = [];

export default function LecturePreviewModal({
  isOpen = false,
  onClose,
  lectureId: propLectureId = null,
  lecture: propLecture = null,
  initialTab = 'video',
  courseTitle = 'Course Preview',
  attachedChunks = EMPTY_CHUNKS,
  onEditLecture,
  materialId,
  userRole = 'teacher',
  initialPdfPage = 1,
  initialTimestamp,
  onOpenMcqGenerator,
}) {
  const effectiveLectureId = propLectureId || propLecture?.id || propLecture?._id || '';

  const resolveLiveLecture = useCallback(() => {
    const fromStore = effectiveLectureId ? getLectureById(effectiveLectureId) : null;
    if (fromStore) return fromStore;
    return propLecture
      ? normalizeLectureRecord(propLecture, attachedChunks, getCachedMaterials())
      : null;
  }, [effectiveLectureId, propLecture, attachedChunks]);

  const [liveLecture, setLiveLecture] = useState(() => resolveLiveLecture());
  const [materials, setMaterials] = useState(() => getCachedMaterials());
  const [previewTab, setPreviewTab] = useState(initialTab);
  const [previewTime, setPreviewTime] = useState(0);
  const previewVideoRef = React.useRef(null); // 'video' | 'pdf' | 'quiz'

  // Interactive PDF Controls inside Preview Mode
  const [renamingPdfId, setRenamingPdfId] = useState(null);
  const [renamePdfDraft, setRenamePdfDraft] = useState('');
  const [expandedPdfId, setExpandedPdfId] = useState(null);
  const [readingDocument, setReadingDocument] = useState(null);
  const [switchPdfId, setSwitchPdfId] = useState('');
  const [attachmentStatus, setAttachmentStatus] = useState('');
  const [savingAttachment, setSavingAttachment] = useState(false);
  const attachmentLock = React.useRef(false);

  useEffect(() => {
    setPreviewTab(initialTab);
    setReadingDocument(null);
  }, [initialTab, effectiveLectureId]);

  useEffect(() => {
    if (!isOpen) return;
    const sync = () => {
      setLiveLecture(resolveLiveLecture());
      setMaterials(getCachedMaterials());
    };
    sync();
    window.addEventListener('cognira-playlist-updated', sync);
    return () => window.removeEventListener('cognira-playlist-updated', sync);
  }, [isOpen, resolveLiveLecture]);

  const sampledMcqs = useMemo(() => {
    if (!isOpen || !liveLecture) return [];
    const pool = liveLecture.mcqBank?.length ? liveLecture.mcqBank
      : liveLecture.cached_mcqs?.length ? liveLecture.cached_mcqs : getQuestionBank(effectiveLectureId);
    return pool.slice(0, 6).map((question) => ({
      ...question,
      question: stripQuizMetadata(question.question || ''),
      options: (question.options || []).map((option) => stripQuizMetadata(option)),
    }));
  }, [isOpen, liveLecture, effectiveLectureId]);

  if (!isOpen || !liveLecture) return null;

  const embed = getEmbedVideoUrl(liveLecture.videoUrl || liveLecture.video_url || liveLecture.embedUrl);
  const attachedPdfs = Array.isArray(liveLecture.attachedPdfs)
    ? liveLecture.attachedPdfs
    : [];

  const primaryDoc = getLessonDocument(liveLecture);
  const videoExists = Boolean(embed.embedUrl) && !['document', 'quiz'].includes(liveLecture.content_type);
  const cues = parseVttToCues(liveLecture.subtitlesVtt || liveLecture.subtitles_vtt || '', liveLecture.transcriptSegments || [], liveLecture.transcriptText || '');
  const available = { video: videoExists, pdf: Boolean(primaryDoc || attachedPdfs.length || liveLecture.lectureNotes || (onEditLecture && initialTab === 'pdf' && getLectureById(effectiveLectureId))), quiz: Boolean(sampledMcqs.length), transcript: videoExists && Boolean(cues.length) };
  const visibleTab = available[previewTab] ? previewTab : Object.keys(available).find((tab) => available[tab]);
  const firstPdf = attachedPdfs[0];
  const readerDoc = (readingDocument && (materials.find((mat) => (mat.id || mat._id) === readingDocument) || attachedPdfs.find((pdf) => pdf.id === readingDocument))) || primaryDoc || materials.find((mat) => (mat.id || mat._id) === firstPdf?.id) ||
    firstPdf || { title: liveLecture.title, text: liveLecture.lectureNotes, type: 'notes' };

  const handleRenamePdf = async (pdfId) => {
    if (!renamePdfDraft.trim()) return;
    await renameUploadedPdf({ materialId: pdfId, newTitle: renamePdfDraft.trim() });
    setRenamingPdfId(null);
    setReadingDocument(pdfId);
    setMaterials(getCachedMaterials());
    setLiveLecture(resolveLiveLecture());
  };

  const standaloneMaterial = materialId && !getLectureById(effectiveLectureId)
    ? materials.find((material) => documentIds(material).includes(String(materialId))) : null;
  const canEdit = Boolean(onEditLecture && getLectureById(effectiveLectureId));
  const canRepair = canEdit || Boolean(standaloneMaterial);
  async function updateAttachment(save) {
    if (attachmentLock.current || !canRepair) return;
    attachmentLock.current = true;
    setSavingAttachment(true);
    setAttachmentStatus('');
    try {
      const result = await save();
      if (!result.ok) throw new Error(result.error || 'Could not update this attachment.');
      setLiveLecture(resolveLiveLecture());
      setAttachmentStatus(result.syncStatus === 'synced' ? 'Attachment saved and synced.' : 'Attachment saved locally. Cloud sync is pending.');
    } catch (error) {
      setAttachmentStatus(error.message);
    } finally {
      attachmentLock.current = false;
      setSavingAttachment(false);
    }
  }

  function handleSwitchAttachPdf() {
    const material = materials.find((entry) => (entry._id || entry.id) === switchPdfId);
    if (!material) return;
    void updateAttachment(async () => {
      const result = await attachExistingPdfToLecture({ itemId: effectiveLectureId, material, userRole, makePrimary: true });
      if (result.ok) {
        setReadingDocument(switchPdfId);
        setSwitchPdfId('');
      }
      return result;
    });
  }

  function handleReplacement(file) {
    if (!file) return;
    void updateAttachment(async () => {
      const type = file.name.toLowerCase().split('.').pop().replace('pptx', 'ppt');
      if (!['pdf', 'ppt', 'docx'].includes(type) || !file.size || file.size > 4 * 1024 * 1024) {
        throw new Error('Choose a PDF, PPT, PPTX, or DOCX file smaller than 4 MB.');
      }
      const id = 'doc-' + crypto.randomUUID();
      const buffer = await file.arrayBuffer();
      if (type === 'pdf' && !new TextDecoder().decode(buffer.slice(0, 1024)).includes('%PDF-')) {
        throw new Error('This file is not a readable PDF.');
      }
      const extracted = type === 'pdf' ? await extractPdfLossless(file) : null;
      if (standaloneMaterial) {
        if (type !== 'pdf') throw new Error('Choose a PDF file for this library item.');
        const result = await saveCourseMaterial({
          documentId: materialId, replaceOriginal: true, title: standaloneMaterial.title, subject: standaloneMaterial.subject,
          courseId: standaloneMaterial.courseId || standaloneMaterial.playlistId,
          moduleId: standaloneMaterial.moduleId, lectureId: standaloneMaterial.lectureId,
          pageCount: extracted.pageCount, pages: extracted.pages, chunks: extracted.chunks, topicIndex: [],
          extractedText: extracted.text, fileName: file.name, fileSize: file.size,
          pdfBuffer: buffer, userRole,
        });
        if (!result.data) return { ok: false, error: result.error };
        setMaterials(getCachedMaterials());
        setReadingDocument(materialId);
        return { ok: true, syncStatus: result.source === 'mongodb' ? 'synced' : 'local' };
      }
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read the selected file.'));
        reader.readAsDataURL(file);
      });
      await savePdfBinaryToVault(id, buffer, {
        title: file.name, fileName: file.name, totalPages: extracted?.pageCount, pages: extracted?.pages,
        chunks: extracted?.chunks, courseId: liveLecture.courseId, lectureId: effectiveLectureId,
        mimeType: file.type || (type === 'pdf' ? 'application/pdf' : 'application/octet-stream'),
      });
      const previous = new Set(documentIds(readerDoc));
      const keep = (entry) => !documentIds(entry).some((key) => previous.has(key));
      const result = await updateLectureItem({
        itemId: effectiveLectureId, userRole,
        primary_document: { id, type, title: file.name, fileName: file.name, dataUrl, pageCount: extracted?.pageCount, pages: extracted?.pages, chunks: extracted?.chunks, downloadOnly: type !== 'pdf' },
        attachedPdfId: id, attachedPdfTitle: file.name,
        attachedPdfs: attachedPdfs.filter(keep),
        assets: (liveLecture.assets || []).filter((asset) => asset.type === 'video' || keep(asset)),
        attachedChunks: [...attachedChunks.filter((chunk) => !previous.has(String(chunk.document_id || ''))),
          ...(extracted?.chunks || []).map((chunk) => ({ ...chunk, document_id: id }))],
      });
      if (result.ok) setReadingDocument(null);
      return result;
    });
  }
  const recoveryActions = canRepair ? (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <label className="cursor-pointer rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white focus-within:outline-2">
        {savingAttachment ? 'Saving attachment...' : 'Re-Upload / Replace File'}
        <input type="file" className="sr-only" disabled={savingAttachment} accept=".pdf,.ppt,.pptx,.docx"
          onChange={(event) => { handleReplacement(event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {canEdit && <button type="button" className="rounded-lg border border-slate-300 px-3 py-2 font-semibold dark:border-slate-700"
        onClick={() => onEditLecture(effectiveLectureId)}>Edit Lecture</button>}
      {canEdit && materials.filter((mat) => mat.pdfUrl || mat.fileUrl || mat.sourceType === 'pdf').length > 0 && <>
        <select aria-label="Switch or Attach PDF" value={switchPdfId} onChange={(event) => setSwitchPdfId(event.target.value)}
          className="max-w-full rounded-lg border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-950">
          <option value="">Choose an uploaded file</option>
          {materials.filter((mat) => mat.pdfUrl || mat.fileUrl || mat.sourceType === 'pdf').map((mat) =>
            <option key={mat.id || mat._id} value={mat._id || mat.id}>{mat.title}</option>)}
        </select>
        <button type="button" disabled={!switchPdfId || savingAttachment} onClick={handleSwitchAttachPdf}
          className="font-semibold text-indigo-600 disabled:opacity-50 dark:text-indigo-300">Switch file</button>
      </>}
      {attachmentStatus && <p role="status" className="w-full">{attachmentStatus}</p>}
    </div>
  ) : null;

  return (
    <div
      data-testid="lecture-preview-modal"
      className="fixed inset-0 z-50 bg-[#090d16] text-slate-100 flex flex-col overflow-y-auto"
    >
      {/* High-Visibility Teacher Preview Mode Banner */}
      <div className="bg-amber-500/15 border-b border-amber-400/40 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
          <Eye className="w-4 h-4 shrink-0" />
          <span>
            Teacher Preview Mode — Student progress, streak, and quiz telemetry are not recorded
          </span>
        </div>
        <div className="flex items-center gap-2">
          {onOpenMcqGenerator && (
            <button type="button" onClick={() => onOpenMcqGenerator(effectiveLectureId)} className="text-xs font-bold text-indigo-300">
              Generate / Review MCQs
            </button>
          )}
          {onEditLecture && (
            <button
              type="button"
              onClick={() => onEditLecture(effectiveLectureId)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Lecture</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-bold text-slate-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close Preview</span>
          </button>
        </div>
      </div>

      {/* Subheader + Mode Tabs */}
      <div className="px-4 sm:px-6 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
            {courseTitle}
          </p>
          <h2 className="text-sm sm:text-base font-extrabold text-slate-100">
            {liveLecture.code ? `${liveLecture.code} • ` : ''}
            {liveLecture.title}
          </h2>
        </div>

        <div className="inline-flex p-1 rounded-2xl bg-slate-900 border border-slate-800">
          {available.video && (
          <button
            type="button"
            onClick={() => setPreviewTab('video')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              visibleTab === 'video' ? 'bg-indigo-600 text-white' : 'text-slate-400'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Video & Notepad</span>
          </button>
          )}
          {available.pdf && (
          <button
            type="button"
            onClick={() => setPreviewTab('pdf')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              visibleTab === 'pdf' ? 'bg-indigo-600 text-white' : 'text-slate-400'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Attached PDF / Notes ({attachedPdfs.length || 1})</span>
          </button>
          )}
          {available.quiz && (
          <button
            type="button"
            onClick={() => setPreviewTab('quiz')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              visibleTab === 'quiz' ? 'bg-indigo-600 text-white' : 'text-slate-400'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            <span>6-MCQ Test Preview ({sampledMcqs.length})</span>
          </button>
          )}
          {available.transcript && (
          <button
            type="button"
            onClick={() => setPreviewTab('transcript')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              visibleTab === 'transcript' ? 'bg-indigo-600 text-white' : 'text-slate-400'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Transcript</span>
          </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6">
        {visibleTab === 'video' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-black rounded-3xl overflow-hidden border border-slate-800">
              {embed.type === 'iframe' ? (
                <div className="relative w-full aspect-video overflow-hidden rounded-xl bg-black">
                  <iframe
                    title={liveLecture.title}
                    src={embed.embedUrl}
                    data-testid={embed.provider === 'gdrive' ? 'gdrive-cropped-iframe' : 'embed-video-iframe'}
                    sandbox="allow-scripts allow-same-origin allow-presentation"
                    className={
                      embed.provider === 'gdrive'
                        ? 'w-full h-[calc(100%+52px)] -mt-[52px] border-0'
                        : 'w-full h-full border-0'
                    }
                    allowFullScreen
                  />
                </div>
              ) : embed.type === 'video' ? (
                <video
                  ref={previewVideoRef}
                  onLoadedMetadata={(event) => { if (Number.isFinite(initialTimestamp)) event.currentTarget.currentTime = Math.min(event.currentTarget.duration, initialTimestamp); }}
                  controls
                  controlsList="nodownload"
                  disablePictureInPicture
                  src={embed.embedUrl}
                  onTimeUpdate={(e) => setPreviewTime(Math.floor(e.currentTarget.currentTime || 0))}
                  className="w-full aspect-video"
                />
              ) : (
                <div className="aspect-video bg-gradient-to-br from-indigo-950/60 via-slate-900 to-slate-950 flex flex-col items-center justify-center p-6 text-center gap-2">
                  <Video className="w-10 h-10 text-indigo-400" />
                  <p className="text-sm font-bold text-slate-200">{liveLecture.title}</p>
                  <p className="text-xs text-slate-400 max-w-md">
                    {liveLecture.summary ||
                      'Interactive 16:9 lecture video stage (read-only teacher preview).'}
                  </p>
                </div>
              )}
            </div>

            <div className="lg:col-span-5">
              <FloatingNotepad
                isOpen={true}
                docked={true}
                theme="dark"
                currentVideoTime={0}
                formatTime={() => '00:00'}
                activeVideoTitle={liveLecture.title}
                userId="teacher-preview-readonly"
                courseId="preview"
                lectureId={effectiveLectureId || 'preview-lecture'}
              />
            </div>
          </div>
        )}

        {visibleTab === 'transcript' && (() => {
          const previewCues = cues;
          return (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3">
              <h3 className="text-sm font-bold text-slate-100">
                Lecture Transcript ({previewCues.length} timed segments)
              </h3>
              {previewCues.length === 0 ? (
                <p className="text-xs text-slate-400 italic">
                  No transcript or subtitles attached to this lecture yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
                  {previewCues.map((cue) => {
                    const isActive =
                      previewTime >= cue.startSeconds && previewTime < cue.endSeconds;
                    return (
                      <button
                        key={cue.id}
                        type="button"
                        onClick={() => {
                          setPreviewTime(cue.startSeconds);
                          setPreviewTab('video');
                          if (previewVideoRef.current) {
                            previewVideoRef.current.currentTime = cue.startSeconds;
                            Promise.resolve(previewVideoRef.current.play?.()).catch(() => {});
                          }
                        }}
                        className={`w-full text-left p-3 rounded-xl border flex items-start gap-2.5 text-xs cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-indigo-500/20 border-indigo-500/50 text-white'
                            : 'bg-slate-950/70 border-slate-800 hover:border-slate-700 text-slate-200'
                        }`}
                      >
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 shrink-0">
                          [{cue.displayTime}]
                        </span>
                        <span className="leading-relaxed">{cue.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {visibleTab === 'pdf' && (
          <div className="space-y-5">
            <PDFReferenceReader
              key={`${readerDoc.id || readerDoc._id || effectiveLectureId}-${readerDoc.createdAt || ''}`}
              pdfId={readerDoc.id || readerDoc._id || effectiveLectureId}
              title={readerDoc.title || liveLecture.title}
              courseId={liveLecture.courseId}
              assetType={readerDoc.type || 'pdf'}
              pdfUrl={readerDoc.dataUrl || readerDoc.pdfUrl || readerDoc.fileUrl || readerDoc.url || ''}
              documentChunks={readerDoc.chunks || attachedChunks.filter((chunk) => chunk.document_id === readerDoc.id)}
              totalPages={readerDoc.pageCount || readerDoc.totalPages || readerDoc.pages?.length || 1}
              slides={readerDoc.slides?.length ? readerDoc.slides : (readerDoc.pages || []).map((page) => ({ body: page.text }))}
              conceptIndex={
                readerDoc.type === 'notes'
                  ? (readerDoc.pages || [{ text: readerDoc.text }]).map((page, index) => ({
                      startPage: page.pageNumber || index + 1,
                      highlightSnippet: page.text,
                    }))
                  : Array.isArray(readerDoc.chunks) && readerDoc.chunks.length > 0
                  ? readerDoc.chunks
                  : Array.isArray(readerDoc.pages) && readerDoc.pages.length > 0
                  ? readerDoc.pages.map((page, index) => ({
                      sectionTitle: `Section ${page.pageNumber || index + 1}`,
                      pageRef: `Page ${page.pageNumber || index + 1}`,
                      startPage: page.pageNumber || index + 1,
                      highlightSnippet: page.text || '',
                    }))
                  : []
              }
              downloadUrl={readerDoc.dataUrl || readerDoc.url || ''}
              allowStudentDownload={readerDoc.downloadOnly === true}
              downloadOnly={readerDoc.downloadOnly === true}
              userRole={canRepair ? userRole : 'student'}
              initialPage={initialPdfPage || 1}
              recoveryActions={recoveryActions}
              previewOnly
              embedded
            />


            {/* Attached PDF Header Cards */}
            {attachedPdfs.length > 0 ? (
              <div className="space-y-4">
                {attachedPdfs.map((pdf) => {
                  const isExpanded = expandedPdfId === pdf.id;
                  return (
                    <div
                      key={pdf.id}
                      className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <FileText className="w-5 h-5 text-amber-400 shrink-0" />
                          {renamingPdfId === pdf.id ? (
                            <div className="flex items-center gap-2 flex-1">
                              <input
                                type="text"
                                value={renamePdfDraft}
                                onChange={(e) => setRenamePdfDraft(e.target.value)}
                                aria-label="Rename PDF in preview"
                                className="flex-1 px-3 py-1.5 rounded-xl bg-slate-950 border border-indigo-500 text-xs text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenamePdf(pdf.id)}
                                className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                              >
                                Save Name
                              </button>
                            </div>
                          ) : (
                            <div>
                              <h3 className="text-sm sm:text-base font-extrabold text-slate-100">
                                {pdf.title}
                              </h3>
                              <p className="text-xs text-slate-400">
                                {pdf.totalPages} pages • {pdf.chunks?.length || 0} indexed chunks
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingPdfId(pdf.id);
                              setRenamePdfDraft(pdf.title);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3 text-amber-400" />
                            <span>Rename PDF</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPdfId(isExpanded ? null : pdf.id)
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3 text-indigo-400" />
                            <span>
                              {isExpanded ? 'Collapse Pages' : 'Inspect Full Extracted Pages'}
                            </span>
                          </button>

                          <button type="button" className="px-3 py-1.5 text-xs font-bold"
                            onClick={() => setReadingDocument(pdf.id)}>
                            View document
                          </button>
                          {onOpenMcqGenerator && (
                            <button
                              type="button"
                              onClick={() => onOpenMcqGenerator(effectiveLectureId)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white cursor-pointer"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>Generate / Review MCQs</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && <div className="space-y-2.5">
                        {(pdf.chunks || []).map((ch, idx) => (
                          <div
                            key={ch.chunk_id || idx}
                            className="p-3.5 rounded-2xl bg-slate-950 border border-slate-800 space-y-1"
                          >
                            <p className="text-[11px] font-bold text-amber-400">
                              {ch.pageRef || `Section ${idx + 1}`}
                            </p>
                            <p className="text-xs text-slate-300 leading-relaxed">
                              {isExpanded ? ch.text || ch.preview : ch.preview || ch.text}
                            </p>
                          </div>
                        ))}
                      </div>}
                    </div>
                  );
                })}
              </div>
            ) : primaryDoc ? (
              <div className="rounded-2xl bg-slate-900 border border-slate-800 p-4 flex items-center justify-between gap-3">
                <p className="text-xs text-slate-300">
                  {primaryDoc.fileName || primaryDoc.title || 'Attached document'} ({(primaryDoc.type || 'PDF').toUpperCase()})
                </p>
                <button
                  type="button"
                  onClick={() => setReadingDocument(primaryDoc.id || `doc-${effectiveLectureId}`)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white cursor-pointer"
                >
                  View Original Document
                </button>
              </div>
            ) : null}
          </div>
        )}

        {visibleTab === 'quiz' && (
          <FullViewQuizArena
            userId="teacher-preview-readonly"
            courseId="preview"
            lectureId={effectiveLectureId || 'preview-lecture'}
            topicTitle={liveLecture.title}
            questions={sampledMcqs}
            isPreviewMode={true}
            onBack={() => {
              const fallbackTab = available.video
                ? 'video'
                : available.pdf
                  ? 'pdf'
                  : available.transcript
                    ? 'transcript'
                    : null;
              if (fallbackTab) {
                setPreviewTab(fallbackTab);
              } else {
                onClose?.();
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
