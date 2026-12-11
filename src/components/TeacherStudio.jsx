import CertificateStudio from './CertificateStudio';
import { documentIds } from '../utils/documentReferences.js';
import AssessmentActivityReview, { CertificateSignoffReview } from './AssessmentActivityReview';
import { getLessonDocument, isCertificatePendingSignoff } from '../services/gatingEngine';
import { getCurrentSession } from '../services/authService';
import { hydrateLearningReview } from '../services/learningReviewService';
// src/components/TeacherStudio.jsx
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  UploadCloud,
  FileVideo,
  Sparkles,
  Plus,
  Layers,
  Users,
  Check,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Trash2,
  ShieldAlert,
  Pencil,
  BarChart3,
  X,
  ListVideo,
  Eye,
  Link2,
  Folder,
  FolderPlus,
  ArrowLeft,
  Search,
  Activity, Award, ClipboardCheck, FileText, Inbox, Radar, Library, Megaphone,
} from 'lucide-react';
import BroadcastMessagesPanel from './BroadcastMessagesPanel';
import {
  validateCourseworkFile,
  MAX_ACADEMIC_CHARS,
  validateAcademicText,
  validateDocumentTopicOnce,
} from '../services/aiClient';
import { extractTextFromPdf, extractDocxToHtml } from '../services/pdfExtractor';
import { auditAndPurgeInvalidPdfs } from '../services/pdfVaultService';
import { generateKnowledgeFromChunks } from '../services/mcqGenerator';
import {
  saveCourseMaterial,
  hydrateCourseMaterials,
  saveQuiz,
  saveQuestionBank,
  saveFlashcards,
  getQuestionBankCount,
  deleteDocumentCascade,
  retryDocumentDeletions,
  listQuizzesWithMaterials,
  getCachedQuizzesWithMaterials,
  getCachedMaterials,
  getPublishedQuizAnalytics,
  renameUploadedPdf,

} from '../services/dbClient';
import {
  chunkPdfPages,
  MAX_PDF_BANK_CHARS,
} from '../services/quizEngine';
import {
  listTeacherPlaylists,
  hydratePlaylistsFromCloud,
  createPlaylist,
  addPlaylistItem,
  attachExistingPdfToLecture,
  createMainModule,
  renameMainModule,
  deleteMainModule,
  deleteLectureItem,
  deletePlaylist,
  normalizeCourseModules,
  updateModuleUnlockRule,
  matchesTeacherCourseOwnership,
} from '../services/playlistClient';
import {
  listPracticalAssignments,
  hydratePracticalAssignments,
  PRACTICAL_ASSIGNMENTS_CHANGED,
  listAssignmentSubmissions,
  assignmentDueAt,
  fetchPracticalAssignmentDetail,
  isPracticalAssignmentSynced,
} from '../services/practicalAssignmentService';
import AssignmentBuilderModal from './AssignmentBuilderModal';
import TeacherAssignmentsQueue from './TeacherAssignmentsQueue';
import {
  listCourseAssignments,
  listActiveStudents,
  listEnrollmentRequests,
  approveEnrollmentRequest,
  rejectEnrollmentRequest,
} from '../services/assignmentService';
import {
  listAllCertificates,
  listDoubtThreads,
} from '../services/governanceService';
import DoubtInbox from './DoubtInbox';
import CourseManagementDrawer from './CourseManagementDrawer';
import PublishedContentEditor from './PublishedContentEditor';
import LectureEditorModal from './LectureEditorModal';
import LecturePreviewModal from './LecturePreviewModal';
import VideoUploadModal from './VideoUploadModal';
import CourseStructureTree from './CourseStructureTree';
import EditLessonDrawer from './EditLessonDrawer';
import PublishLessonDrawer from './PublishLessonDrawer';
import MCQStudioModal from './MCQStudioModal';
import CourseExamModal from './CourseExamModal';
import CrushDeleteButton from './CrushDeleteButton';
import { usePaperCrushDelete } from './PaperCrushProvider';

const getEntityId = (obj) => String(obj?.id || obj?._id || '');
const getPlaylistRefId = (obj) =>
  String(obj?.playlist_id || obj?.playlistId || obj?.courseId || '');

const realMaterials = (rows) => rows.filter((row) => getEntityId(row) !== 'mat-btree-adamw-001');
const realQuizzes = (rows) => rows.filter((row) => getEntityId(row) !== 'quiz-btree-adamw-001');
function teacherCatalog() {
  const store = listTeacherPlaylists();
  const items = (store.items || []).filter((item) => !item._isSeed);
  const populated = new Set([...items.map(getPlaylistRefId), ...(store.modules || []).map(getPlaylistRefId)]);
  return { ...store, items, playlists: (store.playlists || []).filter((course) => !course._isSeed || populated.has(getEntityId(course))) };
}

function TeacherEmpty({ icon: Icon, title, action, onAction }) {
  return <div className="col-span-full flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-slate-300 p-4 text-sm dark:border-slate-700">
    <Icon className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
    <p className="flex-1 text-slate-600 dark:text-slate-300">{title}</p>
    {onAction && <button type="button" onClick={onAction} className="rounded-lg px-2 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-slate-800">{action}</button>}
  </div>;
}

