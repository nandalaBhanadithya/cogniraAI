// src/components/VideoUploadModal.jsx
import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  UploadCloud,
  Link2,
  Play,
  AlertTriangle,
  Film,
  Cloud,
  HardDrive,
  ChevronRight,
  ChevronDown,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { YouTubeIcon, GoogleDriveIcon } from './BrandIcons';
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

const MAX_VIDEO_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const ALLOWED_MIME_TYPES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

function ProviderIcon({ provider }) {
  if (provider === 'youtube') return <YouTubeIcon className="w-4 h-4 text-rose-500 shrink-0" />;
  if (provider === 'gdrive') {
    return <GoogleDriveIcon className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />;
  }
  if (provider === 'dropbox' || provider === 'onedrive') {
    return <Cloud className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />;
  }
  if (provider === 's3' || provider === 'cloudflare') {
    return <HardDrive className="w-4 h-4 text-amber-500 shrink-0" />;
  }
  return <Film className="w-4 h-4 text-emerald-500 shrink-0" />;
}

export default function VideoUploadModal({
  isOpen = false,
  onClose,
  courseId = '',
  modules = [],
  initialModuleId = '',
  initialLectureId = '',
  initialTab = 'upload',
  userRole = 'teacher',
  onSaved,
}) {
  const [activeTab, setActiveTab] = useState(initialTab === 'link' ? 'link' : 'upload');
  const [videoTitle, setVideoTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedModuleId, setSelectedModuleId] = useState('');
  const [selectedLectureId, setSelectedLectureId] = useState('__new__');
  const [isFreePreview, setIsFreePreview] = useState(false);

  // Tab 1: Upload File state
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileObjectUrl, setFileObjectUrl] = useState('');
  const [fileDuration, setFileDuration] = useState('00:00');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadReady, setUploadReady] = useState(false);
  const [showFilePreview, setShowFilePreview] = useState(false);

  // Tab 2: Paste Link state
  const [rawLink, setRawLink] = useState('');
  const [linkInfo, setLinkInfo] = useState(() => resolveVideoLink(''));
  const [fetchedThumbnail, setFetchedThumbnail] = useState('');

  // Optional disclosure: Transcript & PDF options
  const [showExtras, setShowExtras] = useState(false);
  const [autoGenerateVtt, setAutoGenerateVtt] = useState(false);
  const [selectedPdfId, setSelectedPdfId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const fileInputRef = useRef(null);
  const attemptCloseRef = useRef(null);
  const materials = getCachedMaterials();

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab === 'link' ? 'link' : 'upload');
    const firstModId = initialModuleId || modules[0]?.id || '';
    setSelectedModuleId(firstModId);
    setSelectedLectureId(initialLectureId || '__new__');
    setSubmitError('');
    setFileError('');
    setConfirmDiscardOpen(false);

    if (initialLectureId) {
      const targetMod = modules.find((m) => m.id === firstModId);
      const existingLec = (targetMod?.lectures || []).find(
        (l) => (l.id || l._id) === initialLectureId
      );
      if (existingLec) {
        setVideoTitle(existingLec.title || '');
        setDescription(existingLec.video_metadata?.description || '');
        setIsFreePreview(Boolean(existingLec.isFreePreview));
        if (existingLec.video_url) {
          setRawLink(existingLec.video_url);
          setLinkInfo(resolveVideoLink(existingLec.video_url));
        }
      }
    } else {
      setVideoTitle('');
      setDescription('');
      setIsFreePreview(false);
      setRawLink('');
      setLinkInfo(resolveVideoLink(''));
      setFetchedThumbnail('');
      setSelectedFile(null);
      setFileObjectUrl('');
      setFileDuration('00:00');
      setUploadProgress(0);
      setUploadReady(false);
      setShowFilePreview(false);
    }
  }, [isOpen, initialModuleId, initialLectureId, initialTab, modules]);

  // Simulate smooth progress bar when a valid file is chosen
  useEffect(() => {
    if (!selectedFile) return undefined;
    setUploadProgress(35);
    setUploadReady(false);
    const t1 = setTimeout(() => setUploadProgress(78), 80);
    const t2 = setTimeout(() => {
      setUploadProgress(100);
      setUploadReady(true);
    }, 220);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [selectedFile]);

  // Resolve pasted link & fetch YouTube oEmbed metadata
  useEffect(() => {
    const resolved = resolveVideoLink(rawLink);
    setLinkInfo(resolved);
    setFetchedThumbnail(resolved.thumbnailUrl || '');

    if (!resolved.valid) return undefined;
    let cancelled = false;
    fetchLinkMetadata(rawLink, resolved).then((meta) => {
      if (cancelled) return;
      if (meta.thumbnailUrl) setFetchedThumbnail(meta.thumbnailUrl);
      if (meta.title) {
        setVideoTitle((prev) => (prev.trim() ? prev : meta.title));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rawLink]);

  const isUploading = Boolean(submitting || (selectedFile && uploadProgress > 0 && !uploadReady));
  const isDirty = (() => {
    if (isUploading || selectedFile) return true;
    if (initialLectureId) {
      const targetMod = modules.find((m) => m.id === selectedModuleId);
      const existingLec = (targetMod?.lectures || []).find(
        (l) => (l.id || l._id) === initialLectureId
      );
      if (existingLec) {
        return (
          videoTitle !== (existingLec.title || '') ||
          description !== (existingLec.video_metadata?.description || '') ||
          rawLink !== (existingLec.video_url || '')
        );
      }
    }
    return Boolean(videoTitle.trim() || description.trim() || rawLink.trim());
  })();

  const attemptClose = () => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose?.();
  };
  attemptCloseRef.current = attemptClose;

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') attemptCloseRef.current?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  const activeModule = modules.find((m) => m.id === selectedModuleId) || modules[0] || null;
  const moduleLectures = activeModule?.lectures || [];

  const handleVideoFile = (file) => {
    if (!file) return;
    setFileError('');
    const validExt = /\.(mp4|mov|webm)$/i.test(file.name || '');
    const validMime = ALLOWED_MIME_TYPES.has(file.type);
    if (!validExt && !validMime) {
      setFileError('Invalid file type. Please choose an MP4, MOV, or WebM video.');
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setFileError('File exceeds the 2 GB maximum size limit.');
      return;
    }

    const url =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : `local-video://${file.name}`;
    setSelectedFile(file);
    setFileObjectUrl(url);
    setShowFilePreview(false);
    const cleaned = cleanVideoTitleFromFilename(file.name);
    if (cleaned) {
      setVideoTitle((prev) => (prev.trim() ? prev : cleaned));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');

    const cleanTitle = videoTitle.trim();
    if (!cleanTitle) {
      setSubmitError('Video Title is required.');
      return;
    }

    let finalVideoUrl = '';
    let finalEmbedUrl = '';
    let finalProvider = '';
    let finalThumbnail = '';
    let finalDuration = '10:00';

    if (activeTab === 'upload') {
      if (!selectedFile || !fileObjectUrl) {
        setSubmitError('Please select a video file or switch to Paste Link.');
        return;
      }
      finalVideoUrl = fileObjectUrl;
      finalEmbedUrl = fileObjectUrl;
      finalProvider = 'MP4';
      finalDuration = fileDuration !== '00:00' ? fileDuration : '10:00';
    } else {
      if (!linkInfo.valid) {
        setSubmitError('Please enter a valid video URL.');
        return;
      }
      finalVideoUrl = linkInfo.playbackUrl;
      finalEmbedUrl = linkInfo.embedUrl;
      finalProvider = linkInfo.providerLabel;
      finalThumbnail = fetchedThumbnail || linkInfo.thumbnailUrl || '';
    }

    setSubmitting(true);

    let subtitleFields = {};
    if (autoGenerateVtt) {
      const vttRes = await transcribeVideoToVtt({
        videoUrl: finalVideoUrl,
        title: cleanTitle,
        existingNotes: description,
      });
      subtitleFields = {
        subtitlesVtt: vttRes.subtitlesVtt || '',
        transcriptText: vttRes.transcriptText || '',
        transcriptSegments: vttRes.transcriptSegments || [],
      };
    }

    let savedItem = null;
    const isNew = selectedLectureId === '__new__';

    if (isNew) {
      const nextCode = `${activeModule?.number || '1'}.${moduleLectures.length + 1}`;
      const res = await addPlaylistItem({
        playlistId: courseId,
        moduleId: activeModule?.id || selectedModuleId || null,
        code: nextCode,
        title: cleanTitle,
        videoUrl: finalVideoUrl,
        embedUrl: finalEmbedUrl,
        providerType: finalProvider,
        thumbnailUrl: finalThumbnail,
        duration: finalDuration,
        isFreePreview,
        ...subtitleFields,
        videoMetadata: {
          title: cleanTitle,
          description: description.trim(),
          tags: [],
          duration: finalDuration,
        },
        userRole,
      });
      savedItem = res?.item || null;
    } else {
      const res = await updateLectureItem({
        itemId: selectedLectureId,
        moduleId: activeModule?.id || selectedModuleId || undefined,
        title: cleanTitle,
        videoUrl: finalVideoUrl,
        embedUrl: finalEmbedUrl,
        providerType: finalProvider,
        thumbnailUrl: finalThumbnail,
        duration: finalDuration,
        isFreePreview,
        summary: description.trim(),
        ...subtitleFields,
        ...(autoGenerateVtt ? { transcriptionStatus: 'ready' } : {}),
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

    setSubmitting(false);
    onSaved?.({ lecture: savedItem, isNew });
    onClose?.();
  };

  return (
    <div
      data-testid="video-upload-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) attemptClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
            Add Video
          </h2>
          <button
            type="button"
            onClick={attemptClose}
            aria-label="Close Add Video modal"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>

        {/* Top Mode Tabs */}
        <div className="px-5 pt-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'upload'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Upload File</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('link')}
              className={`py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                activeTab === 'link'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Paste Link</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* TAB 1: UPLOAD FILE */}
          {activeTab === 'upload' && (
            <div className="space-y-2">
              {!selectedFile ? (
                <div
                  data-testid="video-dropzone"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    handleVideoFile(e.dataTransfer?.files?.[0]);
                  }}
                  className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                    isDragging
                      ? 'border-indigo-500 bg-indigo-500/10'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60'
                  }`}
                >
                  <UploadCloud className="w-8 h-8 text-indigo-500 mx-auto mb-2" />
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Drag &amp; drop video here
                  </p>
                  <div className="mt-2 flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span>or</span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
                    >
                      Browse Files
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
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
                <div
                  data-testid="video-upload-preview-card"
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-32 h-20 rounded-lg bg-slate-900 border border-slate-700 flex flex-col items-center justify-center relative overflow-hidden shrink-0">
                      <video
                        src={fileObjectUrl}
                        preload="metadata"
                        onLoadedMetadata={(e) => {
                          const dur = e.currentTarget?.duration;
                          if (dur && Number.isFinite(dur)) {
                            setFileDuration(formatDurationSeconds(dur));
                          }
                        }}
                        className="w-full h-full object-cover opacity-75"
                      />
                      <button
                        type="button"
                        onClick={() => setShowFilePreview((v) => !v)}
                        className="absolute inset-0 flex items-center justify-center bg-slate-950/40 hover:bg-slate-950/60 text-white text-[11px] font-bold gap-1 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Preview</span>
                      </button>
                    </div>

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {selectedFile.name}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedFile(null);
                            setFileObjectUrl('');
                            setShowFilePreview(false);
                          }}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer"
                        >
                          Change file
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatFileSize(selectedFile.size)} • {fileDuration}
                      </p>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-indigo-600 transition-all duration-150"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                      <p className="text-[11px] font-semibold flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                        {uploadReady ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Ready ({uploadProgress}%)</span>
                          </>
                        ) : (
                          <>
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>Uploading... ({uploadProgress}%)</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {showFilePreview && (
                    <video
                      src={fileObjectUrl}
                      controls
                      className="w-full rounded-lg max-h-48 bg-black"
                    />
                  )}
                </div>
              )}

              {fileError && (
                <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {fileError}
                </p>
              )}
            </div>
          )}

          {/* TAB 2: PASTE LINK */}
          {activeTab === 'link' && (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="video-link-input"
                  className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5"
                >
                  Video Link *
                </label>
                <input
                  id="video-link-input"
                  type="url"
                  value={rawLink}
                  onChange={(e) => setRawLink(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500"
                />
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Supported: Google Drive, Dropbox, OneDrive, YouTube, Vimeo, S3, Cloudflare Stream, etc.
                </p>
              </div>

              {rawLink.trim() && !linkInfo.valid && (
                <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  Please enter a valid http(s) video URL.
                </p>
              )}

              {linkInfo.valid && (
                <div
                  data-testid="link-preview-card"
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5"
                >
                  <div className="flex items-start gap-3">
                    {fetchedThumbnail ? (
                      <img
                        src={fetchedThumbnail}
                        alt="Video thumbnail preview"
                        className="w-24 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-800 shrink-0 bg-slate-900"
                      />
                    ) : (
                      <div className="w-24 h-16 rounded-lg bg-slate-200 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 flex items-center justify-center shrink-0">
                        <ProviderIcon provider={linkInfo.provider} />
                      </div>
                    )}
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-indigo-500/10 border border-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                        <ProviderIcon provider={linkInfo.provider} />
                        <span>{linkInfo.providerLabel}</span>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {linkInfo.embedUrl}
                      </p>
                    </div>
                  </div>

                  {linkInfo.provider === 'gdrive' && (
                    <p role="status" className="text-xs text-amber-700 dark:text-amber-200">
                      Drive watch progress and resume require private playback to be configured for this file and learner.
                    </p>
                  )}
                  {linkInfo.provider === 'onedrive' && (
                    <p role="status" className="text-xs text-amber-700 dark:text-amber-200">
                      This preview link supports playback only. For watch progress and resume, use a direct video file, YouTube, Vimeo, or Cloudflare Stream.
                    </p>
                  )}
                  {linkInfo.requiresPublicSharingCheck && (
                    <div
                      role="status"
                      data-testid="private-link-warning"
                      className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex items-start gap-2 text-[11px] font-medium text-amber-800 dark:text-amber-200"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <span>{linkInfo.warning}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Divider before shared fields */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-4">
            {/* 1. Video Title * */}
            <div>
              <label
                htmlFor="video-title-input"
                className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                Video Title *
              </label>
              <input
                id="video-title-input"
                type="text"
                required
                value={videoTitle}
                onChange={(e) => setVideoTitle(e.target.value)}
                placeholder="e.g., Dynamic Programming Memoization"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* 2. Description (optional) */}
            <div>
              <label
                htmlFor="video-description-input"
                className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                Description (optional)
              </label>
              <textarea
                id="video-description-input"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Key concepts covered in this lecture..."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* 3. Add to Module (2-column dropdowns) */}
            <div>
              <span className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                Add to Module
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  aria-label="Target Main Module"
                  value={selectedModuleId}
                  onChange={(e) => {
                    setSelectedModuleId(e.target.value);
                    setSelectedLectureId('__new__');
                  }}
                  className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                >
                  {modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.number}. {m.title}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Target Sub-Lecture"
                  value={selectedLectureId}
                  onChange={(e) => setSelectedLectureId(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                >
                  <option value="__new__">+ Create New Sub-Lecture</option>
                  {moduleLectures.map((lec) => {
                    const lid = lec.id || lec._id;
                    return (
                      <option key={lid} value={lid}>
                        {lec.code ? `${lec.code} ` : ''}
                        {lec.title}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {/* 4. Make this video free preview */}
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isFreePreview}
                onChange={(e) => setIsFreePreview(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-indigo-600"
              />
              <span>Make this video free preview</span>
            </label>

            {/* 5. Optional compact disclosure: Transcript & PDF options */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowExtras((v) => !v)}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  {showExtras ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  <span>Transcript &amp; PDF options</span>
                </span>
              </button>
              {showExtras && (
                <div className="p-3.5 space-y-3 bg-white dark:bg-slate-900 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={autoGenerateVtt}
                      onChange={(e) => setAutoGenerateVtt(e.target.checked)}
                      className="w-4 h-4 rounded accent-indigo-600"
                    />
                    <span>Auto-generate clickable WebVTT transcript cues</span>
                  </label>
                  <div>
                    <label
                      htmlFor="video-attach-pdf-select"
                      className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1"
                    >
                      Attach Course PDF (optional)
                    </label>
                    <select
                      id="video-attach-pdf-select"
                      value={selectedPdfId}
                      onChange={(e) => setSelectedPdfId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <option value="">None</option>
                      {materials.map((m) => (
                        <option key={m._id || m.id} value={m._id || m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>
          </div>

          {submitError && (
            <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              {submitError}
            </p>
          )}

          {/* Footer Buttons */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={attemptClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Add Video'}
            </button>
          </div>
        </form>
      </div>

      {confirmDiscardOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Discard unsaved video upload"
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-3 text-slate-900 dark:text-slate-100">
            <h3 className="text-sm font-extrabold">
              {isUploading ? 'Upload in progress' : 'Discard unsaved upload?'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {isUploading
                ? 'A video upload or save is still in progress. Closing now will cancel and discard it.'
                : 'You have unsaved upload files or video details. Are you sure you want to close without saving?'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  onClose?.();
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer"
              >
                Discard &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
