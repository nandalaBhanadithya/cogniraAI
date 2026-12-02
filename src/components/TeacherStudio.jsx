// src/components/TeacherStudio.jsx
import React, { useState, useEffect } from 'react';
import {
  UploadCloud,
  FileVideo,
  FileText,
  Sparkles,
  Calendar,
  Plus,
  Layers,
  Users,
  Check,
  BellRing,
  AlertTriangle,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  SlidersHorizontal,
  Trash2,
  ShieldAlert,
} from 'lucide-react';
import {
  executeAiAction,
  validateCourseworkFile,
  MAX_PDF_ACADEMIC_CHARS,
  validateAcademicText,
  validateDocumentTopicOnce,
} from '../services/aiClient';
import { extractTextFromPdf } from '../services/pdfExtractor';
import {
  saveCourseMaterial,
  saveQuiz,
  saveQuestionBank,
  getQuestionBankCount,
  deleteDocumentCascade,
  listQuizzesWithMaterials,
  getCachedQuizzesWithMaterials,
} from '../services/dbClient';
import {
  chunkPdfPages,
  deduplicateQuestionBank,
  MAX_PDF_BANK_CHARS,
} from '../services/quizEngine';
import TeacherPlaylistBuilder from './TeacherPlaylistBuilder';

export default function TeacherStudio({
  userRole = 'teacher',
  scheduledClasses,
  onScheduleClass,
  onTriggerNotification,
  teacherUploads,
  onUploadLecture,
  onAiStateUpdate,
}) {
  const isTeacher = userRole === 'teacher';
  const [isDragging, setIsDragging] = useState(false);
  const [uploadStage, setUploadStage] = useState('idle'); // 'idle' | 'uploading' | 'processing' | 'done'
  const [currentFile, setCurrentFile] = useState(null);
  const [generatedAiResult, setGeneratedAiResult] = useState(null);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [transcriptExcerpt, setTranscriptExcerpt] = useState('');
  const [pdfStats, setPdfStats] = useState(null);
  const [bankProgress, setBankProgress] = useState(null); // { batch, totalBatches, count }
  const [batchStatuses, setBatchStatuses] = useState([]); // [{ id, filename, status, detail }]
  const [persistedQuizzes, setPersistedQuizzes] = useState(() => getCachedQuizzesWithMaterials());

  // Dual-Confirmation Delete Modal State
  const [deleteTarget, setDeleteTarget] = useState(null); // { documentId, title }
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  // Progressive disclosure: hide secondary session settings & timetable by default
  const [showSessionSettings, setShowSessionSettings] = useState(false);

  // New Class Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState('Live Interactive Lab');
  const [newDateTime, setNewDateTime] = useState('');
  const [newBuffer, setNewBuffer] = useState('±2 Hours Buffer Window');
  const [newGrace, setNewGrace] = useState('24h Notification Grace Period');

  const [dispatchedClassId, setDispatchedClassId] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  useEffect(() => {
    listQuizzesWithMaterials().then((res) => {
      if (res?.data) setPersistedQuizzes(res.data);
    });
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
          idx === i ? { ...item, status: 'Processing', detail: 'Extracting pages & chunking...' } : item
        )
      );
      const outcome = await simulateUpload(file);
      setBatchStatuses((prev) =>
        prev.map((item, idx) =>
          idx === i
            ? {
                ...item,
                status: outcome?.ok ? 'Indexed & Ready' : 'Rejected',
                detail: outcome?.detail || 'Completed',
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
      setPersistedQuizzes((prev) =>
        prev.filter((q) => (q.materialId || q.material_id) !== deleteTarget.documentId)
      );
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

  const simulateUpload = async (fileOrName) => {
    const isFileObj = typeof fileOrName !== 'string';
    const fileName = isFileObj ? fileOrName.name : fileOrName;
    const isPdf = fileName.toLowerCase().endsWith('.pdf');

    setCurrentFile(fileName);
    setUploadStage('uploading');
    setPdfStats(null);

    let extractedText = transcriptExcerpt;
    let pageCount = 0;
    let pdfBase64 = null;
    let chunks = [];

    if (isFileObj && isPdf) {
      try {
        const pdfResult = await extractTextFromPdf(fileOrName);
        extractedText = pdfResult.text;
        pageCount = pdfResult.pageCount;
        chunks = pdfResult.chunks || [];
        setPdfStats({ pageCount: pdfResult.pageCount, totalRawChars: pdfResult.totalRawChars });
        setTranscriptExcerpt(pdfResult.text);

        // Document-level educational topic check ONCE per file using title + first 3,000 chars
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
    const allTopicIndex = [];
    const rawGeneratedQuestions = [];
    const existingConceptTitles = [];

    // Process chunks in batches of 2 so Gemini covers every page range without overlapping concepts
    const batchSize = 2;
    const totalBatches = Math.max(1, Math.ceil(chunks.length / batchSize));
    setBankProgress({ batch: 1, totalBatches, count: 0 });

    for (let b = 0; b < chunks.length; b += batchSize) {
      const batchChunks = chunks.slice(b, b + batchSize);
      const batchNum = Math.floor(b / batchSize) + 1;

      const batchResults = await Promise.all(
        batchChunks.map((ch) =>
          executeAiAction('generate_chunk_mcqs', {
            topic: titleClean,
            pageRef: ch.pageRef,
            chunkIndex: ch.chunkIndex,
            extracted_text: ch.text,
            existingConceptTitles: [...existingConceptTitles],
          })
        )
      );

      for (let rIdx = 0; rIdx < batchResults.length; rIdx++) {
        const aiData = batchResults[rIdx];
        const ch = batchChunks[rIdx];

        if (aiData?.quota && onAiStateUpdate) {
          onAiStateUpdate({
            tier: aiData.tier,
            tierLabel: aiData.tierLabel,
            quota: aiData.quota,
          });
        }
        if (aiData?.blocked) {
          setUploadStage('idle');
          setBankProgress(null);
          setGuardrailAlert(aiData.reason);
          return;
        }

        if (Array.isArray(aiData?.topicIndex)) {
          allTopicIndex.push(...aiData.topicIndex);
        }
        if (Array.isArray(aiData?.questions)) {
          for (const q of aiData.questions) {
            const cTag = q.metadata?.concept_tag || q.conceptTag;
            if (cTag && !existingConceptTitles.includes(cTag)) {
              existingConceptTitles.push(cTag);
            }
            rawGeneratedQuestions.push({
              ...q,
              pageRef: q.pageRef || ch.pageRef,
            });
          }
        }
      }

      const dedupedSoFar = deduplicateQuestionBank(rawGeneratedQuestions);
      setBankProgress({
        batch: batchNum,
        totalBatches,
        count: dedupedSoFar.length,
      });
    }

    const topicIndex =
      allTopicIndex.length > 0
        ? allTopicIndex
        : [
            {
              sectionTitle: `${titleClean} — Core Concepts`,
              pageRef: 'Pages 1–3',
              importance: 'High',
              keyConcepts: ['Core Principles', 'Applied Reasoning'],
              highlightSnippet:
                'Key architectural principles and boundary conditions extracted from your PDF.',
            },
          ];

    const dedupedBank = deduplicateQuestionBank(rawGeneratedQuestions);

    const documentId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `doc-${Date.now()}`;

    if (dedupedBank.length > 0) {
      const matRes = await saveCourseMaterial({
        documentId,
        title: titleClean,
        subject: 'Course Curriculum',
        sourceType: isPdf ? 'pdf' : 'video',
        pageCount: pageCount || Math.max(1, chunks.length * 2),
        extractedText: (extractedText || fileName).slice(0, MAX_PDF_BANK_CHARS),
        topicIndex,
        pdfBase64,
        fileName,
        mimeType: isFileObj ? fileOrName.type || 'application/pdf' : 'application/pdf',
        uploadedBy: 'Dr. Aris Thorne',
        chunks,
        userRole,
      });

      if (matRes?.data) {
        const materialId = matRes.data.id;
        await saveQuestionBank(materialId, dedupedBank);

        const quizRes = await saveQuiz({
          materialId,
          title: titleClean,
          difficultyTarget: '5-8/10',
          questions: dedupedBank.slice(0, 6),
        });
        if (quizRes?.data) {
          setPersistedQuizzes((prev) => [
            { ...quizRes.data, courses_materials: matRes.data },
            ...prev,
          ]);
        }
      }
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
    onUploadLecture(result);
    setToastMessage(
      `${dedupedBank.length} Unique MCQs Stored • Supports ${Math.max(
        1,
        Math.floor(dedupedBank.length / 6)
      )} Non-Repeating 6-Question Tests`
    );
    setTimeout(() => setToastMessage(null), 5000);
    return {
      ok: true,
      detail: `${chunks.length} chunk(s) • ${dedupedBank.length} unique MCQs`,
    };
  };

  const handleScheduleSubmit = (e) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    const newClass = {
      id: `cls-${Date.now()}`,
      title: newTitle,
      course: 'Course Session',
      instructor: 'Dr. Aris Thorne',
      dateTime: newDateTime || 'Thursday, Dec 11 • 3:00 PM EST',
      format: newType,
      enrolledCount: 145,
      reschedulingWindow: newBuffer,
      gracePeriod: newGrace,
      autoReminders: true,
      status: 'Confirmed',
      tags: ['Scheduled'],
    };

    onScheduleClass(newClass);
    setIsModalOpen(false);
    setNewTitle('');
    setNewDateTime('');
    setToastMessage(`Scheduled "${newClass.title}".`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleTriggerNotify = (classItem) => {
    setDispatchedClassId(classItem.id);
    onTriggerNotification(classItem.id);
    setToastMessage(`Notified ${classItem.enrolledCount} enrolled students.`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 dark:bg-slate-800 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center space-x-3 border border-slate-700">
          <Check className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Calm Header */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mb-1">
            Instructor Workspace
          </p>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            Teacher Studio
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Upload course PDFs or lecture notes to generate structured chapters and practice quizzes.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSessionSettings(!showSessionSettings)}
          className="inline-flex items-center space-x-2 px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs sm:text-sm transition-colors cursor-pointer shrink-0"
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>Session Settings</span>
          {showSessionSettings ? (
            <ChevronUp className="w-4 h-4" />
          ) : (
            <ChevronDown className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* SECTION 1: Upload PDF / Notes (Teacher-Only RBAC) */}
      {isTeacher && (
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-6">
        <div className="flex items-center space-x-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <UploadCloud className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              Upload PDF or Lecture Notes
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Supports .pdf, .pptx, .mp4, .mov, .txt, and .md files
            </p>
          </div>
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
              if (val.length > MAX_PDF_ACADEMIC_CHARS) {
                setGuardrailAlert('Coursework text is limited to 12,000 characters.');
                setTranscriptExcerpt(val.slice(0, MAX_PDF_ACADEMIC_CHARS));
              } else {
                const check = validateAcademicText(val, MAX_PDF_ACADEMIC_CHARS);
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
                  accept=".mp4,.mov,.pdf,.pptx,.txt,.md"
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-1.5">
                    <Layers className="w-3.5 h-3.5 text-indigo-500" />
                    <span>
                      {generatedAiResult.topicIndex?.length > 0
                        ? 'Document Concept Index'
                        : 'Video Chapters'}
                    </span>
                  </span>
                  {generatedAiResult.topicIndex?.length > 0
                    ? generatedAiResult.topicIndex.map((sec, idx) => (
                        <div
                          key={idx}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 space-y-1 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {sec.sectionTitle}
                            </span>
                            <span className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 shrink-0">
                              {sec.pageRef}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {sec.highlightSnippet}
                          </p>
                        </div>
                      ))
                    : generatedAiResult.chapters.map((ch, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between text-xs p-2 rounded-xl bg-slate-50 dark:bg-slate-900/60"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {ch.title}
                          </span>
                          <span className="font-mono text-indigo-600 dark:text-indigo-400">
                            {ch.time}
                          </span>
                        </div>
                      ))}
                </div>

                <div className="p-4 rounded-2xl bg-white dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Generated Quiz Preview</span>
                  </span>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {generatedAiResult.questions?.length > 0
                      ? generatedAiResult.questions.map((q, idx) => (
                          <div key={q.id || idx} className="text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              Q{idx + 1}. {q.question}
                            </p>
                          </div>
                        ))
                      : generatedAiResult.quizzes?.map((qz, idx) => (
                          <div key={idx} className="text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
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
                    <span className="text-slate-500 dark:text-slate-400">{b.detail}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        b.status === 'Indexed & Ready'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : b.status === 'Rejected'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      )}

      {/* SECTION 2: Learning Playlists & Module Builder */}
      {isTeacher && <TeacherPlaylistBuilder userRole={userRole} />}

      {/* SECTION 3: Generated Quiz Preview & Materials */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            Published Course Quizzes ({persistedQuizzes.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Available in Student Assessments
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {persistedQuizzes.map((qz) => {
            const matId = qz.materialId || qz.material_id;
            const matTitle = qz.courses_materials?.title || qz.title || 'Course Assessment';
            const bankCount = getQuestionBankCount(matId) || qz.questions_json?.length || 0;
            const nonRepeatingTests = Math.max(1, Math.floor(bankCount / 6));
            return (
              <div
                key={qz.id}
                className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2"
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
                    {isTeacher && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget({ documentId: matId, title: matTitle });
                          setDeleteConfirmChecked(false);
                          setDeleteConfirmText('');
                        }}
                        title="Delete PDF & indexed chunks"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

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

      {/* Collapsible Secondary Drawer: Session Settings & Timetable */}
      {showSessionSettings && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center space-x-2.5">
              <Calendar className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Class Schedule & Notifications
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage live sessions, rescheduling windows, and student reminders
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Schedule Class</span>
            </button>
          </div>

          <div className="space-y-3">
            {scheduledClasses.map((cls) => {
              const isNotified = dispatchedClassId === cls.id;
              return (
                <div
                  key={cls.id}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {cls.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>{cls.dateTime}</span>
                      <span>•</span>
                      <span className="flex items-center">
                        <Users className="w-3.5 h-3.5 mr-1" />
                        {cls.enrolledCount} students
                      </span>
                      <span>•</span>
                      <span>{cls.reschedulingWindow}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTriggerNotify(cls)}
                    className={`inline-flex items-center justify-center space-x-2 px-3.5 py-2 rounded-xl font-semibold text-xs cursor-pointer ${
                      isNotified
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                    }`}
                  >
                    {isNotified ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Notified</span>
                      </>
                    ) : (
                      <>
                        <BellRing className="w-3.5 h-3.5" />
                        <span>Send Reminder</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Schedule Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                Schedule Online Class
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleScheduleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Session Title
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Live Lab: Quantization Techniques"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Format
                  </label>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
                  >
                    <option>Live Interactive Lab</option>
                    <option>Asynchronous On-Demand</option>
                    <option>Weekly Office Hours</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Date & Time
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Dec 10 • 3:00 PM EST"
                    value={newDateTime}
                    onChange={(e) => setNewDateTime(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-400 font-semibold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
                >
                  Publish Session
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
