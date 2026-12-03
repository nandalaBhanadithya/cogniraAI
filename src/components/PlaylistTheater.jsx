// src/components/PlaylistTheater.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  Play,
  Pause,
  Trash2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  CheckCircle2,
  BookOpen,
  ChevronLeft,
  Maximize2,
  Video,
  Folder,
  Search,
  Captions,
  PanelRightClose,
  PanelRightOpen,
  FileText,
  Plus,
} from 'lucide-react';
import FloatingNotepad from './FloatingNotepad';
import PDFReferenceReader from './student/PDFReferenceReader';
import FullViewQuizArena from './student/FullViewQuizArena';
import CrushDeleteButton from './CrushDeleteButton';
import { parseVttToCues } from '../utils/vttParser';
import {
  listAssignedPlaylistsForStudent,
  listTeacherPlaylists,
  getStudentLessonProgress,
  markLessonVideoCompleted,
  submitLessonQuiz,
  getEmbedVideoUrl,
  sampleSixUniqueLectureMcqs,
  normalizeCourseModules,
} from '../services/playlistClient';
import {
  listVideoNotes,
  saveVideoNote,
  deleteVideoNote,
  getPdfPageProgress,
  markPdfPageRead,
} from '../services/theaterSync';
import { DEFAULT_STUDENT_ID, getCachedMaterials } from '../services/dbClient';
import { sampleQuizQuestions } from '../services/quizSampler';
import { stripQuizMetadata } from '../services/quizEngine';

