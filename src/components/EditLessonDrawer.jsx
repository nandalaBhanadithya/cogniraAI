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
import { getCachedMaterials } from '../services/dbClient';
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
      setRawLink(isBlob ? '' : existingUrl);
      setVideoSourceMode(
        initialVideoMode === 'upload' || isBlob ? 'upload' : 'link'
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
        attachedNotes: notesText,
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
        ...subtitleFields,
        videoMetadata: {
          title: cleanTitle,
          description: notesText,
          tags: [],
          duration: duration.trim() || '10:00',
        },
        userRole,
      });
      savedItem = res?.item || null;
    }

    if (savedItem && selectedPdfId) {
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
            </div>

            {videoSourceMode === 'upload' ? (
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
    </div>
  );
}
