// src/components/TeacherStudio.jsx
import React, { useState, useEffect, useMemo } from 'react';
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
} from 'lucide-react';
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
  saveQuiz,
  saveQuestionBank,
  saveFlashcards,
  getQuestionBankCount,
  deleteDocumentCascade,
  listQuizzesWithMaterials,
  getCachedQuizzesWithMaterials,
  getCachedMaterials,
  getPublishedQuizAnalytics,
  renameUploadedPdf,
  getCachedQuizAttempts,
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
  listLearnerActivityLogs,
  computeTimeSpentRollups,
} from '../services/playlistClient';
import {
  listPracticalAssignments,
  listAssignmentSubmissions,
  gradeAssignmentSubmission,
} from '../services/practicalAssignmentService';
import {
  aggregateCohortWeakSpots,
  detectInactiveStudents,
  sendInactivityNudge,
} from '../services/cohortInsightsService';
import AssignmentBuilderModal from './AssignmentBuilderModal';
import {
  listCourseAssignments,
  listActiveStudents,
} from '../services/assignmentService';
import {
  listAllCertificates,
  listDoubtThreads,
  teacherSignCertificate,
} from '../services/governanceService';
import DoubtInbox from './DoubtInbox';
import InstructorCourseCard from './InstructorCourseCard';
import CourseManagementDrawer from './CourseManagementDrawer';
import PublishedContentEditor from './PublishedContentEditor';
import LectureEditorModal from './LectureEditorModal';
import LecturePreviewModal from './LecturePreviewModal';
import VideoUploadModal from './VideoUploadModal';
import CourseStructureTree from './CourseStructureTree';
import EditLessonDrawer from './EditLessonDrawer';
import MCQStudioModal from './MCQStudioModal';
import CourseExamModal from './CourseExamModal';
import CrushDeleteButton from './CrushDeleteButton';
import { usePaperCrushDelete } from './PaperCrushProvider';

const getEntityId = (obj) => String(obj?.id || obj?._id || '');
const getPlaylistRefId = (obj) =>
  String(obj?.playlist_id || obj?.playlistId || obj?.courseId || '');

