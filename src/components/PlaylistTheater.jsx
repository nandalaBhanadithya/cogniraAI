import SupportDesk, { useSupportSync } from './SupportDesk';
import { isCertificateSigned } from '../services/gatingEngine';
import { hydrateLearningReview, queueLearningActivitySync } from '../services/learningReviewService';
import TrackedVideoEmbed from './TrackedVideoEmbed';
// src/components/PlaylistTheater.jsx
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Play,
  Pause,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  BookOpen,
  Maximize2,
  Video,
  Folder,
  Search,
  Captions,
  PanelRightClose,
  PanelRightOpen,
  FileText,
  Plus,
  Lock,
  Award,
  Volume2,
  VolumeX,
} from 'lucide-react';
import FloatingNotepad from './FloatingNotepad';
import PDFReferenceReader from './student/PDFReferenceReader';
import FullViewQuizArena from './student/FullViewQuizArena';
import { BadgeEarnedBanner, ModuleBadgePill } from './student/BadgeShowcase';
import {
  evaluateAndAwardModuleBadge,
  listUserModuleBadges,
} from '../services/badgeService';
import { parseVttToCues } from '../utils/vttParser';
import {
  listAssignedPlaylistsForStudent,
  listTeacherPlaylists,
  getStudentLessonProgress,
  hydratePlaylistsFromCloud,
  hydrateProgressFromCloud,
  getStudentAliasIds,
  recordLessonVideoPlayback,
  recordLearnerActivity,
  getEmbedVideoUrl,
  getCourseBrandingConfig,
  setLastAccessedLesson,
  sampleSixUniqueLectureMcqs,
  normalizeCourseModules,
  evaluateModuleUnlock,
} from '../services/playlistClient';
import {
  listVideoNotes,
  getCachedPdfPageProgress,
  getVideoResumeState,
  getPreferredPlaybackSpeed,
  savePreferredPlaybackSpeed,
} from '../services/theaterSync';
import {
  DEFAULT_STUDENT_ID,
  getCachedMaterials,
  getCachedQuizAttempts,
  getPdfFromVault,
} from '../services/dbClient';
import {
  listPracticalAssignments,
  assignmentDueAt,
  hydratePracticalAssignments,
  listAssignmentSubmissions,
  submitPracticalAssignment,
} from '../services/practicalAssignmentService';
import { sampleQuizQuestions } from '../services/quizSampler';
import {
  evaluateSubModuleLock,
  getLessonDocument,
  getLessonContentPresence,
  computeCourseProgress,
  computeModuleProgress,
  resolveLockAnswers,
  resolveScoreBands,
} from '../services/gatingEngine';
import { flushOfflineQueue } from '../services/offlineSyncQueue';
import {
  buildProportionalCourseExam,
  getCourseExamConfig,
} from '../services/courseExamSampler';
import {
  getCourseDoubtPolicy,
  isStudentMutedInCourse,
  listDoubtMessages,
  sendDoubtMessage,
  listLectureFaqs,
} from '../services/governanceService';
import {
  getCurrentSession,
  getStudentCodeForUser,
  getStoredToken,
} from '../services/authService';
import {
  evaluateCertificateEligibility,
  issueCertificateIfEligible,
  listUserCertificates,
} from '../services/certificateService';
import CourseCompletionModal from './CourseCompletionModal';
import CourseSocraticTutor from './CourseSocraticTutor';

function formatSecs(sec = 0) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function loadTheaterPlaylistSnapshot(playlistId, studentId) {
  const sid = studentId || DEFAULT_STUDENT_ID;
  const assigned = listAssignedPlaylistsForStudent(sid);
  const full = listTeacherPlaylists();
  const hasMatch =
    playlistId &&
    (assigned?.playlists || []).some((p) => String(p?.id || p?._id) === String(playlistId));
  if (hasMatch || (assigned?.playlists?.length || 0) > 0) {
    const items =
      (assigned?.items?.length || 0) > 0 ? assigned.items : full?.items || [];
    const modules =
      (assigned?.modules?.length || 0) > 0 ? assigned.modules : full?.modules || [];
    return { ...assigned, items, modules };
  }
  return full;
}