export default function TeacherStudio({
  userRole = 'teacher',
  onAiStateUpdate,
}) {
  const isTeacher = userRole === 'teacher' || userRole === 'admin';
  const { commitPreparedCrush } = usePaperCrushDelete();
  const [doubtCourseId, setDoubtCourseId] = useState('');
  const session = getCurrentSession();
  const teacherName = session?.name || 'Instructor';
  const [faqPromoteDraft, setFaqPromoteDraft] = useState(null);
  const [assignmentModalTarget, setAssignmentModalTarget] = useState(null);
  const [, refreshPracticalAssignments] = useState(0);
  useEffect(() => {
    const refresh = () => refreshPracticalAssignments((version) => version + 1);
    window.addEventListener(PRACTICAL_ASSIGNMENTS_CHANGED, refresh);
    window.addEventListener('cognira:doubts-updated', refresh);
    window.addEventListener('storage', refresh);
    const sync = () => { void hydratePracticalAssignments({ publishLocal: true }); };
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    sync();
    return () => {
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
      window.removeEventListener(PRACTICAL_ASSIGNMENTS_CHANGED, refresh);
      window.removeEventListener('cognira:doubts-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  const [nudgedIds, setNudgedIds] = useState([]);
  const [certificateStudioOpen, setCertificateStudioOpen] = useState(false);
  const [teacherCerts, setTeacherCerts] = useState(() => listAllCertificates());

  const [activeTab, setActiveTab] = useState('courses');
  const [coursePanel, setCoursePanel] = useState('content');
  const [queueCourseId, setQueueCourseId] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [courseSearch, setCourseSearch] = useState('');
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [publishTarget, setPublishTarget] = useState(null);
  const [createCourseModalOpen, setCreateCourseModalOpen] = useState(false);
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [newCourseCode, setNewCourseCode] = useState('');
  const [newCourseCoverUrl, setNewCourseCoverUrl] = useState('');

  const [isDragging, setIsDragging] = useState(false);
  const [uploadStage, setUploadStage] = useState('idle');
  const [currentFile, setCurrentFile] = useState(null);
  const [generatedAiResult, setGeneratedAiResult] = useState(null);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [transcriptExcerpt, setTranscriptExcerpt] = useState('');
  const [uploadedFileSummary, setUploadedFileSummary] = useState(null);
  const [pdfStats, setPdfStats] = useState(null);
  const [bankProgress, setBankProgress] = useState(null);
  const [batchStatuses, setBatchStatuses] = useState([]);
  const [persistedQuizzes, setPersistedQuizzes] = useState(() => realQuizzes(getCachedQuizzesWithMaterials()));
  const [materials, setMaterials] = useState(() => realMaterials(getCachedMaterials()));

  const [playlistStore, setPlaylistStore] = useState(teacherCatalog);
  const [assignments, setAssignments] = useState([]);
  const [pendingEnrollmentRequests, setPendingEnrollmentRequests] = useState([]);
  const [activeStudents, setActiveStudents] = useState([]);

  const [addLectureCourseId, setAddLectureCourseId] = useState(null);
  const [addLectureModuleId, setAddLectureModuleId] = useState(null);
  const [lectureCode, setLectureCode] = useState('1.3');
  const [lectureTitle, setLectureTitle] = useState('');
  const [lectureVideoUrl, setLectureVideoUrl] = useState('');
  const [addModuleCourseId, setAddModuleCourseId] = useState(null);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [renamingModuleId, setRenamingModuleId] = useState(null);
  const [renameModuleTitle, setRenameModuleTitle] = useState('');

  const [uploadCourseId, setUploadCourseId] = useState('');
  const [uploadModuleId, setUploadModuleId] = useState('');
  const [uploadLectureId, setUploadLectureId] = useState('');

  const [drawerState, setDrawerState] = useState({
    isOpen: false,
    course: null,
    initialTab: 'enrollment',
  });
  const [editorState, setEditorState] = useState({
    isOpen: false,
    mode: 'quiz',
    course: null,
    courseItems: [],
    quiz: null,
  });
  const [lectureEditorState, setLectureEditorState] = useState({
    isOpen: false,
    lectureId: null,
    lecture: null,
    initialTab: 'details',
  });
  const [lecturePreviewState, setLecturePreviewState] = useState({
    isOpen: false,
    lectureId: null,
    lecture: null,
    initialTab: 'video',
    courseTitle: '',
  });
  const [videoUploadModalState, setVideoUploadModalState] = useState({
    isOpen: false,
    courseId: '',
    modules: [],
    initialModuleId: '',
    initialLectureId: '',
    initialTab: 'upload',
  });
  const [editLessonDrawerState, setEditLessonDrawerState] = useState({
    isOpen: false,
    mode: 'edit',
    courseId: '',
    moduleId: '',
    moduleNumber: '1',
    existingLectureCount: 0,
    lecture: null,
    initialVideoMode: 'link',
  });
  const [mcqStudioState, setMcqStudioState] = useState({
    isOpen: false,
    target: null,
    initialTab: 'manual',
  });
  const [courseExamModalState, setCourseExamModalState] = useState({
    isOpen: false,
    course: null,
  });
  const [analyticsQuizId, setAnalyticsQuizId] = useState(null);
  const [renamingMatId, setRenamingMatId] = useState(null);
  const [renameMatDraft, setRenameMatDraft] = useState('');
  const [linkTargetByMat, setLinkTargetByMat] = useState({});

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [documentDeleteError, setDocumentDeleteError] = useState('');
  const [documentSyncWarning, setDocumentSyncWarning] = useState('');
  const [retryingDocumentSync, setRetryingDocumentSync] = useState(false);

  const [toastMessage, setToastMessage] = useState(null);

  useEffect(() => {
    let active = true;
    auditAndPurgeInvalidPdfs().then((res) => {
      if (!active || !res || res.purged.length === 0) return;
      setMaterials(realMaterials(getCachedMaterials()));
      setToastMessage('Cleaned up incomplete PDF entries. Re-upload to store all pages.');
      setTimeout(() => setToastMessage(null), 4000);
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshWorkspaceData = async () => {
    setPlaylistStore(teacherCatalog());
    setMaterials(realMaterials(getCachedMaterials()));
    const catalog = await hydratePlaylistsFromCloud().catch(() => null);
    await hydrateCourseMaterials((catalog?.playlists || []).map(getEntityId).filter(Boolean));
    setPlaylistStore(teacherCatalog());
    setMaterials(realMaterials(getCachedMaterials()));
    const [qzRes, asgList, stuList, reqList] = await Promise.all([
      listQuizzesWithMaterials().catch(() => null),
      listCourseAssignments().catch(() => []),
      listActiveStudents({ includeDemo: false }).catch(() => []),
      listEnrollmentRequests({ status: 'requested' }).catch(() => []),
    ]);
    if (qzRes?.data) setPersistedQuizzes(realQuizzes(qzRes.data));
    setMaterials(realMaterials(getCachedMaterials()));
    if (Array.isArray(asgList)) setAssignments(asgList);
    if (Array.isArray(stuList)) setActiveStudents(stuList);
    if (Array.isArray(reqList)) {
      const session = getCurrentSession();
      const catPlaylists = teacherCatalog()?.playlists || [];
      setPendingEnrollmentRequests(
        reqList.filter((req) => {
          const course = catPlaylists.find((c) => getEntityId(c) === String(req.courseId || ''));
          return matchesTeacherCourseOwnership(
            course || { teacherId: req.teacherId, instructorEmail: req.instructorEmail },
            session
          );
        })
      );
    }
  };

  useEffect(() => {
    refreshWorkspaceData();
    const onStoreUpdated = () => {
      setPlaylistStore(teacherCatalog());
      setMaterials(realMaterials(getCachedMaterials()));
      setPersistedQuizzes(realQuizzes(getCachedQuizzesWithMaterials()));
    };
    window.addEventListener('cognira-playlist-updated', onStoreUpdated);
    window.addEventListener('focus', refreshWorkspaceData);
    return () => {
      window.removeEventListener('cognira-playlist-updated', onStoreUpdated);
      window.removeEventListener('focus', refreshWorkspaceData);
    };
  }, []);

  const processBatchFiles = async (fileList) => {
    if (!isTeacher) {
      setGuardrailAlert('Forbidden: Only authenticated teachers can upload documents.');
      return;
    }
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const validFiles = [];
    for (const file of files) {
      const validation = validateCourseworkFile(file);
      if (!validation.valid) {
        setGuardrailAlert(`${file.name}: ${validation.reason}`);
        continue;
      }
      validFiles.push(file);
    }
    if (validFiles.length === 0) return;

    setGuardrailAlert(null);
    setBatchStatuses(
      validFiles.map((f, idx) => ({
        id: `batch_${idx}_${f.name}`,
        filename: f.name,
        status: 'Queued',
        detail: 'Waiting...',
      }))
    );

    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      setBatchStatuses((prev) =>
        prev.map((item, idx) =>
          idx === i
            ? { ...item, status: 'Processing', detail: 'Processing (Chunk 1)...' }
            : item
        )
      );
      const outcome = await simulateUpload(file, (chunkNum, totalChunks) => {
        setBatchStatuses((prev) =>
          prev.map((item, idx) =>
            idx === i
              ? {
                  ...item,
                  status: 'Processing',
                  detail: `Processing (Chunk ${chunkNum} / ${totalChunks})...`,
                }
              : item
          )
        );
      });
      setBatchStatuses((prev) =>
        prev.map((item, idx) =>
          idx === i
            ? {
                ...item,
                status: outcome?.ok ? 'Ingested' : 'Rejected',
                detail: outcome?.ok
                  ? outcome.detail
                  : `Rejected: ${outcome?.detail || 'Validation failed'}`,
              }
            : item
        )
      );
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processBatchFiles(e.dataTransfer.files);
    }
  };

  const handleFileSelect = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      processBatchFiles(e.target.files);
      e.target.value = '';
    }
  };

  const normalizeDeleteConfirm = (value) => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  const confirmationLabel = deleteTarget?.fileName || deleteTarget?.title || deleteTarget?.documentId || '';
  const enteredIdentifier = normalizeDeleteConfirm(deleteConfirmText);
  const isDeleteTextMatch = Boolean(enteredIdentifier) &&
    [confirmationLabel, deleteTarget?.title, deleteTarget?.documentId].some((value) =>
      normalizeDeleteConfirm(value) === enteredIdentifier);

  const retryDocumentSync = async () => {
    setRetryingDocumentSync(true);
    try {
      const results = await retryDocumentDeletions(userRole);
      setDocumentSyncWarning(results.find((result) => result.syncError)?.syncError || '');
    } finally {
      setRetryingDocumentSync(false);
    }
  };

  useEffect(() => {
    if (!isTeacher) return;
    retryDocumentSync();
    window.addEventListener('online', retryDocumentSync);
    return () => window.removeEventListener('online', retryDocumentSync);
  }, [isTeacher, userRole]);

  const openDocumentDelete = (target) => {
    setDocumentDeleteError('');
    setDeleteConfirmChecked(false);
    setDeleteConfirmText('');
    setDeleteTarget(target);
  };

  const handleConfirmPermanentDelete = async () => {
    if (deletingRef.current || !deleteTarget || !isTeacher || !deleteConfirmChecked || !isDeleteTextMatch) return;
    deletingRef.current = true;
    setIsDeleting(true);
    setDocumentDeleteError('');
    try {
      const deletion = deleteDocumentCascade({ documentId: deleteTarget.documentId, userRole });
      setPlaylistStore(teacherCatalog());
      setMaterials(realMaterials(getCachedMaterials()));
      setPersistedQuizzes(realQuizzes(getCachedQuizzesWithMaterials()));
      const result = await deletion;
      if (result.status !== 'deleted') throw new Error(result.error || 'Could not delete the document.');

      if (deleteTarget.preparedCrush) commitPreparedCrush(deleteTarget.preparedCrush);
      setDeleteTarget(null);
      if (result.syncError) setDocumentSyncWarning(result.syncError);
      setToastMessage(result.remoteSynced ? 'Document deleted and synced.' : 'Document removed on this device.');
      setTimeout(() => setToastMessage(null), 4000);
    } catch (error) {
      setDocumentDeleteError(error.message || 'Could not delete the document.');
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
  };

  const simulateUpload = async (fileOrName, onChunkProgress = null) => {
    const isFileObj = typeof fileOrName !== 'string';
    const fileName = isFileObj ? fileOrName.name : fileOrName;
    const isPdf = fileName.toLowerCase().endsWith('.pdf');
    const isDocx = fileName.toLowerCase().endsWith('.docx');

    setCurrentFile(fileName);
    setUploadStage('uploading');
    setPdfStats(null);
    setUploadedFileSummary(null);

    let extractedText = transcriptExcerpt;
    let pageCount = 0;
    let pdfBase64 = null;
    let pdfBuffer = null;
    let htmlContent = null;
    let chunks = [];
    let pages = [];

    if (isFileObj && isPdf) {
      try {
        if (typeof fileOrName.arrayBuffer === 'function') {
          pdfBuffer = await fileOrName.arrayBuffer();
        }
        const pdfResult = await extractTextFromPdf(fileOrName, {
          onProgress: ({ label }) => {
            setBatchStatuses((prev) =>
              prev.map((item) =>
                item.filename === fileName ? { ...item, detail: label } : item
              )
            );
          },
        });
        extractedText = pdfResult.text;
        pageCount = pdfResult.pageCount;
        pages = Array.isArray(pdfResult.pages) ? pdfResult.pages : [];
        chunks = pdfResult.chunks || [];
        setPdfStats({ pageCount: pdfResult.pageCount, totalRawChars: pdfResult.totalRawChars });
        setUploadedFileSummary({
          fileName,
          pageCount: pdfResult.pageCount,
          chunkCount: chunks.length,
        });

        const topicCheck = validateDocumentTopicOnce({
          title: fileName,
          extractedText: pdfResult.text,
        });
        if (!topicCheck.valid) {
          setGuardrailAlert(topicCheck.reason);
          setUploadStage('idle');
          return { ok: false, detail: topicCheck.reason };
        }

        if (fileOrName.size <= 4 * 1024 * 1024) {
          pdfBase64 = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(fileOrName);
          });
        }
      } catch {
        setGuardrailAlert('Unable to parse PDF text. Please ensure the PDF is not password-protected.');
        setUploadStage('idle');
        return { ok: false, detail: 'PDF parse error' };
      }
    } else if (isFileObj && isDocx) {
      try {
        const docxResult = await extractDocxToHtml(fileOrName);
        extractedText = docxResult.text;
        htmlContent = docxResult.htmlContent;
        pageCount = docxResult.pageCount;
        pages = Array.isArray(docxResult.pages) ? docxResult.pages : [];
        chunks = docxResult.chunks || [];
        setPdfStats({ pageCount: docxResult.pageCount, totalRawChars: docxResult.extractedChars });
        setUploadedFileSummary({
          fileName,
          pageCount: docxResult.pageCount,
          chunkCount: chunks.length,
        });

        const topicCheck = validateDocumentTopicOnce({
          title: fileName,
          extractedText: docxResult.text,
        });
        if (!topicCheck.valid) {
          setGuardrailAlert(topicCheck.reason);
          setUploadStage('idle');
          return { ok: false, detail: topicCheck.reason };
        }
      } catch {
        setGuardrailAlert('Unable to parse DOCX document. Please ensure the file is a valid .docx archive.');
        setUploadStage('idle');
        return { ok: false, detail: 'DOCX parse error' };
      }
    } else if (transcriptExcerpt) {
      const topicCheck = validateDocumentTopicOnce({
        title: fileName,
        extractedText: transcriptExcerpt,
      });
      if (!topicCheck.valid) {
        setGuardrailAlert(topicCheck.reason);
        setUploadStage('idle');
        return { ok: false, detail: topicCheck.reason };
      }
    }

    if (chunks.length === 0 && !(isFileObj && isPdf)) {
      const sourceText =
        extractedText ||
        `Course material ${fileName} covering core concepts, edge cases, and practice problems.`;
      const pseudoPages = [];
      const sliceSize = Math.max(400, Math.ceil(sourceText.length / 3));
      for (let i = 0; i < sourceText.length; i += sliceSize) {
        pseudoPages.push({
          pageNumber: pseudoPages.length + 1,
          text: sourceText.slice(i, i + sliceSize),
        });
      }
      chunks = chunkPdfPages(pseudoPages, MAX_PDF_BANK_CHARS);
    }

    setUploadStage('processing');

    const titleClean = fileName.replace(/\.[^/.]+$/, '');
    const documentId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `doc-${Date.now()}`;

    const targetCourseId =
      uploadCourseId ||
      getEntityId(playlistStore?.playlists?.[0]) ||
      null;

    const matRes = await saveCourseMaterial({
      documentId,
      title: titleClean,
      subject:
        (playlistStore?.playlists || []).find((p) => getEntityId(p) === String(targetCourseId))?.title ||
        'Course Curriculum',
      sourceType: isPdf ? 'pdf' : isDocx ? 'docx' : 'video',
      pageCount: pageCount || Math.max(1, chunks.length * 2),
      extractedText: (extractedText || fileName).slice(0, MAX_PDF_BANK_CHARS),
      topicIndex: [],
      pdfBase64,
      pdfBuffer,
      htmlContent,
      fileName,
      mimeType: isFileObj
        ? fileOrName.type ||
          (isDocx
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/pdf')
        : 'application/pdf',
      fileSize: isFileObj ? fileOrName.size || 0 : 0,
      uploadedBy: teacherName,
      pages,
      chunks,
      userRole,
      courseId: targetCourseId,
      playlistId: targetCourseId,
      moduleId: uploadModuleId || null,
      lectureId: uploadLectureId || null,
    });
    if (matRes?.data) {
      setMaterials(realMaterials(getCachedMaterials()));
      if (uploadLectureId) {
        await attachExistingPdfToLecture({
          itemId: uploadLectureId,
          material: matRes.data,
          userRole,
        });
      }
    }

    setBankProgress({ batch: 1, totalBatches: Math.max(1, Math.ceil(chunks.length / 3)), count: 0 });
    const knowledge = await generateKnowledgeFromChunks({
      chunks,
      title: titleClean,
      courseId: targetCourseId,
      moduleId: uploadModuleId || null,
      lectureId: uploadLectureId || null,
      pdfId: documentId,
      onProgress: ({ completedChunks, totalChunks, mcqCount }) => {
        onChunkProgress?.(completedChunks, totalChunks);
        setBankProgress({
          batch: Math.max(1, Math.ceil(completedChunks / 3)),
          totalBatches: Math.max(1, Math.ceil(totalChunks / 3)),
          count: mcqCount,
        });
      },
    });

    const topicIndex =
      knowledge.topicIndex.length > 0
        ? knowledge.topicIndex
        : chunks.map((ch, idx) => ({
            sectionTitle: ch.topicHeading || `${titleClean} — Section ${idx + 1}`,
            pageRef: ch.pageRef || `Page ${ch.startPage || idx + 1}`,
            importance: idx === 0 ? 'High' : 'Core',
            keyConcepts: [ch.topicHeading || titleClean],
            highlightSnippet: String(ch.text || '').slice(0, 400),
          }));

    const dedupedBank = knowledge.mcqs;
    const generatedFlashcards = knowledge.flashcards;
    const generatedFlashcardCount = generatedFlashcards.length;

    if (matRes?.data) {
      const materialId = matRes.data.id;
      await saveCourseMaterial({
        ...matRes.data,
        documentId: materialId,
        topicIndex,
        pdfBuffer,
        pdfBase64,
        htmlContent,
        pages,
        chunks,
        userRole,
      });
      await saveQuestionBank(materialId, dedupedBank);
      if (generatedFlashcards.length > 0) {
        await saveFlashcards(generatedFlashcards);
      }
      const quizRes = await saveQuiz({
        materialId,
        title: titleClean,
        difficultyTarget: '5-8/10',
        questions: dedupedBank,
      });
      if (quizRes?.data) {
        setPersistedQuizzes((prev) => [
          { ...quizRes.data, courses_materials: { ...matRes.data, topicIndex } },
          ...prev,
        ]);
      }
      refreshWorkspaceData();
    }

    const result = {
      id: `upl-${Date.now()}`,
      filename: fileName,
      size: isFileObj ? `${(fileOrName.size / (1024 * 1024)).toFixed(2)} MB` : '840 MB',
      duration: pageCount ? `${pageCount} pages` : '42m',
      status: 'Ready',
      dateUploaded: 'Just now',
      isPdf: true,
      topicIndex,
      chapters: [],
      questions: dedupedBank,
      quizzes: [],
    };

    setBankProgress(null);
    setGeneratedAiResult(result);
    setUploadStage('done');
    setMaterials(realMaterials(getCachedMaterials()));
    setToastMessage(
      `${dedupedBank.length} Unique MCQs Stored • Supports ${Math.max(
        1,
        Math.floor(dedupedBank.length / 6)
      )} Non-Repeating 6-Question Tests`
    );
    setTimeout(() => setToastMessage(null), 5000);
    return {
      ok: true,
      detail: `${chunks.length} Chapters • ${dedupedBank.length} MCQs & ${generatedFlashcardCount} Flashcards`,
    };
  };

  const handleCreateCourseSubmit = async (e) => {
    e.preventDefault();
    if (!newCourseTitle.trim()) return;
    const result = await createPlaylist({
      title: newCourseTitle.trim(),
      description: newCourseDesc.trim(),
      courseCode: newCourseCode.trim(),
      coverImageUrl: newCourseCoverUrl.trim(),
      userRole,
    });
    setNewCourseTitle('');
    setNewCourseDesc('');
    setNewCourseCode('');
    setNewCourseCoverUrl('');
    setCreateCourseModalOpen(false);
    setPlaylistStore(teacherCatalog());
    setToastMessage(result.playlist ? `${result.syncStatus === 'synced' ? 'Created course' : 'Saved course locally'} "${result.playlist.title}".` : result.error);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleDeleteCourse = async (course) => {
    const cid = getEntityId(course);
    if (!cid || !isTeacher) return;
    await deletePlaylist({ playlistId: cid, userRole });
    if (selectedCourseId === cid) setSelectedCourseId(null);
    setPlaylistStore(teacherCatalog());
    setToastMessage(`Deleted course "${course.title}".`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const playlists = Array.isArray(playlistStore?.playlists) ? playlistStore.playlists : [];
  const allItems = Array.isArray(playlistStore?.items) ? playlistStore.items : [];
  const standaloneBanks = allItems.filter((lesson) => (lesson.kind === 'quiz' || lesson.content_type === 'quiz') &&
    (lesson.cached_mcqs?.length || lesson.mcqBank?.length));
  const materialIds = new Set(materials.flatMap(documentIds));
  const lessonDocuments = allItems.flatMap((lesson) => {
    const document = getLessonDocument(lesson);
    if (document?.id === `notes-${getEntityId(lesson)}` && !lesson.primary_document && !lesson.primaryDocument) return [];
    return document && !documentIds(document).some((id) => materialIds.has(id)) ? [{ lesson, document }] : [];
  });
  const documentCount = materials.length + lessonDocuments.length;
  const activeStudentById = new Map(activeStudents.map((s) => [s.id, s]));

  const selectedCourse = useMemo(
    () => playlists.find((p) => getEntityId(p) === String(selectedCourseId)) || null,
    [playlists, selectedCourseId]
  );

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter((c) => {
      const haystack = [c.title, c.courseCode, c.description]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [playlists, courseSearch]);

  const effectiveUploadCourseId =
    uploadCourseId || getEntityId(playlists[0]) || '';

  const renderAssignmentList = (records) => records.length > 0 && (
    <section aria-label="Published assignments" className="space-y-2">
      <h3 className="font-bold">Published assignments</h3>
      {records.map((assignment) => {
        const due = assignmentDueAt(assignment);
        const course = playlists.find((entry) => String(entry.id || entry._id) === String(assignment.courseId));
        return (
          <article key={assignment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="min-w-0">
              <h4 className="break-words font-semibold">{assignment.title}</h4>
              <p className="text-xs text-slate-500">
                {course?.title || assignment.courseId} ? {assignment.moduleId ? 'Module assignment' : 'Course assignment'} ? {due ? 'Due ' + new Date(due).toLocaleString() : 'No deadline'}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">
                {isPracticalAssignmentSynced(assignment) ? 'Synced' : 'Saved locally (sync pending)'}
              </p>
              {[24, 72].includes(assignment.dueInHours) && <span className="ml-2 text-xs font-semibold">+{assignment.dueInHours}h</span>}
            </div>
            <button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold"
              onClick={async () => {
                const { detail } = await fetchPracticalAssignmentDetail('assignment', assignment.id);
                if (detail) setAssignmentModalTarget({ courseId: detail.courseId, moduleId: detail.moduleId, moduleTitle: course?.title, assignment: detail });
              }}>
              Edit assignment
            </button>
          </article>
        );
      })}
    </section>
  );

  const materialsActive = activeTab === 'pdfs' || activeTab === 'quizzes';
  const reviewCounts = playlists.reduce((totals, course) => {
    const courseId = getEntityId(course);
    const pending = listAssignmentSubmissions({ courseId }).filter((entry) => entry.status !== 'graded');
    totals.doubts += listDoubtThreads({ courseId }).filter((thread) => (thread.status || 'open') === 'open').length;
    totals.assignments += listPracticalAssignments(courseId).reduce((count, assignment) =>
      count + (assignment.needsReviewCount ?? pending.filter((entry) => entry.assignmentId === assignment.id).length), 0);
    return totals;
  }, { doubts: 0, assignments: 0 });
  const navigation = [
    { label: 'Teach', entries: [
      { id: 'courses', label: 'Courses', icon: Library },
      { id: 'pdfs', label: 'Materials', icon: FileText, active: materialsActive },
    ] },
    { label: 'Review', entries: [
      { id: 'assignments', label: 'Assignments Queue', icon: ClipboardCheck, count: reviewCounts.assignments },
      { id: 'doubts', label: 'Doubt Inbox', icon: Inbox, count: reviewCounts.doubts },
      { id: 'certificates', label: 'Certificates', icon: Award, count: teacherCerts.filter(isCertificatePendingSignoff).length },
    ] },
    { label: 'Monitor', entries: [
      { id: 'radar', label: 'Cohort Radar', icon: Radar },
      { id: 'activity', label: 'Activity Log', icon: Activity },
      { id: 'broadcasts', label: 'Broadcast Messages', icon: Megaphone },
    ] },
  ];
  const viewTitle = materialsActive ? 'Materials' :
    navigation.flatMap((group) => group.entries).find((entry) => entry.id === activeTab)?.label;
  const primaryAction = 'inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700';
  const secondaryAction = 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800';

  function openStudioView(view) {
    setMenuOpen(false);
    setQueueCourseId('');
    if (view === 'certificates') {
      setTeacherCerts(listAllCertificates());
      void hydrateLearningReview().then(() => setTeacherCerts(listAllCertificates()));
    }
    setActiveTab(view);
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[100] max-w-sm w-auto break-words bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-4 py-3 rounded-2xl shadow-xl flex items-center space-x-3 border border-slate-200 dark:border-slate-700"
        >
          <Check className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
          <span className="text-xs font-semibold break-words">{toastMessage}</span>
        </div>
      )}

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[11.5rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)]">
        <aside className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
          <div className="flex items-center justify-between gap-2 px-2 py-1 lg:mb-4">
            <span className="flex items-center gap-2 font-bold"><Library className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />Teacher Studio</span>
            <button type="button" aria-expanded={menuOpen} aria-controls="teacher-studio-nav"
              onClick={() => setMenuOpen((open) => !open)} className={`${secondaryAction} lg:hidden`}>
              {menuOpen ? 'Close menu' : 'Menu'}
            </button>
          </div>
          <nav id="teacher-studio-nav" aria-label="Teacher workspace views"
            className={`${menuOpen ? 'grid' : 'hidden'} gap-4 pt-3 sm:grid-cols-3 lg:grid lg:grid-cols-1 lg:pt-0`}>
            {navigation.map((group) => (
              <div key={group.label} className="min-w-0 space-y-0.5">
                <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{group.label}</p>
                {group.entries.map(({ id, label, icon: Icon, active = id === activeTab, count }) => (
                  <button key={id} type="button" aria-current={active ? 'page' : undefined} aria-label={label}
                    onClick={() => openStudioView(id)}
                    className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-2 text-left text-xs font-semibold focus-visible:outline-2 focus-visible:outline-indigo-600 ${active
                      ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">{label}</span>
                    {count > 0 && <span title={`${count} need attention`} className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 tabular-nums dark:bg-slate-800">{count}</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </aside>

        <section aria-label={viewTitle} className="min-w-0 rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 dark:border-slate-800 sm:px-5">
            <h1 className="text-xl font-extrabold tracking-tight">{viewTitle}</h1>
            {isTeacher && (activeTab === 'courses' || materialsActive) && (
              <button type="button" className={primaryAction}
                onClick={() => activeTab === 'courses' || !playlists.length
                  ? setCreateCourseModalOpen(true) : setPublishTarget({ type: activeTab === 'quizzes' ? 'quiz' : 'document' })}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {activeTab === 'courses' || !playlists.length ? 'New Course' : activeTab === 'quizzes' ? 'Create Quiz' : 'Upload PDF / Notes'}
              </button>
            )}
          </header>
          {materialsActive && (
            <nav aria-label="Material types" className="flex flex-wrap gap-x-4 border-b border-slate-200 px-4 dark:border-slate-800 sm:px-5">
              {[
                { id: 'pdfs', label: 'Uploaded PDFs', count: documentCount },
                { id: 'quizzes', label: 'Published Quiz Banks', count: persistedQuizzes.length + standaloneBanks.length },
              ].map(({ id, label, count }) => (
                <button key={id} type="button" aria-pressed={activeTab === id} onClick={() => setActiveTab(id)}
                  className={`border-b-2 px-1 py-3 text-sm font-semibold ${activeTab === id ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'border-transparent text-slate-600 dark:text-slate-400'}`}>
                  {label} ({count})
                </button>
              ))}
            </nav>
          )}
          {activeTab === 'courses' && (
            <div className="grid min-w-0 md:grid-cols-[12rem_minmax(0,1fr)] 2xl:grid-cols-[15rem_minmax(0,1fr)]">
              <div data-testid="teacher-my-courses-layer1"
                className={`min-w-0 space-y-3 border-slate-200 p-3 dark:border-slate-800 md:block md:border-r ${selectedCourse ? 'hidden' : ''}`}>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input type="search" value={courseSearch} onChange={(event) => setCourseSearch(event.target.value)}
                    aria-label="Search courses" placeholder="Search courses"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-8 pr-2 text-sm dark:border-slate-700 dark:bg-slate-950" />
                </div>
                {filteredCourses.length ? <ul className="space-y-1 md:max-h-[65dvh] md:overflow-y-auto md:overscroll-contain">
                  {filteredCourses.map((course) => {
                    const id = getEntityId(course);
                    const isSelected = selectedCourseId === id;
                    return <li key={id} data-testid={`instructor-course-card-${id}`}>
                      <button type="button" aria-pressed={isSelected} aria-label={`Manage Course: ${course.title}`}
                        onClick={() => { setSelectedCourseId(id); setDoubtCourseId(id); setCoursePanel('content'); }}
                        className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-semibold [overflow-wrap:anywhere] ${isSelected
                          ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'}`}>
                        <Library className="h-4 w-4 shrink-0" aria-hidden="true" />{course.title}
                      </button>
                    </li>;
                  })}
                </ul> : <p className="px-2 py-3 text-sm text-slate-500 dark:text-slate-400">{playlists.length ? 'No courses match your search.' : 'No courses yet.'}</p>}
              </div>
              <div className={`min-w-0 p-4 sm:p-5 ${selectedCourse ? '' : 'hidden md:block'}`}>
                {pendingEnrollmentRequests.length > 0 && (
                  <div
                    data-testid="teacher-pending-enrollment-requests"
                    className="mb-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2.5"
                  >
                    <p className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                      Pending Enrollment Requests ({pendingEnrollmentRequests.length})
                    </p>
                    <div className="space-y-2">
                      {pendingEnrollmentRequests.map((req) => (
                        <div
                          key={req.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-900 dark:text-slate-100">{req.studentName}</span>
                            <span className="text-slate-500 dark:text-slate-400"> ({req.studentEmail}) → </span>
                            <span className="font-semibold text-indigo-600 dark:text-indigo-300">{req.courseTitle}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await approveEnrollmentRequest({
                                  requestId: req.id,
                                  approvedBy: teacherName,
                                  courseId: req.courseId,
                                  studentId: req.studentId,
                                  studentEmail: req.studentEmail,
                                  courseTitle: req.courseTitle,
                                  studentName: req.studentName,
                                });
                                if (!res?.ok) {
                                  setToastMessage(res?.error || 'Could not approve enrollment.');
                                  setTimeout(() => setToastMessage(null), 4500);
                                  return;
                                }
                                setPendingEnrollmentRequests((prev) => prev.filter((r) => r.id !== req.id));
                                setToastMessage(`Approved ${req.studentName} for "${req.courseTitle}".`);
                                setTimeout(() => setToastMessage(null), 3500);
                                refreshWorkspaceData();
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await rejectEnrollmentRequest({
                                  requestId: req.id,
                                  courseId: req.courseId,
                                  studentId: req.studentId,
                                  studentEmail: req.studentEmail,
                                });
                                if (!res?.ok) {
                                  setGuardrailAlert(res?.error || 'Could not reject enrollment.');
                                  return;
                                }
                                setPendingEnrollmentRequests((prev) => prev.filter((r) => r.id !== req.id));
                                refreshWorkspaceData();
                              }}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-semibold cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {!selectedCourse && <TeacherEmpty icon={Library} title={playlists.length ? 'Select a course to manage its content, students, and assignments.' : 'Create a course to start publishing lessons.'} />}
        {activeTab === 'courses' && selectedCourse && (() => {
          const course = selectedCourse;
          const cid = getEntityId(course);
          const courseItems = allItems
            .filter((it) => getPlaylistRefId(it) === cid)
            .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
          const courseAsgs = assignments.filter((a) => String(a.courseId) === cid);
          const enrolledCount = courseAsgs.length;
          const courseModules = normalizeCourseModules(cid, playlistStore).filter((module) => !module.synthetic || module.lectures.length);

          return (
            <div data-testid="teacher-course-manager-layer2" className="space-y-4">
              <button type="button" onClick={() => setSelectedCourseId(null)}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 dark:text-indigo-300 md:hidden">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to My Courses
              </button>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3 [overflow-wrap:anywhere]">
                  {course.coverImageUrl && <img key={course.coverImageUrl} src={course.coverImageUrl} alt="" decoding="async"
                    onError={(event) => { event.currentTarget.hidden = true; }}
                    className="h-12 w-12 shrink-0 rounded-lg object-cover" />}
                  <div className="min-w-0">
                    <h2 className="text-xl font-bold">{course.title}</h2>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      {enrolledCount} {enrolledCount === 1 ? 'student' : 'students'} &middot; {courseItems.length} {courseItems.length === 1 ? 'lesson' : 'lessons'}
                    </p>
                  </div>
                </div>
                {isTeacher && <button type="button" className={secondaryAction}
                  onClick={() => setEditorState({ isOpen: true, mode: 'course', course, courseItems, quiz: null })}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit Course
                </button>}
              </div>
              <nav aria-label="Selected course views" className="flex flex-wrap gap-x-4 border-b border-slate-200 dark:border-slate-800">
                {[
                  { id: 'content', label: 'Content' },
                  { id: 'students', label: 'Students' },
                  { id: 'assignments', label: 'Assignments' },
                ].map(({ id, label }) => (
                  <button key={id} type="button" aria-pressed={coursePanel === id} onClick={() => setCoursePanel(id)}
                    className={`border-b-2 px-1 py-2 text-sm font-semibold ${coursePanel === id ? 'border-indigo-600 text-indigo-700 dark:text-indigo-300' : 'border-transparent text-slate-600 dark:text-slate-400'}`}>
                    {label}
                  </button>
                ))}
              </nav>
              {coursePanel === 'assignments' && <section className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {isTeacher && <button type="button" className={primaryAction}
                    onClick={() => setAssignmentModalTarget({ courseId: cid, moduleId: null, moduleTitle: course.title })}>
                    <ClipboardCheck className="h-4 w-4" aria-hidden="true" />Add Course Assignment
                  </button>}
                  <button type="button" className={secondaryAction}
                    onClick={() => { setQueueCourseId(cid); setActiveTab('assignments'); }}>Open course queue</button>
                </div>
                {listPracticalAssignments(cid).length ? renderAssignmentList(listPracticalAssignments(cid)) :
                  <p className="text-sm text-slate-500 dark:text-slate-400">No assignments published for this course.</p>}
              </section>}
              {coursePanel === 'content' && <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold">Modules</h3>
                {isTeacher && <button type="button" className={primaryAction}
                  onClick={() => setPublishTarget({ courseId: cid, type: 'video' })}>
                  <Plus className="h-4 w-4" aria-hidden="true" />Add lesson
                </button>}
              </div>
              <div
                key={cid}
                data-testid={`unified-course-card-${cid}`}
                className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
              >
                <CourseStructureTree
                  course={course}
                  modules={courseModules}
                  courseItems={courseItems}
                  isTeacher={isTeacher}
                  onRenameModule={async (moduleId, nextTitle) => {
                    await renameMainModule({ moduleId, title: nextTitle, userRole });
                    setPlaylistStore(teacherCatalog());
                    setToastMessage(`Renamed module to "${nextTitle}".`);
                    setTimeout(() => setToastMessage(null), 4000);
                  }}
                  onUpdateCourseCompletion={async (playlistId, pct) => {
                    await updatePlaylistDetails({
                      playlistId,
                      requiredCompletionPercentage: pct,
                      userRole,
                    });
                    setPlaylistStore(teacherCatalog());
                  }}
                  onUpdateUnlockRule={async (moduleId, ruleType, customValue) => {
                    if (ruleType === 'required_pct') {
                      await updateModuleUnlockRule({
                        moduleId,
                        requiredCompletionPercentage: customValue,
                        userRole,
                      });
                      setPlaylistStore(teacherCatalog());
                      return;
                    }
                    const unlockRule =
                      ruleType === 'mastery'
                        ? { type: 'mastery', minScorePercent: 60 }
                        : ruleType === 'date'
                        ? {
                            type: 'date',
                            unlockAt: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
                          }
                        : ruleType === 'date_value'
                        ? { type: 'date', unlockAt: customValue }
                        : { type: 'none' };
                    await updateModuleUnlockRule({ moduleId, unlockRule, userRole });
                    setPlaylistStore(teacherCatalog());
                  }}
                  onDeleteModule={async (mod) => {
                    await deleteMainModule({ moduleId: mod.id, userRole });
                    setPlaylistStore(teacherCatalog());
                    setToastMessage(`Deleted module "${mod.title}".`);
                    setTimeout(() => setToastMessage(null), 4000);
                  }}
                  onOpenAddVideo={(mod) =>
                    setVideoUploadModalState({
                      isOpen: true,
                      courseId: cid,
                      modules: courseModules,
                      initialModuleId: mod.id,
                      initialLectureId: '',
                      initialTab: 'upload',
                    })
                  }
                  onOpenAddSubLecture={(mod) =>
                    setPublishTarget({ courseId: cid, moduleId: mod.id, type: 'video' })
                  }
                  onOpenAddAssignment={(mod) =>
                    setAssignmentModalTarget({
                      courseId: cid,
                      moduleId: mod.id,
                      moduleTitle: mod.title,
                    })
                  }
                  onOpenUploadPdf={(mod) =>
                    setPublishTarget({ courseId: cid, moduleId: mod.id, type: 'document' })
                  }
                  onOpenPreviewLesson={(it) =>
                    setLecturePreviewState({
                      isOpen: true,
                      lectureId: getEntityId(it),
                      lecture: it,
                      initialTab: 'video',
                      courseTitle: course.title,
                    })
                  }
                  onOpenEditLesson={(it, mod, videoMode = 'link') =>
                    it.kind === 'quiz' || it.content_type === 'quiz'
                      ? setPublishTarget({ courseId: cid, moduleId: mod.id, type: 'quiz', lesson: it })
                      : setEditLessonDrawerState({
                      isOpen: true,
                      mode: 'edit',
                      courseId: cid,
                      moduleId: mod.id,
                      moduleNumber: mod.number || '1',
                      existingLectureCount: (mod.lectures || []).length,
                      lecture: it,
                      initialVideoMode: videoMode,
                    })
                  }
                  onOpenLessonNotes={(it) =>
                    setLectureEditorState({
                      isOpen: true,
                      lectureId: getEntityId(it),
                      lecture: it,
                      initialTab: 'notes',
                    })
                  }
                  onOpenLessonMcqs={(it) =>
                    setMcqStudioState({
                      isOpen: true,
                      target: {
                        kind: 'lecture',
                        id: getEntityId(it),
                        lecture: it,
                        title: it.title,
                      },
                      initialTab: 'manual',
                    })
                  }
                  onOpenPreviewMcqs={(it) =>
                    setMcqStudioState({
                      isOpen: true,
                      target: {
                        kind: 'lecture',
                        id: getEntityId(it),
                        lecture: it,
                        title: it.title,
                      },
                      initialTab: 'preview',
                    })
                  }
                  onOpenCreateModuleQuiz={(mod) =>
                    setMcqStudioState({
                      isOpen: true,
                      target: {
                        kind: 'module',
                        courseId: cid,
                        moduleId: mod.id,
                        moduleTitle: mod.title,
                        title: `${mod.title} Quiz`,
                      },
                      initialTab: 'manual',
                    })
                  }
                  onOpenCourseExam={(c) =>
                    setCourseExamModalState({
                      isOpen: true,
                      course: c,
                    })
                  }
                  onDeleteLesson={async (it) => {
                    await deleteLectureItem({ itemId: getEntityId(it), userRole });
                    setPlaylistStore(teacherCatalog());
                    setToastMessage(`Deleted lesson "${it.title}".`);
                    setTimeout(() => setToastMessage(null), 4000);
                  }}
                  onAddModule={async (targetCourseId, titleText) => {
                    await createMainModule({
                      playlistId: targetCourseId,
                      title: titleText,
                      userRole,
                    });
                    setPlaylistStore(teacherCatalog());
                    setToastMessage(`Added Main Module "${titleText}".`);
                    setTimeout(() => setToastMessage(null), 4000);
                  }}
                />

              </div>
              {isTeacher && <button type="button"
                onClick={() => { if (window.confirm(`Delete "${course.title}" and its course content?`)) void handleDeleteCourse(course); }}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950">
                <Trash2 className="h-4 w-4" aria-hidden="true" />Delete course
              </button>}
              </>}
              {coursePanel === 'students' && <section className="space-y-3" aria-label="Course enrollment">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={primaryAction} onClick={() => setDrawerState({ isOpen: true, course, initialTab: 'enrollment' })}>
                    <Users className="h-4 w-4" aria-hidden="true" />Manage Students
                  </button>
                  <button type="button" className={secondaryAction} onClick={() => setDrawerState({ isOpen: true, course, initialTab: 'progress' })}>
                    <BarChart3 className="h-4 w-4" aria-hidden="true" />Completion Analytics
                  </button>
                </div>
                {courseAsgs.length ? (
                  <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {courseAsgs.map((enrollment) => {
                      const learner = activeStudentById.get(enrollment.studentId);
                      return <li key={enrollment.id || enrollment.studentId} className="px-3 py-2.5 text-sm [overflow-wrap:anywhere]">
                        <p className="font-semibold">{learner?.name || enrollment.studentId}</p>
                        {learner?.email && <p className="text-xs text-slate-500 dark:text-slate-400">{learner.email}</p>}
                      </li>;
                    })}
                  </ul>
                ) : <p className="text-sm text-slate-500 dark:text-slate-400">No students enrolled in this course.</p>}
              </section>}
            </div>
          );
        })()}
              </div>
            </div>
          )}
          {activeTab !== 'courses' && <div className="min-w-0 p-4 sm:p-5">

        {/* TAB 2: Published Quiz Banks */}
        {activeTab === 'quizzes' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {standaloneBanks.map((lesson) => <article key={getEntityId(lesson)} className="space-y-2 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
              <h4 className="font-bold">{lesson.title}</h4>
              <p className="text-xs text-slate-500">{playlists.find((course) => getEntityId(course) === getPlaylistRefId(lesson))?.title} ? {(lesson.cached_mcqs?.length || lesson.mcqBank?.length)} questions</p>
              <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
                onClick={() => setPublishTarget({ type: 'quiz', courseId: getPlaylistRefId(lesson), moduleId: lesson.moduleId, lesson })}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit quiz
              </button>
            </article>)}
            {persistedQuizzes.length === 0 ? (
              standaloneBanks.length === 0 && <TeacherEmpty icon={BrainCircuit} title="No published quiz banks." action={playlists.length ? 'Create quiz' : 'Create course'}
                onAction={isTeacher ? () => playlists.length ? setPublishTarget({ type: 'quiz' }) : setCreateCourseModalOpen(true) : undefined} />
            ) : (
              persistedQuizzes.map((qz) => {
                const matId = qz.materialId || qz.material_id;
                const matTitle = qz.courses_materials?.title || qz.title || 'Course Assessment';
                const bankCount = getQuestionBankCount(matId) || qz.questions_json?.length || 0;
                const nonRepeatingTests = Math.floor(bankCount / 6);
                const showStats = analyticsQuizId === qz.id;
                const stats = showStats
                  ? getPublishedQuizAnalytics({ materialId: matId, quizId: qz.id })
                  : null;

                return (
                  <div
                    key={qz.id}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {matTitle}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {bankCount} Unique MCQs Stored • Supports {nonRepeatingTests} Non-Repeating 6-Question Test{nonRepeatingTests > 1 ? 's' : ''}
                        </p>
                      </div>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                        Published
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          setEditorState({
                            isOpen: true,
                            mode: 'quiz',
                            course: null,
                            courseItems: [],
                            quiz: qz,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Review &amp; Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setAnalyticsQuizId((prev) => (prev === qz.id ? null : qz.id))
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Analytics</span>
                      </button>

                      {isTeacher && (
                        <CrushDeleteButton
                          prepareOnly
                          previewTitle={matTitle}
                          onPrepare={(prepared) => {
                            openDocumentDelete({
                              documentId: matId,
                              title: matTitle,
                              preparedCrush: prepared,
                            });
                          }}
                          aria-label="Delete PDF and indexed chunks"
                          title="Delete PDF & indexed chunks"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer ml-auto"
                        >
                          <Trash2 className="w-4 h-4" />
                        </CrushDeleteButton>
                      )}
                    </div>

                    {showStats && stats && (
                      <div className="p-3.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <p className="text-[10px] uppercase text-slate-400 font-bold">Attempts</p>
                          <p className="font-extrabold text-slate-900 dark:text-slate-100">
                            {stats.totalAttempts}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-slate-400 font-bold">Avg Score</p>
                          <p className="font-extrabold text-indigo-500">
                            {stats.averageScore !== null ? `${stats.averageScore}%` : '--'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] uppercase text-slate-400 font-bold">&gt;60% Pass</p>
                          <p className="font-extrabold text-emerald-500">
                            {stats.passRatePct !== null ? `${stats.passRatePct}%` : '--'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 3: Uploaded PDFs Library */}
        {activeTab === 'pdfs' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Course documents ({documentCount})
              </p>
              <button
                type="button"
                onClick={async () => {
                  const res = await auditAndPurgeInvalidPdfs();
                  refreshWorkspaceData();
                  if (res.purged.length > 0) {
                    setToastMessage(
                      `Cleaned up ${res.purged.length} incomplete PDF ${
                        res.purged.length === 1 ? 'entry' : 'entries'
                      }. Re-upload to store all pages.`
                    );
                  } else {
                    setToastMessage('All stored PDFs verified complete.');
                  }
                  setTimeout(() => setToastMessage(null), 4000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                <span>Clean Up Broken PDFs</span>
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {lessonDocuments.map(({ lesson, document }) => {
                const docId = documentIds(document)[0] || lesson.attached_pdf_id || '';
                const docTitle = document.title || lesson.title;
                return (
                  <article key={getEntityId(lesson)} className="space-y-2 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h4 className="break-words font-bold">{docTitle}</h4>
                        <p className="text-xs text-slate-500">{lesson.title} • {(document.type || 'PDF').toUpperCase()}</p>
                      </div>
                      {isTeacher && (
                        <CrushDeleteButton
                          prepareOnly
                          previewTitle={docTitle}
                          onPrepare={(prepared) => {
                            openDocumentDelete({
                              documentId: docId,
                              title: docTitle,
                              fileName: document.fileName || document.filename || '',
                              preparedCrush: prepared,
                            });
                          }}
                          title="Delete document"
                          aria-label={`Delete ${docTitle}`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </CrushDeleteButton>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                      <button type="button" className="inline-flex items-center gap-1.5"
                        onClick={() => setLecturePreviewState({ isOpen: true, lecture: lesson, lectureId: getEntityId(lesson), initialTab: 'pdf' })}>
                        <Eye className="h-4 w-4" aria-hidden="true" />Preview
                      </button>
                      {isTeacher && <>
                        <button type="button" className="inline-flex items-center gap-1.5"
                          onClick={() => setEditLessonDrawerState({
                            isOpen: true, mode: 'edit', lecture: lesson,
                            courseId: lesson.playlistId || lesson.playlist_id, moduleId: lesson.moduleId || lesson.module_id,
                          })}>
                          <UploadCloud className="h-4 w-4" aria-hidden="true" />Replace
                        </button>
                        <button type="button" className="inline-flex items-center gap-1.5"
                          onClick={() => setMcqStudioState({
                            isOpen: true, initialTab: 'manual',
                            target: { kind: 'lecture', id: getEntityId(lesson), lecture: lesson, title: docTitle },
                          })}>
                          <BrainCircuit className="h-4 w-4" aria-hidden="true" />Generate / Review MCQs
                        </button>
                      </>}
                    </div>
                  </article>
                );
              })}
              {materials.length === 0 ? (
                lessonDocuments.length === 0 && <TeacherEmpty icon={FileText} title="No uploaded PDFs or notes." action={playlists.length ? 'Upload PDF / Notes' : 'Create course'}
                  onAction={isTeacher ? () => playlists.length ? setPublishTarget({ type: 'document' }) : setCreateCourseModalOpen(true) : undefined} />
              ) : (
                materials.map((mat) => {
                  const mid = getEntityId(mat);
                  const chunkCount =
                    mat.chunkCount ?? (mat.topicIndex?.length ||
                    (playlistStore?.itemChunks || []).filter((c) => c.document_id === mid).length);
                  const linkedLectures = allItems.filter(
                    (it) =>
                      it.attached_pdf_id === mid ||
                      (Array.isArray(it.attachedPdfs) && it.attachedPdfs.some((p) => p.id === mid)) ||
                      (playlistStore?.itemChunks || []).some(
                        (c) => c.playlist_item_id === getEntityId(it) && c.document_id === mid
                      )
                  );
                  const selectedTargetId = linkTargetByMat[mid] || '';

                  return (
                    <div
                      key={mid}
                      data-crush-source
                      data-testid={`uploaded-pdf-card-${mid}`}
                      className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {renamingMatId === mid ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={renameMatDraft}
                                onChange={(e) => setRenameMatDraft(e.target.value)}
                                aria-label="Rename uploaded PDF"
                                className="flex-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950 border border-indigo-500 text-xs font-semibold"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!renameMatDraft.trim()) return;
                                  await renameUploadedPdf({
                                    materialId: mid,
                                    newTitle: renameMatDraft.trim(),
                                  });
                                  setRenamingMatId(null);
                                  refreshWorkspaceData();
                                }}
                                className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <>
                              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                {mat.title}
                              </h4>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {mat.pageCount || 1} pages • {chunkCount} chunks
                                {linkedLectures.length > 0
                                  ? ` • Linked to ${linkedLectures.map((l) => l.title).join(', ')}`
                                  : ' • Unlinked'}
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      {allItems.length > 0 && (
                        <div className="flex items-center gap-2">
                          <select
                            aria-label={`Link ${mat.title} to lecture`}
                            value={selectedTargetId}
                            onChange={(e) =>
                              setLinkTargetByMat((prev) => ({ ...prev, [mid]: e.target.value }))
                            }
                            className="flex-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                          >
                            <option value="">Attach / Link to Lecture...</option>
                            {allItems.map((it) => {
                              const iid = getEntityId(it);
                              return (
                                <option key={iid} value={iid}>
                                  {it.code ? `${it.code} ` : ''}
                                  {it.title}
                                </option>
                              );
                            })}
                          </select>
                          <button
                            type="button"
                            disabled={!selectedTargetId}
                            onClick={async () => {
                              await attachExistingPdfToLecture({
                                itemId: selectedTargetId,
                                material: mat,
                                userRole,
                              });
                              setLinkTargetByMat((prev) => ({ ...prev, [mid]: '' }));
                              refreshWorkspaceData();
                              setToastMessage(`Linked "${mat.title}" to lecture.`);
                              setTimeout(() => setToastMessage(null), 3000);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                          >
                            <Link2 className="w-3 h-3" />
                            <span>Link</span>
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingMatId(mid);
                            setRenameMatDraft(mat.title);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-amber-400" />
                          <span>Rename</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setUploadCourseId(mat.courseId || mat.playlistId || linkedLectures[0]?.playlist_id || selectedCourseId || '');
                            setUploadModuleId(linkedLectures[0]?.moduleId || '');
                            setUploadLectureId(linkedLectures[0] ? getEntityId(linkedLectures[0]) : '');
                            setUploadModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer"
                        >
                          <UploadCloud className="w-3 h-3 text-indigo-500" />
                          <span>Replace PDF</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const targetLec = linkedLectures[0] || null;
                            setLecturePreviewState({
                              isOpen: true,
                              lectureId: targetLec ? getEntityId(targetLec) : null,
                              lecture: targetLec || {
                                id: `preview-${mid}`,
                                code: 'PDF',
                                title: mat.title,
                                attachedPdfs: [
                                  {
                                    id: mid,
                                    title: mat.title,
                                    fileName: mat.title,
                                    pdfUrl: mat.pdfUrl || mat.fileUrl || '',
                                    totalPages: mat.pageCount || 1,

                                  },
                                ],
                              },
                              initialTab: 'pdf',
                              materialId: targetLec ? null : mid,
                              courseTitle: 'Uploaded PDF Preview',
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Preview</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const linkedQuiz = persistedQuizzes.find(
                              (q) => (q.materialId || q.material_id) === mid
                            );
                            setMcqStudioState({
                              isOpen: true,
                              target: {
                                kind: 'pdf',
                                materialId: mid,
                                quizId: linkedQuiz?.id || '',
                                title: mat.title,
                              },
                              initialTab: 'preview',
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer"
                        >
                          <Eye className="w-3 h-3 text-indigo-500" />
                          <span>Preview MCQ</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const linkedQuiz = persistedQuizzes.find(
                              (q) => (q.materialId || q.material_id) === mid
                            );
                            setMcqStudioState({
                              isOpen: true,
                              target: {
                                kind: 'pdf',
                                materialId: mid,
                                quizId: linkedQuiz?.id || '',
                                title: mat.title,
                              },
                              initialTab: 'manual',
                            });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-xs font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                        >
                          <BrainCircuit className="w-3 h-3" />
                          <span>Generate / Review MCQs</span>
                        </button>

                        {isTeacher && (
                          <CrushDeleteButton
                            prepareOnly
                            previewTitle={mat.title}
                            onPrepare={(prepared) => {
                              openDocumentDelete({
                                documentId: mid,
                                title: mat.title,
                                fileName: mat.fileName || mat.filename || '',
                                preparedCrush: prepared,
                              });
                            }}
                            aria-label="Delete PDF and indexed chunks"
                          title="Delete PDF & indexed chunks"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer ml-auto"
                          >
                            <Trash2 className="w-4 h-4" />
                          </CrushDeleteButton>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 4: Doubt Inbox */}
        {activeTab === 'doubts' && (playlists.length ? (
          <DoubtInbox
            playlists={playlists}
            activeCourseId={
              (playlists.some((course) => getEntityId(course) === doubtCourseId) ? doubtCourseId : '') ||
              getEntityId(playlists[0]) ||
              'general'
            }
            onSelectCourseId={setDoubtCourseId}
            teacherName={teacherName}
            teacherId={session?.sub}
            onOpenContext={(thread) => {
              const lesson = allItems.find((entry) => getEntityId(entry) === thread.lectureId && getPlaylistRefId(entry) === thread.courseId);
              if (!lesson) { setToastMessage('This lesson is no longer available.'); return; }
              if (lesson.kind === 'quiz' || lesson.content_type === 'quiz') {
                setPublishTarget({ type: 'quiz', courseId: thread.courseId, moduleId: lesson.moduleId, lesson });
              } else {
                setEditLessonDrawerState({ isOpen: true, mode: 'edit', courseId: thread.courseId, moduleId: lesson.moduleId, lecture: lesson });
              }
            }}
            onNotify={setToastMessage}
          />
        ) : <TeacherEmpty icon={Inbox} title="No course doubt threads yet." action="Create course"
          onAction={isTeacher ? () => setCreateCourseModalOpen(true) : undefined} />)}

        {activeTab === 'certificates' && (
          <div className="space-y-3">
            {isTeacher && playlists.length > 0 && <button type="button"
              onClick={() => setCertificateStudioOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white">
              <Pencil className="h-4 w-4" aria-hidden="true" />Edit Template
            </button>}
            {certificateStudioOpen && <CertificateStudio courses={playlists} initialScope={selectedCourseId || undefined}
              allowGlobal={session?.role === 'admin' || session?.role === 'co_admin'} onClose={() => setCertificateStudioOpen(false)}
              onSaved={(_scope, _template, response) => {
                setToastMessage(response?.ok ? 'Certificate template synced.' : 'Certificate template saved on this device.');
                setTimeout(() => setToastMessage(null), 4000);
              }} />}
            {teacherCerts.filter(isCertificatePendingSignoff).length === 0 && (
              <TeacherEmpty icon={Award} title="No certificates awaiting sign-off." action="Review learner activity" onAction={() => setActiveTab('activity')} />
            )}
            {teacherCerts.filter(isCertificatePendingSignoff).map((cert) => (
              <CertificateSignoffReview key={cert.id} certificate={cert} students={activeStudents} courses={playlists}
                onSigned={() => {
                  setTeacherCerts(listAllCertificates());
                  setToastMessage('Certificate signed and released.');
                }} />
            ))}
          </div>
        )}

        {activeTab === 'assignments' && (
          <>
          {queueCourseId && <button type="button" onClick={() => openStudioView('courses')}
            className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 dark:text-indigo-300">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to {selectedCourse?.title || 'course'}
          </button>}
          <TeacherAssignmentsQueue key={queueCourseId} initialCourseId={queueCourseId} courses={playlists} notify={(message) => {
              setToastMessage(message);
              setTimeout(() => setToastMessage((current) => current === message ? null : current), 4000);
            }}
            onCreate={(courseId) => {
              const course = playlists.find((entry) => getEntityId(entry) === String(courseId)) || playlists[0];
              if (course) setAssignmentModalTarget({ courseId: getEntityId(course), moduleId: null, moduleTitle: course.title });
            }}
            onEdit={(assignment) => setAssignmentModalTarget({
              courseId: assignment.courseId, moduleId: assignment.moduleId,
              moduleTitle: playlists.find((course) => getEntityId(course) === String(assignment.courseId))?.title,
              assignment,
            })} />
          </>
        )}

        {activeTab === 'radar' && <AssessmentActivityReview cohort students={activeStudents} courses={playlists}
          enrollments={assignments} initialCourse={selectedCourseId || ''} />}

        {activeTab === 'activity' && <AssessmentActivityReview students={activeStudents} courses={playlists} />}

        {activeTab === 'broadcasts' && (
          <div className="p-4 sm:p-5">
            <BroadcastMessagesPanel userId={getCurrentSession()?.sub || ''} />
          </div>
        )}
          </div>}
        </section>
      </div>

      {assignmentModalTarget && <AssignmentBuilderModal
        isOpen
        onClose={() => setAssignmentModalTarget(null)}
        courseId={assignmentModalTarget?.courseId}
        moduleId={assignmentModalTarget?.moduleId}
        moduleTitle={assignmentModalTarget?.moduleTitle}
        assignment={assignmentModalTarget.assignment}
        onCreated={(asgn, synced) => {
          setToastMessage(synced ? `Saved assignment "${asgn.title}".`
            : `Saved "${asgn.title}" locally. Student sync is pending.`);
        }}
      />}

      {/* Upload PDF / Notes Modal */}
      {uploadModalOpen && isTeacher && (
        <div
          data-testid="upload-pdf-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center space-x-3">
                <UploadCloud className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                    Upload PDF or Lecture Notes
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Supports .pdf, .docx, .pptx, .mp4, .mov, .txt, and .md files
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                aria-label="Close upload modal"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {guardrailAlert && (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-center space-x-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{guardrailAlert}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setGuardrailAlert(null)}
                  className="font-bold ml-3 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Target Course *
                </label>
                <select
                  aria-label="Target Course for PDF upload"
                  value={effectiveUploadCourseId}
                  onChange={(e) => {
                    setUploadCourseId(e.target.value);
                    setUploadModuleId('');
                    setUploadLectureId('');
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  {playlists.map((pl) => {
                    const pid = getEntityId(pl);
                    return (
                      <option key={pid} value={pid}>
                        {pl.title}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Main Module (Optional)
                </label>
                <select
                  aria-label="Target Main Module for PDF upload"
                  value={uploadModuleId}
                  onChange={(e) => {
                    setUploadModuleId(e.target.value);
                    setUploadLectureId('');
                  }}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <option value="">Course-wide Reference</option>
                  {normalizeCourseModules(effectiveUploadCourseId, playlistStore).map((mod) => (
                    <option key={mod.id} value={mod.id}>
                      {mod.number} {mod.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Sub-Lecture (Optional)
                </label>
                <select
                  aria-label="Target Sub-Lecture for PDF upload"
                  value={uploadLectureId}
                  onChange={(e) => setUploadLectureId(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <option value="">Attach to Course only</option>
                  {allItems
                    .filter(
                      (it) =>
                        getPlaylistRefId(it) === effectiveUploadCourseId &&
                        (!uploadModuleId || it.moduleId === uploadModuleId)
                    )
                    .map((it) => {
                      const iid = getEntityId(it);
                      return (
                        <option key={iid} value={iid}>
                          {it.code ? `${it.code} ` : ''}
                          {it.title}
                        </option>
                      );
                    })}
                </select>
              </div>
            </div>

            {uploadedFileSummary && (
              <div
                data-testid="uploaded-file-summary-card"
                className="px-4 py-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between text-xs"
              >
                <span className="font-bold text-indigo-900 dark:text-indigo-200">
                  {uploadedFileSummary.fileName} • {uploadedFileSummary.pageCount} Pages • Ready for Chunked Ingestion
                </span>
                <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                  {uploadedFileSummary.chunkCount} chunks
                </span>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Course Notes or Reading Excerpt
                </label>
                {pdfStats && (
                  <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    {pdfStats.pageCount} pages read
                  </span>
                )}
              </div>
              <textarea
                rows={3}
                value={transcriptExcerpt}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.length > MAX_ACADEMIC_CHARS) {
                    setGuardrailAlert('Coursework text is limited to 3,000 characters.');
                    setTranscriptExcerpt(val.slice(0, MAX_ACADEMIC_CHARS));
                  } else {
                    const check = validateAcademicText(val, MAX_ACADEMIC_CHARS);
                    if (val && !check.valid && check.guardrailTriggered) {
                      setGuardrailAlert(check.reason);
                    } else {
                      setGuardrailAlert(null);
                    }
                    setTranscriptExcerpt(val);
                  }
                }}
                placeholder="Drop a PDF below or paste your lecture notes here to create a quiz..."
                className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-800 dark:text-slate-200 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none resize-none"
              />
              {transcriptExcerpt.trim().length >= 50 && uploadStage === 'idle' && (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => simulateUpload('Course_Reading.pdf')}
                    className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
                  >
                    <BrainCircuit className="w-4 h-4" />
                    <span>Create Quiz from Notes</span>
                  </button>
                </div>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-3xl p-8 text-center transition-colors ${
                isDragging
                  ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 hover:border-indigo-400'
              }`}
            >
              {uploadStage === 'idle' && (
                <div className="max-w-md mx-auto space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                    <FileVideo className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Drag and drop one or more PDFs or lecture recordings here
                  </p>
                  <label className="cursor-pointer inline-flex items-center px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-semibold text-xs hover:border-indigo-500">
                    <span>Browse Files (Multi-PDF Supported)</span>
                    <input
                      type="file"
                      multiple
                      accept=".mp4,.mov,.pdf,.docx,.pptx,.txt,.md"
                      className="hidden"
                      onChange={handleFileSelect}
                    />
                  </label>
                </div>
              )}

              {(uploadStage === 'uploading' || uploadStage === 'processing') && (
                <div className="max-w-md mx-auto space-y-3 py-4">
                  <Sparkles className="w-8 h-8 mx-auto text-indigo-600 dark:text-indigo-400 animate-pulse" />
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {uploadStage === 'uploading'
                      ? `Reading "${currentFile}"...`
                      : bankProgress
                      ? `Synthesizing Question Bank: Batch ${bankProgress.batch}/${bankProgress.totalBatches} — ${bankProgress.count} unique MCQs generated...`
                      : 'Synthesizing Question Bank & Concept Index...'}
                  </p>
                </div>
              )}

              {uploadStage === 'done' && generatedAiResult && (
                <div className="space-y-4 text-left">
                  <div className="flex items-center justify-between bg-emerald-50 dark:bg-emerald-950/40 p-3.5 rounded-2xl border border-emerald-200 dark:border-emerald-800">
                    <div className="flex items-center space-x-2.5">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-bold text-sm text-emerald-950 dark:text-emerald-100">
                        Quiz &amp; Chapters Ready for &ldquo;{currentFile}&rdquo;
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUploadStage('idle')}
                      className="text-xs text-emerald-800 dark:text-emerald-300 font-semibold underline cursor-pointer"
                    >
                      Upload Another
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col max-h-[360px] overflow-hidden">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-1.5 mb-2 shrink-0">
                        <Layers className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span>
                          {generatedAiResult.topicIndex?.length > 0
                            ? 'Document Concept Index'
                            : 'Video Chapters'}
                        </span>
                      </span>
                      <div className="space-y-2 flex-1 overflow-y-auto min-h-0">
                        {generatedAiResult.topicIndex?.length > 0
                          ? generatedAiResult.topicIndex.slice(0, 5).map((sec, idx) => (
                              <div
                                key={idx}
                                data-testid="concept-index-item"
                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 space-y-1 text-xs overflow-hidden"
                              >
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                    {sec.sectionTitle}
                                  </span>
                                  <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 shrink-0 truncate max-w-[96px]">
                                    {sec.pageRef}
                                  </span>
                                </div>
                                <p className="whitespace-pre-wrap text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                                  {sec.highlightSnippet}
                                </p>
                              </div>
                            ))
                          : generatedAiResult.chapters?.map((ch, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between gap-2 text-xs p-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 overflow-hidden"
                              >
                                <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                  {ch.title}
                                </span>
                                <span className="font-mono text-indigo-600 dark:text-indigo-400 shrink-0">
                                  {ch.time}
                                </span>
                              </div>
                            ))}
                      </div>
                      {generatedAiResult.topicIndex?.length > 5 && (
                        <div className="pt-2 mt-2 border-t border-slate-200 dark:border-slate-700/70 shrink-0">
                          <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/10 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
                            Showing 5 of {generatedAiResult.topicIndex.length} indexed chapters
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col max-h-[360px] overflow-hidden">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-1.5 mb-2 shrink-0">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span>Generated Quiz Preview</span>
                      </span>
                      <div className="space-y-2 flex-1 overflow-y-auto min-h-0">
                        {generatedAiResult.questions?.length > 0
                          ? generatedAiResult.questions.map((q, idx) => (
                              <div key={q.id || idx} className="text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60">
                                <p className="font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                                  Q{idx + 1}. {q.question}
                                </p>
                              </div>
                            ))
                          : generatedAiResult.quizzes?.map((qz, idx) => (
                              <div key={idx} className="text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60">
                                <p className="font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                                  Q{idx + 1}. {qz.question}
                                </p>
                              </div>
                            ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {batchStatuses.length > 0 && (
              <div className="space-y-2 pt-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  Batch Ingestion Status
                </span>
                <div className="space-y-1.5">
                  {batchStatuses.map((b) => (
                    <div
                      key={b.id}
                      className="px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate max-w-[260px]">
                        {b.filename}
                      </span>
                      <div className="flex items-center space-x-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            b.status === 'Ingested'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : b.status === 'Rejected'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                          }`}
                        >
                          {b.status === 'Ingested'
                            ? `Ingested • ${b.detail}`
                            : b.status === 'Rejected'
                            ? b.detail
                            : b.detail}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* New Course Modal */}
      {createCourseModalOpen && isTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                Create New Course
              </h3>
              <button
                type="button"
                onClick={() => setCreateCourseModalOpen(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateCourseSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={newCourseTitle}
                  onChange={(e) => setNewCourseTitle(e.target.value)}
                  placeholder="Course Title (e.g., Operating Systems)"
                  className="sm:col-span-2 w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  value={newCourseCode}
                  onChange={(e) => setNewCourseCode(e.target.value)}
                  placeholder="Code (e.g., OS)"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <textarea
                rows={2}
                value={newCourseDesc}
                onChange={(e) => setNewCourseDesc(e.target.value)}
                placeholder="Short course description..."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  Cover Image (URL or Upload)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newCourseCoverUrl}
                    onChange={(e) => setNewCourseCoverUrl(e.target.value)}
                    placeholder="https://... or upload cover image"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <label className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
                    Upload
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            setNewCourseCoverUrl(reader.result);
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateCourseModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                >
                  Create Course
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CourseManagementDrawer
        isOpen={drawerState.isOpen}
        onClose={() => setDrawerState((prev) => ({ ...prev, isOpen: false }))}
        course={drawerState.course}
        initialTab={drawerState.initialTab}
        existingAssignments={assignments}
        assignedBy={teacherName}
        onAssignmentsChanged={(result) => {
          if (!result?.assignments) return refreshWorkspaceData();
          const courseId = getEntityId(drawerState.course);
          setAssignments((current) => [...current.filter((entry) => entry.courseId !== courseId), ...result.assignments]);
        }}
      />

      <PublishedContentEditor
        isOpen={editorState.isOpen}
        onClose={() => setEditorState((prev) => ({ ...prev, isOpen: false }))}
        mode={editorState.mode}
        course={editorState.course}
        courseItems={editorState.courseItems}
        quiz={editorState.quiz}
        courses={playlists}
        materials={materials}
        onSaved={refreshWorkspaceData}
      />

      {documentSyncWarning && (
        <div role="alert" className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-xl flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 shadow-md">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">Document deletion pending sync. {documentSyncWarning}</span>
          <button type="button" disabled={retryingDocumentSync} onClick={retryDocumentSync} className="font-bold underline">
            {retryingDocumentSync ? 'Retrying?' : 'Retry sync'}
          </button>
        </div>
      )}

      {deleteTarget && isTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
          <div role="dialog" aria-modal="true" aria-labelledby="delete-document-title" className="max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 border border-rose-200 dark:border-rose-800 shadow-2xl space-y-4">
            <div className="flex items-center space-x-2.5 text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h3 id="delete-document-title" className="font-extrabold text-base">Delete uploaded document</h3>
            </div>

            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              This will permanently remove <strong>{deleteTarget.title}</strong>, its stored file, indexed chunks, and linked question bank items. Any lesson that uses it stays in the course.
            </p>

            <label className="flex items-start space-x-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
              <input
                type="checkbox"
                checked={deleteConfirmChecked}
                disabled={isDeleting}
                onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
                className="mt-0.5 rounded accent-rose-600"
              />
              <span>I understand this cannot be undone.</span>
            </label>

            <div>
              <label htmlFor="delete-document-confirm" className="block break-words text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Type <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{confirmationLabel}</span> to confirm
              </label>
              <input
                type="text"
                id="delete-document-confirm"
                disabled={isDeleting}
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={confirmationLabel}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting || !deleteConfirmChecked || !isDeleteTextMatch}
                onClick={handleConfirmPermanentDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                {isDeleting ? 'Deleting...' : 'Confirm Permanent Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {publishTarget && (
        <PublishLessonDrawer
          target={publishTarget}
          store={playlistStore}
          userRole={userRole}
          onClose={() => setPublishTarget(null)}
          onSaved={(saved, syncStatus) => {
            setPublishTarget(null);
            refreshWorkspaceData();
            setToastMessage(`${syncStatus === 'synced' ? 'Published' : 'Saved locally'} "${saved.title}".`);
            setTimeout(() => setToastMessage(null), 4000);
          }}
          onReference={publishTarget.type === 'document' ? (courseId) => {
            setPublishTarget(null);
            setUploadCourseId(courseId);
            setUploadModuleId('');
            setUploadLectureId('');
            setUploadModalOpen(true);
          } : undefined}
        />
      )}
      <EditLessonDrawer
        isOpen={editLessonDrawerState.isOpen}
        onClose={() => setEditLessonDrawerState((prev) => ({ ...prev, isOpen: false }))}
        mode={editLessonDrawerState.mode}
        courseId={editLessonDrawerState.courseId}
        moduleId={editLessonDrawerState.moduleId}
        moduleNumber={editLessonDrawerState.moduleNumber}
        existingLectureCount={editLessonDrawerState.existingLectureCount}
        lecture={editLessonDrawerState.lecture}
        initialVideoMode={editLessonDrawerState.initialVideoMode}
        userRole={userRole}
        onSaved={(saved, syncStatus) => {
          refreshWorkspaceData();
          setToastMessage(`${syncStatus === 'synced' ? 'Saved' : 'Saved locally'} "${saved.title}".`);
          setTimeout(() => setToastMessage(null), 4000);
        }}
        onOpenMcqStudio={(lec, draftTitle) => {
          setEditLessonDrawerState((prev) => ({ ...prev, isOpen: false }));
          setMcqStudioState({
            isOpen: true,
            target: lec
              ? {
                  kind: 'lecture',
                  id: getEntityId(lec),
                  lecture: lec,
                  title: draftTitle || lec.title,
                }
              : {
                  kind: 'module',
                  courseId: editLessonDrawerState.courseId,
                  moduleId: editLessonDrawerState.moduleId,
                  title: draftTitle || 'Module Quiz',
                },
            initialTab: 'manual',
          });
        }}
      />

      <MCQStudioModal
        isOpen={mcqStudioState.isOpen}
        onClose={() => setMcqStudioState((prev) => ({ ...prev, isOpen: false }))}
        target={mcqStudioState.target}
        initialTab={mcqStudioState.initialTab}
        userRole={userRole}
        onSaved={() => {
          refreshWorkspaceData();
        }}
      />

      <CourseExamModal
        isOpen={courseExamModalState.isOpen}
        onClose={() => setCourseExamModalState({ isOpen: false, course: null })}
        course={courseExamModalState.course}
        onSaved={() => {
          refreshWorkspaceData();
          setToastMessage('Course Final Exam settings saved.');
          setTimeout(() => setToastMessage(null), 3500);
        }}
      />

      <VideoUploadModal
        isOpen={videoUploadModalState.isOpen}
        onClose={() => setVideoUploadModalState((prev) => ({ ...prev, isOpen: false }))}
        courseId={videoUploadModalState.courseId}
        modules={videoUploadModalState.modules}
        initialModuleId={videoUploadModalState.initialModuleId}
        initialLectureId={videoUploadModalState.initialLectureId}
        initialTab={videoUploadModalState.initialTab}
        userRole={userRole}
        onSaved={({ lecture }) => {
          refreshWorkspaceData();
          setToastMessage(`Video "${lecture?.title || 'Lecture'}" added to course.`);
          setTimeout(() => setToastMessage(null), 4000);
        }}
      />

      <LectureEditorModal
        isOpen={lectureEditorState.isOpen}
        onClose={() => setLectureEditorState((prev) => ({ ...prev, isOpen: false }))}
        lectureId={lectureEditorState.lectureId}
        lecture={lectureEditorState.lecture}
        initialTab={lectureEditorState.initialTab}
        itemChunks={(playlistStore?.itemChunks || []).filter(
          (c) =>
            c.playlist_item_id ===
            (lectureEditorState.lectureId || getEntityId(lectureEditorState.lecture))
        )}
        userRole={userRole}
        onSaved={refreshWorkspaceData}
        onDeleted={refreshWorkspaceData}
        onPreviewLecture={(lecId, tab = 'video') => {
          setLectureEditorState((prev) => ({ ...prev, isOpen: false }));
          const lec = allItems.find((it) => getEntityId(it) === String(lecId));
          setLecturePreviewState({
            isOpen: true,
            lectureId: lecId,
            lecture: lec || lectureEditorState.lecture,
            initialTab: tab,
            courseTitle: 'Course Preview',
          });
        }}
        onReviewMcqs={(lecId) => {
          setLectureEditorState((prev) => ({ ...prev, isOpen: false }));
          const lec = allItems.find((it) => getEntityId(it) === String(lecId));
          setEditorState({
            isOpen: true,
            mode: 'quiz',
            course: null,
            courseItems: [],
            quiz: {
              id: lecId,
              materialId: lecId,
              title: lec?.title || 'Lecture MCQs',
            },
          });
        }}
      />

      <LecturePreviewModal
        isOpen={lecturePreviewState.isOpen}
        onClose={() => setLecturePreviewState((prev) => ({ ...prev, isOpen: false }))}
        lectureId={lecturePreviewState.lectureId}
        lecture={lecturePreviewState.lecture}
        initialTab={lecturePreviewState.initialTab}
        materialId={lecturePreviewState.materialId}
        userRole={userRole}
        courseTitle={lecturePreviewState.courseTitle}
        attachedChunks={(playlistStore?.itemChunks || []).filter(
          (c) =>
            c.playlist_item_id ===
            (lecturePreviewState.lectureId || getEntityId(lecturePreviewState.lecture))
        )}
        onEditLecture={(lecId) => {
          setLecturePreviewState((prev) => ({ ...prev, isOpen: false }));
          setLectureEditorState({
            isOpen: true,
            lectureId: lecId,
            lecture: lecturePreviewState.lecture,
            initialTab: 'details',
          });
        }}
        onOpenMcqGenerator={(lecId) => {
          setLecturePreviewState((prev) => ({ ...prev, isOpen: false }));
          setLectureEditorState({
            isOpen: true,
            lectureId: lecId,
            lecture: lecturePreviewState.lecture,
            initialTab: 'notes',
          });
        }}
      />
    </div>
  );
}