function formatSecs(sec = 0) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function PlaylistTheater({
  playlistId = null,
  initialItemId = null,
  studentId = DEFAULT_STUDENT_ID,
  onBackToDashboard,
}) {
  const [playlistData] = useState(() => {
    const assigned = listAssignedPlaylistsForStudent(studentId || DEFAULT_STUDENT_ID);
    const full = listTeacherPlaylists();
    const hasMatch =
      playlistId &&
      (assigned?.playlists || []).some((p) => (p?.id || p?._id) === playlistId);
    if (hasMatch || (assigned?.playlists?.length || 0) > 0) {
      // Merge any items from full store matching playlistId in case localStorage had older IDs
      const items =
        (assigned?.items?.length || 0) > 0 ? assigned.items : full?.items || [];
      return { ...assigned, items };
    }
    return full;
  });
  const [progressMap, setProgressMap] = useState(() =>
    getStudentLessonProgress(studentId || DEFAULT_STUDENT_ID)
  );
  const [materials] = useState(() => getCachedMaterials() || []);

  const playlists = Array.isArray(playlistData?.playlists) ? playlistData.playlists : [];
  const activePlaylist =
    playlists.find((p) => (p?.id || p?._id) === playlistId) ||
    playlists[0] || { title: 'Course Theater' };
  const items = (Array.isArray(playlistData?.items) ? playlistData.items : []).filter(
    (it) =>
      !activePlaylist?.id ||
      (it?.playlist_id || it?.playlistId) === (activePlaylist?.id || activePlaylist?._id)
  );
  const itemChunks = Array.isArray(playlistData?.itemChunks) ? playlistData.itemChunks : [];

  const [activeItemId, setActiveItemId] = useState(
    () => initialItemId || items[0]?.id || items[0]?._id || ''
  );
  const [expandedItemId, setExpandedItemId] = useState(
    () => initialItemId || items[0]?.id || items[0]?._id || ''
  );
  const [collapsedModuleIds, setCollapsedModuleIds] = useState({});

  // 'lecture' (70/30 split) | 'notes' (Full-View Notes) | 'quiz' (Full-View 6-MCQ) | 'pdf' (Full-View PDF)
  const [viewMode, setViewMode] = useState('lecture');

  const activeCourseId = activePlaylist?.id || activePlaylist?._id || playlistId || 'general';
  const courseModules = normalizeCourseModules(activeCourseId, playlistData);
  const activeItem = items.find((it) => (it?.id || it?._id) === activeItemId) || items[0] || null;
  const activeVideoId = activeItem?.id || activeItem?._id || 'default-video';

  // Playback & Fullscreen Stage State
  const fullscreenRef = useRef(null);
  const videoElRef = useRef(null);
  const cueRefs = useRef({});
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [ccEnabled, setCcEnabled] = useState(true);
  const [sidebarTab, setSidebarTab] = useState('curriculum'); // 'curriculum' | 'transcript'
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isDraggingNotepad, setIsDraggingNotepad] = useState(false);
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [seekNotice, setSeekNotice] = useState('');
  const [appendQuoteRequest, setAppendQuoteRequest] = useState(null);
  const durationSecs = 600;

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsVideoFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isPlaying || viewMode !== 'lecture') return;
    const timer = setInterval(() => {
      setCurrentTime((prev) => Math.min(durationSecs, prev + 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isPlaying, viewMode, activeVideoId]);

  const handleToggleStageFullscreen = async () => {
    const el = fullscreenRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      await document.exitFullscreen?.().catch(() => {});
      setIsVideoFullscreen(false);
      return;
    }
    try {
      await el.requestFullscreen?.();
      setIsVideoFullscreen(true);
    } catch {
      setIsVideoFullscreen((prev) => !prev);
    }
  };

  // Per-video saved notes list + Dock <-> Float toggle for shared FloatingNotepad
  const [videoNotes, setVideoNotes] = useState([]);
  const [isNotepadFloating, setIsNotepadFloating] = useState(false);

  const refreshVideoNotes = useCallback(() => {
    listVideoNotes(activeVideoId, studentId || DEFAULT_STUDENT_ID, activeCourseId)
      .then((list) => setVideoNotes(Array.isArray(list) ? list : []))
      .catch(() => setVideoNotes([]));
  }, [activeVideoId, studentId, activeCourseId]);

  useEffect(() => {
    refreshVideoNotes();
  }, [refreshVideoNotes]);

  const handleDeleteNote = async (noteId) => {
    await deleteVideoNote(noteId);
    setVideoNotes((prev) => prev.filter((n) => n.id !== noteId));
  };

  // Full-View PDF Reference Reader & Page-Read Tracking
  const [pdfSession, setPdfSession] = useState(null);
  const [pdfCurrentPage, setPdfCurrentPage] = useState(1);
  const [pdfProgressById, setPdfProgressById] = useState({});

  useEffect(() => {
    const onPdfProgress = (e) => {
      const detail = e?.detail;
      if (!detail?.pdfId || !detail?.progress) return;
      if (detail.studentId && detail.studentId !== (studentId || DEFAULT_STUDENT_ID)) return;
      setPdfProgressById((prev) => ({
        ...prev,
        [detail.pdfId]: detail.progress,
      }));
    };
    window.addEventListener('cognira-pdf-progress-updated', onPdfProgress);
    return () => window.removeEventListener('cognira-pdf-progress-updated', onPdfProgress);
  }, [studentId]);

  const openPdfReaderForItem = async (item) => {
    if (!item) return;
    const itemId = item.id || item._id;
    setActiveItemId(itemId);
    const chunks = itemChunks.filter((c) => c.playlist_item_id === itemId);
    const mat = materials[0];
    const pdfId = chunks[0]?.document_id || mat?._id || mat?.id || `pdf-${itemId}`;
    const totalPages = Math.max(chunks.length, mat?.pageCount || 4, 3);
    const pages = Array.from({ length: totalPages }, (_, idx) => {
      const pageNum = idx + 1;
      const chunkMatch = chunks[idx];
      return {
        pageNumber: pageNum,
        text:
          chunkMatch?.preview ||
          mat?.topicIndex?.[idx]?.highlightSnippet ||
          `Core curriculum concepts and worked examples for ${item.title} — Section ${pageNum}.`,
      };
    });

    setPdfSession({ pdfId, title: mat?.title || `${item.title} Reference`, pages });
    setPdfCurrentPage(1);
    setViewMode('pdf');

    const existing = await getPdfPageProgress(pdfId, pages.length, studentId || DEFAULT_STUDENT_ID);
    const updated = await markPdfPageRead(pdfId, 1, pages.length, studentId || DEFAULT_STUDENT_ID);
    setPdfProgressById((prev) => ({
      ...prev,
      [pdfId]: updated || existing,
    }));
  };

  const handleTurnPdfPage = async (nextPage) => {
    if (!pdfSession) return;
    const clamped = Math.max(1, Math.min(pdfSession.pages.length, nextPage));
    setPdfCurrentPage(clamped);
    const updated = await markPdfPageRead(
      pdfSession.pdfId,
      clamped,
      pdfSession.pages.length,
      studentId || DEFAULT_STUDENT_ID
    );
    setPdfProgressById((prev) => ({ ...prev, [pdfSession.pdfId]: updated }));
  };

  // Full-View 6-MCQ Quiz Arena (Hides Video While Testing; $0 API cost cached sampling)
  const [quizItem, setQuizItem] = useState(null);
  const [sampledQuizMcqs, setSampledQuizMcqs] = useState([]);

  const handleOpenQuiz = (item) => {
    if (!item) return;
    const iid = item.id || item._id;
    const sampled = sampleQuizQuestions({
      userId: studentId || DEFAULT_STUDENT_ID,
      courseId: activeCourseId,
      moduleId: item.moduleId || null,
      lectureId: iid,
      poolOverride: item.cached_mcqs?.length ? item.cached_mcqs : null,
      count: 6,
    });
    const finalSampled =
      sampled.length > 0
        ? sampled
        : sampleSixUniqueLectureMcqs({
            itemId: iid,
            studentId: studentId || DEFAULT_STUDENT_ID,
            pool: item.cached_mcqs || [],
          });
    setActiveItemId(iid);
    setQuizItem(item);
    setSampledQuizMcqs(finalSampled);
    setViewMode('quiz');
  };

  const embed = getEmbedVideoUrl(activeItem?.video_url);
  const transcriptCues = React.useMemo(
    () =>
      parseVttToCues(
        activeItem?.subtitlesVtt || '',
        activeItem?.transcriptSegments || [],
        activeItem?.transcriptText || '',
        durationSecs
      ),
    [activeItem?.subtitlesVtt, activeItem?.transcriptSegments, activeItem?.transcriptText]
  );

  const [vttBlobUrl, setVttBlobUrl] = useState('');
  useEffect(() => {
    if (!activeItem?.subtitlesVtt || typeof URL === 'undefined' || !URL.createObjectURL) {
      setVttBlobUrl('');
      return undefined;
    }
    const blob = new Blob([activeItem.subtitlesVtt], { type: 'text/vtt' });
    const url = URL.createObjectURL(blob);
    setVttBlobUrl(url);
    return () => {
      URL.revokeObjectURL?.(url);
    };
  }, [activeItem?.subtitlesVtt]);

  const activeCueId = React.useMemo(() => {
    const found = transcriptCues.find(
      (c) => currentTime >= c.startSeconds && currentTime < c.endSeconds
    );
    return found?.id || null;
  }, [transcriptCues, currentTime]);

  useEffect(() => {
    if (!autoScroll || !activeCueId || sidebarTab !== 'transcript') return;
    const el = cueRefs.current[activeCueId];
    el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [activeCueId, autoScroll, sidebarTab]);

  const handleSeekToCue = (cue) => {
    if (embed.type === 'iframe') {
      setSeekNotice('Timestamp seeking requires a direct cloud video upload');
      setTimeout(() => setSeekNotice(''), 3500);
      return;
    }
    setCurrentTime(cue.startSeconds);
    if (videoElRef.current) {
      videoElRef.current.currentTime = cue.startSeconds;
      Promise.resolve(videoElRef.current.play?.()).catch(() => {});
    } else {
      setIsPlaying(true);
    }
  };

  const renderSharedNotepad = (forceDocked = false) => (
    <FloatingNotepad
      isOpen={true}
      onClose={() => setIsNotepadFloating(false)}
      onRequestOpen={() => setIsNotepadFloating(true)}
      currentVideoTime={currentTime}
      formatTime={formatSecs}
      onJumpToTime={(secs) => setCurrentTime(secs)}
      activeVideoTitle={activeItem?.title || 'Lecture'}
      theme="dark"
      userId={studentId || DEFAULT_STUDENT_ID}
      courseId={activeCourseId}
      lectureId={activeVideoId}
      docked={forceDocked ? true : !isNotepadFloating}
      onToggleDocked={forceDocked ? null : () => setIsNotepadFloating((prev) => !prev)}
      fullscreenHostEl={
        typeof document !== 'undefined'
          ? document.fullscreenElement || (isVideoFullscreen ? fullscreenRef.current : null)
          : null
      }
      onDraggingChange={setIsDraggingNotepad}
      appendQuoteRequest={appendQuoteRequest}
      onSavedNote={() => refreshVideoNotes()}
    />
  );

  return (
    <div
      ref={fullscreenRef}
      className="min-h-screen w-full bg-[#090d16] text-slate-100 flex flex-col relative"
    >
      {/* Minimal Isolated Theater Top Bar */}
      <header className="h-14 px-4 sm:px-6 border-b border-slate-800/80 bg-[#090d16] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {viewMode !== 'lecture' ? (
            <button
              type="button"
              onClick={() => setViewMode('lecture')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-xs font-bold text-indigo-300 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Lecture</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-bold text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </button>
          )}
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-400 truncate">
              {activePlaylist?.title || 'Course Theater'}
            </p>
            <h1 className="text-xs sm:text-sm font-extrabold text-slate-100 truncate">
              {activeItem?.code ? `${activeItem.code} • ` : ''}
              {activeItem?.title || 'No lectures available'}
            </h1>
          </div>
        </div>

        {viewMode === 'lecture' && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleStageFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-bold text-slate-200 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 text-indigo-400" />
              <span>{isVideoFullscreen ? 'Exit Full Mode' : 'Full Video Mode'}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((c) => !c)}
              aria-label={isSidebarCollapsed ? 'Show Sidebar' : 'Hide Sidebar'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-bold text-slate-200 cursor-pointer"
            >
              {isSidebarCollapsed ? (
                <PanelRightOpen className="w-3.5 h-3.5 text-indigo-400" />
              ) : (
                <PanelRightClose className="w-3.5 h-3.5 text-indigo-400" />
              )}
              <span>{isSidebarCollapsed ? 'Show Sidebar' : 'Hide Sidebar'}</span>
            </button>
          </div>
        )}
      </header>

      {/* Full-View Notes Workspace (Reuses Shared FloatingNotepad) */}
      {viewMode === 'notes' && (
        <div className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-5">
          {renderSharedNotepad(true)}
        </div>
      )}

      {/* Unified Full-View 6-MCQ Quiz Arena (Video Hidden While Testing) */}
      {viewMode === 'quiz' && quizItem && (
        <FullViewQuizArena
          userId={studentId || DEFAULT_STUDENT_ID}
          courseId={activeCourseId}
          lectureId={quizItem.id || quizItem._id}
          topicTitle={quizItem.title}
          questions={sampledQuizMcqs}
          isPreviewMode={false}
          onBack={() => setViewMode('lecture')}
          onCompleted={() =>
            setProgressMap(getStudentLessonProgress(studentId || DEFAULT_STUDENT_ID))
          }
        />
      )}

      {/* Full-View PDF Reference Reader with Concept Index & Shared Notepad */}
      {viewMode === 'pdf' && pdfSession && (
        <div data-testid="theater-fullview-pdf">
          <PDFReferenceReader
            pdfId={pdfSession.pdfId}
            title={pdfSession.title}
            totalPages={pdfSession.pages.length}
            conceptIndex={pdfSession.pages.map((p) => ({
              sectionTitle: `Section ${p.pageNumber}`,
              pageRef: `Page ${p.pageNumber}`,
              startPage: p.pageNumber,
              highlightSnippet: p.text,
            }))}
            initialPage={pdfCurrentPage}
            userId={studentId || DEFAULT_STUDENT_ID}
            courseId={activeCourseId}
            onBack={() => setViewMode('lecture')}
          />
        </div>
      )}

      {/* Default 70% Left / 30% Right Lecture Theater Split */}
      {viewMode === 'lecture' && (
        <div className="flex-1 flex flex-col lg:flex-row w-full max-w-[1600px] mx-auto gap-5 p-4 sm:p-6">
          {/* LEFT STAGE (70% or 100% when sidebar collapsed): Video Player + Docked/Floating Note Taker */}
          <div
            className={`${
              isSidebarCollapsed ? 'w-full' : 'w-full lg:w-[70%]'
            } flex flex-col gap-5`}
          >
            <div className="rounded-3xl overflow-hidden bg-slate-950 border border-slate-800 shadow-xl relative">
              {embed.type === 'iframe' ? (
                <div className="relative w-full aspect-video overflow-hidden rounded-xl bg-black">
                  <iframe
                    src={embed.embedUrl}
                    title={activeItem?.title || 'Lecture Video'}
                    data-testid={embed.provider === 'gdrive' ? 'gdrive-cropped-iframe' : 'embed-video-iframe'}
                    sandbox="allow-scripts allow-same-origin allow-presentation"
                    allow="autoplay; fullscreen"
                    allowFullScreen
                    className={`${
                      embed.provider === 'gdrive'
                        ? 'w-full h-[calc(100%+52px)] -mt-[52px] border-0'
                        : 'w-full h-full border-0'
                    } ${isDraggingNotepad ? 'pointer-events-none' : ''}`}
                  />
                </div>
              ) : embed.type === 'video' ? (
                <div className="relative bg-black">
                  <video
                    ref={videoElRef}
                    controls
                    controlsList="nodownload"
                    disablePictureInPicture
                    src={embed.embedUrl}
                    onTimeUpdate={(e) => setCurrentTime(Math.floor(e.currentTarget.currentTime || 0))}
                    onEnded={() => {
                      markLessonVideoCompleted(studentId || DEFAULT_STUDENT_ID, activeVideoId, durationSecs);
                      setProgressMap(getStudentLessonProgress(studentId || DEFAULT_STUDENT_ID));
                    }}
                    className="w-full aspect-video bg-black"
                  >
                    {ccEnabled && vttBlobUrl && (
                      <track
                        kind="subtitles"
                        src={vttBlobUrl}
                        srcLang="en"
                        label="English"
                        default
                      />
                    )}
                  </video>
                  <div className="px-4 py-2 bg-slate-950/90 border-t border-slate-800 flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-mono">
                      {formatSecs(currentTime)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCcEnabled((c) => !c)}
                      aria-pressed={ccEnabled}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                        ccEnabled
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      <Captions className="w-3.5 h-3.5" />
                      <span>CC</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="aspect-video bg-gradient-to-br from-indigo-950/60 via-slate-900 to-slate-950 flex flex-col justify-between p-6">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold text-indigo-300">
                      {activeItem?.title || 'Interactive Lecture Stage'}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-200">{formatSecs(currentTime)} / 10:00</span>
                      <button
                        type="button"
                        onClick={handleToggleStageFullscreen}
                        aria-label="Toggle video fullscreen"
                        className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="my-auto flex flex-col items-center text-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsPlaying((p) => !p)}
                      aria-label={isPlaying ? 'Pause lecture' : 'Play lecture'}
                      className="w-16 h-16 rounded-full bg-indigo-500 hover:bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/25 cursor-pointer"
                    >
                      {isPlaying ? <Pause className="w-7 h-7" /> : <Play className="w-7 h-7 ml-1" />}
                    </button>
                    <p className="text-xs text-slate-400 max-w-md">
                      {activeItem?.video_metadata?.description ||
                        'Playback timer tracks watch progress and syncs timestamps directly to your Note Taker.'}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-500 transition-all"
                        style={{
                          width: `${Math.min(100, Math.round((currentTime / durationSecs) * 100))}%`,
                        }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        markLessonVideoCompleted(studentId || DEFAULT_STUDENT_ID, activeVideoId, durationSecs);
                        setProgressMap(getStudentLessonProgress(studentId || DEFAULT_STUDENT_ID));
                      }}
                      className="px-3 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold cursor-pointer"
                    >
                      Mark Watched
                    </button>
                  </div>
                </div>
              )}
            </div>

            {renderSharedNotepad(false)}
          </div>

          {/* RIGHT CURRICULUM & TRANSCRIPT SIDEBAR (30%) */}
          {!isSidebarCollapsed && (
          <aside className="w-full lg:w-[30%] flex flex-col gap-5">
            {/* Sidebar Mode Switcher: Curriculum vs Transcript */}
            <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-900 border border-slate-800">
              <button
                type="button"
                onClick={() => setSidebarTab('curriculum')}
                className={`py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  sidebarTab === 'curriculum'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Curriculum
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('transcript')}
                className={`py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  sidebarTab === 'transcript'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Transcript
              </button>
            </div>

            {sidebarTab === 'transcript' ? (
              <section className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3 flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-100">Interactive Transcript</h2>
                  <button
                    type="button"
                    onClick={() => setAutoScroll((a) => !a)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer border ${
                      autoScroll
                        ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                        : 'bg-slate-800 text-slate-400 border-slate-700'
                    }`}
                  >
                    Auto-Scroll {autoScroll ? 'On' : 'Off'}
                  </button>
                </div>

                {seekNotice && (
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-300">
                    {seekNotice}
                  </div>
                )}

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={transcriptSearch}
                    onChange={(e) => setTranscriptSearch(e.target.value)}
                    placeholder="Search transcript keywords..."
                    aria-label="Search transcript keywords"
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500"
                  />
                </div>

                <div
                  onScroll={() => {
                    if (autoScroll) setAutoScroll(false);
                  }}
                  className="space-y-2 max-h-[420px] overflow-y-auto pr-1 flex-1"
                >
                  {transcriptCues.length > 0 ? (
                    transcriptCues
                      .filter(
                        (c) =>
                          !transcriptSearch.trim() ||
                          c.text.toLowerCase().includes(transcriptSearch.toLowerCase())
                      )
                      .map((cue) => {
                        const isActive = activeCueId === cue.id;
                        const query = transcriptSearch.trim();
                        const renderHighlighted = () => {
                          if (!query) return cue.text;
                          const idx = cue.text.toLowerCase().indexOf(query.toLowerCase());
                          if (idx === -1) return cue.text;
                          return (
                            <>
                              {cue.text.slice(0, idx)}
                              <mark className="bg-amber-400/30 text-amber-200 rounded px-0.5">
                                {cue.text.slice(idx, idx + query.length)}
                              </mark>
                              {cue.text.slice(idx + query.length)}
                            </>
                          );
                        };
                        return (
                          <div
                            key={cue.id}
                            ref={(el) => {
                              cueRefs.current[cue.id] = el;
                            }}
                            data-testid={`transcript-cue-${cue.id}`}
                            data-active={isActive ? 'true' : 'false'}
                            className={`group p-2.5 rounded-xl border transition-colors flex items-start justify-between gap-2 text-xs ${
                              isActive
                                ? 'bg-indigo-500/20 border-indigo-500/50 text-white'
                                : 'bg-slate-950/70 border-slate-800 hover:border-slate-700 text-slate-300'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleSeekToCue(cue)}
                              className="text-left flex-1 flex items-start gap-2.5 cursor-pointer"
                            >
                              <span
                                data-testid={`transcript-timestamp-${cue.id}`}
                                className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0 mt-0.5 border ${
                                  isActive
                                    ? 'bg-indigo-600 text-white border-indigo-400'
                                    : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                                }`}
                              >
                                [{cue.displayTime}]
                              </span>
                              <span className="leading-relaxed">{renderHighlighted()}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAppendQuoteRequest({
                                  id: Date.now(),
                                  text: `[${cue.displayTime}] "${cue.text}"`,
                                });
                              }}
                              aria-label={`Quote ${cue.displayTime} to Note`}
                              className="opacity-80 group-hover:opacity-100 inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-slate-800 hover:bg-indigo-600 text-[10px] font-bold text-slate-200 shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Note</span>
                            </button>
                          </div>
                        );
                      })
                  ) : activeItem?.transcriptText ? (
                    <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap p-3 rounded-xl bg-slate-950/70 border border-slate-800">
                      {activeItem.transcriptText}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400 italic p-3">
                      No transcript available for this lecture yet.
                    </p>
                  )}
                </div>
              </section>
            ) : (
              <>
            {/* Saved Notes for Current Video */}
            <section className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-100">
                  Saved Notes ({videoNotes.length})
                </h2>
                <span className="text-[11px] text-slate-400">Current Video</span>
              </div>

              {videoNotes.length === 0 ? (
                <p className="text-xs text-slate-400 p-3 rounded-2xl bg-slate-950/60 border border-slate-800">
                  No saved notes for this video yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {videoNotes.map((n) => (
                    <div
                      key={n.id}
                      data-crush-source
                      className="p-3 rounded-2xl border bg-slate-950/70 border-slate-800 hover:border-slate-700 transition-colors flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-slate-100 truncate">{n.title}</p>
                        <p className="text-[11px] text-slate-400">
                          <span className="font-mono text-indigo-400">{n.timestampLabel}</span> •{' '}
                          {new Date(n.updatedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                      <CrushDeleteButton
                        previewTitle={n.title}
                        aria-label={`Delete note ${n.title}`}
                        onDelete={(e) => {
                          e.stopPropagation();
                          handleDeleteNote(n.id);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </CrushDeleteButton>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 2-Level Curriculum Tree: Main Module Folder -> Sub-Lecture -> Action Rows */}
            <section className="bg-slate-900 border border-slate-800 rounded-3xl p-5 space-y-3 flex-1">
              <h2 className="text-sm font-bold text-slate-100">Lecture Curriculum</h2>

              {items.length === 0 ? (
                <p className="text-xs text-slate-400">No lectures in this course yet.</p>
              ) : (
                <div className="space-y-3">
                  {courseModules.map((mod) => {
                    const isModExpanded = !collapsedModuleIds[mod.id];
                    const modLectures = mod.lectures || [];
                    const folderCompletionPct =
                      modLectures.length > 0
                        ? Math.round(
                            modLectures.reduce((acc, lec) => {
                              const lid = lec.id || lec._id;
                              const lp = progressMap[lid] || {};
                              const videoScore = lp.video_completed ? 100 : 0;
                              const quizScore = lp.active_learning_completed ? 100 : 0;
                              const lecChunks = itemChunks.filter(
                                (c) => c.playlist_item_id === lid
                              );
                              const lecPdfId =
                                lecChunks[0]?.document_id ||
                                materials[0]?._id ||
                                materials[0]?.id ||
                                `pdf-${lid}`;
                              const lecPdfProg = pdfProgressById[lecPdfId];
                              const lecTotalPages = Math.max(
                                1,
                                lecPdfProg?.totalPages ||
                                  Math.max(lecChunks.length, materials[0]?.pageCount || 4, 3)
                              );
                              const lecReadPages = lecPdfProg?.readPages?.length || 0;
                              const pdfScore = Math.min(
                                100,
                                Math.round((lecReadPages / lecTotalPages) * 100)
                              );
                              return acc + (videoScore + pdfScore + quizScore) / 3;
                            }, 0) / modLectures.length
                          )
                        : 0;
                    const donutR = 9;
                    const donutCirc = 2 * Math.PI * donutR;
                    const donutDash = (folderCompletionPct / 100) * donutCirc;

                    return (
                      <div
                        key={mod.id}
                        data-testid={`theater-module-folder-${mod.id}`}
                        className="rounded-2xl bg-slate-950/50 border border-slate-800/90 overflow-hidden"
                      >
                        {/* Level 1: Main Module Folder Header + Compact 24x24 Folder Donut */}
                        <button
                          type="button"
                          aria-expanded={isModExpanded}
                          onClick={() =>
                            setCollapsedModuleIds((prev) => ({
                              ...prev,
                              [mod.id]: !prev[mod.id],
                            }))
                          }
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left bg-slate-900/90 hover:bg-slate-800/70 border-b border-slate-800/80 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 text-xs font-extrabold text-slate-100 truncate min-w-0">
                            <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="truncate">
                              {mod.number} {mod.title}
                            </span>
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span
                              data-testid={`folder-completion-donut-${mod.id}`}
                              className="inline-flex items-center gap-1.5"
                              title={`Folder completion: ${folderCompletionPct}%`}
                            >
                              <svg
                                width="24"
                                height="24"
                                viewBox="0 0 24 24"
                                className="-rotate-90"
                                aria-hidden="true"
                              >
                                <circle
                                  cx="12"
                                  cy="12"
                                  r={donutR}
                                  fill="none"
                                  stroke="currentColor"
                                  className="text-slate-700"
                                  strokeWidth="3"
                                />
                                {folderCompletionPct > 0 && (
                                  <circle
                                    cx="12"
                                    cy="12"
                                    r={donutR}
                                    fill="none"
                                    stroke="#10b981"
                                    strokeWidth="3"
                                    strokeDasharray={`${donutDash} ${donutCirc}`}
                                    strokeLinecap="round"
                                  />
                                )}
                              </svg>
                              <span className="font-mono text-[11px] font-bold text-slate-300">
                                {folderCompletionPct}%
                              </span>
                            </span>
                            {isModExpanded ? (
                              <ChevronDown className="w-4 h-4 text-amber-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                          </span>
                        </button>

                        {/* Level 2: Nested Sub-Lecture Rows */}
                        {isModExpanded && (
                          <div className="p-2 space-y-2">
                            {(mod.lectures || []).map((item) => {
                              const itemId = item.id || item._id;
                              const isExpanded = expandedItemId === itemId;
                              const lp = progressMap[itemId] || {};
                              const chunks = itemChunks.filter((c) => c.playlist_item_id === itemId);
                              const pdfId =
                                chunks[0]?.document_id ||
                                materials[0]?._id ||
                                materials[0]?.id ||
                                `pdf-${itemId}`;
                              const pdfProg = pdfProgressById[pdfId];
                              const totalPdfPages =
                                pdfProg?.totalPages ||
                                Math.max(chunks.length, materials[0]?.pageCount || 4, 3);
                              const readPdfPages = pdfProg?.readPages?.length || 0;
                              const activeQuizDone = Boolean(lp.active_learning_completed);
                              const videoDone = Boolean(lp.video_completed);
                              const itemNotesCount = itemId === activeVideoId ? videoNotes.length : 0;

                              return (
                                <div
                                  key={itemId}
                                  className="rounded-xl bg-slate-950/80 border border-slate-800 overflow-hidden"
                                >
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    onClick={() => {
                                      setExpandedItemId(isExpanded ? '' : itemId);
                                      setActiveItemId(itemId);
                                    }}
                                    className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-800/40 cursor-pointer"
                                  >
                                    <span className="text-xs font-bold text-slate-100 truncate">
                                      {item.code ? `${item.code} ` : ''}
                                      {item.title}
                                    </span>
                                    {isExpanded ? (
                                      <ChevronDown className="w-4 h-4 text-indigo-400 shrink-0" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                                    )}
                                  </button>

                                  {isExpanded && (
                                    <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-slate-800/80 text-xs">
                                      {/* 1. Lecture Video */}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveItemId(itemId);
                                          setViewMode('lecture');
                                        }}
                                        className="w-full p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                                      >
                                        <span className="flex items-center gap-2 text-slate-200 font-semibold">
                                          <Video className="w-3.5 h-3.5 text-indigo-400" />
                                          <span>Lecture Video</span>
                                        </span>
                                        <span className="font-mono text-[11px] font-bold text-indigo-400">
                                          {videoDone ? '100%' : '0%'} • {itemNotesCount} Notes
                                        </span>
                                      </button>

                                      {/* 2. Read PDF */}
                                      <button
                                        type="button"
                                        aria-label="Read PDF / Ref PDF"
                                        onClick={() => openPdfReaderForItem(item)}
                                        className="w-full p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                                      >
                                        <span className="flex items-center gap-2 text-slate-200 font-semibold">
                                          <BookOpen className="w-3.5 h-3.5 text-amber-400" />
                                          <span>Read PDF</span>
                                        </span>
                                        <span className="font-mono text-[11px] font-bold text-amber-300">
                                          {readPdfPages} / {totalPdfPages} Pages Read
                                        </span>
                                      </button>

                                      {/* 3. Take a Quiz */}
                                      <button
                                        type="button"
                                        aria-label="Take a Quiz / Related Test"
                                        onClick={() => handleOpenQuiz(item)}
                                        className="w-full p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                                      >
                                        <span className="flex items-center gap-2 text-slate-200 font-semibold">
                                          <ClipboardCheck className="w-3.5 h-3.5 text-emerald-400" />
                                          <span>Take a Quiz</span>
                                        </span>
                                        <span
                                          className={`text-[11px] font-bold ${
                                            activeQuizDone ? 'text-emerald-400' : 'text-amber-400'
                                          }`}
                                        >
                                          {activeQuizDone ? 'Mastered (>60%)' : 'Pending'}
                                        </span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
              </>
            )}
          </aside>
          )}
        </div>
      )}

      {/* Persistent Notes Floating Pill in Full Video / Collapsed Sidebar Mode */}
      {viewMode === 'lecture' && (isSidebarCollapsed || isVideoFullscreen) && (
        <button
          type="button"
          data-testid="persistent-notes-pill"
          onClick={() => setIsNotepadFloating(true)}
          className="fixed bottom-6 right-6 z-[70] pointer-events-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xl shadow-indigo-600/30 cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Notes</span>
        </button>
      )}
    </div>
  );
}