export default function PlaylistTheater({
  playlistId = null,
  initialItemId = null,
  initialActionType = null,
  initialPdfPage = 1,
  initialAssignmentId = null,
  studentId = DEFAULT_STUDENT_ID,
  onBackToDashboard,
  isPreviewMode = false,
  theme = 'dark',
}) {
  const effectiveStudentId = studentId || DEFAULT_STUDENT_ID;
  const [playlistData, setPlaylistData] = useState(() =>
    loadTheaterPlaylistSnapshot(playlistId, effectiveStudentId)
  );
  const [progressMap, setProgressMap] = useState(() =>
    getStudentLessonProgress(effectiveStudentId)
  );
  const [materials] = useState(() => getCachedMaterials() || []);

  useEffect(() => {
    let active = true;
    const syncSnapshot = () => {
      if (!active) return;
      setPlaylistData(loadTheaterPlaylistSnapshot(playlistId, effectiveStudentId));
      setProgressMap(getStudentLessonProgress(effectiveStudentId));
    };
    syncSnapshot();

    if (!isPreviewMode) {
      Promise.all([
        hydratePlaylistsFromCloud(effectiveStudentId).catch(() => null),
        hydrateProgressFromCloud(effectiveStudentId).catch(() => null),
      ]).then(([, progRes]) => {
        if (!active) return;
        syncSnapshot();
        if (progRes?.pdfProgressById && Object.keys(progRes.pdfProgressById).length > 0) {
          setPdfProgressById((prev) => ({ ...progRes.pdfProgressById, ...prev }));
        }
      });
    }

    window.addEventListener('cognira-playlist-updated', syncSnapshot);
    return () => {
      active = false;
      window.removeEventListener('cognira-playlist-updated', syncSnapshot);
    };
  }, [playlistId, effectiveStudentId, isPreviewMode]);

  const playlists = Array.isArray(playlistData?.playlists) ? playlistData.playlists : [];
  const activePlaylist = (playlistId ? playlists.find((p) =>
    [p.id, p._id].some((id) => id && String(id) === String(playlistId))) : playlists[0]) ||
    { title: 'Course Theater' };
  const courseIds = new Set([activePlaylist.id, activePlaylist._id, playlistId].filter(Boolean).map(String));
  const items = (Array.isArray(playlistData?.items) ? playlistData.items : []).filter(
    (item) => courseIds.has(String(item.playlist_id || item.playlistId || item.courseId || ''))
  );
  const itemChunks = Array.isArray(playlistData?.itemChunks) ? playlistData.itemChunks : [];

  const [activeItemId, setActiveItemId] = useState(
    () => initialItemId || items[0]?.id || items[0]?._id || ''
  );
  const [expandedItemId, setExpandedItemId] = useState(
    () => initialItemId || items[0]?.id || items[0]?._id || ''
  );
  const [collapsedModuleIds, setCollapsedModuleIds] = useState({});

  const [viewMode, setViewMode] = useState('lecture');

  const activeCourseId = activePlaylist?.id || activePlaylist?._id || playlistId || 'general';
  const courseModules = normalizeCourseModules(activeCourseId, playlistData);
  const orderedLectures = courseModules.flatMap((mod) =>
    Array.isArray(mod?.lectures) ? mod.lectures : []
  );
  const totalModuleLectures = orderedLectures.length;
  const activeItem =
    orderedLectures.find((it) => String(it?.id || it?._id) === String(activeItemId)) ||
    items.find((it) => String(it?.id || it?._id) === String(activeItemId)) ||
    (initialItemId ? null : orderedLectures[0] || items[0]) ||
    null;
  const activeVideoId = activeItem?.id || activeItem?._id || 'default-video';
  const activeChunks = itemChunks.filter((chunk) => chunk.playlist_item_id === activeVideoId);
  const activeAvailability = getLessonAvailability(activeItem, activeChunks);
  const videoAsset = activeItem?.assets?.find((asset) => asset?.type === 'video' && (asset.url || asset.dataUrl));
  const originalEmbed = getEmbedVideoUrl(activeAvailability.hasVideo
    ? activeItem?.video_url || activeItem?.embedUrl || activeItem?.videoUrl || videoAsset?.url || videoAsset?.dataUrl : '');
  const hasPlayableVideo = originalEmbed.type === 'video' || originalEmbed.type === 'iframe';
  const driveFileId = originalEmbed.provider === 'gdrive' ? originalEmbed.videoId : '';
  const [drivePlayback, setDrivePlayback] = useState(null);
  const driveEndpoint = driveFileId ? `/api/drive-video/${driveFileId}` : '';
  const activeDrivePlayback = drivePlayback?.fileId === driveFileId && drivePlayback.studentId === effectiveStudentId && drivePlayback.lessonId === activeVideoId ? drivePlayback : null;
  const driveReady = Boolean(driveFileId && activeDrivePlayback?.ready);
  const embed = driveReady ? { ...originalEmbed, type: 'video', embedUrl: driveEndpoint } : originalEmbed;

  useEffect(() => {
    if (!driveEndpoint || viewMode !== 'lecture') return undefined;
    const controller = new AbortController();
    const token = getStoredToken();
    async function authorizePlayback() {
      if (!token) {
        setDrivePlayback({ fileId: driveFileId, studentId: effectiveStudentId, lessonId: activeVideoId, ready: false, message: 'Sign in to use tracked Drive playback.' });
        return;
      }
      try {
        const [response] = await Promise.all([
          fetch(`${driveEndpoint}?lesson=${encodeURIComponent(activeVideoId)}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          }),
          isPreviewMode ? null : hydrateProgressFromCloud(effectiveStudentId).catch(() => null),
        ]);
        const result = await response.json();
        if (controller.signal.aborted) return;
        setDrivePlayback({ fileId: driveFileId, studentId: effectiveStudentId, lessonId: activeVideoId, ready: response.ok, message: response.ok ? '' : result.message });
      } catch {
        if (!controller.signal.aborted) {
          setDrivePlayback({ fileId: driveFileId, studentId: effectiveStudentId, lessonId: activeVideoId, ready: false, message: 'Tracked Drive playback is unavailable on this server.' });
        }
      }
    }
    authorizePlayback();
    return () => controller.abort();
  }, [driveEndpoint, driveFileId, activeVideoId, effectiveStudentId, isPreviewMode, viewMode]);

  const fullscreenRef = useRef(null);
  const videoElRef = useRef(null);
  const cueRefs = useRef({});
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const [currentTime, setCurrentTime] = useState(0);
  const [ccEnabled, setCcEnabled] = useState(true);
  const [sidebarTab, setSidebarTab] = useState('notes');
  const [supportContext, setSupportContext] = useState(null);
  const [doubtDraft, setDoubtDraft] = useState('');
  const [doubtError, setDoubtError] = useState('');
  const [doubtVersion, setDoubtVersion] = useState(0);
  useSupportSync(!isPreviewMode, useCallback(() => setDoubtVersion((value) => value + 1), []));
  const [isSubmittingDoubt, setIsSubmittingDoubt] = useState(false);
  const doubtSubmitLockRef = useRef(false);
  const [faqSearch, setFaqSearch] = useState('');
  const [expandedFaqId, setExpandedFaqId] = useState(null);
  const [activeAssignment, setActiveAssignment] = useState(null);
  const [assignmentDraft, setAssignmentDraft] = useState('');
  const [assignmentFileName, setAssignmentFileName] = useState('');
  const [assignmentFileDataUrl, setAssignmentFileDataUrl] = useState('');
  const [assignmentNotice, setAssignmentNotice] = useState('');
  const [assignmentSubmitting, setAssignmentSubmitting] = useState(false);
  const [assignmentVersion, setAssignmentVersion] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(() =>
    getPreferredPlaybackSpeed(effectiveStudentId)
  );
  const currentTimeRef = useRef(0);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [mobileOutlineOpen, setMobileOutlineOpen] = useState(false);
  const [isDraggingNotepad, setIsDraggingNotepad] = useState(false);
  const [transcriptSearch, setTranscriptSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [seekNotice, setSeekNotice] = useState('');
  const [appendQuoteRequest, setAppendQuoteRequest] = useState(null);
  const [completionModalOpen, setCompletionModalOpen] = useState(false);
  const [certRefreshTick, setCertRefreshTick] = useState(0);
  const [courseExamQuestions, setCourseExamQuestions] = useState([]);
  const durationSecs = 600;

  const resolvedStudentName = getCurrentSession()?.name || 'Student';
  const sessionRole = String(getCurrentSession()?.role || 'student').toLowerCase();
  const isStudentRestricted =
    !isPreviewMode && sessionRole !== 'teacher' && sessionRole !== 'admin';
  const courseBranding = getCourseBrandingConfig(activeCourseId);

  const [pdfSession, setPdfSession] = useState(null);
  const pdfOpenRequest = useRef(0);
  const [pdfCurrentPage, setPdfCurrentPage] = useState(1);
  const [pdfProgressById, setPdfProgressById] = useState({});
  const [earnedBadges, setEarnedBadges] = useState(() =>
    listUserModuleBadges(effectiveStudentId, activeCourseId)
  );
  const [recentEarnedBadge, setRecentEarnedBadge] = useState(null);
  const [videoSyncStatus, setVideoSyncStatus] = useState('idle'); // 'idle' | 'synced' | 'queued'
  const [resumedFromSec, setResumedFromSec] = useState(0);
  const [videoDuration, setVideoDuration] = useState(durationSecs);
  const [isMuted, setIsMuted] = useState(false);
  const [inactivePauseNotice, setInactivePauseNotice] = useState('');
  const [tabSwitchCount, setTabSwitchCount] = useState(0);
  const [securityWarningNotice, setSecurityWarningNotice] = useState('');
  const lastPeriodicSyncRef = useRef(0);
  const lastAllowedTimeRef = useRef(0);
  const isProgrammaticSeekRef = useRef(false);
  const hasResumedItemRef = useRef({});
  const tabInterruptionActiveRef = useRef(false);
  const lastTabSwitchAtRef = useRef(0);
  const playbackSnapshotRef = useRef({
    itemId: '',
    courseId: '',
    currentTime: 0,
    duration: durationSecs,
  });

  useEffect(() => {
    setEarnedBadges(listUserModuleBadges(effectiveStudentId, activeCourseId));
  }, [effectiveStudentId, activeCourseId]);

  const progressContext = { course: activePlaylist, itemChunks, pdfProgressById, materials, studentId: effectiveStudentId };
  const entireCourseCompletionPct = computeCourseProgress(activePlaylist, courseModules, progressMap, progressContext).progressPct;
  const attempts = getCachedQuizAttempts(effectiveStudentId);
  const moduleProgressById = Object.fromEntries(courseModules.map((mod, index) => {
    const previous = courseModules[index - 1];
    const unlock = evaluateModuleUnlock({
      module: mod, prevModule: previous, prevModuleItems: previous?.lectures || [], progressMap, attempts, isPreviewMode,
    });
    return [mod.id, {
      isLocked: !unlock.unlocked, reason: unlock.reason,
      pct: computeModuleProgress(mod, mod.lectures, progressMap, progressContext).progressPct,
    }];
  }));

  const subModuleLocksById = useMemo(() => {
    const lockMap = {};
    courseModules.forEach((mod) => {
      const modLectures = Array.isArray(mod?.lectures) ? mod.lectures : [];
      const modPct = moduleProgressById[mod.id]?.pct || 0;
      modLectures.forEach((lec, lecIdx) => {
        const lid = lec.id || lec._id;
        if (!lid) return;
        lockMap[lid] = evaluateSubModuleLock({
          lesson: lec,
          lessonIndex: lecIdx,
          module: mod,
          moduleLectures: modLectures,
          allModules: courseModules,
          allLectures: items,
          progressMap,
          courseProgressPct: entireCourseCompletionPct,
          moduleProgressPct: modPct,
          pdfProgressById,
          itemChunks,
          materials,
          studentId: effectiveStudentId,
          course: activePlaylist,
          isPreviewMode,
          attempts,
        });
      });
    });
    return lockMap;
  }, [
    courseModules,
    items,
    progressMap,
    moduleProgressById,
    entireCourseCompletionPct,
    pdfProgressById,
    itemChunks,
    materials,
    effectiveStudentId,
    isPreviewMode,
    attempts,
  ]);

  useEffect(() => {
    if (!activeItemId && items.length) {
      setActiveItemId(items[0].id || items[0]._id);
      return;
    }
    if (isPreviewMode || (initialItemId && String(initialItemId) === String(activeItemId))) return;
    if (subModuleLocksById[activeItemId]?.isLocked) {
      const firstUnlocked = items.find((it) => !subModuleLocksById[it.id || it._id]?.isLocked);
      const fallbackId = firstUnlocked?.id || firstUnlocked?._id;
      if (fallbackId && fallbackId !== activeItemId) {
        setActiveItemId(fallbackId);
      }
    }
  }, [activeItemId, initialItemId, subModuleLocksById, items, isPreviewMode]);

  const certificateEligibility = useMemo(() => {
    if (isPreviewMode || !activeCourseId) return null;
    return evaluateCertificateEligibility(effectiveStudentId, activeCourseId);
  }, [isPreviewMode, activeCourseId, effectiveStudentId, progressMap, assignmentVersion, certRefreshTick]);

  useEffect(() => {
    if (isPreviewMode || !activeCourseId) return undefined;
    const refresh = () => setCertRefreshTick((tick) => tick + 1);
    const sync = () => { void hydrateLearningReview({ courseId: activeCourseId }); };
    window.addEventListener('cognira-certificates-updated', refresh);
    window.addEventListener('focus', sync);
    sync();
    return () => {
      window.removeEventListener('cognira-certificates-updated', refresh);
      window.removeEventListener('focus', sync);
    };
  }, [activeCourseId, isPreviewMode]);

  useEffect(() => {
    if (
      isPreviewMode ||
      !activeCourseId ||
      viewMode === 'quiz' ||
      !certificateEligibility?.eligible ||
      !certificateEligibility?.isCourseExamPassed
    ) {
      return;
    }
    issueCertificateIfEligible({
      userId: effectiveStudentId,
      studentName: resolvedStudentName,
      courseId: activeCourseId,
      courseName: activePlaylist?.title || certificateEligibility.courseTitle,
    }).then((res) => {
      if (res?.ok && !res.alreadyIssued) {
        setCertRefreshTick((t) => t + 1);
        if (isCertificateSigned(res.certificate)) setCompletionModalOpen(true);
      }
    });
  }, [
    isPreviewMode,
    activeCourseId,
    viewMode,
    effectiveStudentId,
    certificateEligibility,
    activePlaylist?.title,
    resolvedStudentName,
  ]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsVideoFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const videoActivitySeconds = useRef(0);
  const flushVideoActivity = useCallback((itemId, courseId, urgent = false) => {
    const duration = Math.floor(videoActivitySeconds.current);
    if (duration > 0) {
      videoActivitySeconds.current -= duration;
      recordLearnerActivity({
        studentId: effectiveStudentId, courseId, lessonId: itemId,
        eventType: 'video_watch', durationSeconds: duration,
      });
    }
    if (urgent) queueLearningActivitySync(effectiveStudentId, true);
  }, [effectiveStudentId]);

  const flushVideoSnapshot = useCallback(
    ({ keepalive = false } = {}) => {
      if (isPreviewMode || !effectiveStudentId) return;
      const snap = playbackSnapshotRef.current;
      const targetId = snap?.itemId;
      if (!targetId || targetId !== activeVideoId || !snap.duration) return;
      const { currentTime: pos, duration: dur } = snap;
      flushVideoActivity(targetId, snap.courseId || activeCourseId, keepalive);
      recordLessonVideoPlayback({
        itemId: targetId,
        courseId: snap?.courseId || activeCourseId,
        studentId: effectiveStudentId,
        currentTime: pos,
        duration: dur,
        watchedFrom: null,
        sync: true,
        keepalive,
      }).then((res) => {
        if (res?.syncStatus) setVideoSyncStatus(res.syncStatus);
        setProgressMap(getStudentLessonProgress(effectiveStudentId));
      });
    },
    [isPreviewMode, effectiveStudentId, activeVideoId, activeCourseId, viewMode, embed.embedUrl, flushVideoActivity]
  );

  const resolvedLessonId = activeItem?.id || activeItem?._id;
  const activeLessonLocked = Boolean(subModuleLocksById[resolvedLessonId]?.isLocked);
  useEffect(() => {
    if (!isPreviewMode && effectiveStudentId && activeCourseId && resolvedLessonId && !activeLessonLocked) {
      setLastAccessedLesson(effectiveStudentId, activeCourseId, resolvedLessonId);
    }
  }, [isPreviewMode, effectiveStudentId, activeCourseId, resolvedLessonId, activeLessonLocked]);

  const didApplyInitialActionRef = useRef(false);
  useEffect(() => {
    if (didApplyInitialActionRef.current || !initialActionType) return;
    if (initialActionType === 'assignment' && initialAssignmentId) {
      const assignment = listPracticalAssignments(activeCourseId).find((entry) => entry.id === initialAssignmentId);
      if (!assignment) return;
      didApplyInitialActionRef.current = true;
      setActiveAssignment(assignment);
      setViewMode('assignment');
      return;
    }
    if (!activeItem) return;
    if (initialItemId && String(activeItem.id || activeItem._id) !== String(initialItemId)) return;
    if (subModuleLocksById[activeItem.id || activeItem._id]?.isLocked) return;
    didApplyInitialActionRef.current = true;
    if (initialActionType === 'reading') {
      openPdfReaderForItem(activeItem, initialPdfPage);
    } else if (initialActionType === 'quiz') {
      handleOpenQuiz(activeItem);
    }
  }, [initialActionType, initialItemId, initialPdfPage, initialAssignmentId, activeCourseId, activeItem, assignmentVersion, subModuleLocksById]);

  useEffect(() => {
    let active = true;
    hydratePracticalAssignments().then(() => { if (active) setAssignmentVersion((version) => version + 1); });
    return () => { active = false; };
  }, [effectiveStudentId, activeCourseId]);

  useEffect(() => {
    setCurrentTime(0);
    setResumedFromSec(0);
    lastAllowedTimeRef.current = 0;
    lastPeriodicSyncRef.current = 0;
    videoActivitySeconds.current = 0;
    playbackSnapshotRef.current = {
      itemId: activeVideoId,
      courseId: activeCourseId,
      currentTime: 0,
      duration: 0,
    };
    hasResumedItemRef.current = {};
  }, [activeVideoId, activeCourseId, embed.embedUrl, viewMode]);

  useEffect(() => {
    if (!isStudentRestricted || !effectiveStudentId) return undefined;
    const handleTabInterruption = (reason) => {
      const el = videoElRef.current;
      const wasPlaying = Boolean(el ? !el.paused : isPlayingRef.current);
      if (el && !el.paused) {
        el.pause?.();
      }
      if (wasPlaying) {
        setIsPlaying(false);
        setInactivePauseNotice('Paused — tab/window inactive');
      }
      flushVideoSnapshot({ keepalive: true });

      const nowMs = Date.now();
      if (!tabInterruptionActiveRef.current && nowMs - lastTabSwitchAtRef.current > 1000) {
        tabInterruptionActiveRef.current = true;
        lastTabSwitchAtRef.current = nowMs;
        setTabSwitchCount((c) => c + 1);
        recordLearnerActivity({
          studentId: effectiveStudentId,
          courseId: activeCourseId,
          lessonId: activeVideoId,
          eventType: 'tab_switch',
          durationSeconds: 0,
          metadata: { reason },
        });
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        handleTabInterruption('visibilitychange');
      } else {
        tabInterruptionActiveRef.current = false;
      }
    };
    const onWindowBlur = () => {
      handleTabInterruption('window_blur');
    };
    const onWindowFocus = () => {
      tabInterruptionActiveRef.current = false;
    };
    const onPageHide = () => {
      flushVideoSnapshot({ keepalive: true });
    };
    const onOnline = async () => {
      await flushOfflineQueue().catch(() => null);
      await hydrateProgressFromCloud(effectiveStudentId, { force: true }).catch(() => null);
      setProgressMap(getStudentLessonProgress(effectiveStudentId));
      setVideoSyncStatus('synced');
    };
    const onKeyUp = (e) => {
      if (e.key === 'PrintScreen') {
        setSecurityWarningNotice(
          'Screenshot key detected. OS-level screenshots, external recording devices, and some browser capture methods cannot be completely prevented.'
        );
        setTimeout(() => setSecurityWarningNotice(''), 5000);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    window.addEventListener('online', onOnline);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      flushVideoSnapshot({ keepalive: true });
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isStudentRestricted, effectiveStudentId, activeCourseId, activeVideoId, flushVideoSnapshot]);

  function getSavedVideoPosition() {
    const progress = getStudentLessonProgress(effectiveStudentId)[activeVideoId];
    const resume = getVideoResumeState({
      userId: effectiveStudentId,
      courseId: activeCourseId,
      lectureId: activeVideoId,
    });
    if (progress?.last_position_seconds != null &&
        (progress.position_updated_at || progress.updated_at || '') >= (resume.updatedAt || '')) {
      return Number(progress.last_position_seconds);
    }
    return Number(resume.lastWatchedSeconds || 0);
  }

  function trackEmbeddedPlayback(position, duration, watchedFrom) {
    playbackSnapshotRef.current = {
      itemId: activeVideoId, courseId: activeCourseId, currentTime: position, duration,
    };
    setCurrentTime(Math.floor(position));
    if (isPreviewMode || !effectiveStudentId || !activeVideoId) return;
    const now = Date.now();
    const sync = now - lastPeriodicSyncRef.current >= 15000;
    if (Number.isFinite(watchedFrom)) videoActivitySeconds.current += Math.min(1, Math.max(0, position - watchedFrom));
    if (sync) {
      lastPeriodicSyncRef.current = now;
      flushVideoActivity(activeVideoId, activeCourseId);
    }
    recordLessonVideoPlayback({
      studentId: effectiveStudentId, itemId: activeVideoId, courseId: activeCourseId,
      currentTime: position, duration, watchedFrom, sync,
    }).then((result) => {
      setProgressMap(getStudentLessonProgress(effectiveStudentId));
      if (sync) setVideoSyncStatus(result.syncStatus);
    });
  }

  useEffect(() => {
    const el = videoElRef.current;
    if (isPreviewMode || !el || !activeVideoId || hasResumedItemRef.current[activeVideoId]) return;
    if (el.readyState < 1) return;
    const serverSavedPos = getSavedVideoPosition();
    const dur = Number(el.duration || videoDuration || durationSecs);
    if (serverSavedPos > 0 && serverSavedPos < dur && (el.currentTime || 0) < 2) {
      hasResumedItemRef.current[activeVideoId] = true;
      isProgrammaticSeekRef.current = true;
      lastAllowedTimeRef.current = serverSavedPos;
      el.currentTime = serverSavedPos;
      setCurrentTime(Math.floor(serverSavedPos));
      setResumedFromSec(Math.floor(serverSavedPos));
      setTimeout(() => {
        isProgrammaticSeekRef.current = false;
      }, 100);
    }
  }, [progressMap, activeVideoId, videoDuration, durationSecs]);

  useEffect(() => {
    const DOUBT_KEYS = new Set([
      'cogniraai_doubt_messages',
      'cogniraai_doubt_threads',
      'cognira_doubts',
      'cognira_course_doubts',
    ]);
    const handleStorage = (e) => {
      if (!e || !e.key || DOUBT_KEYS.has(e.key)) {
        setDoubtVersion((v) => v + 1);
      }
    };
    const handleCustom = () => {
      setDoubtVersion((v) => v + 1);
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('cognira:doubts-updated', handleCustom);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('cognira:doubts-updated', handleCustom);
    };
  }, [activeCourseId, effectiveStudentId]);


  useEffect(() => {
    const intervalId = isPlaying
      ? setInterval(() => flushVideoSnapshot({ keepalive: false }), 15_000)
      : null;
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [isPlaying, flushVideoSnapshot]);

  useEffect(() => {
    if (viewMode !== 'lecture' || !hasPlayableVideo) return undefined;
    const onKeyDown = (e) => {
      const activeEl = document.activeElement;
      if (activeEl) {
        const tag = activeEl.tagName?.toUpperCase();
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          activeEl.getAttribute('contenteditable') === 'true' ||
          activeEl.closest?.('[data-testid="floating-notepad-panel"]')
        ) {
          return;
        }
      }
      if (isStudentRestricted && (e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 's') {
        e.preventDefault();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (videoElRef.current) {
          if (videoElRef.current.paused) {
            Promise.resolve(videoElRef.current.play?.()).catch(() => {});
            setIsPlaying(true);
          } else {
            videoElRef.current.pause?.();
            setIsPlaying(false);
          }
        } else {
          setIsPlaying((p) => !p);
        }
      } else if (e.code === 'ArrowLeft' && isPreviewMode) {
        e.preventDefault();
        const nextT = Math.max(0, currentTimeRef.current - 10);
        setCurrentTime(nextT);
        if (videoElRef.current) videoElRef.current.currentTime = nextT;
      } else if (e.code === 'ArrowRight' && isPreviewMode) {
        e.preventDefault();
        const dur = videoElRef.current?.duration || durationSecs;
        const nextT = Math.min(dur, currentTimeRef.current + 10);
        setCurrentTime(nextT);
        if (videoElRef.current) videoElRef.current.currentTime = nextT;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, isPreviewMode, hasPlayableVideo]);

  const handleSelectSpeed = (speed) => {
    const allowedSpeed = [1, 1.25, 1.5, 2].includes(Number(speed)) ? Number(speed) : 1;
    const next = savePreferredPlaybackSpeed(effectiveStudentId, allowedSpeed);
    setPlaybackSpeed(next);
    if (videoElRef.current) {
      videoElRef.current.playbackRate = next;
    }
  };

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

  const [videoNotes, setVideoNotes] = useState([]);
  const [isNotepadFloating, setIsNotepadFloating] = useState(false);

  const refreshVideoNotes = useCallback(() => {
    listVideoNotes(activeVideoId, effectiveStudentId, activeCourseId)
      .then((list) => setVideoNotes(Array.isArray(list) ? list : []))
      .catch(() => setVideoNotes([]));
  }, [activeVideoId, effectiveStudentId, activeCourseId]);

  useEffect(() => {
    refreshVideoNotes();
  }, [refreshVideoNotes]);

  useEffect(() => {
    // Hydrate cached PDF page progress for all course lectures on mount/item load
    if (!effectiveStudentId || items.length === 0) return;
    const aliases = getStudentAliasIds(effectiveStudentId);
    const nextLocal = {};
    items.forEach((lec) => {
      const lid = lec.id || lec._id;
      const lecChunks = itemChunks.filter((c) => c.playlist_item_id === lid);
      const pdfId =
        lecChunks[0]?.document_id ||
        lec.attached_pdf_id ||
        materials[0]?._id ||
        materials[0]?.id ||
        `pdf-${lid}`;
      const totalPages = Math.max(lecChunks.length, materials[0]?.pageCount || 4, 3);
      for (const sid of aliases) {
        const cached = getCachedPdfPageProgress(pdfId, totalPages, sid);
        if (cached?.readPages?.length > 0) {
          const prev = nextLocal[pdfId];
          const pages = Array.from(
            new Set([...(prev?.readPages || []), ...cached.readPages])
          ).sort((a, b) => a - b);
          nextLocal[pdfId] = {
            ...prev,
            ...cached,
            readPages: pages,
            totalPages: Math.max(1, prev?.totalPages || 1, cached.totalPages || 1, pages.length),
          };
        }
      }
    });
    if (Object.keys(nextLocal).length > 0) {
      setPdfProgressById((previous) => {
        const uncached = Object.entries(nextLocal).filter(([id]) => !Object.hasOwn(previous, id));
        return uncached.length ? { ...previous, ...Object.fromEntries(uncached) } : previous;
      });
    }
  }, [effectiveStudentId, items, itemChunks, materials]);

  useEffect(() => {
    const onPdfProgress = (e) => {
      const detail = e?.detail;
      if (!detail?.pdfId || !detail?.progress) return;
      if (detail.studentId && !getStudentAliasIds(effectiveStudentId).has(detail.studentId)) return;
      setPdfProgressById((prev) => ({
        ...prev,
        [detail.pdfId]: detail.progress,
      }));
    };
    window.addEventListener('cognira-pdf-progress-updated', onPdfProgress);
    return () => window.removeEventListener('cognira-pdf-progress-updated', onPdfProgress);
  }, [effectiveStudentId]);

  function getLessonAvailability(item, chunks = []) {
    if (item?.kind === 'quiz' || item?.content_type === 'quiz') {
      return { hasVideo: false, hasDocument: false, hasQuiz: true, isReadingOnly: false };
    }
    const primaryDoc = item?.primary_document || item?.primaryDocument || null;
    const videoUrl = String(item?.video_url || item?.embedUrl || item?.videoUrl || '').trim();
    const hasVideoAsset =
      Array.isArray(item?.assets) &&
      item.assets.some(
        (a) => a?.type === 'video' && String(a?.url || a?.dataUrl || '').trim().length > 0
      );
    const hasVideo = item?.content_type !== 'document' && (Boolean(videoUrl) || hasVideoAsset);

    const hasPrimaryDoc = Boolean(
      primaryDoc &&
        (primaryDoc.pdfUrl || primaryDoc.dataUrl ||
          primaryDoc.url ||
          (Array.isArray(primaryDoc.pages) && primaryDoc.pages.length > 0) ||
          (Array.isArray(primaryDoc.slides) && primaryDoc.slides.length > 0) ||
          String(primaryDoc.text || '').trim().length > 0)
    );
    const hasAttachedPdf = Boolean(
      String(item?.attached_pdf_id || '').trim() ||
        (Array.isArray(item?.attachedPdfs) && item.attachedPdfs.length > 0)
    );
    const hasDocAssets =
      Array.isArray(item?.assets) &&
      item.assets.some(
        (a) =>
          ['pdf', 'ppt', 'docx'].includes(a?.type) &&
          (a?.dataUrl || a?.url || (Array.isArray(a?.slides) && a.slides.length > 0))
      );
    const hasDocument =
      hasPrimaryDoc || hasAttachedPdf || (Array.isArray(chunks) && chunks.length > 0) || hasDocAssets;

    const mcqs =
      Array.isArray(item?.mcqBank) && item.mcqBank.length > 0
        ? item.mcqBank
        : Array.isArray(item?.cached_mcqs) && item.cached_mcqs.length > 0
        ? item.cached_mcqs
        : [];
    const hasQuiz = mcqs.length > 0 || Boolean(String(item?.quizTitle || '').trim());

    return {
      hasVideo,
      hasDocument,
      hasQuiz,
      isReadingOnly: !hasVideo && hasDocument,
    }
  }

  const openPdfReaderForItem = async (item, pageOverride = null, documentOverride = null) => {
    if (!item) return;
    const itemId = item.id || item._id;
    if (!subModuleLocksById[itemId] || subModuleLocksById[itemId].isLocked ||
      !getLessonAvailability(item, itemChunks.filter((chunk) => chunk.playlist_item_id === itemId)).hasDocument) return;
    const request = ++pdfOpenRequest.current;
    setMobileOutlineOpen(false);
    setActiveItemId(itemId);

    const inlineAttachment = item.attachedPdfs?.find((doc) => doc?.pdfUrl || doc?.url || doc?.dataUrl || doc?.pages?.length);
    const primaryDoc = documentOverride || getLessonDocument(item) || inlineAttachment;
    if (primaryDoc) {
      const docType = primaryDoc.type === 'pptx' ? 'ppt' : primaryDoc.type || 'pdf';
      const slidesList =
        Array.isArray(primaryDoc.slides) && primaryDoc.slides.length > 0
          ? primaryDoc.slides
          : Array.isArray(primaryDoc.pages) && primaryDoc.pages.length > 0
          ? primaryDoc.pages.map((p, idx) => ({
              slideNumber: p.pageNumber || idx + 1,
              title: p.headings?.[0] || `${primaryDoc.title || item.title} — Page ${p.pageNumber || idx + 1}`,
              body: p.text || '',
            }))
          : [{ slideNumber: 1, title: primaryDoc.title || item.title, body: primaryDoc.text || 'Read-only in-app document.' }];
      const pagesList =
        Array.isArray(primaryDoc.pages) && primaryDoc.pages.length > 0
          ? primaryDoc.pages.map((p, idx) => ({
              pageNumber: p.pageNumber || idx + 1,
              text: p.text || '',
            }))
          : slidesList.map((s, idx) => ({
              pageNumber: s.slideNumber || idx + 1,
              text: s.body || '',
            }));
      const docId = primaryDoc.id || `doc-${itemId}`;
      const cachedDocProg = getCachedPdfPageProgress(docId, pagesList.length, effectiveStudentId);
      const startPage = Math.max(1, Number(pageOverride || cachedDocProg?.lastPage || 1));
      setPdfSession({
        lessonId: itemId,
        pdfId: docId,
        title: primaryDoc.title || item.title || 'Reference Document',
        assetType: docType,
        pdfUrl: docType === 'pdf' ? primaryDoc.pdfUrl || primaryDoc.dataUrl || primaryDoc.url || '' : '',
        slides: slidesList,
        downloadUrl: primaryDoc.dataUrl || primaryDoc.url || '',
        allowStudentDownload: primaryDoc.downloadOnly === true,
        pages: pagesList,
        chunks: primaryDoc.chunks || itemChunks.filter((chunk) => chunk.playlist_item_id === itemId),
      });
      setPdfCurrentPage(startPage);
      setViewMode('pdf');
      return;
    }

    const chunks = itemChunks.filter((c) => c.playlist_item_id === itemId);
    const preferredPdfId =
      item.attached_pdf_id || item.attachedPdfs?.[0]?.id || chunks[0]?.document_id || `pdf-${itemId}`;
    const mat = materials.find((m) => (m._id || m.id) === preferredPdfId);
    const pdfId = preferredPdfId;

    const attachment = item.attachedPdfs?.find((doc) => (doc.id || doc._id) === pdfId);
    const vaultRecord = await getPdfFromVault(pdfId).catch(() => null);
    if (request !== pdfOpenRequest.current) return;
    const vaultPages = Array.isArray(vaultRecord?.pages) ? vaultRecord.pages : [];

    // Parse [Page N] sections from rawText / extractedText if available
    const parsedRawPages = new Map();
    const rawTextSource = String(
      vaultRecord?.rawText ||
        vaultRecord?.extractedText ||
        mat?.rawText ||
        mat?.extractedText ||
        ''
    ).replace(/\r\n?/g, '\n');
    if (rawTextSource) {
      const pageRegex = /\[Page\s+(\d+)\]\s*\n([\s\S]*?)(?=\n\[Page\s+\d+\]|$)/gi;
      let match;
      while ((match = pageRegex.exec(rawTextSource)) !== null) {
        const pNum = Number(match[1]);
        const body = String(match[2] || '').trim();
        if (pNum >= 1 && body) parsedRawPages.set(pNum, body);
      }
    }

    const totalPages = Math.max(
      Number(vaultRecord?.totalPages || 0),
      vaultPages.length,
      Number(mat?.pageCount || attachment?.totalPages || attachment?.pageCount || 0),
      ...chunks.map((chunk) => Number(chunk.pageEnd || chunk.endPage || chunk.pageNumber || chunk.page_number || 0)),
      parsedRawPages.size,
      1
    );

    // Fallback line-preserving pagination when [Page N] markers are absent or incomplete
    const combinedFallbackText =
      rawTextSource.replace(/\[Page\s+\d+\]\s*\n?/gi, '\n').trim() ||
      chunks
        .map((c) => String(c?.text || c?.preview || '').trim())
        .filter(Boolean)
        .join('\n\n') ||
      (Array.isArray(mat?.topicIndex)
        ? mat.topicIndex
            .map((t) => String(t?.highlightSnippet || '').trim())
            .filter(Boolean)
            .join('\n\n')
        : '');

    const distributedPages = new Map();
    if (combinedFallbackText) {
      const lines = combinedFallbackText.split('\n');
      const totalChars = Math.max(1, combinedFallbackText.length);
      const targetPerPage = Math.max(120, Math.ceil(totalChars / totalPages));
      let cursor = 0;
      for (let p = 1; p <= totalPages && cursor < lines.length; p += 1) {
        const slice = [];
        let acc = 0;
        while (cursor < lines.length) {
          const line = lines[cursor];
          if (slice.length > 0 && acc + line.length > targetPerPage && p < totalPages) {
            break;
          }
          slice.push(line);
          acc += line.length + 1;
          cursor += 1;
        }
        const joined = slice.join('\n').trim();
        if (joined) distributedPages.set(p, joined);
      }
    }

    const pages = Array.from({ length: totalPages }, (_, idx) => {
      const pageNum = idx + 1;
      const vaultPage =
        vaultPages.find((p) => Number(p?.pageNumber) === pageNum) || vaultPages[idx];
      const vaultText =
        typeof vaultPage === 'string' ? vaultPage.trim() : String(vaultPage?.text || '').trim();

      const chunkMatch = chunks.find((c) => {
        const start = Number(c?.pageStart || c?.page_number || 0);
        const end = Number(c?.pageEnd || start || 0);
        return start > 0 && pageNum >= start && pageNum <= end;
      });
      const chunkText = String(chunkMatch?.text || chunkMatch?.preview || '').trim();
      const rawPageText = parsedRawPages.get(pageNum) || '';
      const topicText = String(mat?.topicIndex?.[idx]?.highlightSnippet || '').trim();
      const distributedText = distributedPages.get(pageNum) || '';

      const resolvedText =
        vaultText || rawPageText || chunkText || topicText || distributedText;
      return {
        pageNumber: pageNum,
        text:
          resolvedText ||
          `No extracted text available for Page ${pageNum} of ${mat?.title || item.title}.`,
      };
    });

    const resumePage = pageOverride || getCachedPdfPageProgress(pdfId, pages.length, effectiveStudentId)?.lastPage || 1;
    setPdfSession({
      lessonId: itemId,
      pdfId,
      title: vaultRecord?.title || mat?.title || `${item.title} Reference`,
      pdfUrl: mat?.pdfUrl || mat?.fileUrl || attachment?.pdfUrl || vaultRecord?.pdfUrl || '',
      pages,
      chunks: vaultRecord?.chunks || chunks,
    });
    setPdfCurrentPage(Math.max(1, Number(resumePage) || 1));
    setViewMode('pdf');
  };

  const [quizItem, setQuizItem] = useState(null);
  const [sampledQuizMcqs, setSampledQuizMcqs] = useState([]);

  const handleOpenQuiz = (item) => {
    if (!item) return;
    const iid = item.id || item._id;
    if (!subModuleLocksById[iid] || subModuleLocksById[iid].isLocked ||
      !getLessonContentPresence(item, { itemChunks }).hasQuiz) return;
    pdfOpenRequest.current += 1;
    setMobileOutlineOpen(false);
    const sampled = sampleQuizQuestions({
      userId: effectiveStudentId,
      courseId: activeCourseId,
      moduleId: item.moduleId || null,
      lectureId: iid,
      poolOverride: item.cached_mcqs?.length ? item.cached_mcqs : null,
      useDynamicCount: true,
      divisor: 4,
    });
    const finalSampled =
      sampled.length > 0
        ? sampled
        : sampleSixUniqueLectureMcqs({
            itemId: iid,
            studentId: effectiveStudentId,
            pool: item.cached_mcqs || [],
          });
    setActiveItemId(iid);
    setQuizItem(item);
    setSampledQuizMcqs(finalSampled);
    setViewMode('quiz');
  };

  const transcriptCues = useMemo(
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

  const activeCueId = useMemo(() => {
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
    if (!isPreviewMode) {
      setSeekNotice('Playback seeking is locked for students');
      setTimeout(() => setSeekNotice(''), 2500);
      return;
    }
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

  const activeDocument = getLessonDocument(activeItem);
  const readingId = activeDocument?.id || activeItem?.attached_pdf_id || activeItem?.attachedPdfs?.[0]?.id ||
    activeChunks[0]?.document_id || (activeDocument ? 'doc-' : 'pdf-') + activeVideoId;
  const readingMaterial = materials.find((material) => (material.id || material._id) === readingId);
  const knownPages = activeDocument?.pageCount || activeDocument?.pages?.length ||
    activeDocument?.slides?.length || readingMaterial?.pageCount || activeItem?.attachedPdfs?.[0]?.totalPages ||
    Math.max(0, ...activeChunks.map((chunk) => Number(chunk.pageEnd || chunk.endPage || chunk.pageNumber || chunk.page_number || 0)));
  const reading = pdfProgressById[readingId] || getCachedPdfPageProgress(readingId, knownPages, effectiveStudentId);
  const readingTotal = Math.max(1, knownPages || 0, reading.totalPages || 0);
  const readingPages = new Set((reading.readPages || []).map(Number).filter((page) => page >= 1 && page <= readingTotal)).size;
  const readingComplete = Boolean(progressMap[activeVideoId]?.pdf_completed || readingPages >= readingTotal);
  const autoOpenedReading = useRef('');
  useEffect(() => {
    if (autoOpenedReading.current && autoOpenedReading.current !== activeVideoId) autoOpenedReading.current = '';
    if (isPreviewMode || viewMode !== 'lecture' || activeLessonLocked || !subModuleLocksById[activeVideoId] ||
        !activeAvailability.isReadingOnly || readingComplete || autoOpenedReading.current === activeVideoId) return;
    // An explicitly requested activity wins over automatic opening.
    if (initialActionType && initialItemId === activeVideoId && didApplyInitialActionRef.current) {
      autoOpenedReading.current = activeVideoId;
      return;
    }
    autoOpenedReading.current = activeVideoId;
    void openPdfReaderForItem(activeItem, reading.lastPage);
  }, [activeVideoId, activeAvailability.isReadingOnly, activeLessonLocked, readingComplete, reading.lastPage, viewMode, subModuleLocksById]);

  const renderSharedNotepad = (forceDocked = false) => {
    if (isPreviewMode) return null;
    const fullscreenHost =
      typeof document !== 'undefined'
        ? document.fullscreenElement || (isVideoFullscreen ? fullscreenRef.current : null)
        : null;
    const shouldBeOpen =
      isVideoFullscreen && !forceDocked ? isNotepadFloating : true;

    return (
      <FloatingNotepad
        isOpen={shouldBeOpen}
        onClose={() => setIsNotepadFloating(false)}
        onRequestOpen={() => setIsNotepadFloating(true)}
        currentVideoTime={currentTime}
        formatTime={formatSecs}
        onJumpToTime={(secs) => setCurrentTime(secs)}
        activeVideoTitle={activeItem?.title || 'Lecture'}
        theme={theme}
        userId={effectiveStudentId}
        courseId={activeCourseId}
        lectureId={activeVideoId}
        docked={forceDocked ? true : !isNotepadFloating}
        compactDocked={!forceDocked}
        showTimestampAction={hasPlayableVideo}
        onToggleDocked={forceDocked ? null : () => setIsNotepadFloating((prev) => !prev)}
        fullscreenHostEl={fullscreenHost}
        disableBubbleTrigger={true}
        onDraggingChange={setIsDraggingNotepad}
        appendQuoteRequest={appendQuoteRequest}
        onSavedNote={() => refreshVideoNotes()}
      />
    );
  };

  return (
    <div
      ref={fullscreenRef}
      className="min-h-screen w-full bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col relative"
    >
      <header className="min-h-14 flex-wrap py-2 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#090d16] flex items-center justify-between gap-4 shrink-0">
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
              onClick={() => {
                flushVideoSnapshot({ keepalive: true });
                onBackToDashboard?.();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </button>
          )}
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 truncate">
              {activePlaylist?.title || 'Course Theater'} • Course Progress: {entireCourseCompletionPct}%
            </p>
            <h1 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {activeItem?.code ? `${activeItem.code} • ` : ''}
              {activeItem?.title || 'No lectures available'}
            </h1>
          </div>
        </div>

        {['lecture', 'pdf'].includes(viewMode) && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {!isPreviewMode && certificateEligibility && (
              <details data-testid="three-gate-progress-pill" className="relative">
                <summary className="cursor-pointer rounded-lg bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                  Course progress {entireCourseCompletionPct}%
                </summary>
                <div className="absolute left-0 z-30 mt-2 w-64 max-w-[85vw] space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-lg sm:left-auto sm:right-0 dark:border-slate-700 dark:bg-slate-900">
                  <p>Lessons &amp; reading <strong>{certificateEligibility.passivePercent}%</strong></p>
                  <p>Quizzes &amp; assignments <strong>{certificateEligibility.activePercent}%</strong></p>
                  <p>Final exam <strong>{certificateEligibility.isCourseExamPassed ? 'Passed' : certificateEligibility.isCourseExamUnlocked ? 'Ready' : 'Locked'}</strong></p>
                  <p>{certificateEligibility.summaryText}</p>
                </div>
              </details>
            )}
            {viewMode === 'lecture' && hasPlayableVideo && (
            <button
              type="button"
              onClick={handleToggleStageFullscreen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
              <span>{isVideoFullscreen ? 'Exit Full Mode' : 'Full Video Mode'}</span>
            </button>
            )}
            <button
              type="button"
              onClick={() => { setMobileOutlineOpen(false); setIsSidebarCollapsed((c) => !c); }}
              aria-pressed={isSidebarCollapsed}
              aria-controls="theater-course-outline"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {isSidebarCollapsed ? (
                <PanelRightOpen className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
              ) : (
                <PanelRightClose className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
              )}
              <span>{isSidebarCollapsed ? 'Exit Focus Mode' : 'Focus Mode'}</span>
            </button>
            {!isSidebarCollapsed && <button type="button" aria-expanded={mobileOutlineOpen} aria-controls="theater-course-outline"
              onClick={() => setMobileOutlineOpen(!mobileOutlineOpen)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold lg:hidden dark:border-slate-700">
              Course Outline
            </button>}
          </div>
        )}
      </header>

      {supportContext && <SupportDesk mode="inconsistency" context={supportContext} onClose={() => setSupportContext(null)} />}

      {viewMode === 'notes' && (
        <div className="flex-1 max-w-4xl w-full mx-auto p-4 sm:p-6 space-y-5">
          {renderSharedNotepad(true)}
        </div>
      )}

      {recentEarnedBadge && (
        <div className="max-w-5xl w-full mx-auto px-4 pt-3">
          <BadgeEarnedBanner
            badgeInfo={recentEarnedBadge}
            onDismiss={() => setRecentEarnedBadge(null)}
          />
        </div>
      )}

      {viewMode === 'quiz' && quizItem && !activeLessonLocked && (
        <FullViewQuizArena
          userId={effectiveStudentId}
          courseId={activeCourseId}
          lectureId={quizItem.id || quizItem._id}
          topicTitle={quizItem.title}
          questions={sampledQuizMcqs}
          isPreviewMode={isPreviewMode}
          lockAnswers={resolveLockAnswers({ course: activePlaylist, lesson: quizItem })}
          scoreBands={resolveScoreBands({ course: activePlaylist, lesson: quizItem })}
          userRole={isPreviewMode ? 'teacher' : 'student'}
          onBack={() => setViewMode('lecture')}
          onCompleted={(quizResult) => {
            setProgressMap(getStudentLessonProgress(effectiveStudentId));
            const scorePct = Number(quizResult?.score_percentage ?? 0);
            if (!isPreviewMode && scorePct > 60) {
              const lid = quizItem.id || quizItem._id;
              const ownerMod = courseModules.find((m) =>
                (m.lectures || []).some((l) => (l.id || l._id) === lid)
              );
              const awardRes = evaluateAndAwardModuleBadge({
                userId: effectiveStudentId,
                courseId: activeCourseId,
                courseTitle: activePlaylist?.title || 'Course',
                moduleId: ownerMod?.id || lid,
                moduleTitle: ownerMod?.title || quizItem.title || 'Module',
                lectureId: lid,
                moduleLectureIds: (ownerMod?.lectures || []).map((l) => l.id || l._id),
                scorePercent: scorePct,
                durationSec: Number(quizResult?.time_spent_seconds || 60),
              });
              if (awardRes?.badge) {
                setRecentEarnedBadge(awardRes);
                setEarnedBadges(listUserModuleBadges(effectiveStudentId, activeCourseId));
              }
            }
          }}
        />
      )}

      {viewMode === 'course_exam' && (() => {
        const examCfg = getCourseExamConfig(activeCourseId);
        return (
          <FullViewQuizArena
            userId={effectiveStudentId}
            courseId={activeCourseId}
            lectureId={`course-exam-${activeCourseId}`}
            topicTitle={examCfg.title}
            questions={courseExamQuestions}
            mode="course_exam"
            timeLimitMinutes={examCfg.timeLimitMinutes}
            isPreviewMode={isPreviewMode}
            lockAnswers={resolveLockAnswers({ course: activePlaylist })}
            scoreBands={resolveScoreBands({ course: activePlaylist })}
            userRole={isPreviewMode ? 'teacher' : 'student'}
            fullScreen={true}
            onReportIssue={!isPreviewMode ? (page) => setSupportContext({
              courseId: activeCourseId, courseTitle: activePlaylist?.title, lectureId: pdfSession.lessonId,
              lectureTitle: activeItem?.title, page, surface: 'Document reader',
            }) : undefined}
            onBack={() => setViewMode('lecture')}
            onRetake={() => {
              const rebuilt = buildProportionalCourseExam(activeCourseId);
              setCourseExamQuestions(rebuilt.questions);
            }}
            onCompleted={() => {
              setProgressMap(getStudentLessonProgress(effectiveStudentId));
              setCertRefreshTick((t) => t + 1);
            }}
          />
        );
      })()}

      {viewMode === 'assignment' && activeAssignment && (() => {
        void assignmentVersion;
        const mySub = listAssignmentSubmissions({
          courseId: activeCourseId,
          studentId: effectiveStudentId,
        }).find((s) => s.assignmentId === activeAssignment.id);
        const dueAt = assignmentDueAt(activeAssignment);
        const deadlinePassed = dueAt !== null && Date.now() >= dueAt;

        return (
          <div data-testid="theater-fullview-assignment" className="flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-5">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5">
              <div className="border-b border-slate-800 pb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-400">
                    Hands-On Assignment • {activeAssignment.submissionMode.replace('_', ' ')}
                  </p>
                  <h2 className="text-lg font-extrabold text-slate-100">{activeAssignment.title}</h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {dueAt !== null && (
                    <time className="text-xs text-amber-400" dateTime={new Date(dueAt).toISOString()}>
                      Due {new Date(dueAt).toLocaleString()}
                    </time>
                  )}
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                      mySub?.status === 'graded'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : mySub?.status === 'submitted'
                        ? 'bg-indigo-500/20 text-indigo-300'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {mySub?.status === 'graded'
                      ? 'Graded'
                      : mySub?.status === 'submitted'
                      ? `Submitted • ${new Date(mySub.submittedAt).toLocaleString()}`
                      : 'Not Started'}
                  </span>
                </div>
              </div>

              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                {activeAssignment.prompt}
              </p>

              {activeAssignment.attachmentName && activeAssignment.attachmentDataOrUrl && (
                <a
                  href={activeAssignment.attachmentDataOrUrl}
                  download={activeAssignment.attachmentName}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 text-xs font-bold border border-slate-700"
                >
                  <FileText className="w-4 h-4" />
                  <span>Download Assignment Brief ({activeAssignment.attachmentName})</span>
                </a>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Grading Rubric ({activeAssignment.totalMaxPoints} pts total)
                </h3>
                <div className="space-y-2">
                  {(activeAssignment.rubric || []).map((crit) => {
                    const earned = mySub?.status === 'graded' ? mySub.scoresByCriterion?.[crit.id] : null;
                    return (
                      <div key={crit.id} className="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <p className="font-bold text-slate-100">{crit.criterion}</p>
                          {crit.description && <p className="text-slate-400 text-[11px]">{crit.description}</p>}
                        </div>
                        <span className="font-mono font-bold text-indigo-300 shrink-0">
                          {earned !== null && earned !== undefined ? `${earned} / ${crit.maxPoints}` : `${crit.maxPoints} pts`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {mySub?.status === 'graded' && (
                <div data-testid="assignment-graded-summary" className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-1 text-xs">
                  <p className="font-bold text-emerald-300">
                    Graded Score: {mySub.totalEarned} / {mySub.totalMax} ({mySub.scorePct}%)
                  </p>
                  {mySub.feedback && <p className="text-slate-200">Feedback: {mySub.feedback}</p>}
                </div>
              )}

              <div className="space-y-3 pt-2 border-t border-slate-800">
                {assignmentNotice && (
                  <p className="text-xs text-emerald-400 font-semibold">{assignmentNotice}</p>
                )}
                {activeAssignment.submissionMode === 'file_upload' ? (
                  <input
                    type="file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setAssignmentFileName(f.name);
                        setAssignmentDraft(`file://${f.name}`);
                        const reader = new FileReader();
                        reader.onload = () => setAssignmentFileDataUrl(String(reader.result || ''));
                        reader.readAsDataURL(f);
                      }
                    }}
                    className="text-xs text-slate-300"
                  />
                ) : activeAssignment.submissionMode === 'code_text' ? (
                  <textarea
                    rows={5}
                    value={assignmentDraft}
                    onChange={(e) => setAssignmentDraft(e.target.value)}
                    placeholder="Paste your code or written solution..."
                    className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-100"
                  />
                ) : (
                  <input
                    type="url"
                    value={assignmentDraft}
                    onChange={(e) => setAssignmentDraft(e.target.value)}
                    placeholder="https://github.com/username/repository"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100"
                  />
                )}
                <button
                  type="button"
                  disabled={deadlinePassed || isPreviewMode || assignmentSubmitting}
                  onClick={async () => {
                    const res = submitPracticalAssignment({
                      assignmentId: activeAssignment.id,
                      courseId: activeCourseId,
                      moduleId: activeAssignment.moduleId || null,
                      studentId: effectiveStudentId,
                      studentName: resolvedStudentName,
                      submissionMode: activeAssignment.submissionMode,
                      content: assignmentDraft,
                      fileName: assignmentFileName,
                      fileDataOrUrl: assignmentFileDataUrl || assignmentDraft,
                    });
                    if (!res.ok) {
                      setAssignmentNotice(res.error);
                      return;
                    }
                    recordLearnerActivity({
                      studentId: effectiveStudentId,
                      courseId: activeCourseId,
                      moduleId: activeAssignment.moduleId || '',
                      eventType: 'assignment_submit',
                      durationSeconds: 0,
                      metadata: { assignmentId: activeAssignment.id, title: activeAssignment.title },
                    });
                    setAssignmentSubmitting(true);
                    const synced = await res.sync;
                    setAssignmentSubmitting(false);
                    setAssignmentNotice(synced?.ok ? 'Assignment submitted successfully!'
                      : synced?.error || 'Submission saved locally. Instructor sync is pending.');
                    setAssignmentVersion((v) => v + 1);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                >
                  {deadlinePassed ? 'Deadline Passed' : assignmentSubmitting ? 'Submitting?' : mySub ? 'Resubmit Solution' : 'Submit Assignment'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {(viewMode === 'lecture' || viewMode === 'pdf' || activeLessonLocked) && (
        <div className="flex-1 flex flex-col lg:flex-row w-full max-w-[1600px] mx-auto gap-5 p-4 sm:p-6">
          <div
            className={`${
              isSidebarCollapsed ? 'w-full' : 'w-full lg:w-[70%]'
            } flex min-w-0 flex-col gap-5`}
          >
            {viewMode === 'pdf' && pdfSession && subModuleLocksById[pdfSession.lessonId] &&
              !subModuleLocksById[pdfSession.lessonId].isLocked && (
              <div data-testid="theater-fullview-pdf">
                <PDFReferenceReader
                  embedded
                  previewOnly={isPreviewMode}
                  key={pdfSession.pdfId}
                  pdfId={pdfSession.pdfId}
                  title={pdfSession.title}
                  pdfUrl={pdfSession.pdfUrl || ''}
                  totalPages={pdfSession.pages.length}
                  documentChunks={pdfSession.chunks}
                  conceptIndex={pdfSession.pages.map((p) => ({
                    sectionTitle: `Section ${p.pageNumber}`,
                    pageRef: `Page ${p.pageNumber}`,
                    startPage: p.pageNumber,
                    highlightSnippet: p.text,
                  }))}
                  initialPage={pdfCurrentPage}
                  userId={effectiveStudentId}
                  courseId={activeCourseId}
                  userRole={isPreviewMode ? 'teacher' : 'student'}
                  assetType={pdfSession.assetType || 'pdf'}
                  slides={pdfSession.slides || []}
                  downloadUrl={pdfSession.downloadUrl || ''}
                  allowStudentDownload={pdfSession.allowStudentDownload}
                  downloadOnly={pdfSession.allowStudentDownload}
                  onBack={() => setViewMode('lecture')}
                />
              </div>
            )}
            {viewMode !== 'pdf' && <>
            <div className="rounded-3xl overflow-hidden bg-slate-950 border border-slate-800 shadow-xl relative">
              {!activeItem ? (
                <p role="status" className="p-6 text-sm text-slate-300">Lesson unavailable. Select an available lesson from the course outline.</p>
              ) : activeLessonLocked ? (
                <p role="status" className="p-6 text-sm text-slate-300">{subModuleLocksById[activeVideoId].lockReason || 'This lesson is locked.'}</p>
              ) : activeItem?.kind === 'quiz' || activeItem?.content_type === 'quiz' ? (
                <div className="space-y-3 p-6 text-white">
                  <h2 className="text-xl font-bold">{activeItem.title}</h2>
                  <button
                    type="button"
                    className="rounded-xl bg-indigo-600 px-4 py-2 font-bold disabled:opacity-50"
                    disabled={subModuleLocksById[activeItem.id || activeItem._id]?.isLocked}
                    onClick={() => handleOpenQuiz(activeItem)}
                  >
                    Open quiz
                  </button>
                </div>
              ) : activeAvailability.isReadingOnly ? (
                <section aria-label="Reading lesson" className="space-y-4 bg-white p-5 text-slate-900 dark:bg-slate-900 dark:text-slate-100 sm:p-7">
                  <div className="flex items-center gap-2 text-sm font-semibold text-indigo-700 dark:text-indigo-300">
                    <BookOpen className="size-4" aria-hidden="true" />
                    {readingComplete ? 'Reading complete' : readingPages > 0 ? 'Reading in progress' : 'Reading lesson'}
                    {knownPages > 0 && <span className="font-normal text-slate-600 dark:text-slate-300">{readingPages}/{readingTotal} pages</span>}
                  </div>
                  <h2 className="text-xl font-bold">{activeItem.title}</h2>
                  <div className="flex flex-wrap gap-2">
                    {readingComplete && activeAvailability.hasQuiz && <button type="button" onClick={() => handleOpenQuiz(activeItem)}
                      className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white">Start Quiz</button>}
                    <button type="button" onClick={() => openPdfReaderForItem(activeItem, reading.lastPage)}
                      className="rounded-xl border border-indigo-200 px-4 py-2.5 text-sm font-bold text-indigo-800 dark:border-indigo-800 dark:text-indigo-200">
                      {readingComplete ? (activeDocument?.type && activeDocument.type !== 'pdf' ? 'Review reading' : 'Review PDF') : readingPages > 0 ? 'Resume reading' : 'Open reading'}
                    </button>
                  </div>
                </section>
              ) : driveFileId && !activeDrivePlayback ? (
                <p role="status" className="p-4 text-sm text-slate-300">Connecting to Drive playback?</p>
              ) : embed.type === 'iframe' ? (
                <TrackedVideoEmbed
                  key={`${activeVideoId}:${embed.embedUrl}`}
                  embed={embed}
                  trackingMessage={driveFileId ? activeDrivePlayback?.message : undefined}
                  resumePosition={isPreviewMode ? () => 0 : getSavedVideoPosition}
                  onSample={trackEmbeddedPlayback}
                  lockForwardSeek={isStudentRestricted}
                  title={activeItem?.title || 'Lecture Video'}
                  dragging={isDraggingNotepad}
                  watchPercentage={isPreviewMode ? null : Number(
                    progressMap[activeVideoId]?.watch_percentage ?? progressMap[activeVideoId]?.watched_pct ?? 0
                  )}
                />
              ) : embed.type === 'video' ? (
                <div className="relative bg-black">
                  <video
                    key={`${activeVideoId}:${embed.embedUrl}`}
                    ref={videoElRef}
                    controls={isPreviewMode}
                    controlsList="nodownload noplaybackrate"
                    disablePictureInPicture
                    muted={isMuted}
                    src={embed.embedUrl}
                    onError={driveReady ? () => setDrivePlayback({
                      fileId: driveFileId,
                      studentId: effectiveStudentId,
                      lessonId: activeVideoId,
                      ready: false,
                      message: 'The LMS could not stream this Drive file. Ask your course administrator to check access.',
                    }) : undefined}
                    onContextMenu={(e) => {
                      if (!isPreviewMode) e.preventDefault();
                    }}
                    onLoadedMetadata={(e) => {
                      const el = e.currentTarget;
                      el.playbackRate = playbackSpeed;
                      const bestSavedPos = isPreviewMode ? 0 : getSavedVideoPosition();
                      const dur = Number(el.duration || durationSecs);
                      setVideoDuration(Math.max(1, Math.round(dur)));
                      const targetPos =
                        bestSavedPos > 1
                          ? Math.min(Math.max(0, dur - 3), bestSavedPos)
                          : 0;
                      playbackSnapshotRef.current = {
                        itemId: activeVideoId,
                        courseId: activeCourseId,
                        currentTime: targetPos,
                        duration: 0,
                      };
                      if (targetPos > 0) {
                        hasResumedItemRef.current[activeVideoId] = true;
                        isProgrammaticSeekRef.current = true;
                        lastAllowedTimeRef.current = targetPos;
                        el.currentTime = targetPos;
                        setCurrentTime(Math.floor(targetPos));
                        setResumedFromSec(Math.floor(targetPos));
                        setTimeout(() => {
                          isProgrammaticSeekRef.current = false;
                        }, 100);
                      } else {
                        lastAllowedTimeRef.current = 0;
                        setResumedFromSec(0);
                      }
                    }}
                    onSeeking={(e) => {
                      if (isPreviewMode || isProgrammaticSeekRef.current) return;
                      const el = e.currentTarget;
                      const allowed = lastAllowedTimeRef.current || 0;
                      if (Math.abs((el.currentTime || 0) - allowed) > 1.5) {
                        isProgrammaticSeekRef.current = true;
                        el.currentTime = allowed;
                        setSeekNotice('Playback scrubbing is locked for students');
                        setTimeout(() => setSeekNotice(''), 2500);
                        setTimeout(() => {
                          isProgrammaticSeekRef.current = false;
                        }, 80);
                      }
                    }}
                    onRateChange={(e) => {
                      if (isPreviewMode) return;
                      const el = e.currentTarget;
                      const allowedSpeed = [1, 1.25, 1.5, 2].includes(playbackSpeed)
                        ? playbackSpeed
                        : 1;
                      if (Math.abs((el.playbackRate || 1) - allowedSpeed) > 0.01) {
                        el.playbackRate = allowedSpeed;
                      }
                    }}
                    onPlay={() => {
                      setIsPlaying(true);
                      setInactivePauseNotice('');
                    }}
                    onPause={(e) => {
                      setIsPlaying(false);
                      const el = e.currentTarget;
                      const rawPos = Number(el.currentTime || 0);
                      const dur = Number(el.duration || videoDuration || durationSecs);
                      lastAllowedTimeRef.current = rawPos;
                      playbackSnapshotRef.current = {
                        itemId: activeVideoId,
                        courseId: activeCourseId,
                        currentTime: rawPos,
                        duration: dur,
                      };
                      flushVideoSnapshot();
                    }}
                    onTimeUpdate={(e) => {
                      const el = e.currentTarget;
                      const rawPos = Number(el.currentTime || 0);
                      const previousPosition = playbackSnapshotRef.current.currentTime;
                      const pos = Math.floor(rawPos);
                      const dur = Number(el.duration || videoDuration || durationSecs);
                      if (!isProgrammaticSeekRef.current) {
                        lastAllowedTimeRef.current = rawPos;
                      }
                      setCurrentTime(pos);
                      if (el.paused || el.seeking || (isStudentRestricted && document.hidden)) return;
                      playbackSnapshotRef.current = {
                        itemId: activeVideoId,
                        courseId: activeCourseId,
                        currentTime: rawPos,
                        duration: dur,
                      };
                      const delta = rawPos - previousPosition;
                      if (!isPreviewMode && delta > 0 && delta <= 3) {
                        videoActivitySeconds.current += delta / (el.playbackRate || 1);
                      }
                      if (!isPreviewMode && activeVideoId && pos !== Math.floor(previousPosition)) {
                        const nowMs = Date.now();
                        const shouldSync = nowMs - lastPeriodicSyncRef.current >= 15000;
                        if (shouldSync) lastPeriodicSyncRef.current = nowMs;
                        const prevPct = Number(
                          progressMap[activeVideoId]?.watch_percentage ??
                            progressMap[activeVideoId]?.watched_pct ??
                            0
                        );
                        recordLessonVideoPlayback({
                          itemId: activeVideoId,
                          courseId: activeCourseId,
                          studentId: effectiveStudentId,
                          currentTime: rawPos,
                          duration: dur,
                          sync: shouldSync,
                        }).then((res) => {
                          const nextPct = Number(
                            res?.progress?.watch_percentage ?? res?.progress?.watched_pct ?? 0
                          );
                          if (shouldSync && res?.syncStatus) {
                            setVideoSyncStatus(res.syncStatus);
                            flushVideoActivity(activeVideoId, activeCourseId);
                          }
                          if (shouldSync || nextPct > prevPct) {
                            setProgressMap(getStudentLessonProgress(effectiveStudentId));
                          }
                        });
                      }
                    }}
                    onEnded={(e) => {
                      setIsPlaying(false);
                      const dur = Number(e.currentTarget?.duration || videoDuration || durationSecs);
                      lastAllowedTimeRef.current = dur;
                      playbackSnapshotRef.current = {
                        itemId: activeVideoId,
                        courseId: activeCourseId,
                        currentTime: dur,
                        duration: dur,
                      };
                      recordLessonVideoPlayback({
                        itemId: activeVideoId,
                        courseId: activeCourseId,
                        studentId: effectiveStudentId,
                        currentTime: dur,
                        duration: dur,
                        sync: true,
                      }).then((res) => {
                        if (res?.syncStatus) setVideoSyncStatus(res.syncStatus);
                        setProgressMap(getStudentLessonProgress(effectiveStudentId));
                      });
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
                  {isStudentRestricted && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none select-none absolute top-3 right-3 px-2.5 py-1 rounded-md bg-black/45 text-white/45 font-mono text-[11px] tracking-wide"
                    >
                      {resolvedStudentName} • {effectiveStudentId}
                    </div>
                  )}
                  {isStudentRestricted && courseBranding.apply_to_content && (
                    <div
                      aria-hidden="true"
                      style={{ opacity: courseBranding.opacity }}
                      className={`pointer-events-none select-none absolute flex items-center gap-2 ${
                        courseBranding.watermarkPosition === 'top-left'
                          ? 'top-3 left-3'
                          : courseBranding.watermarkPosition === 'top-right'
                          ? 'top-11 right-3'
                          : courseBranding.watermarkPosition === 'bottom-right'
                          ? 'bottom-16 right-3'
                          : 'inset-0 justify-center'
                      }`}
                    >
                      {courseBranding.logoDataUrl && (
                        <img
                          src={courseBranding.logoDataUrl}
                          alt=""
                          className="h-10 object-contain"
                        />
                      )}
                      {courseBranding.watermarkText && (
                        <span className="font-mono font-extrabold text-sm text-white">
                          {courseBranding.watermarkText}
                        </span>
                      )}
                    </div>
                  )}
                  {inactivePauseNotice && (
                    <div
                      data-testid="tab-inactive-pause-banner"
                      className="px-4 py-2 bg-amber-500/15 border-t border-amber-500/30 text-amber-200 text-xs font-bold flex items-center justify-between gap-2"
                    >
                      <span>{inactivePauseNotice} — Click Play to resume manually.</span>
                      {tabSwitchCount > 0 && (
                        <span className="font-mono text-[11px] text-amber-300">
                          Tab Switches: {tabSwitchCount}
                        </span>
                      )}
                    </div>
                  )}
                  {securityWarningNotice && (
                    <div className="px-4 py-2 bg-rose-500/15 border-t border-rose-500/30 text-rose-200 text-[11px] font-semibold">
                      {securityWarningNotice}
                    </div>
                  )}
                  <div className="px-4 py-3 bg-slate-950/95 border-t border-slate-800 space-y-2.5 text-xs">
                    <div
                      aria-label="Locked playback progress"
                      className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden pointer-events-none select-none"
                    >
                      <div
                        className="h-full bg-indigo-500 transition-[width] duration-200"
                        style={{
                          width: `${Math.min(100, Math.round((currentTime / Math.max(1, videoDuration)) * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        {!isPreviewMode && (
                          <>
                            <button
                              type="button"
                              aria-label={isPlaying ? 'Pause video' : 'Play video'}
                              onClick={() => {
                                const el = videoElRef.current;
                                if (!el) return;
                                if (el.paused) {
                                  Promise.resolve(el.play?.()).catch(() => {});
                                } else {
                                  el.pause?.();
                                }
                              }}
                              className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                            >
                              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                              onClick={() => setIsMuted((m) => !m)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                            >
                              {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                            </button>
                          </>
                        )}
                        <span className="text-slate-300 font-mono">
                          {formatSecs(currentTime)} / {formatSecs(videoDuration)}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-mono text-[11px] font-bold">
                          Watched: {Number(progressMap[activeVideoId]?.watch_percentage ?? progressMap[activeVideoId]?.watched_pct ?? 0)}%
                        </span>
                        {resumedFromSec > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                            Resumed {formatSecs(resumedFromSec)}
                          </span>
                        )}
                        {videoSyncStatus !== 'idle' && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              videoSyncStatus === 'synced'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                            }`}
                          >
                            {videoSyncStatus === 'synced' ? 'Synced' : 'Offline Queued'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {[1, 1.25, 1.5, 2].map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => handleSelectSpeed(spd)}
                            aria-pressed={playbackSpeed === spd}
                            className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold cursor-pointer ${
                              playbackSpeed === spd
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setCcEnabled((c) => !c)}
                          aria-pressed={ccEnabled}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold cursor-pointer ml-1 ${
                            ccEnabled
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <Captions className="w-3.5 h-3.5" />
                          <span>CC</span>
                        </button>
                        {!isPreviewMode && (
                          <button
                            type="button"
                            aria-label="Toggle video fullscreen"
                            onClick={handleToggleStageFullscreen}
                            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {isStudentRestricted && (
                      <p className="text-[10px] text-slate-400">
                        Protected player: OS-level screenshots, external recording devices, and some browser capture methods cannot be completely prevented.
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p role="status" className="bg-white p-6 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  {activeAvailability.hasVideo ? 'This lesson video could not be played.' : 'No content has been published for this lesson yet.'}
                </p>
              )}
            </div>

            {!activeLessonLocked && activeItem && hasPlayableVideo && (
              <div aria-label="Next action" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-900">
                <span className="font-semibold">{activeItem.title}</span>
                <div className="flex flex-wrap items-center gap-2">
                  {(activeItem.kind === 'quiz' || activeItem.content_type === 'quiz') ? (
                    <button type="button" onClick={() => handleOpenQuiz(activeItem)} className="rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white">Start quiz</button>
                  ) : <>
                    {embed.type === 'video' && !isPlaying && <button type="button" onClick={() => {
                      Promise.resolve(videoElRef.current?.play()).catch(() => {});
                    }} className="rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white">
                      {currentTime > 0 ? 'Resume at ' + formatSecs(currentTime) : 'Play lesson'}
                    </button>}
                    {embed.type === 'iframe' && currentTime > 0 && (
                      <span className="text-xs text-slate-600 dark:text-slate-300">Playback position {formatSecs(currentTime)}</span>
                    )}
                    {(activeDocument || activeItem.attached_pdf_id) && <button type="button"
                      onClick={() => openPdfReaderForItem(activeItem)}
                      className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-bold text-indigo-700 dark:border-indigo-800 dark:text-indigo-300">
                      {(progressMap[activeVideoId]?.pdf_completed) ? 'Review reading' : 'Open reading'}
                    </button>}
                    {progressMap[activeVideoId]?.video_completed && getLessonContentPresence(activeItem, { itemChunks }).hasQuiz && (
                      <button type="button" onClick={() => handleOpenQuiz(activeItem)} className="rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white">Start lesson quiz</button>
                    )}
                  </>}
                </div>
              </div>
            )}
            <section aria-label="Lesson study tools" className="min-w-0 space-y-3">
              <div role="group" aria-label="Study tools" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
                {[
                  ['notes', 'My Notes'], ['transcript', 'Transcript'], ['tutor', 'Ask AI Tutor'], ['doubts', 'Ask your instructor'],
                ].filter(([id]) => (id !== 'notes' || !isPreviewMode) && (id !== 'transcript' || hasPlayableVideo))
                  .map(([id, label]) => <button key={id} type="button" aria-pressed={sidebarTab === id}
                    onClick={() => setSidebarTab(id)}
                    className="rounded-lg px-3 py-2 text-xs font-semibold aria-pressed:bg-indigo-100 aria-pressed:text-indigo-900 dark:aria-pressed:bg-indigo-950 dark:aria-pressed:text-indigo-200">{label}</button>)}
              </div>
              <div hidden={sidebarTab !== 'notes' && !isNotepadFloating}>{renderSharedNotepad(false)}</div>
            {sidebarTab === 'tutor' && !activeLessonLocked && (
              <CourseSocraticTutor
                courseTitle={activePlaylist.title}
                lectureTitle={activeItem?.title || 'Lecture'}
                transcriptCues={parseVttToCues(
                  activeItem?.subtitlesVtt || '',
                  activeItem?.transcriptSegments || [],
                  activeItem?.transcriptText || ''
                )}
                pdfChunks={itemChunks.filter(
                  (c) => c.playlist_item_id === activeVideoId
                )}
                isQuizActive={viewMode === 'quiz'}
                onJumpToTime={(secs) => {
                  if (!isPreviewMode) {
                    setSeekNotice('Playback seeking is locked for students');
                    setTimeout(() => setSeekNotice(''), 2500);
                    return;
                  }
                  setCurrentTime(secs);
                  if (videoElRef.current) videoElRef.current.currentTime = secs;
                }}
                onOpenPdfPage={(_, pageNumber) => openPdfReaderForItem(activeItem, pageNumber)}
              />
            )}

            {sidebarTab === 'doubts' && (() => {
              const session = getCurrentSession();
              const resolvedStudentCode =
                session?.studentCode || getStudentCodeForUser(effectiveStudentId) || '';
              const policy = getCourseDoubtPolicy(activeCourseId);
              const messages = listDoubtMessages({
                courseId: activeCourseId,
                studentId: effectiveStudentId,
              });
              const isPausedTemp = policy.status === 'paused_temp';
              const isPermDisabled = policy.status === 'permanently_disabled';
              const isMuted = isStudentMutedInCourse({
                courseId: activeCourseId,
                studentId: effectiveStudentId,
              });
              const isBlocked = isPausedTemp || isPermDisabled || isMuted;
              void doubtVersion;

              return (
                <div
                  data-testid="course-doubt-chat"
                  className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-3xl p-4 space-y-3"
                >
                  <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Course Doubt Chat
                    {!isPreviewMode && <button type="button" className="ml-2 text-xs text-indigo-500 underline"
                      onClick={() => setSupportContext({ courseId: activeCourseId, courseTitle: activePlaylist?.title,
                        lectureId: activeVideoId, lectureTitle: activeItem?.title, timestamp: currentTime, surface: 'Lecture player' })}>
                      Report inconsistency
                    </button>}
                  </h3>
                  {(() => {
                    const faqs = listLectureFaqs({
                      courseId: activeCourseId,
                      lectureId: activeVideoId,
                    }).filter((f) => {
                      const q = faqSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        f.question.toLowerCase().includes(q) ||
                        f.answer.toLowerCase().includes(q)
                      );
                    });
                    if (faqs.length === 0 && !faqSearch) return null;
                    return (
                      <div
                        data-testid="pinned-faqs-accordion"
                        className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            Pinned Lecture FAQs ({faqs.length})
                          </span>
                          <input
                            type="text"
                            value={faqSearch}
                            onChange={(e) => setFaqSearch(e.target.value)}
                            placeholder="Search FAQs..."
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-900 dark:text-slate-100 w-32"
                          />
                        </div>
                        {faqs.map((faq) => {
                          const open = expandedFaqId === faq.id;
                          return (
                            <div
                              key={faq.id}
                              className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => setExpandedFaqId(open ? null : faq.id)}
                                className="w-full px-2.5 py-2 text-left text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <span className="truncate">{faq.question}</span>
                                <span className="text-indigo-600 dark:text-indigo-400 text-[10px]">{open ? '−' : '+'}</span>
                              </button>
                              {open && (
                                <p className="px-2.5 pb-2.5 text-[11px] text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800/80 pt-1.5">
                                  {faq.answer}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                  {isPausedTemp && (
                    <div
                      role="status"
                      className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 font-semibold"
                    >
                      Instructor is temporarily unavailable for doubts
                    </div>
                  )}
                  {isPermDisabled && (
                    <div
                      role="status"
                      className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-semibold"
                    >
                      Doubt chat has been permanently disabled for this course.
                    </div>
                  )}
                  {isMuted && (
                    <div
                      role="status"
                      data-testid="doubt-muted-banner"
                      className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 font-semibold"
                    >
                      Your doubt chat access for this course has been paused by the instructor due to spam.
                    </div>
                  )}
                  <div className="space-y-2 max-h-60 overflow-y-auto">
                    {messages.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Ask your instructor a question about {activePlaylist.title}.
                      </p>
                    ) : (
                      messages.map((m) => (
                        <div
                          key={m.id}
                          className={`p-2.5 rounded-xl text-xs ${
                            m.senderRole === 'teacher'
                              ? 'bg-indigo-500/15 border border-indigo-500/30'
                              : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          <p className="font-bold text-slate-900 dark:text-slate-100">{m.senderName}</p>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5">{m.text}</p>
                        </div>
                      ))
                    )}
                  </div>
                  {doubtError && <p className="text-[11px] text-rose-500 dark:text-rose-400">{doubtError}</p>}
                  <div className="flex gap-2">
                    <input aria-label="Question for your instructor"
                      type="text"
                      disabled={isBlocked}
                      value={doubtDraft}
                      onChange={(e) => setDoubtDraft(e.target.value)}
                      placeholder={isBlocked ? 'Doubt chat unavailable' : 'Type your question...'}
                      className="min-w-0 flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={isBlocked || isSubmittingDoubt}
                      onClick={() => {
                        if (doubtSubmitLockRef.current || isSubmittingDoubt) return;
                        doubtSubmitLockRef.current = true;
                        setIsSubmittingDoubt(true);
                        setDoubtError('');
                        try {
                          const submissionId =
                            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                              ? `dbt-${crypto.randomUUID()}`
                              : `dbt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                          const res = sendDoubtMessage({
                            id: submissionId,
                            courseId: activeCourseId,
                            studentId: effectiveStudentId,
                            studentCode: resolvedStudentCode,
                            studentName: resolvedStudentName,
                            senderRole: 'student',
                            senderName: resolvedStudentName,
                            lectureId: activeVideoId || '',
                            lectureTitle: activeItem?.title || 'Lecture',
                            text: doubtDraft,
                            context: { courseTitle: activePlaylist?.title, timestamp: currentTime, surface: 'Lecture player' },
                          });
                          if (!res.ok) {
                            setDoubtError(res.error);
                            return;
                          }
                          setDoubtDraft('');
                          setDoubtVersion((v) => v + 1);
                        } finally {
                          doubtSubmitLockRef.current = false;
                          setIsSubmittingDoubt(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {isSubmittingDoubt ? 'Sending...' : 'Send'}
                    </button>
                  </div>
                </div>
              );
            })()}

            {sidebarTab === 'transcript' && hasPlayableVideo && (
              <section className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-2xl p-3 sm:p-4 space-y-3 flex-1 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Interactive Transcript</h2>
                  <button
                    type="button"
                    onClick={() => setAutoScroll((a) => !a)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer border ${
                      autoScroll
                        ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    Auto-Scroll {autoScroll ? 'On' : 'Off'}
                  </button>
                </div>

                {seekNotice && (
                  <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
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
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500"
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
                                ? 'bg-indigo-500/20 border-indigo-500/50 text-slate-900 dark:text-white'
                                : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-700 dark:text-slate-300'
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
                                    : 'bg-indigo-500/15 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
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
                              className="opacity-80 group-hover:opacity-100 inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-indigo-600 hover:text-white text-[10px] font-bold text-slate-700 dark:text-slate-200 shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Note</span>
                            </button>
                          </div>
                        );
                      })
                  ) : activeItem?.transcriptText ? (
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
                      {activeItem.transcriptText}
                    </p>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 italic p-3">
                      No transcript available for this lecture yet.
                    </p>
                  )}
                </div>
              </section>
            )}

            </section>
            </>}

            {!isPreviewMode && activeCourseId && (() => {
              void certRefreshTick;
              const earned = listUserCertificates(effectiveStudentId).find(
                (c) => (c.course_id || c.courseId) === activeCourseId && c.status !== 'revoked'
              );
              if (earned) {
                const signed = isCertificateSigned(earned);
                return (
                  <div data-testid={signed ? 'theater-certificate-unlocked' : 'theater-certificate-locked'}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4 text-xs dark:border-slate-700">
                    <p className="font-bold">{signed ? 'Course certificate ready' : 'Course completed. Certificate awaiting teacher sign-off.'}</p>
                    {signed && <button type="button" onClick={() => setCompletionModalOpen(true)}
                      className="rounded-xl bg-emerald-600 px-3.5 py-2 font-bold text-white">View Certificate</button>}
                  </div>
                );
              }

              const elig = certificateEligibility;
              if (!elig || elig.passiveTotalCount + elig.activeTotalCount === 0) return null;
              return (
                <details
                  data-testid="theater-certificate-locked"
                  className="min-w-0 break-words p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <summary className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
                    <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>Certificate requirements</span>
                  </summary>
                  <p className="my-2">{elig.summaryText}</p>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Passive {elig.passiveCompletedCount}/{elig.passiveTotalCount} • Active {elig.activeCompletedCount}/{elig.activeTotalCount}
                  </span>
                </details>
              );
            })()}
          </div>

          {!isSidebarCollapsed && (
          <aside id="theater-course-outline" aria-label="Course outline"
            className={(mobileOutlineOpen ? 'fixed inset-x-3 bottom-3 z-40 max-h-[80dvh] overflow-y-auto shadow-2xl ' : 'hidden ') + 'rounded-2xl lg:sticky lg:top-4 lg:z-auto lg:block lg:w-[30%] lg:self-start lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:shadow-none'}
            onKeyDown={(event) => { if (event.key === 'Escape') setMobileOutlineOpen(false); }}>
            <section className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-2xl p-3 sm:p-4 space-y-3 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold">Course Outline</h2>
                <button type="button" onClick={() => setMobileOutlineOpen(false)} className="rounded-lg px-2 py-1 text-xs font-semibold lg:hidden">Close outline</button>
              </div>

              {items.length === 0 && totalModuleLectures === 0 ? (
                <p className="text-xs text-slate-400">No lectures in this course yet.</p>
              ) : (
                <div className="space-y-3">
                  {courseModules.map((mod) => {
                    const modMeta = moduleProgressById[mod.id] || {
                      isLocked: false,
                      reason: '',
                      pct: 0,
                    };
                    const isLocked = modMeta.isLocked;
                    const folderCompletionPct = isLocked ? 0 : modMeta.pct;
                    const containsActive = mod.lectures?.some((lesson) => (lesson.id || lesson._id) === activeVideoId);
                    const isModExpanded = !isLocked && !(collapsedModuleIds[mod.id] ?? !containsActive);
                    const modAssignments = listPracticalAssignments(activeCourseId).filter(
                      (a) => !a.moduleId || a.moduleId === mod.id
                    );
                    const donutR = 9;
                    const donutCirc = 2 * Math.PI * donutR;
                    const donutDash = (folderCompletionPct / 100) * donutCirc;

                    return (
                      <div
                        key={mod.id}
                        data-testid={`theater-module-folder-${mod.id}`}
                        className="rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800/90 overflow-hidden"
                      >
                        <button
                          type="button"
                          aria-expanded={isModExpanded}
                          disabled={isLocked}
                          onClick={() => {
                            if (isLocked) return;
                            setCollapsedModuleIds((prev) => ({
                              ...prev,
                              [mod.id]: isModExpanded,
                            }));
                          }}
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left bg-slate-100/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800/80 ${
                            isLocked ? 'opacity-65 cursor-not-allowed' : 'hover:bg-slate-200/70 dark:hover:bg-slate-800/70 cursor-pointer'
                          }`}
                        >
                          <span className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate min-w-0">
                            {isLocked ? (
                              <Lock className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                            ) : (
                              <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                            <span className="truncate">
                              {mod.number} {mod.title}
                            </span>
                            <ModuleBadgePill
                              badge={earnedBadges.find(
                                (b) => String(b.moduleId) === String(mod.id)
                              )}
                            />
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

                        {isLocked && (
                          <div
                            data-testid={`module-locked-banner-${mod.id}`}
                            className="px-3.5 py-2 bg-rose-500/10 text-[11px] font-semibold text-rose-300 flex items-center gap-1.5"
                          >
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>{modMeta.reason} • Lectures remain incomplete</span>
                          </div>
                        )}

                        {isModExpanded && (
                          <div className="p-2 space-y-2">
                            {(mod.lectures || []).map((item) => {
                              const itemId = item.id || item._id;
                              const subLock = subModuleLocksById[itemId] || {
                                isLocked: false,
                                lockReason: '',
                              };
                              const isExpanded = !subLock.isLocked && expandedItemId === itemId;
                              const lp = progressMap[itemId] || {};
                              const chunks = itemChunks.filter((c) => c.playlist_item_id === itemId);
                              const primaryDoc = item.primary_document || item.primaryDocument || null;
                              const pdfId =
                                primaryDoc?.id ||
                                item.attached_pdf_id ||
                                chunks[0]?.document_id ||
                                materials[0]?._id ||
                                materials[0]?.id ||
                                `pdf-${itemId}`;
                              const pdfProg = pdfProgressById[pdfId];
                              const totalPdfPages = Math.max(
                                1,
                                Number(
                                  pdfProg?.totalPages ||
                                    primaryDoc?.pageCount ||
                                    primaryDoc?.pages?.length ||
                                    primaryDoc?.slides?.length ||
                                    Math.max(0, ...chunks.map((chunk) => Number(chunk.pageEnd || chunk.endPage || chunk.pageNumber || chunk.page_number || 0))) ||
                                    materials[0]?.pageCount ||
                                    1
                                )
                              );
                              const readPagesArr = Array.isArray(pdfProg?.readPages)
                                ? pdfProg.readPages.map(Number)
                                : [];
                              const readPdfPages = readPagesArr.length;
                              const pdfDone =
                                Boolean(lp.pdf_completed) ||
                                (totalPdfPages > 0 &&
                                  (readPagesArr.includes(totalPdfPages) || readPdfPages >= totalPdfPages));
                              const pdfPct = pdfDone
                                ? 100
                                : Math.min(99, Math.round((readPdfPages / totalPdfPages) * 100));
                              const activeQuizDone = Boolean(lp.active_learning_completed);
                              const videoDone = Boolean(lp.video_completed);
                              const itemNotesCount = itemId === activeVideoId ? videoNotes.length : 0;
                              const { hasVideo, hasDocument, hasQuiz, isReadingOnly } =
                                getLessonAvailability(item, chunks);

                              return (
                                <div
                                  key={itemId}
                                  data-testid={`submodule-card-${itemId}`}
                                  className={`rounded-xl border overflow-hidden transition-colors ${
                                    subLock.isLocked
                                      ? 'bg-slate-100/80 dark:bg-slate-900/50 border-rose-500/30 opacity-75'
                                      : isReadingOnly
                                      ? 'bg-amber-50/40 dark:bg-slate-950/80 border-amber-500/30'
                                      : 'bg-white dark:bg-slate-950/80 border-slate-200 dark:border-slate-800'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    disabled={subLock.isLocked}
                                    title={subLock.isLocked ? subLock.lockReason : item.title}
                                    onClick={() => {
                                      if (subLock.isLocked) {
                                        setSeekNotice(subLock.lockReason);
                                        setTimeout(() => setSeekNotice(''), 2500);
                                        return;
                                      }
                                      pdfOpenRequest.current += 1;
                                      setExpandedItemId(isExpanded ? '' : itemId);
                                      setActiveItemId(itemId);
                                      setMobileOutlineOpen(false);
                                      if (item.kind === 'quiz' || item.content_type === 'quiz') {
                                        handleOpenQuiz(item);
                                      } else {
                                        setViewMode('lecture');
                                      }
                                    }}
                                    className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left ${
                                      subLock.isLocked
                                        ? 'cursor-not-allowed'
                                        : 'hover:bg-slate-100 dark:hover:bg-slate-800/40 cursor-pointer'
                                    }`}
                                  >
                                    <span className="flex items-center gap-1.5 min-w-0">
                                      {subLock.isLocked ? (
                                        <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                      ) : isReadingOnly ? (
                                        <BookOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                      ) : (
                                        <Video className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                      )}
                                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                        {item.code ? `${item.code} ` : ''}
                                        {item.title}
                                      </span>
                                    </span>
                                    <span className="flex items-center gap-1.5 shrink-0">
                                      {isReadingOnly && !subLock.isLocked && (
                                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-[10px] font-bold text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                          Reading Only
                                        </span>
                                      )}
                                      {subLock.isLocked ? (
                                        <span className="px-2 py-0.5 rounded-full bg-rose-500/10 text-[10px] font-bold text-rose-500 dark:text-rose-400">
                                          Locked
                                        </span>
                                      ) : isExpanded ? (
                                        <ChevronDown className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                                      ) : (
                                        <ChevronRight className="w-4 h-4 text-slate-400" />
                                      )}
                                    </span>
                                  </button>

                                  {subLock.isLocked && subLock.lockReason && (
                                    <div
                                      data-testid={`submodule-locked-reason-${itemId}`}
                                      className="px-3 pb-2.5 text-[11px] font-medium text-rose-500 dark:text-rose-400 flex items-center gap-1.5"
                                    >
                                      <Lock className="w-3 h-3 shrink-0" />
                                      <span>{subLock.lockReason}</span>
                                    </div>
                                  )}

                                  {isExpanded && !subLock.isLocked && (
                                    <div className="px-3 pb-3 pt-1.5 space-y-1.5 border-t border-slate-200 dark:border-slate-800/80 text-xs">
                                      {hasVideo && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (subModuleLocksById[itemId]?.isLocked) return;
                                            pdfOpenRequest.current += 1;
                                            setActiveItemId(itemId);
                                            setViewMode('lecture');
                                            setMobileOutlineOpen(false);
                                          }}
                                          className="w-full p-2 rounded-xl bg-indigo-50/70 dark:bg-slate-900 hover:bg-indigo-100/70 dark:hover:bg-slate-800 border border-indigo-200/70 dark:border-indigo-500/30 flex items-center justify-between gap-2 cursor-pointer"
                                        >
                                          <span className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-semibold">
                                            <Video className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                            <span>Lecture Video</span>
                                          </span>
                                          <span className="font-mono text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                                            {Math.round(Number(lp?.watch_percentage ?? lp?.watched_pct ?? (videoDone ? 100 : 0)))}% • {itemNotesCount} Notes
                                          </span>
                                        </button>
                                      )}

                                      {hasDocument && (
                                        <button
                                          type="button"
                                          aria-label="Read PDF / Ref PDF"
                                          onClick={() => openPdfReaderForItem(item)}
                                          className="w-full p-2 rounded-xl bg-amber-50/70 dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-slate-800 border border-amber-200/70 dark:border-amber-500/30 flex items-center justify-between gap-2 cursor-pointer"
                                        >
                                          <span className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-semibold">
                                            <BookOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                            <span>
                                              {item.primary_document
                                                ? `Read ${String(item.primary_document.type || 'PDF').toUpperCase()}`
                                                : 'Read PDF'}
                                            </span>
                                          </span>
                                          <span className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                            {pdfPct}% • {readPdfPages}/{totalPdfPages} Pages
                                          </span>
                                        </button>
                                      )}

                                      {(item.assets || [])
                                        .filter((a) => ['pdf', 'ppt', 'docx'].includes(a.type) && (a.dataUrl || a.url || (a.slides && a.slides.length > 0)))
                                        .map((docAsset) => (
                                          <button
                                            key={docAsset.id}
                                            type="button"
                                            onClick={() => openPdfReaderForItem(item, null, docAsset)}
                                            className="w-full p-2 rounded-xl bg-amber-50/70 dark:bg-slate-900 hover:bg-amber-100/70 dark:hover:bg-slate-800 border border-amber-200/70 dark:border-amber-500/30 flex items-center justify-between gap-2 cursor-pointer"
                                          >
                                            <span className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-semibold">
                                              <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                                              <span>View {docAsset.type.toUpperCase()} ({docAsset.title})</span>
                                            </span>
                                            <span className="font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300">
                                              Read-Only
                                            </span>
                                          </button>
                                        ))}

                                      {hasQuiz && (
                                        <button
                                          type="button"
                                          aria-label="Take a Quiz / Related Test"
                                          onClick={() => handleOpenQuiz(item)}
                                          className="w-full p-2 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                                        >
                                          <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200 font-semibold">
                                            <ClipboardCheck className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                                            <span>Take a Quiz</span>
                                          </span>
                                          <span
                                            className={`text-[11px] font-bold ${
                                              activeQuizDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                                            }`}
                                          >
                                            {activeQuizDone ? 'Mastered (>60%)' : 'Pending'}
                                          </span>
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}

                            {modAssignments.map((asgn) => (
                              <button
                                key={asgn.id}
                                type="button"
                                onClick={() => {
                                  setActiveAssignment(asgn);
                                  setAssignmentDraft('');
                                  setAssignmentFileName('');
                                  setAssignmentFileDataUrl('');
                                  setAssignmentNotice('');
                                  setViewMode('assignment');
                                }}
                                className="w-full px-3 py-2 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
                              >
                                <span className="flex items-center gap-2 font-bold text-indigo-300 truncate">
                                  <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate">{asgn.title}</span>
                                </span>
                                <span className="text-[10px] font-mono text-indigo-400 shrink-0">
                                  Assignment
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {(() => {
                    const examCfg = getCourseExamConfig(activeCourseId);
                    const unlocked =
                      isPreviewMode || Boolean(certificateEligibility?.isCourseExamUnlocked);
                    const passed = Boolean(certificateEligibility?.isCourseExamPassed);

                    return (
                      <div
                        data-testid="student-final-course-exam-card"
                        className="p-4 rounded-2xl bg-gradient-to-r from-indigo-500/15 via-purple-500/10 to-transparent border border-indigo-500/35 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <span aria-hidden="true">🎓</span>
                              <span>Final Course Exam</span>
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                              All Modules (Proportional) • {examCfg.targetCount} MCQs • {examCfg.timeLimitMinutes} Mins • &gt;60% Pass
                            </p>
                          </div>
                          {passed ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                              Passed ({certificateEligibility?.courseExamBestScore || 0}%)
                            </span>
                          ) : !unlocked ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[10px] font-bold shrink-0">
                              <Lock className="w-3 h-3" />
                              Locked
                            </span>
                          ) : null}
                        </div>

                        {unlocked ? (
                        <button
                          type="button"
                          disabled={!unlocked}
                          onClick={() => {
                            const built = buildProportionalCourseExam(activeCourseId);
                            setCourseExamQuestions(built.questions);
                            setViewMode('course_exam');
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-bold cursor-pointer transition-colors"
                        >
                          <Award className="w-3.5 h-3.5" />
                          <span>
                            {passed
                              ? 'Retake Final Course Exam'
                              : unlocked
                                ? 'Start Final Course Exam'
                                : 'Complete ≥75% Passive & 100% Active to Unlock'}
                          </span>
                        </button>
                        ) : <p className="text-xs text-slate-600 dark:text-slate-300">Complete 75% of lessons and reading and all required activities to unlock.</p>}
                      </div>
                    );
                  })()}
                </div>
              )}
            </section>
          </aside>
          )}
        </div>
      )}

      {viewMode === 'lecture' &&
        !isPreviewMode &&
        (isSidebarCollapsed || isVideoFullscreen) &&
        !isNotepadFloating &&
        (() => {
          const triggerBtn = (
            <button
              type="button"
              data-testid="persistent-notes-pill"
              data-unified-notepad-trigger="true"
              onClick={() => setIsNotepadFloating(true)}
              className="fixed bottom-6 right-6 z-[70] pointer-events-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-400/40 text-xs font-bold shadow-xl shadow-indigo-600/30 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Notes</span>
            </button>
          );
          const portalTarget =
            typeof document !== 'undefined'
              ? document.fullscreenElement ||
                (isVideoFullscreen ? fullscreenRef.current : null) ||
                document.body
              : null;
          return portalTarget ? createPortal(triggerBtn, portalTarget) : triggerBtn;
        })()}
      <CourseCompletionModal
        isOpen={completionModalOpen}
        onClose={() => setCompletionModalOpen(false)}
        certificate={listUserCertificates(effectiveStudentId).find(
          (c) => (c.course_id || c.courseId) === activeCourseId && c.status !== 'revoked'
        )}
        initialView="celebration"
        userId={effectiveStudentId}
      />
    </div>
  );
}
