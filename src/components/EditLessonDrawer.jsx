// src/components/EditLessonDrawer.jsx
import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  UploadCloud,
  ChevronRight,
  ChevronDown,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  BrainCircuit,
  Eye,
  FileText,
  Download,
} from 'lucide-react';
import {
  resolveVideoLink,
  fetchLinkMetadata,
  cleanVideoTitleFromFilename,
  formatFileSize,
  formatDurationSeconds,
} from '../utils/videoLinkResolver';
import {
  addPlaylistItem,
  updateLectureItem,
  attachExistingPdfToLecture,
} from '../services/playlistClient';
import { getCachedMaterials, savePdfBinaryToVault } from '../services/dbClient';
import { extractDocumentLossless } from '../services/documentExtractor';
import { DEFAULT_SCORE_BANDS, normalizeScoreBands } from '../services/gatingEngine';
import { transcribeVideoToVtt } from '../services/transcriptionService';

const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

export default function EditLessonDrawer({
  isOpen = false,
  onClose,
  mode = 'edit', // 'edit' | 'add'
  courseId = '',
  moduleId = '',
  moduleNumber = '1',
  existingLectureCount = 0,
  lecture = null,
  initialVideoMode = 'link', // 'upload' | 'link'
  userRole = 'teacher',
  onSaved,
  onOpenMcqStudio,
}) {
  // 100% of hooks unconditionally at the very top
  const [title, setTitle] = useState('');
  const [videoSourceMode, setVideoSourceMode] = useState('link'); // 'upload' | 'link'
  const [rawLink, setRawLink] = useState('');
  const [duration, setDuration] = useState('10:00');
  const [isFreePreview, setIsFreePreview] = useState(false);

  // Upload File state
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileObjectUrl, setFileObjectUrl] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadReady, setUploadReady] = useState(false);
  const [fileError, setFileError] = useState('');

  // Link metadata state
  const [linkInfo, setLinkInfo] = useState(() => resolveVideoLink(''));
  const [fetchedThumbnail, setFetchedThumbnail] = useState('');

  // Collapsible Notes, PDF & Quiz Options
  const [showExtraOptions, setShowExtraOptions] = useState(false);
  const [notesText, setNotesText] = useState('');
  const [selectedPdfId, setSelectedPdfId] = useState('');
  const [autoGenerateVtt, setAutoGenerateVtt] = useState(false);
  const [lockMode, setLockMode] = useState('sequential');
  const [prerequisiteIdsText, setPrerequisiteIdsText] = useState('');
  const [requiredProgressPct, setRequiredProgressPct] = useState(0);
  const [progressScope, setProgressScope] = useState('module');
  const [lockAnswersOverride, setLockAnswersOverride] = useState('inherit');
  const [useCustomScoreBands, setUseCustomScoreBands] = useState(false);
  const [lessonScoreBands, setLessonScoreBands] = useState(() => DEFAULT_SCORE_BANDS);
  const [bundledAssets, setBundledAssets] = useState([]);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [previewAssetIdx, setPreviewAssetIdx] = useState(0);
  const [previewPage, setPreviewPage] = useState(1);
  const [primaryDoc, setPrimaryDoc] = useState(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef(null);

  const materials = getCachedMaterials();

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setFileError('');
    setShowExtraOptions(false);
    setSelectedFile(null);
    setFileObjectUrl('');
    setUploadProgress(0);
    setUploadReady(false);

    if (mode === 'edit' && lecture) {
      const existingUrl = lecture.embedUrl || lecture.video_url || '';
      const isBlob = /^blob:|^local-video:/i.test(existingUrl);
      setTitle(lecture.title || '');
      setDuration(lecture.duration || lecture.video_metadata?.duration || '10:00');
      setIsFreePreview(Boolean(lecture.isFreePreview));
      setNotesText(lecture.attached_notes || '');
      const rawMode = String(lecture.lock_mode || lecture.lockMode || 'sequential');
      setLockMode(rawMode === 'none' ? 'sequential' : rawMode);
      const prereqs = Array.isArray(lecture.prerequisite_ids)
        ? lecture.prerequisite_ids
        : Array.isArray(lecture.prerequisiteIds)
        ? lecture.prerequisiteIds
        : [];
      setPrerequisiteIdsText(prereqs.join(', '));
      setRequiredProgressPct(
        Number(lecture.required_progress_percentage ?? lecture.requiredProgressPercentage ?? 0)
      );
      setProgressScope(String(lecture.progress_scope || lecture.progressScope || 'module'));
      const la = lecture.lock_answers ?? lecture.lockAnswers;
      setLockAnswersOverride(la === true ? 'locked' : la === false ? 'unlocked' : 'inherit');
      const sb = lecture.score_bands ?? lecture.scoreBands;
      if (Array.isArray(sb) && sb.length > 0) {
        setUseCustomScoreBands(true);
        setLessonScoreBands(normalizeScoreBands(sb));
      } else {
        setUseCustomScoreBands(false);
        setLessonScoreBands(DEFAULT_SCORE_BANDS);
      }
      setBundledAssets(Array.isArray(lecture.assets) ? lecture.assets : []);
      setPrimaryDoc(lecture.primary_document || lecture.primaryDocument || null);
      const isDocMode =
        lecture.content_type === 'document' ||
        lecture.contentType === 'document' ||
        Boolean(lecture.primary_document || lecture.primaryDocument);
      setRawLink(isBlob ? '' : existingUrl);
      setVideoSourceMode(
        isDocMode ? 'document' : initialVideoMode === 'upload' || isBlob ? 'upload' : 'link'
      );
      setLinkInfo(resolveVideoLink(isBlob ? '' : existingUrl));
    } else {
      setTitle('');
      setDuration('10:00');
      setIsFreePreview(false);
      setNotesText('');
      setRawLink('');
      setSelectedPdfId('');
      setAutoGenerateVtt(false);
      setLockMode('sequential');
      setPrerequisiteIdsText('');
      setRequiredProgressPct(0);
      setProgressScope('module');
      setLockAnswersOverride('inherit');
      setUseCustomScoreBands(false);
      setLessonScoreBands(DEFAULT_SCORE_BANDS);
      setBundledAssets([]);
      setPrimaryDoc(null);
      setVideoSourceMode(initialVideoMode === 'upload' ? 'upload' : 'link');
      setLinkInfo(resolveVideoLink(''));
    }
  }, [isOpen, mode, lecture, initialVideoMode]);

  useEffect(() => {
    if (!isOpen || !selectedFile) return undefined;
    setUploadProgress(35);
    setUploadReady(false);
    const t1 = setTimeout(() => setUploadProgress(78), 60);
    const t2 = setTimeout(() => {
      setUploadProgress(100);
      setUploadReady(true);
    }, 180);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isOpen, selectedFile]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const resolved = resolveVideoLink(rawLink);
    setLinkInfo(resolved);
    setFetchedThumbnail(resolved.thumbnailUrl || '');
    if (!resolved.valid) return undefined;
    let cancelled = false;
    fetchLinkMetadata(rawLink, resolved).then((meta) => {
      if (cancelled) return;
      if (meta.thumbnailUrl) setFetchedThumbnail(meta.thumbnailUrl);
      if (meta.title) {
        setTitle((prev) => (prev.trim() ? prev : meta.title));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, rawLink]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleVideoFile = (file) => {
    if (!file) return;
    setFileError('');
    const validExt = /\.(mp4|mov|webm)$/i.test(file.name || '');
    const validMime = ALLOWED_MIME_TYPES.has(file.type);
    if (!validExt && !validMime) {
      setFileError('Please select a valid .mp4, .mov, or .webm file.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setFileError('File exceeds the 2 GB maximum limit.');
      return;
    }
    const url =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : `local-video://${file.name}`;
    setSelectedFile(file);
    setFileObjectUrl(url);
    const cleaned = cleanVideoTitleFromFilename(file.name);
    if (cleaned) {
      setTitle((prev) => (prev.trim() ? prev : cleaned));
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg('Lesson title is required.');
      return;
    }

    let finalVideoUrl = lecture?.video_url || '';
    let finalEmbedUrl = lecture?.embedUrl || lecture?.video_url || '';
    let finalProvider = lecture?.providerType || '';
    let finalThumbnail = lecture?.thumbnailUrl || '';

    if (videoSourceMode === 'upload') {
      if (fileObjectUrl) {
        finalVideoUrl = fileObjectUrl;
        finalEmbedUrl = fileObjectUrl;
        finalProvider = 'MP4';
      }
    } else if (rawLink.trim()) {
      if (!linkInfo.valid) {
        setErrorMsg('Please enter a valid video URL.');
        return;
      }
      finalVideoUrl = linkInfo.playbackUrl;
      finalEmbedUrl = linkInfo.embedUrl;
      finalProvider = linkInfo.providerLabel;
      finalThumbnail = fetchedThumbnail || linkInfo.thumbnailUrl || '';
    }

    setSaving(true);

    let subtitleFields = {};
    if (autoGenerateVtt && finalVideoUrl) {
      const vttRes = await transcribeVideoToVtt({
        videoUrl: finalVideoUrl,
        title: cleanTitle,
        existingNotes: notesText,
      });
      subtitleFields = {
        subtitlesVtt: vttRes.subtitlesVtt || '',
        transcriptText: vttRes.transcriptText || '',
        transcriptSegments: vttRes.transcriptSegments || [],
      };
    }

    const parsedPrereqIds = prerequisiteIdsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const docChunks =
      videoSourceMode === 'document' && primaryDoc
        ? Array.isArray(primaryDoc.chunks) && primaryDoc.chunks.length > 0
          ? primaryDoc.chunks
          : (primaryDoc.pages || []).map((p, idx) => ({
              id: `chunk_${primaryDoc.id}_${idx + 1}`,
              document_id: primaryDoc.id,
              page_number: p.pageNumber || idx + 1,
              text: p.text || '',
              heading: p.headings?.[0] || `Page ${p.pageNumber || idx + 1}`,
            }))
        : null;
    const effectiveNotes = notesText || (videoSourceMode === 'document' ? primaryDoc?.text || '' : '');

    let savedItem = null;
    if (mode === 'edit' && lecture) {
      const lecId = lecture.id || lecture._id;
      const res = await updateLectureItem({
        itemId: lecId,
        title: cleanTitle,
        videoUrl: finalVideoUrl,
        embedUrl: finalEmbedUrl,
        providerType: finalProvider,
        thumbnailUrl: finalThumbnail,
        duration: duration.trim() || '10:00',
        isFreePreview,
        attachedNotes: effectiveNotes,
        lock_mode: lockMode,
        prerequisite_ids: parsedPrereqIds,
        required_progress_percentage: Math.max(0, Math.min(100, Number(requiredProgressPct) || 0)),
        progress_scope: progressScope,
        lock_answers:
          lockAnswersOverride === 'locked'
            ? true
            : lockAnswersOverride === 'unlocked'
            ? false
            : null,
        score_bands: useCustomScoreBands ? normalizeScoreBands(lessonScoreBands) : null,
        assets: bundledAssets,
        content_type: videoSourceMode === 'document' ? 'document' : 'video',
        primary_document: videoSourceMode === 'document' ? primaryDoc : null,
        ...(docChunks && docChunks.length > 0 ? { attachedChunks: docChunks } : {}),
        ...subtitleFields,
        ...(autoGenerateVtt ? { transcriptionStatus: 'ready' } : {}),
        userRole,
      });
      savedItem = res?.item || { ...lecture, title: cleanTitle };
    } else {
      const nextCode = `${moduleNumber || '1'}.${existingLectureCount + 1}`;
      const res = await addPlaylistItem({
        playlistId: courseId,
        moduleId,
        code: nextCode,
        title: cleanTitle,
        videoUrl: finalVideoUrl,
        embedUrl: finalEmbedUrl,
        providerType: finalProvider,
        thumbnailUrl: finalThumbnail,
        duration: duration.trim() || '10:00',
        isFreePreview,
        attachedNotes: effectiveNotes,
        lock_mode: lockMode,
        prerequisite_ids: parsedPrereqIds,
        required_progress_percentage: Math.max(0, Math.min(100, Number(requiredProgressPct) || 0)),
        progress_scope: progressScope,
        lock_answers:
          lockAnswersOverride === 'locked'
            ? true
            : lockAnswersOverride === 'unlocked'
            ? false
            : null,
        score_bands: useCustomScoreBands ? normalizeScoreBands(lessonScoreBands) : null,
        assets: bundledAssets,
        content_type: videoSourceMode === 'document' ? 'document' : 'video',
        primary_document: videoSourceMode === 'document' ? primaryDoc : null,
        selectedChunks: docChunks || [],
        ...subtitleFields,
        videoMetadata: {
          title: cleanTitle,
          description: effectiveNotes,
          tags: [],
          duration: duration.trim() || '10:00',
        },
        userRole,
      });
      savedItem = res?.item || null;
    }

    if (savedItem && selectedPdfId && videoSourceMode !== 'document') {
      const mat = materials.find((m) => (m._id || m.id) === selectedPdfId);
      if (mat) {
        await attachExistingPdfToLecture({
          itemId: savedItem.id || savedItem._id,
          material: mat,
          userRole,
        });
      }
    }

    setSaving(false);
    onSaved?.(savedItem);
    onClose?.();
  };

  return (
    <div
      data-testid="edit-lesson-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="w-full max-w-lg h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            {mode === 'edit' ? 'Edit Lesson' : 'Add Lesson'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Edit Lesson drawer"
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Title */}
          <div>
            <label
              htmlFor="drawer-lesson-title"
              className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5"
            >
              Title
            </label>
            <input
              id="drawer-lesson-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Time Complexity"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* Video Source Radio Selector */}
          <div className="space-y-3">
            <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
              Video Source
            </span>
            <div className="space-y-2">
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="radio"
                  name="drawer-video-source"
                  value="upload"
                  checked={videoSourceMode === 'upload'}
                  onChange={() => setVideoSourceMode('upload')}
                  className="accent-indigo-600"
                />
                <span>Upload File</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="radio"
                  name="drawer-video-source"
                  value="link"
                  checked={videoSourceMode === 'link'}
                  onChange={() => setVideoSourceMode('link')}
                  className="accent-indigo-600"
                />
                <span>Paste Link (Google Drive, YouTube...)</span>
              </label>
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="radio"
                  name="drawer-video-source"
                  value="document"
                  checked={videoSourceMode === 'document'}
                  onChange={() => setVideoSourceMode('document')}
                  className="accent-indigo-600"
                />
                <span>Document (PDF, PPT, PPTX, DOCX)</span>
              </label>
            </div>

            {videoSourceMode === 'document' ? (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  Primary Lesson Document (PDF, PPT, PPTX, DOCX)
                </label>
                <input
                  type="file"
                  accept=".pdf,.ppt,.pptx,.docx"
                  aria-label="Upload primary lesson document"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const lower = f.name.toLowerCase();
                    const docType = lower.endsWith('.pdf')
                      ? 'pdf'
                      : lower.endsWith('.docx')
                      ? 'docx'
                      : 'ppt';
                    const docId = `doc-${Date.now()}`;
                    let extracted = null;
                    if (docType === 'pdf' || docType === 'docx' || docType === 'ppt') {
                      try {
                        extracted = await extractDocumentLossless(f);
                        if (docType === 'pdf' && extracted?.arrayBuffer) {
                          savePdfBinaryToVault(docId, extracted.arrayBuffer, {
                            title: f.name,
                            pageCount: extracted.pageCount || 1,
                          }).catch(() => {});
                        }
                      } catch {
                        extracted = null;
                      }
                    }
                    const pages = Array.isArray(extracted?.pages) ? extracted.pages : [];
                    const docBase = {
                      id: docId,
                      type: docType,
                      title: cleanVideoTitleFromFilename(f.name) || f.name,
                      fileName: f.name,
                      dataUrl: '',
                      text: extracted?.text || '',
                      pages,
                      chunks: Array.isArray(extracted?.chunks) ? extracted.chunks : [],
                      pageCount: extracted?.pageCount || pages.length || 1,
                      slides:
                        Array.isArray(extracted?.slides) && extracted.slides.length > 0
                          ? extracted.slides
                          : pages.length > 0
                          ? pages.map((p) => ({
                              slideNumber: p.pageNumber,
                              title: p.headings?.[0] || `${f.name} — Page ${p.pageNumber}`,
                              body: p.text || '',
                            }))
                          : docType === 'ppt' || docType === 'docx'
                          ? [
                              {
                                slideNumber: 1,
                                title: f.name,
                                body: `${docType.toUpperCase()} document loaded for read-only in-app student viewing.`,
                              },
                            ]
                          : [],
                    };
                    if (f.size <= 4 * 1024 * 1024) {
                      const reader = new FileReader();
                      reader.onload = () => setPrimaryDoc({ ...docBase, dataUrl: String(reader.result || '') });
                      reader.readAsDataURL(f);
                    } else {
                      setPrimaryDoc(docBase);
                    }
                    setTitle((prev) => (prev.trim() ? prev : docBase.title));
                  }}
                  className="w-full text-xs text-slate-600 dark:text-slate-300"
                />
                {primaryDoc && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                      Selected {primaryDoc.type?.toUpperCase()}: {primaryDoc.fileName || primaryDoc.title}
                      {primaryDoc.pageCount > 0 ? ` • ${primaryDoc.pageCount} pages/slides` : ''}
                    </p>
                    <button
                      type="button"
                      data-testid="preview-primary-document-btn"
                      onClick={() => {
                        setPreviewAssetIdx(0);
                        setPreviewPage(1);
                        setShowPreviewModal(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Preview</span>
                    </button>
                  </div>
                )}
              </div>
            ) : videoSourceMode === 'upload' ? (
              <div className="space-y-2">
                {!selectedFile ? (
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center bg-slate-50 dark:bg-slate-950/60 hover:border-indigo-500 cursor-pointer"
                  >
                    <UploadCloud className="w-6 h-6 text-indigo-500 mx-auto mb-1.5" />
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Click or drag &amp; drop video file
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      MP4, MOV, WebM • Max 2GB
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
                      className="hidden"
                      onChange={(e) => handleVideoFile(e.target.files?.[0])}
                    />
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <video
                      src={fileObjectUrl}
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const dur = e.currentTarget?.duration;
                        if (dur && Number.isFinite(dur)) {
                          setDuration(formatDurationSeconds(dur));
                        }
                      }}
                      className="hidden"
                    />
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold truncate">{selectedFile.name}</span>
                      <span className="text-slate-500 shrink-0">
                        {formatFileSize(selectedFile.size)}
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 transition-all"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                    <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      {uploadReady ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Ready</span>
                        </>
                      ) : (
                        <>
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>Uploading... ({uploadProgress}%)</span>
                        </>
                      )}
                    </p>
                  </div>
                )}
                {fileError && (
                  <p role="alert" className="text-xs font-semibold text-rose-500">
                    {fileError}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div>
                  <label
                    htmlFor="drawer-video-link"
                    className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Link
                  </label>
                  <input
                    id="drawer-video-link"
                    type="url"
                    value={rawLink}
                    onChange={(e) => setRawLink(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {linkInfo.valid && (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center gap-2.5">
                      {fetchedThumbnail && (
                        <img
                          src={fetchedThumbnail}
                          alt="Thumbnail preview"
                          className="w-16 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-800 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                          {linkInfo.providerLabel}
                        </span>
                        <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                          {linkInfo.embedUrl}
                        </p>
                      </div>
                    </div>
                    {linkInfo.requiresPublicSharingCheck && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{linkInfo.warning}</span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {videoSourceMode !== 'document' && (
            <>
              {/* Duration */}
              <div>
                <label
                  htmlFor="drawer-lesson-duration"
                  className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5"
                >
                  Duration
                </label>
                <input
                  id="drawer-lesson-duration"
                  type="text"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  placeholder="10:00"
                  className="w-36 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                />
              </div>

              {/* Free Preview Checkbox */}
              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFreePreview}
                  onChange={(e) => setIsFreePreview(e.target.checked)}
                  className="w-4 h-4 rounded accent-indigo-600"
                />
                <span>Make this video free preview</span>
              </label>
            </>
          )}

          {/* Collapsible Notes, PDF & Quiz Options */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowExtraOptions((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              {showExtraOptions ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>Notes, PDF &amp; Quiz Options</span>
            </button>
            {showExtraOptions && (
              <div className="p-3.5 space-y-3 bg-white dark:bg-slate-900 text-xs">
                <textarea
                  rows={2}
                  value={notesText}
                  onChange={(e) => setNotesText(e.target.value)}
                  placeholder="Optional lesson notes or summary..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
                {videoSourceMode !== 'document' && (
                  <>
                    <select
                      aria-label="Attach PDF to lesson"
                      value={selectedPdfId}
                      onChange={(e) => setSelectedPdfId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <option value="">Attach Course PDF (optional)...</option>
                      {materials.map((m) => (
                        <option key={m._id || m.id} value={m._id || m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoGenerateVtt}
                        onChange={(e) => setAutoGenerateVtt(e.target.checked)}
                        className="w-4 h-4 rounded accent-indigo-600"
                      />
                      <span>Auto-generate WebVTT transcript cues</span>
                    </label>
                  </>
                )}

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    Sub-Module Access Gating
                  </label>
                  <select
                    aria-label="Sub-module lock mode"
                    value={lockMode}
                    onChange={(e) => setLockMode(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <option value="sequential">Sequential (Previous Lesson Required)</option>
                    <option value="unlocked">Unlocked (Teacher Override)</option>
                    <option value="prerequisite">Specific Prerequisite IDs</option>
                    <option value="progress_threshold">Progress % Threshold</option>
                  </select>

                  {lockMode === 'prerequisite' && (
                    <input
                      type="text"
                      aria-label="Prerequisite module or lesson IDs"
                      value={prerequisiteIdsText}
                      onChange={(e) => setPrerequisiteIdsText(e.target.value)}
                      placeholder="Comma-separated module or lesson IDs..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                    />
                  )}

                  {lockMode === 'progress_threshold' && (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        aria-label="Required progress percentage"
                        value={requiredProgressPct}
                        onChange={(e) => setRequiredProgressPct(Number(e.target.value) || 0)}
                        className="w-20 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                      />
                      <select
                        aria-label="Progress threshold scope"
                        value={progressScope}
                        onChange={(e) => setProgressScope(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <option value="module">% of Module Progress</option>
                        <option value="course">% of Course Progress</option>
                      </select>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <label className="block font-bold text-slate-700 dark:text-slate-300">
                    Quiz Answer Key Policy
                  </label>
                  <select
                    aria-label="Per-quiz lock answers override"
                    value={lockAnswersOverride}
                    onChange={(e) => setLockAnswersOverride(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <option value="inherit">Inherit Course Policy</option>
                    <option value="locked">Locked (Hide Answers &amp; Explanations)</option>
                    <option value="unlocked">Unlocked (Show Answers &amp; Explanations)</option>
                  </select>

                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={useCustomScoreBands}
                      onChange={(e) => setUseCustomScoreBands(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Override Course Score-Band Workflows for this Quiz</span>
                  </label>

                  {useCustomScoreBands && (
                    <div className="space-y-1.5 pt-1">
                      {lessonScoreBands.map((band, bIdx) => (
                        <div
                          key={band.id || bIdx}
                          className="grid grid-cols-12 gap-1.5 items-center p-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                        >
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={band.minPct}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setLessonScoreBands((prev) =>
                                prev.map((x, i) => (i === bIdx ? { ...x, minPct: val } : x))
                              );
                            }}
                            className="col-span-2 px-1 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                          />
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={band.maxPct}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setLessonScoreBands((prev) =>
                                prev.map((x, i) => (i === bIdx ? { ...x, maxPct: val } : x))
                              );
                            }}
                            className="col-span-2 px-1 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                          />
                          <input
                            type="text"
                            value={band.title}
                            onChange={(e) =>
                              setLessonScoreBands((prev) =>
                                prev.map((x, i) => (i === bIdx ? { ...x, title: e.target.value } : x))
                              )
                            }
                            className="col-span-4 px-1.5 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                          />
                          <select
                            value={band.action}
                            onChange={(e) =>
                              setLessonScoreBands((prev) =>
                                prev.map((x, i) => (i === bIdx ? { ...x, action: e.target.value } : x))
                              )
                            }
                            className="col-span-4 px-1 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                          >
                            <option value="lock">Lock</option>
                            <option value="unlock_with_revision">Unlock + Revise</option>
                            <option value="unlock">Unlock</option>
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Multi-File Bundling (Video, PDF, PPT/PPTX) */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block font-bold text-slate-700 dark:text-slate-300">
                      Bundled E-Content Assets (Video, PDF, PPT/PPTX)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewAssetIdx(0);
                        setPreviewPage(1);
                        setShowPreviewModal(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Pre-Publish Preview</span>
                    </button>
                  </div>

                  <input
                    type="file"
                    multiple
                    accept="video/*,.pdf,.ppt,.pptx,.docx"
                    aria-label="Upload multiple lecture assets"
                    onChange={(e) => {
                      const files = Array.from(e.target.files || []);
                      files.forEach((f, idx) => {
                        const lower = f.name.toLowerCase();
                        const type = lower.endsWith('.pdf')
                          ? 'pdf'
                          : lower.endsWith('.docx')
                          ? 'docx'
                          : lower.endsWith('.ppt') || lower.endsWith('.pptx')
                          ? 'ppt'
                          : 'video';
                        const baseAsset = {
                          id: `asset-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
                          type,
                          title: f.name.replace(/\.[^.]+$/, ''),
                          fileName: f.name,
                          sizeBytes: f.size,
                          url: type === 'video' ? URL.createObjectURL(f) : '',
                          dataUrl: '',
                          slides:
                            type === 'ppt'
                              ? [
                                  {
                                    slideNumber: 1,
                                    title: `${f.name} — Slide 1`,
                                    body: 'Title & Overview Slide (bundled for controlled in-app slide viewer).',
                                  },
                                  {
                                    slideNumber: 2,
                                    title: `${f.name} — Slide 2`,
                                    body: 'Core Concepts & Visual Summary.',
                                  },
                                ]
                              : [],
                        };
                        if (type !== 'video' && f.size <= 4 * 1024 * 1024) {
                          const reader = new FileReader();
                          reader.onload = () => {
                            setBundledAssets((prev) => [
                              ...prev,
                              { ...baseAsset, dataUrl: String(reader.result || '') },
                            ]);
                          };
                          reader.readAsDataURL(f);
                        } else {
                          setBundledAssets((prev) => [...prev, baseAsset]);
                        }
                      });
                    }}
                    className="w-full text-xs text-slate-600 dark:text-slate-300"
                  />

                  {bundledAssets.length > 0 && (
                    <div className="space-y-1.5">
                      {bundledAssets.map((asset, aIdx) => (
                        <div
                          key={asset.id}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-bold uppercase text-[10px]">
                              {asset.type}
                            </span>
                            <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                              {asset.fileName || asset.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {(asset.dataUrl || asset.url) && (
                              <a
                                href={asset.dataUrl || asset.url}
                                download={asset.fileName || `${asset.title}.${asset.type}`}
                                title="Download asset (Teacher)"
                                className="p-1 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 rounded"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={aIdx === 0}
                              onClick={() =>
                                setBundledAssets((prev) => {
                                  const copy = [...prev];
                                  [copy[aIdx - 1], copy[aIdx]] = [copy[aIdx], copy[aIdx - 1]];
                                  return copy;
                                })
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              disabled={aIdx === bundledAssets.length - 1}
                              onClick={() =>
                                setBundledAssets((prev) => {
                                  const copy = [...prev];
                                  [copy[aIdx + 1], copy[aIdx]] = [copy[aIdx], copy[aIdx + 1]];
                                  return copy;
                                })
                              }
                              className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setBundledAssets((prev) => prev.filter((_, i) => i !== aIdx))
                              }
                              className="px-1.5 py-0.5 rounded text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {onOpenMcqStudio && (
                  <button
                    type="button"
                    onClick={() => onOpenMcqStudio(lecture, title)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <BrainCircuit className="w-3.5 h-3.5" />
                    <span>
                      + Create / Manage Quiz ({(lecture?.cached_mcqs || []).length} MCQs)
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-semibold text-rose-500">
              {errorMsg}
            </p>
          )}

          {/* Footer */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>

      {showPreviewModal && (
        <div
          data-testid="pre-publish-preview-modal"
          className="fixed inset-0 z-[60] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-500">
                  Teacher Pre-Publish Preview
                </p>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {title || lecture?.title || 'Bundled Lecture Preview'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              {bundledAssets.length === 0 ? (
                <span className="text-xs text-slate-500">
                  {videoSourceMode === 'document' && primaryDoc
                    ? `Previewing primary ${primaryDoc.type?.toUpperCase()}: ${primaryDoc.fileName || primaryDoc.title}`
                    : `Previewing primary video (${rawLink || fileObjectUrl || 'No bundled files added yet'})`}
                </span>
              ) : (
                bundledAssets.map((a, idx) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setPreviewAssetIdx(idx);
                      setPreviewPage(1);
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      previewAssetIdx === idx
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {idx + 1}. {a.type.toUpperCase()} — {a.title}
                  </button>
                ))
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {(() => {
                const activeAsset = bundledAssets[previewAssetIdx] || (videoSourceMode === 'document' ? primaryDoc : null);
                if (!activeAsset) {
                  const vSrc = fileObjectUrl || rawLink || lecture?.video_url || '';
                  return vSrc ? (
                    <video controls src={vSrc} className="w-full aspect-video rounded-xl bg-black" />
                  ) : (
                    <p className="text-xs text-slate-500 text-center py-10">
                      Attach a Video, PDF, or PPT/PPTX file above to preview it here before publishing.
                    </p>
                  );
                }
                if (activeAsset.type === 'video') {
                  return (
                    <video
                      controls
                      src={activeAsset.url || activeAsset.dataUrl}
                      className="w-full aspect-video rounded-xl bg-black"
                    />
                  );
                }
                if (activeAsset.type === 'pdf') {
                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold">Multi-Page PDF Preview • Page {previewPage}</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold cursor-pointer"
                          >
                            Prev Page
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewPage((p) => p + 1)}
                            className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold cursor-pointer"
                          >
                            Next Page
                          </button>
                        </div>
                      </div>
                      <iframe
                        title={activeAsset.title}
                        src={`${activeAsset.dataUrl || activeAsset.url}#page=${previewPage}`}
                        className="w-full h-[420px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white"
                      />
                    </div>
                  );
                }
                const slides = activeAsset.slides || [];
                const slide = slides[previewPage - 1] || slides[0];
                return (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-amber-500" />
                        <span>PPT/PPTX Slide {previewPage} of {Math.max(1, slides.length)}</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={previewPage <= 1}
                          onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 disabled:opacity-40 font-semibold cursor-pointer"
                        >
                          Prev Slide
                        </button>
                        <button
                          type="button"
                          disabled={previewPage >= slides.length}
                          onClick={() => setPreviewPage((p) => Math.min(slides.length, p + 1))}
                          className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 disabled:opacity-40 font-semibold cursor-pointer"
                        >
                          Next Slide
                        </button>
                      </div>
                    </div>
                    <div className="p-8 rounded-2xl bg-slate-950 text-slate-100 border border-slate-800 min-h-[280px] flex flex-col justify-center space-y-3">
                      <h4 className="text-lg font-extrabold text-indigo-300">
                        {slide?.title || activeAsset.title}
                      </h4>
                      <p className="text-sm text-slate-300 leading-relaxed">
                        {slide?.body || 'Slide deck ready for controlled in-app student presentation.'}
                      </p>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
