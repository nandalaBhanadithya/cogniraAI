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
} from 'lucide-react';
import {
  executeAiAction,
  validateCourseworkFile,
  MAX_PDF_ACADEMIC_CHARS,
  validateAcademicText,
} from '../services/aiClient';
import { extractTextFromPdf } from '../services/pdfExtractor';
import {
  saveCourseMaterial,
  saveQuiz,
  listQuizzesWithMaterials,
  getCachedQuizzesWithMaterials,
} from '../services/dbClient';

export default function TeacherStudio({
  scheduledClasses,
  onScheduleClass,
  onTriggerNotification,
  teacherUploads,
  onUploadLecture,
  onAiStateUpdate,
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [uploadStage, setUploadStage] = useState('idle'); // 'idle' | 'uploading' | 'processing' | 'done'
  const [currentFile, setCurrentFile] = useState(null);
  const [generatedAiResult, setGeneratedAiResult] = useState(null);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [transcriptExcerpt, setTranscriptExcerpt] = useState('');
  const [pdfStats, setPdfStats] = useState(null);
  const [persistedQuizzes, setPersistedQuizzes] = useState(() => getCachedQuizzesWithMaterials());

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

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      const validation = validateCourseworkFile(file);
      if (!validation.valid) {
        setGuardrailAlert(validation.reason);
        return;
      }
      setGuardrailAlert(null);
      simulateUpload(file);
    }
  };

  const handleFileSelect = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      const validation = validateCourseworkFile(file);
      if (!validation.valid) {
        setGuardrailAlert(validation.reason);
        e.target.value = '';
        return;
      }
      setGuardrailAlert(null);
      simulateUpload(file);
    }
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

    if (isFileObj && isPdf) {
      try {
        const pdfResult = await extractTextFromPdf(fileOrName);
        extractedText = pdfResult.text;
        pageCount = pdfResult.pageCount;
        setPdfStats({ pageCount: pdfResult.pageCount });
        setTranscriptExcerpt(pdfResult.text);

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
        return;
      }
    } else if (transcriptExcerpt) {
      const textCheck = validateAcademicText(transcriptExcerpt, MAX_PDF_ACADEMIC_CHARS);
      if (!textCheck.valid) {
        setGuardrailAlert(textCheck.reason);
        setUploadStage('idle');
        return;
      }
    }

    setUploadStage('processing');

    const actionToRun =
      isPdf || (extractedText && extractedText.length > 300)
        ? 'process_pdf_material'
        : 'teacher_process';

    const aiData = await executeAiAction(actionToRun, {
      topic: fileName.replace(/\.[^/.]+$/, ''),
      extracted_text:
        extractedText ||
        `Course material ${fileName} covering core concepts and practice problems.`,
      transcript:
        extractedText ||
        `Lecture ${fileName} covering core concepts and practice problems.`,
    });

    if (aiData?.quota && onAiStateUpdate) {
      onAiStateUpdate({
        tier: aiData.tier,
        tierLabel: aiData.tierLabel,
        quota: aiData.quota,
      });
    }

    if (aiData?.blocked) {
      setUploadStage('idle');
      setGuardrailAlert(aiData.reason);
      return;
    }

    const topicIndex = aiData.topicIndex || [
      {
        sectionTitle: `${fileName.replace(/\.[^/.]+$/, '')} — Core Concepts`,
        pageRef: 'Pages 1–3',
        importance: 'High',
        keyConcepts: ['Core Principles', 'Applied Reasoning'],
        highlightSnippet: 'Key architectural principles and boundary conditions extracted from your PDF.',
      },
    ];
    const chapters = aiData.chapters || [];

    const generatedQuestions = aiData.questions || [];
    const fallbackQuizzes = aiData.quizzes || [];

    if (generatedQuestions.length > 0) {
      const matRes = await saveCourseMaterial({
        title: fileName.replace(/\.[^/.]+$/, ''),
        subject: 'Course Curriculum',
        sourceType: isPdf ? 'pdf' : 'video',
        pageCount: pageCount || 10,
        extractedText: (extractedText || fileName).slice(0, MAX_PDF_ACADEMIC_CHARS),
        topicIndex,
        pdfBase64,
        fileName,
        mimeType: isFileObj ? fileOrName.type || 'application/pdf' : 'application/pdf',
      });
      if (matRes?.data) {
        const quizRes = await saveQuiz({
          materialId: matRes.data.id,
          title: fileName.replace(/\.[^/.]+$/, ''),
          difficultyTarget: '5-8/10',
          questions: generatedQuestions,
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
      isPdf: isPdf || topicIndex.length > 0,
      topicIndex,
      chapters,
      questions: generatedQuestions,
      quizzes: fallbackQuizzes,
    };

    setGeneratedAiResult(result);
    setUploadStage('done');
    onUploadLecture(result);
    setToastMessage(`Published quiz & chapters for "${fileName}"`);
    setTimeout(() => setToastMessage(null), 4000);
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

      {/* SECTION 1: Upload PDF / Notes */}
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
                Drag and drop a PDF or lecture recording here
              </p>
              <label className="cursor-pointer inline-flex items-center px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 font-semibold text-xs hover:border-indigo-500">
                <span>Browse Files</span>
                <input
                  type="file"
                  accept=".mp4,.mov,.pdf,.pptx,.txt,.md"
                  className="hidden"
                  onChange={handleFileSelect}
                />
              </label>
            </div>
          )}

          {(uploadStage === 'uploading' || uploadStage === 'processing') && (
            <div className="max-w-sm mx-auto space-y-3 py-4">
              <Sparkles className="w-8 h-8 mx-auto text-indigo-600 dark:text-indigo-400 animate-pulse" />
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {uploadStage === 'uploading'
                  ? `Reading "${currentFile}"...`
                  : 'Creating chapters and practice questions...'}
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
      </div>

      {/* SECTION 2: Generated Quiz Preview & Materials */}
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
          {persistedQuizzes.map((qz) => (
            <div
              key={qz.id}
              className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {qz.courses_materials?.title || 'Course Assessment'}
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {qz.questions_json?.length || 0} practice questions
                  </p>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  Published
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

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
