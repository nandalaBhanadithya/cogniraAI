// src/components/TeacherStudio.jsx
import React, { useState, useEffect } from 'react';
import {
  UploadCloud,
  FileVideo,
  FileText,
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
} from 'lucide-react';
import {
  executeAiAction,
  validateCourseworkFile,
  MAX_ACADEMIC_CHARS,
  MAX_PDF_ACADEMIC_CHARS,
  validateAcademicText,
  validateDocumentTopicOnce,
} from '../services/aiClient';
import { extractTextFromPdf, extractDocxToHtml } from '../services/pdfExtractor';
import { generateKnowledgeFromChunks } from '../services/mcqGenerator';
import {
  saveCourseMaterial,
  saveQuiz,
  saveQuestionBank,
  saveFlashcards,
  buildTopicWiseFlashcardsFromQuestions,
  getQuestionBankCount,
  deleteDocumentCascade,
  listQuizzesWithMaterials,
  getCachedQuizzesWithMaterials,
  getCachedMaterials,
  getPublishedQuizAnalytics,
  renameUploadedPdf,
} from '../services/dbClient';
import {
  chunkPdfPages,
  deduplicateQuestionBank,
  MAX_PDF_BANK_CHARS,
} from '../services/quizEngine';
import {
  listTeacherPlaylists,
  createPlaylist,
  addPlaylistItem,
  attachExistingPdfToLecture,
  createMainModule,
  renameMainModule,
  normalizeCourseModules,
} from '../services/playlistClient';
import {
  listCourseAssignments,
  listActiveStudents,
} from '../services/assignmentService';
import CourseManagementDrawer from './CourseManagementDrawer';
import PublishedContentEditor from './PublishedContentEditor';
import LectureEditorModal from './LectureEditorModal';
import LecturePreviewModal from './LecturePreviewModal';
import CrushDeleteButton from './CrushDeleteButton';
import { usePaperCrushDelete } from './PaperCrushProvider';