export default function TeacherStudio({
  userRole = 'teacher',
  onUploadLecture,
  onAiStateUpdate,
}) {
  const isTeacher = userRole === 'teacher';
  const { commitPreparedCrush } = usePaperCrushDelete();
  const [doubtCourseId, setDoubtCourseId] = useState('');
  const [doubtReplyDraft, setDoubtReplyDraft] = useState('');
  const [doubtVersion, setDoubtVersion] = useState(0);
  const [faqPromoteDraft, setFaqPromoteDraft] = useState(null);
  const [assignmentModalTarget, setAssignmentModalTarget] = useState(null);
  const [rubricScoreDrafts, setRubricScoreDrafts] = useState({});
  const [rubricFeedbackDrafts, setRubricFeedbackDrafts] = useState({});
  const [submissionVersion, setSubmissionVersion] = useState(0);
  const [nudgedIds, setNudgedIds] = useState([]);
  const [teacherCerts, setTeacherCerts] = useState(() => listAllCertificates());
  const [sigDrafts, setSigDrafts] = useState({});

  const [activeTab, setActiveTab] = useState('courses');
  const [directScoreDrafts, setDirectScoreDrafts] = useState({});
  const [activityStudentFilter, setActivityStudentFilter] = useState('');
  const [activityCourseFilter, setActivityCourseFilter] = useState('');
  const [activityEventFilter, setActivityEventFilter] = useState('');
  const [selectedCourseId, setSelectedCourseId] = useState(null);
  const [courseSearch, setCourseSearch] = useState('');
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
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
  const [persistedQuizzes, setPersistedQuizzes] = useState(() => getCachedQuizzesWithMaterials());
  const [materials, setMaterials] = useState(() => getCachedMaterials());

  const [playlistStore, setPlaylistStore] = useState(() => listTeacherPlaylists());
  const [assignments, setAssignments] = useState([]);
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

  const [toastMessage, setToastMessage] = useState(null);

  useEffect(() => {
    let active = true;
    auditAndPurgeInvalidPdfs().then((res) => {
      if (!active || !res || res.purged.length === 0) return;
      setMaterials(getCachedMaterials());
      setToastMessage('Cleaned up incomplete PDF entries. Re-upload to store all pages.');
      setTimeout(() => setToastMessage(null), 4000);
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshWorkspaceData = async () => {
    await hydratePlaylistsFromCloud().catch(() => null);
    setPlaylistStore(listTeacherPlaylists());
    setMaterials(getCachedMaterials());
    const [qzRes, asgList, stuList] = await Promise.all([
      listQuizzesWithMaterials().catch(() => null),
      listCourseAssignments().catch(() => []),
      listActiveStudents().catch(() => []),
    ]);
    if (qzRes?.data) setPersistedQuizzes(qzRes.data);
    if (Array.isArray(asgList)) setAssignments(asgList);
    if (Array.isArray(stuList)) setActiveStudents(stuList);
  };

  useEffect(() => {
    refreshWorkspaceData();
    const onStoreUpdated = () => {
      setPlaylistStore(listTeacherPlaylists());
      setMaterials(getCachedMaterials());
    };
    window.addEventListener('cognira-playlist-updated', onStoreUpdated);
    return () => window.removeEventListener('cognira-playlist-updated', onStoreUpdated);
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

  const handleConfirmPermanentDelete = async () => {
    if (!deleteTarget || !isTeacher || !deleteConfirmChecked) return;
    if (deleteConfirmText.trim() !== deleteTarget.title.trim()) return;

    setIsDeleting(true);
    const res = await deleteDocumentCascade({
      documentId: deleteTarget.documentId,
      userRole,
    });
    setIsDeleting(false);

    if (res?.status === 'deleted') {
      if (deleteTarget.preparedCrush) {
        commitPreparedCrush(deleteTarget.preparedCrush);
      }
      setPersistedQuizzes((prev) =>
        prev.filter((q) => (q.materialId || q.material_id) !== deleteTarget.documentId)
      );
      setMaterials((prev) =>
        prev.filter((m) => getEntityId(m) !== String(deleteTarget.documentId))
      );
      refreshWorkspaceData();
      setToastMessage(
        `Deleted "${deleteTarget.title}" and ${res.chunks_removed} indexed chunk(s).`
      );
      setTimeout(() => setToastMessage(null), 4000);
    } else {
      setGuardrailAlert(res?.error || 'Failed to delete document.');
    }

    setDeleteTarget(null);
    setDeleteConfirmChecked(false);
    setDeleteConfirmText('');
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

    if (chunks.length === 0) {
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
      uploadedBy: 'Dr. Aris Thorne',
      pages,
      chunks,
      userRole,
      courseId: targetCourseId,
      playlistId: targetCourseId,
      moduleId: uploadModuleId || null,
      lectureId: uploadLectureId || null,
    });
    if (matRes?.data) {
      setMaterials(getCachedMaterials());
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
    onUploadLecture?.(result);
    setMaterials(getCachedMaterials());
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
    await createPlaylist({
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
    setPlaylistStore(listTeacherPlaylists());
    setToastMessage(`Created course "${newCourseTitle.trim()}".`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleDeleteCourse = async (course) => {
    const cid = getEntityId(course);
    if (!cid || !isTeacher) return;
    await deletePlaylist({ playlistId: cid, userRole });
    if (selectedCourseId === cid) setSelectedCourseId(null);
    setPlaylistStore(listTeacherPlaylists());
    setToastMessage(`Deleted course "${course.title}".`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const playlists = Array.isArray(playlistStore?.playlists) ? playlistStore.playlists : [];
  const allItems = Array.isArray(playlistStore?.items) ? playlistStore.items : [];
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

      {/* Unified Teacher Studio Header */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mb-1">
            Instructor Workspace
          </p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            Teacher Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Unified course builder, student enrollment drawer, and published quiz &amp; PDF editor.
          </p>
        </div>

        {isTeacher && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setCreateCourseModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs sm:text-sm border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Course</span>
            </button>

            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm shadow-lg shadow-indigo-500/20 transition-colors cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>+ Upload PDF / Notes</span>
            </button>
          </div>
        )}
      </div>

      {/* Unified Course & Material Manager */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Course &amp; Material Manager
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage courses, nested lectures, live student enrollment, and published quiz banks in one place.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('courses')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'courses'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Courses ({playlists.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('quizzes')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'quizzes'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Published Quiz Banks ({persistedQuizzes.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pdfs')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'pdfs'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Uploaded PDFs ({materials.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setDoubtVersion((v) => v + 1);
                setActiveTab('doubts');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'doubts'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Doubt Inbox
            </button>
            <button
              type="button"
              onClick={() => {
                setTeacherCerts(listAllCertificates());
                setActiveTab('certificates');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'certificates'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Certificates ({teacherCerts.filter((c) => c.status === 'pending_teacher_signature').length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSubmissionVersion((v) => v + 1);
                setActiveTab('assignments');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'assignments'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Assignments Queue
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('radar')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'radar'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Cohort Radar
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('activity')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                activeTab === 'activity'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Activity Log
            </button>
          </div>
        </div>

        {/* TAB 1: Layer 1 (My Courses Cover Cards) */}
        {activeTab === 'courses' && !selectedCourse && (
          <div data-testid="teacher-my-courses-layer1" className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  My Courses
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                  {playlists.length} {playlists.length === 1 ? 'Course' : 'Courses'}
                </span>
                <div className="relative min-w-[210px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={courseSearch}
                    onChange={(e) => setCourseSearch(e.target.value)}
                    placeholder="Search courses..."
                    aria-label="Search courses"
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                  />
                </div>
              </div>

              {isTeacher && (
                <button
                  type="button"
                  onClick={() => setCreateCourseModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm shadow-indigo-500/20 transition-colors cursor-pointer self-start sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create New Course</span>
                </button>
              )}
            </div>

            {filteredCourses.length === 0 ? (
              <div className="p-10 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  {playlists.length === 0 ? 'No courses created yet.' : 'No courses match your search.'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {playlists.length === 0
                    ? 'Click "Create New Course" to build your first course.'
                    : 'Try clearing the search filter.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredCourses.map((course) => {
                  const cid = getEntityId(course);
                  const courseItems = allItems.filter(
                    (it) => getPlaylistRefId(it) === cid
                  );
                  const courseModules = normalizeCourseModules(cid, playlistStore);
                  const enrolledCount = assignments.filter((a) => String(a.courseId) === cid).length;
                  const openDoubtsCount = listDoubtThreads({ courseId: cid }).filter(
                    (t) => (t.status || 'open') === 'open'
                  ).length;
                  const courseAsgnIds = new Set(
                    listPracticalAssignments()
                      .filter((a) => String(a.courseId) === cid)
                      .map((a) => a.id)
                  );
                  const pendingAssignmentsCount = listAssignmentSubmissions().filter(
                    (s) => courseAsgnIds.has(s.assignmentId) && s.status !== 'graded'
                  ).length;

                  return (
                    <InstructorCourseCard
                      key={cid}
                      course={course}
                      moduleCount={courseModules.length}
                      lectureCount={courseItems.length}
                      enrolledCount={enrolledCount}
                      openDoubtsCount={openDoubtsCount}
                      pendingAssignmentsCount={pendingAssignmentsCount}
                      onManageCourse={(c) => {
                        const targetId = getEntityId(c);
                        setSelectedCourseId(targetId);
                        setDoubtCourseId(targetId);
                      }}
                      onEditCourse={(c) =>
                        setEditorState({
                          isOpen: true,
                          mode: 'course',
                          course: c,
                          courseItems,
                          quiz: null,
                        })
                      }
                      onManageStudents={(c) =>
                        setDrawerState({
                          isOpen: true,
                          course: c,
                          initialTab: 'enrollment',
                        })
                      }
                      onOpenAnalytics={(c) =>
                        setDrawerState({
                          isOpen: true,
                          course: c,
                          initialTab: 'progress',
                        })
                      }
                      onDeleteCourse={handleDeleteCourse}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 1: Layer 2 (Scoped Course Tree) */}
        {activeTab === 'courses' && selectedCourse && (() => {
          const course = selectedCourse;
          const cid = getEntityId(course);
          const courseItems = allItems
            .filter((it) => getPlaylistRefId(it) === cid)
            .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
          const courseAsgs = assignments.filter((a) => String(a.courseId) === cid);
          const enrolledCount = courseAsgs.length;
          const avatarStudents = courseAsgs.slice(0, 4).map((a) => {
            const stu = activeStudentById.get(a.studentId);
            const name = stu?.name || a.studentId || 'S';
            const initials = name
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase())
              .join('');
            return { id: a.studentId, name, initials: initials || 'S' };
          });
          const courseModules = normalizeCourseModules(cid, playlistStore);

          return (
            <div data-testid="teacher-course-manager-layer2" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedCourseId(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to My Courses</span>
                  </button>
                  <nav aria-label="Course breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <button
                      type="button"
                      onClick={() => setSelectedCourseId(null)}
                      className="hover:text-indigo-600 dark:hover:text-indigo-400 font-semibold cursor-pointer"
                    >
                      My Courses
                    </button>
                    <span>/</span>
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      {course.title}
                    </span>
                  </nav>
                </div>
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
                    setPlaylistStore(listTeacherPlaylists());
                    setToastMessage(`Renamed module to "${nextTitle}".`);
                    setTimeout(() => setToastMessage(null), 4000);
                  }}
                  onUpdateCourseCompletion={async (playlistId, pct) => {
                    await updatePlaylistDetails({
                      playlistId,
                      requiredCompletionPercentage: pct,
                      userRole,
                    });
                    setPlaylistStore(listTeacherPlaylists());
                  }}
                  onUpdateUnlockRule={async (moduleId, ruleType, customValue) => {
                    if (ruleType === 'required_pct') {
                      await updateModuleUnlockRule({
                        moduleId,
                        requiredCompletionPercentage: customValue,
                        userRole,
                      });
                      setPlaylistStore(listTeacherPlaylists());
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
                    setPlaylistStore(listTeacherPlaylists());
                  }}
                  onDeleteModule={async (mod) => {
                    await deleteMainModule({ moduleId: mod.id, userRole });
                    setPlaylistStore(listTeacherPlaylists());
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
                    setEditLessonDrawerState({
                      isOpen: true,
                      mode: 'add',
                      courseId: cid,
                      moduleId: mod.id,
                      moduleNumber: mod.number || '1',
                      existingLectureCount: (mod.lectures || []).length,
                      lecture: null,
                      initialVideoMode: 'link',
                    })
                  }
                  onOpenAddAssignment={(mod) =>
                    setAssignmentModalTarget({
                      courseId: cid,
                      moduleId: mod.id,
                      moduleTitle: mod.title,
                    })
                  }
                  onOpenUploadPdf={(mod) => {
                    setUploadCourseId(cid);
                    setUploadModuleId(mod.id);
                    setUploadLectureId('');
                    setUploadModalOpen(true);
                  }}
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
                    setEditLessonDrawerState({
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
                    setPlaylistStore(listTeacherPlaylists());
                    setToastMessage(`Deleted lesson "${it.title}".`);
                    setTimeout(() => setToastMessage(null), 4000);
                  }}
                  onAddModule={async (targetCourseId, titleText) => {
                    await createMainModule({
                      playlistId: targetCourseId,
                      title: titleText,
                      userRole,
                    });
                    setPlaylistStore(listTeacherPlaylists());
                    setToastMessage(`Added Main Module "${titleText}".`);
                    setTimeout(() => setToastMessage(null), 4000);
                  }}
                />

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {avatarStudents.length > 0 && (
                      <div className="flex -space-x-2">
                        {avatarStudents.map((s) => (
                          <span
                            key={s.id}
                            title={s.name}
                            className="w-6 h-6 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-950"
                          >
                            {s.initials}
                          </span>
                        ))}
                      </div>
                    )}
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {enrolledCount} {enrolledCount === 1 ? 'Student' : 'Students'} Enrolled
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDrawerState({
                          isOpen: true,
                          course,
                          initialTab: 'enrollment',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Manage Students</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setDrawerState({
                          isOpen: true,
                          course,
                          initialTab: 'progress',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400 text-[11px] font-bold cursor-pointer"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Completion Analytics</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setEditorState({
                          isOpen: true,
                          mode: 'course',
                          course,
                          courseItems,
                          quiz: null,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400 text-[11px] font-bold cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Edit Course</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB 2: Published Quiz Banks */}
        {activeTab === 'quizzes' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {persistedQuizzes.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                No published quiz banks yet. Click &ldquo;+ Upload PDF / Notes&rdquo; to ingest coursework.
              </p>
            ) : (
              persistedQuizzes.map((qz) => {
                const matId = qz.materialId || qz.material_id;
                const matTitle = qz.courses_materials?.title || qz.title || 'Course Assessment';
                const bankCount = getQuestionBankCount(matId) || qz.questions_json?.length || 0;
                const nonRepeatingTests = Math.max(1, Math.floor(bankCount / 6));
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
                            setDeleteTarget({
                              documentId: matId,
                              title: matTitle,
                              preparedCrush: prepared,
                            });
                            setDeleteConfirmChecked(false);
                            setDeleteConfirmText('');
                          }}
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
                Indexed Course Documents ({materials.length})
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
              {materials.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                  No uploaded PDFs yet. Click &ldquo;+ Upload PDF / Notes&rdquo; to ingest coursework.
                </p>
              ) : (
                materials.map((mat) => {
                  const mid = getEntityId(mat);
                  const chunkCount =
                    mat.topicIndex?.length ||
                    (playlistStore?.itemChunks || []).filter((c) => c.document_id === mid).length ||
                    1;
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
                                    totalPages: mat.pageCount || 1,
                                    chunks: (mat.topicIndex || []).map((s, idx) => ({
                                      chunk_id: `${mid}_c_${idx}`,
                                      pageRef: s.pageRef || `Page ${idx + 1}`,
                                      preview: s.highlightSnippet || s.sectionTitle,
                                      text: s.highlightSnippet || s.sectionTitle,
                                    })),
                                  },
                                ],
                                lectureNotes: mat.rawText || '',
                              },
                              initialTab: 'pdf',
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
                              setDeleteTarget({
                                documentId: mid,
                                title: mat.title,
                                preparedCrush: prepared,
                              });
                              setDeleteConfirmChecked(false);
                              setDeleteConfirmText('');
                            }}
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
        {activeTab === 'doubts' && (
          <DoubtInbox
            playlists={playlists}
            activeCourseId={
              selectedCourseId ||
              doubtCourseId ||
              getEntityId(playlists[0]) ||
              'general'
            }
            onSelectCourseId={setDoubtCourseId}
            teacherName="Dr. Aris Thorne"
            teacherId="usr-teacher-aris"
            onNotify={setToastMessage}
          />
        )}

        {/* TAB 5: Certificates */}
        {activeTab === 'certificates' && (
          <div className="space-y-3">
            {teacherCerts.filter((c) => c.status === 'pending_teacher_signature').length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                No cohort certificates awaiting your signature.
              </p>
            ) : (
              teacherCerts
                .filter((c) => c.status === 'pending_teacher_signature')
                .map((cert) => (
                  <div
                    key={cert.id}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {cert.studentName} • {cert.courseTitle}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                        {cert.verificationId} • Active Learning: {cert.activeLearningPct}%
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={sigDrafts[cert.id] ?? 'Dr. Aris Thorne'}
                        onChange={(e) =>
                          setSigDrafts((prev) => ({ ...prev, [cert.id]: e.target.value }))
                        }
                        aria-label={`Signature for ${cert.studentName}`}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs italic"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          teacherSignCertificate({
                            certId: cert.id,
                            teacherId: 'usr-teacher-aris',
                            teacherName: 'Dr. Aris Thorne',
                            signatureText: sigDrafts[cert.id] || 'Dr. Aris Thorne',
                          });
                          setTeacherCerts(listAllCertificates());
                          setToastMessage(`Signed & released certificate for ${cert.studentName}.`);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                      >
                        Sign &amp; Release
                      </button>
                    </div>
                  </div>
                ))
            )}
          </div>
        )}

        {/* TAB 6: Assignments Queue */}
        {activeTab === 'assignments' && (() => {
          void submissionVersion;
          const allAsgns = listPracticalAssignments();
          const scopedAsgnIds = selectedCourseId
            ? new Set(allAsgns.filter((a) => String(a.courseId) === String(selectedCourseId)).map((a) => a.id))
            : null;
          const subs = listAssignmentSubmissions().filter(
            (s) => !scopedAsgnIds || scopedAsgnIds.has(s.assignmentId)
          );
          return (
            <div data-testid="teacher-assignments-queue" className="space-y-4">
              {selectedCourse && (
                <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                  Scoped to {selectedCourse.title}
                </p>
              )}
              {subs.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                  No student assignment submissions yet. Add a Practical Assignment inside any Main Module Folder to get started.
                </p>
              ) : (
                subs.map((sub) => {
                  const asgn = allAsgns.find((a) => a.id === sub.assignmentId);
                  const rubric = asgn?.rubric || [];
                  const scores = rubricScoreDrafts[sub.id] || sub.scoresByCriterion || {};
                  const liveEarned = rubric.reduce(
                    (sum, c) => sum + Number(scores[c.id] ?? 0),
                    0
                  );
                  const liveMax = rubric.reduce((sum, c) => sum + Number(c.maxPoints || 10), 0);
                  const livePct = liveMax > 0 ? Math.round((liveEarned / liveMax) * 100) : 0;

                  return (
                    <div
                      key={sub.id}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-slate-900 dark:text-slate-100">
                            {sub.studentName} • {asgn?.title || 'Assignment'}
                          </p>
                          <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 break-all">
                            {sub.content || sub.fileName}
                          </p>
                          {(sub.fileDataOrUrl && (sub.fileDataOrUrl.startsWith('data:') || sub.fileDataOrUrl.startsWith('http'))) && (
                            <a
                              href={sub.fileDataOrUrl}
                              download={sub.fileName || 'submission'}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-block mt-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 underline"
                            >
                              Download Submission ({sub.fileName || 'File'})
                            </a>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-300">
                            {sub.status === 'graded' ? `Graded (${sub.scorePct ?? sub.score ?? 0}%)` : 'Submitted'}
                          </span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            Live Total: {liveEarned}/{liveMax} ({livePct}%)
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {rubric.map((crit) => (
                          <div key={crit.id} className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                            <p className="font-semibold truncate">{crit.criterion}</p>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={crit.maxPoints}
                                value={scores[crit.id] ?? ''}
                                onChange={(e) =>
                                  setRubricScoreDrafts((prev) => ({
                                    ...prev,
                                    [sub.id]: {
                                      ...(prev[sub.id] || {}),
                                      [crit.id]: Number(e.target.value || 0),
                                    },
                                  }))
                                }
                                placeholder="0"
                                className="w-16 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-center"
                              />
                              <span className="text-slate-400">/ {crit.maxPoints}</span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          placeholder="Score %"
                          value={directScoreDrafts[sub.id] ?? ''}
                          onChange={(e) =>
                            setDirectScoreDrafts((prev) => ({ ...prev, [sub.id]: e.target.value }))
                          }
                          className="w-24 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                        />
                        <input
                          type="text"
                          value={rubricFeedbackDrafts[sub.id] ?? sub.feedback ?? ''}
                          onChange={(e) =>
                            setRubricFeedbackDrafts((prev) => ({ ...prev, [sub.id]: e.target.value }))
                          }
                          placeholder="Instructor feedback..."
                          className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const directRaw = directScoreDrafts[sub.id];
                            const hasDirect = directRaw !== undefined && directRaw !== '';
                            gradeAssignmentSubmission({
                              submissionId: sub.id,
                              scoresByCriterion: scores,
                              score: hasDirect ? Number(directRaw) : null,
                              feedback: rubricFeedbackDrafts[sub.id] ?? sub.feedback ?? '',
                            });
                            setSubmissionVersion((v) => v + 1);
                            setToastMessage(`Graded ${sub.studentName}'s assignment (${hasDirect ? directRaw : livePct}%).`);
                          }}
                          className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                        >
                          Save Grade
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}

        {/* TAB 8: Learner Activity & Time-Spent Log */}
        {activeTab === 'activity' && (() => {
          const filteredLogs = listLearnerActivityLogs({
            studentId: activityStudentFilter,
            courseId: activityCourseFilter,
            eventType: activityEventFilter,
          });
          const rollups = computeTimeSpentRollups({
            studentId: activityStudentFilter,
            courseId: activityCourseFilter,
            modules: activityCourseFilter ? normalizeCourseModules(activityCourseFilter, playlistStore) : [],
          });
          const formatMins = (secs) => {
            const m = Math.floor((secs || 0) / 60);
            const s = (secs || 0) % 60;
            return m > 0 ? `${m}m ${s}s` : `${s}s`;
          };

          return (
            <div data-testid="teacher-activity-log-view" className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  aria-label="Filter activity by student"
                  value={activityStudentFilter}
                  onChange={(e) => setActivityStudentFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <option value="">All Students</option>
                  {activeStudents.map((stu) => (
                    <option key={stu.id} value={stu.id}>
                      {stu.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter activity by course"
                  value={activityCourseFilter}
                  onChange={(e) => setActivityCourseFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <option value="">All Courses</option>
                  {playlists.map((pl) => {
                    const pid = getEntityId(pl);
                    return (
                      <option key={pid} value={pid}>
                        {pl.title}
                      </option>
                    );
                  })}
                </select>
                <select
                  aria-label="Filter activity by event type"
                  value={activityEventFilter}
                  onChange={(e) => setActivityEventFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <option value="">All Event Types</option>
                  <option value="video_watch">Video Watch</option>
                  <option value="tab_switch">Tab Switch</option>
                  <option value="quiz_submit">Quiz Submit</option>
                  <option value="assignment_submit">Assignment Submit</option>
                  <option value="pdf_read">PDF Read</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Total Active Time</p>
                  <p className="text-lg font-black text-indigo-600 dark:text-indigo-400 font-mono">
                    {formatMins(rollups.courseTotalSeconds)}
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Tracked Events</p>
                  <p className="text-lg font-black text-slate-900 dark:text-slate-100 font-mono">
                    {filteredLogs.length}
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-bold text-slate-500 uppercase">Active Modules</p>
                  <p className="text-lg font-black text-emerald-600 dark:text-emerald-400 font-mono">
                    {Object.keys(rollups.byModule).length}
                  </p>
                </div>
              </div>

              {filteredLogs.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  No learner activity logs match the selected filters yet.
                </p>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto">
                  {filteredLogs.slice(0, 100).map((log) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          {log.student_id} • <span className="text-indigo-600 dark:text-indigo-400">{log.event_type}</span>
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          Course: {log.course_id || '—'} {log.lesson_id ? `• Lesson: ${log.lesson_id}` : ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          +{formatMins(log.duration_seconds)}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {new Date(log.created_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })()}

        {/* TAB 7: Cohort Radar */}
        {activeTab === 'radar' && (() => {
          const allAttempts = getCachedQuizAttempts();
          const weakSpots = aggregateCohortWeakSpots({ attempts: allAttempts });
          const inactiveStudents = detectInactiveStudents({
            students: activeStudents,
            attempts: allAttempts,
          });

          return (
            <div data-testid="teacher-cohort-radar" className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Top 5 Confused Concepts
                </h3>
                {weakSpots.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No cohort confusion signals recorded yet.
                  </p>
                ) : (
                  weakSpots.map((spot, idx) => (
                    <div
                      key={spot.concept}
                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {idx + 1}. {spot.concept}
                        </p>
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          Confusion: {spot.conceptualConfusion} • Rushed: {spot.rushedGuess}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await saveFlashcards([
                            {
                              topicTitle: spot.concept,
                              front: `Core concept: ${spot.concept}`,
                              back: spot.remediationHint || `Review ${spot.concept} principles and edge cases.`,
                            },
                          ]);
                          setToastMessage(`Generated remedial flashcard for "${spot.concept}".`);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        Remedial Card
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Inactive Student Radar (&ge; 5 Days)
                </h3>
                {inactiveStudents.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All enrolled students have been active within the last 5 days.
                  </p>
                ) : (
                  inactiveStudents.map((stu) => (
                    <div
                      key={stu.studentId}
                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-slate-100">{stu.name}</p>
                        <p className="text-[11px] text-rose-500 font-semibold">
                          Inactive for {stu.daysInactive} days
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={nudgedIds.includes(stu.studentId)}
                        onClick={async () => {
                          await sendInactivityNudge({
                            studentId: stu.studentId,
                            studentName: stu.name,
                            studentEmail: stu.email,
                            courseTitle: playlists[0]?.title || 'your course',
                          });
                          setNudgedIds((prev) => [...prev, stu.studentId]);
                          setToastMessage(`Sent inactivity nudge to ${stu.name}.`);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold cursor-pointer"
                      >
                        {nudgedIds.includes(stu.studentId) ? 'Nudge Sent' : 'Send Nudge'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })()}
      </div>

      <AssignmentBuilderModal
        isOpen={Boolean(assignmentModalTarget)}
        onClose={() => setAssignmentModalTarget(null)}
        courseId={assignmentModalTarget?.courseId}
        moduleId={assignmentModalTarget?.moduleId}
        moduleTitle={assignmentModalTarget?.moduleTitle}
        onCreated={(asgn) => {
          setToastMessage(`Added practical assignment "${asgn.title}".`);
        }}
      />

      {/* Upload PDF / Notes Modal */}
      {uploadModalOpen && isTeacher && (
        <div
          data-testid="upload-pdf-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5">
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
        onAssignmentsChanged={refreshWorkspaceData}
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

      {deleteTarget && isTeacher && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 border border-rose-200 dark:border-rose-800 shadow-2xl space-y-4">
            <div className="flex items-center space-x-2.5 text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h3 className="font-extrabold text-base">Delete Uploaded PDF</h3>
            </div>

            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              This will permanently remove <strong>{deleteTarget.title}</strong>, its PDF file, and all indexed study chunks and question bank items.
            </p>

            <label className="flex items-start space-x-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
              <input
                type="checkbox"
                checked={deleteConfirmChecked}
                onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
                className="mt-0.5 rounded accent-rose-600"
              />
              <span>I understand this cannot be undone.</span>
            </label>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Type <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{deleteTarget.title}</span> to confirm:
              </label>
              <input
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder={deleteTarget.title}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  isDeleting ||
                  !deleteConfirmChecked ||
                  deleteConfirmText.trim() !== deleteTarget.title.trim()
                }
                onClick={handleConfirmPermanentDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                {isDeleting ? 'Deleting...' : 'Confirm Permanent Delete'}
              </button>
            </div>
          </div>
        </div>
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
        onSaved={(saved) => {
          refreshWorkspaceData();
          setToastMessage(`Saved lesson "${saved?.title || 'Lesson'}".`);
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