export default function TeacherStudio({
  userRole = 'teacher',
  onUploadLecture,
  onAiStateUpdate,
}) {
  const isTeacher = userRole === 'teacher';
  const { commitPreparedCrush } = usePaperCrushDelete();
  const [activeTab, setActiveTab] = useState('courses'); // 'courses' | 'quizzes'
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [createCourseModalOpen, setCreateCourseModalOpen] = useState(false);
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');

  const [isDragging, setIsDragging] = useState(false);
  const [uploadStage, setUploadStage] = useState('idle'); // 'idle' | 'uploading' | 'processing' | 'done'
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

  // Unified Course & Enrollment State
  const [playlistStore, setPlaylistStore] = useState(() => listTeacherPlaylists());
  const [assignments, setAssignments] = useState([]);
  const [activeStudents, setActiveStudents] = useState([]);

  // Add Lecture & Main Module quick form state
  const [addLectureCourseId, setAddLectureCourseId] = useState(null);
  const [addLectureModuleId, setAddLectureModuleId] = useState(null);
  const [lectureCode, setLectureCode] = useState('1.3');
  const [lectureTitle, setLectureTitle] = useState('');
  const [lectureVideoUrl, setLectureVideoUrl] = useState('');
  const [addModuleCourseId, setAddModuleCourseId] = useState(null);
  const [newModuleTitle, setNewModuleTitle] = useState('');
  const [renamingModuleId, setRenamingModuleId] = useState(null);
  const [renameModuleTitle, setRenameModuleTitle] = useState('');

  // Course-scoped Upload PDF targets
  const [uploadCourseId, setUploadCourseId] = useState('');
  const [uploadModuleId, setUploadModuleId] = useState('');
  const [uploadLectureId, setUploadLectureId] = useState('');

  // Drawers & Modals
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
  const [analyticsQuizId, setAnalyticsQuizId] = useState(null);
  const [renamingMatId, setRenamingMatId] = useState(null);
  const [renameMatDraft, setRenameMatDraft] = useState('');
  const [linkTargetByMat, setLinkTargetByMat] = useState({});

  // Dual-Confirmation Delete Modal State
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const [toastMessage, setToastMessage] = useState(null);

  const refreshWorkspaceData = async () => {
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
        prev.filter((m) => (m._id || m.id) !== deleteTarget.documentId)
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

    if (isFileObj && isPdf) {
      try {
        if (typeof fileOrName.arrayBuffer === 'function') {
          pdfBuffer = await fileOrName.arrayBuffer();
        }
        const pdfResult = await extractTextFromPdf(fileOrName);
        extractedText = pdfResult.text;
        pageCount = pdfResult.pageCount;
        chunks = pdfResult.chunks || [];
        setPdfStats({ pageCount: pdfResult.pageCount, totalRawChars: pdfResult.totalRawChars });
        setUploadedFileSummary({
          fileName,
          pageCount: pdfResult.pageCount,
          chunkCount: chunks.length,
        });

        // Document-level educational topic check AFTER boilerplate stripping (never dumps into textarea)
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

    // Build 3-5 logical chunks if not already chunked from PDF pages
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
      playlistStore?.playlists?.[0]?.id ||
      playlistStore?.playlists?.[0]?._id ||
      null;

    // Stage 1: Save Exact Intact PDF FIRST so students have immediate access
    const matRes = await saveCourseMaterial({
      documentId,
      title: titleClean,
      subject:
        (playlistStore?.playlists || []).find((p) => (p.id || p._id) === targetCourseId)?.title ||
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

    // Stage 3: Generate High-Yield Flashcards & MCQs Across Every Chunk (batches of 3 via Promise.allSettled)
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
            highlightSnippet: String(ch.text || '').slice(0, 180),
          }));

    const dedupedBank = knowledge.mcqs;
    const generatedFlashcards = knowledge.flashcards;
    let generatedFlashcardCount = generatedFlashcards.length;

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
      userRole,
    });
    setNewCourseTitle('');
    setNewCourseDesc('');
    setCreateCourseModalOpen(false);
    setPlaylistStore(listTeacherPlaylists());
    setToastMessage(`Created course "${newCourseTitle.trim()}".`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleAddLectureSubmit = async (e, courseId) => {
    e.preventDefault();
    if (!lectureTitle.trim()) return;
    await addPlaylistItem({
      playlistId: courseId,
      moduleId: addLectureModuleId || null,
      code: lectureCode.trim() || undefined,
      title: lectureTitle.trim(),
      videoUrl: lectureVideoUrl.trim(),
      userRole,
    });
    setAddLectureCourseId(null);
    setAddLectureModuleId(null);
    setLectureTitle('');
    setLectureVideoUrl('');
    setPlaylistStore(listTeacherPlaylists());
    setToastMessage(`Added sub-lecture "${lectureTitle.trim()}".`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleAddModuleSubmit = async (e, courseId) => {
    e.preventDefault();
    if (!newModuleTitle.trim()) return;
    await createMainModule({
      playlistId: courseId,
      title: newModuleTitle.trim(),
      userRole,
    });
    setAddModuleCourseId(null);
    setNewModuleTitle('');
    setPlaylistStore(listTeacherPlaylists());
    setToastMessage(`Added Main Module "${newModuleTitle.trim()}".`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const playlists = Array.isArray(playlistStore?.playlists) ? playlistStore.playlists : [];
  const allItems = Array.isArray(playlistStore?.items) ? playlistStore.items : [];
  const activeStudentById = new Map(activeStudents.map((s) => [s.id, s]));

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 dark:bg-slate-800 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center space-x-3 border border-slate-700">
          <Check className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold">{toastMessage}</span>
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
            Unified course builder, student enrollment drawer, and published quiz & PDF editor.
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

      {/* Unified Course & Material Manager (Courses | Published Quiz Banks) */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Course & Material Manager
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage courses, nested lectures, live student enrollment, and published quiz banks in one place.
            </p>
          </div>

          <div className="inline-flex p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 self-start">
            <button
              type="button"
              onClick={() => setActiveTab('courses')}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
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
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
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
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'pdfs'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Uploaded PDFs ({materials.length})
            </button>
          </div>
        </div>

        {/* TAB 1: Unified Courses Grid */}
        {activeTab === 'courses' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {playlists.map((course) => {
              const cid = course.id || course._id;
              const courseItems = allItems
                .filter((it) => (it.playlist_id || it.playlistId) === cid)
                .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
              const courseAsgs = assignments.filter((a) => a.courseId === cid);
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

              return (
                <div
                  key={cid}
                  data-testid={`unified-course-card-${cid}`}
                  className="rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <ListVideo className="w-4 h-4 text-indigo-500" />
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                            {course.title}
                          </h3>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                          {course.description || 'Structured video modules & grounded PDF quizzes'}
                        </p>
                      </div>
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 shrink-0">
                        {courseItems.length} Lectures
                      </span>
                    </div>

                    {/* 2-Level Curriculum: Main Module Folders -> Sub-Lectures */}
                    <div className="space-y-2.5">
                      {(() => {
                        const courseModules = normalizeCourseModules(cid, playlistStore);
                        if (courseModules.length === 0 && courseItems.length === 0) {
                          return <p className="text-xs text-slate-400 italic">No modules or lectures added yet.</p>;
                        }
                        return courseModules.map((mod) => (
                          <div
                            key={mod.id}
                            data-testid={`main-module-folder-${mod.id}`}
                            className="rounded-xl bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              {renamingModuleId === mod.id ? (
                                <div className="flex items-center gap-1.5 flex-1">
                                  <input
                                    type="text"
                                    value={renameModuleTitle}
                                    onChange={(e) => setRenameModuleTitle(e.target.value)}
                                    aria-label="Rename main module"
                                    className="flex-1 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-indigo-500 text-xs font-bold"
                                  />
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (!renameModuleTitle.trim()) return;
                                      await renameMainModule({
                                        moduleId: mod.id,
                                        title: renameModuleTitle.trim(),
                                        userRole,
                                      });
                                      setRenamingModuleId(null);
                                      setPlaylistStore(listTeacherPlaylists());
                                    }}
                                    className="px-2 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-2 min-w-0">
                                  <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                                    {mod.number} {mod.title}
                                  </span>
                                  {isTeacher && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRenamingModuleId(mod.id);
                                        setRenameModuleTitle(mod.title);
                                      }}
                                      title="Rename Main Module"
                                      className="p-1 text-slate-400 hover:text-indigo-500 cursor-pointer"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              )}
                              {isTeacher && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAddLectureCourseId(cid);
                                    setAddLectureModuleId(mod.id);
                                    setLectureCode(`${mod.number}.${(mod.lectures?.length || 0) + 1}`);
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>Add Sub-Lecture</span>
                                </button>
                              )}
                            </div>

                            <div className="space-y-1.5 pl-3 border-l-2 border-indigo-500/20">
                              {(mod.lectures || []).length === 0 ? (
                                <p className="text-[11px] text-slate-400 italic">No sub-lectures in this module yet.</p>
                              ) : (
                                mod.lectures.map((it) => {
                                  const iid = it.id || it._id;
                                  const mcqLen = (it.cached_mcqs || []).length;
                                  return (
                                    <div
                                      key={iid}
                                      data-testid={`lecture-row-${iid}`}
                                      className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                                    >
                                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate min-w-0 flex-1">
                                        <span className="font-mono text-indigo-500 mr-1.5">
                                          {it.code || `${mod.number}.1`}
                                        </span>
                                        {it.title}
                                      </span>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setLectureEditorState({
                                              isOpen: true,
                                              lectureId: iid,
                                              lecture: it,
                                              initialTab: 'notes',
                                            })
                                          }
                                          title="Open Notes & Auto-MCQ Generator"
                                          className="px-2 py-0.5 rounded-full bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-500 dark:text-indigo-300 text-[11px] font-bold cursor-pointer"
                                        >
                                          {mcqLen} MCQs
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setLecturePreviewState({
                                              isOpen: true,
                                              lectureId: iid,
                                              lecture: it,
                                              initialTab: 'video',
                                              courseTitle: course.title,
                                            })
                                          }
                                          aria-label={`Preview ${it.title}`}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                                        >
                                          <Eye className="w-3 h-3 text-indigo-400" />
                                          <span>Preview</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setLectureEditorState({
                                              isOpen: true,
                                              lectureId: iid,
                                              lecture: it,
                                              initialTab: 'details',
                                            })
                                          }
                                          aria-label={`Edit & Notes ${it.title}`}
                                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer"
                                        >
                                          <Pencil className="w-3 h-3 text-amber-400" />
                                          <span>Edit & Notes</span>
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        ));
                      })()}
                    </div>

                    {/* Inline Quick Add Main Module or Sub-Lecture */}
                    {isTeacher && addModuleCourseId === cid && (
                      <form
                        onSubmit={(e) => handleAddModuleSubmit(e, cid)}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-500/40 flex items-center gap-2"
                      >
                        <input
                          type="text"
                          required
                          value={newModuleTitle}
                          onChange={(e) => setNewModuleTitle(e.target.value)}
                          placeholder="Main Module Title (e.g. 2 Data Structures)"
                          className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setAddModuleCourseId(null)}
                          className="px-2 py-1 text-xs text-slate-500 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-3 py-1 rounded-lg bg-amber-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Create Module
                        </button>
                      </form>
                    )}

                    {isTeacher &&
                      (addLectureCourseId === cid ? (
                        <form
                          onSubmit={(e) => handleAddLectureSubmit(e, cid)}
                          className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-indigo-500/30 space-y-2"
                        >
                          <div className="grid grid-cols-4 gap-2">
                            <input
                              type="text"
                              value={lectureCode}
                              onChange={(e) => setLectureCode(e.target.value)}
                              placeholder="1.3"
                              className="col-span-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                            />
                            <input
                              type="text"
                              required
                              value={lectureTitle}
                              onChange={(e) => setLectureTitle(e.target.value)}
                              placeholder="Sub-Lecture Title"
                              className="col-span-3 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                            />
                          </div>
                          <input
                            type="url"
                            value={lectureVideoUrl}
                            onChange={(e) => setLectureVideoUrl(e.target.value)}
                            placeholder="Video URL (YouTube / Google Drive / MP4)"
                            className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setAddLectureCourseId(null);
                                setAddLectureModuleId(null);
                              }}
                              className="px-2.5 py-1 text-xs text-slate-500 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="px-3 py-1 rounded-lg bg-indigo-600 text-white text-xs font-bold cursor-pointer"
                            >
                              Add Sub-Lecture
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center gap-4">
                          <button
                            type="button"
                            onClick={() => setAddModuleCourseId(cid)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                            <span>Add Main Module</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddLectureCourseId(cid)}
                            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Sub-Lecture</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setUploadCourseId(cid);
                              setUploadModuleId('');
                              setUploadLectureId('');
                              setUploadModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            <UploadCloud className="w-3.5 h-3.5" />
                            <span>Upload PDF to Course</span>
                          </button>
                        </div>
                      ))}
                  </div>

                  {/* Clean Course Card Footer: Avatar Stack + Manage Students + Completion Analytics + Edit Course */}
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
              );
            })}
          </div>
        )}

        {/* TAB 2: Published Quiz Banks with Review & Edit + Analytics + Delete */}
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
                      <div className="flex items-center space-x-1.5 shrink-0">
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                          Published
                        </span>
                      </div>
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
                        <span>Review & Edit</span>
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
        {/* TAB 3: Uploaded PDFs Library (Rename, Link to Lecture, Preview, Delete) */}
        {activeTab === 'pdfs' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {materials.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6">
                No uploaded PDFs yet. Click &ldquo;+ Upload PDF / Notes&rdquo; to ingest coursework.
              </p>
            ) : (
              materials.map((mat) => {
                const mid = mat._id || mat.id;
                const chunkCount =
                  mat.topicIndex?.length ||
                  (playlistStore?.itemChunks || []).filter((c) => c.document_id === mid).length ||
                  1;
                const linkedLectures = allItems.filter(
                  (it) =>
                    it.attached_pdf_id === mid ||
                    (Array.isArray(it.attachedPdfs) && it.attachedPdfs.some((p) => p.id === mid)) ||
                    (playlistStore?.itemChunks || []).some(
                      (c) => c.playlist_item_id === (it.id || it._id) && c.document_id === mid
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

                    {/* Link to Lecture Selector */}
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
                          {allItems.map((it) => (
                            <option key={it.id || it._id} value={it.id || it._id}>
                              {it.code ? `${it.code} ` : ''}
                              {it.title}
                            </option>
                          ))}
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

                    {/* PDF Card Actions: Rename, Preview, Delete */}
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
                            lectureId: targetLec ? targetLec.id || targetLec._id : null,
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
        )}
      </div>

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

        {/* Target Course / Main Module / Sub-Lecture Scope */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Target Course *
            </label>
            <select
              aria-label="Target Course for PDF upload"
              value={uploadCourseId || playlists[0]?.id || playlists[0]?._id || ''}
              onChange={(e) => {
                setUploadCourseId(e.target.value);
                setUploadModuleId('');
                setUploadLectureId('');
              }}
              className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              {playlists.map((pl) => (
                <option key={pl.id || pl._id} value={pl.id || pl._id}>
                  {pl.title}
                </option>
              ))}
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
              {normalizeCourseModules(
                uploadCourseId || playlists[0]?.id || playlists[0]?._id,
                playlistStore
              ).map((mod) => (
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
                    (it.playlist_id || it.playlistId) ===
                      (uploadCourseId || playlists[0]?.id || playlists[0]?._id) &&
                    (!uploadModuleId || it.moduleId === uploadModuleId)
                )
                .map((it) => (
                  <option key={it.id || it._id} value={it.id || it._id}>
                    {it.code ? `${it.code} ` : ''}
                    {it.title}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {/* Clean File Summary Card (Never dumps raw PDF text into textarea) */}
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

        {/* Course Notes Textarea */}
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

        {/* Drop Zone */}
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
                    Quiz & Chapters Ready for "{currentFile}"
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
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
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
        {/* Per-File Batch Ingestion Status */}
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
              <input
                type="text"
                required
                value={newCourseTitle}
                onChange={(e) => setNewCourseTitle(e.target.value)}
                placeholder="Course Title (e.g., Operating Systems)"
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm"
              />
              <textarea
                rows={2}
                value={newCourseDesc}
                onChange={(e) => setNewCourseDesc(e.target.value)}
                placeholder="Short course description..."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              />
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

      {/* Course Management Drawer (Live Active Students + Read-Only Completion Analysis) */}
      <CourseManagementDrawer
        isOpen={drawerState.isOpen}
        onClose={() => setDrawerState((prev) => ({ ...prev, isOpen: false }))}
        course={drawerState.course}
        initialTab={drawerState.initialTab}
        existingAssignments={assignments}
        onAssignmentsChanged={refreshWorkspaceData}
      />

      {/* Published Content Editor (Review & Edit Courses / Quiz Banks & MCQs) */}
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

      {/* Dual-Confirmation Delete Modal */}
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

            {/* Step 2 Verification: Checkbox + Exact Name Match */}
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

      {/* Per-Lecture Editor & Notes-to-MCQ Generator */}
      <LectureEditorModal
        isOpen={lectureEditorState.isOpen}
        onClose={() => setLectureEditorState((prev) => ({ ...prev, isOpen: false }))}
        lectureId={lectureEditorState.lectureId}
        lecture={lectureEditorState.lecture}
        initialTab={lectureEditorState.initialTab}
        itemChunks={(playlistStore?.itemChunks || []).filter(
          (c) =>
            c.playlist_item_id ===
            (lectureEditorState.lectureId ||
              lectureEditorState.lecture?.id ||
              lectureEditorState.lecture?._id)
        )}
        userRole={userRole}
        onSaved={refreshWorkspaceData}
        onDeleted={refreshWorkspaceData}
        onPreviewLecture={(lecId, tab = 'video') => {
          setLectureEditorState((prev) => ({ ...prev, isOpen: false }));
          const lec = allItems.find((it) => (it.id || it._id) === lecId);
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
          const lec = allItems.find((it) => (it.id || it._id) === lecId);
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

      {/* Teacher Student-View Preview Modal (100% Read-Only) */}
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
            (lecturePreviewState.lectureId ||
              lecturePreviewState.lecture?.id ||
              lecturePreviewState.lecture?._id)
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
