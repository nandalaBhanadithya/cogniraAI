import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Eye,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildProportionalCourseExam,
  getCourseExamConfig,
  saveCourseExamConfig,
} from '../services/courseExamSampler';
import { listTeacherPlaylists, normalizeCourseModules } from '../services/playlistClient';
import { getCachedMaterials } from '../services/dbClient';
import { generateKnowledgeFromChunks } from '../services/mcqGenerator';
import { chunkPdfPages } from '../services/quizEngine';
import FullViewQuizArena from './student/FullViewQuizArena';

const LETTERS = ['A', 'B', 'C', 'D'];

export default function CourseExamModal({
  isOpen = false,
  onClose,
  course = null,
  onSaved,
}) {
  // 100% unconditional top-level hooks
  const courseId = course?.id || course?._id || '';
  const [title, setTitle] = useState('');
  const [targetCount, setTargetCount] = useState(2);
  const [defaultTargetCount, setDefaultTargetCount] = useState(2);
  const [lectureVideoCount, setLectureVideoCount] = useState(1);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(45);
  const [useAggregated, setUseAggregated] = useState(true);
  const [customQuestions, setCustomQuestions] = useState([]);
  const [aiGeneratedQuestions, setAiGeneratedQuestions] = useState([]);
  const [statusNotice, setStatusNotice] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);

  // Inline custom exam question form
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [qPrompt, setQPrompt] = useState('');
  const [qOptions, setQOptions] = useState(['', '', '', '']);
  const [qCorrectIdx, setQCorrectIdx] = useState(0);
  const [qModuleId, setQModuleId] = useState('');
  const [qExplanation, setQExplanation] = useState('');

  const modules = useMemo(() => {
    if (!isOpen || !courseId) return [];
    return normalizeCourseModules(courseId);
  }, [isOpen, courseId]);

  const hydrate = useCallback(() => {
    if (!isOpen || !courseId) return;
    const cfg = getCourseExamConfig(courseId);
    setTitle(cfg.title);
    setTargetCount(cfg.targetCount);
    setDefaultTargetCount(cfg.defaultTargetCount);
    setLectureVideoCount(cfg.lectureVideoCount);
    setTimeLimitMinutes(cfg.timeLimitMinutes);
    setUseAggregated(cfg.useAggregated);
    setCustomQuestions(cfg.customQuestions || []);
    setAiGeneratedQuestions(cfg.aiGeneratedQuestions || []);
    setStatusNotice('');
    setPreviewOpen(false);
    setShowCustomForm(false);
    setQModuleId('');
  }, [isOpen, courseId]);

  useEffect(() => {
    if (!isOpen || !courseId) return;
    hydrate();
  }, [isOpen, courseId, hydrate]);

  const examPreview = useMemo(() => {
    if (!isOpen || !courseId) {
      return { questions: [], totalAvailable: 0, moduleBreakdown: [] };
    }
    return buildProportionalCourseExam(courseId, {
      targetCount,
      useAggregated,
      customQuestions,
      aiGeneratedQuestions,
    });
  }, [isOpen, courseId, targetCount, useAggregated, customQuestions, aiGeneratedQuestions]);

  if (!isOpen || !course) return null;

  const persistConfig = (patch = {}) => {
    const saved = saveCourseExamConfig(courseId, {
      title: title.trim() || `${course.title} — Final Comprehensive Exam`,
      targetCount: Math.max(1, Number(targetCount) || defaultTargetCount),
      timeLimitMinutes: Math.max(5, Number(timeLimitMinutes) || 45),
      useAggregated,
      customQuestions,
      aiGeneratedQuestions,
      ...patch,
    });
    onSaved?.(saved);
    return saved;
  };

  const handleGenerateFromCourseMaterial = async () => {
    setGeneratingAi(true);
    setStatusNotice('');
    try {
      const store = listTeacherPlaylists();
      const courseItems = (store.items || []).filter(
        (it) => (it.playlist_id || it.playlistId) === courseId
      );
      const mats = getCachedMaterials();
      const textParts = [];
      for (const it of courseItems) {
        if (it.attached_notes || it.lectureNotes) {
          textParts.push(it.attached_notes || it.lectureNotes);
        }
        if (it.transcriptText) textParts.push(it.transcriptText);
        for (const pdf of it.attachedPdfs || []) {
          const mat = mats.find((m) => (m._id || m.id) === pdf.id);
          if (mat?.rawText) textParts.push(mat.rawText);
        }
      }
      const combinedText =
        textParts.join('\n\n').trim() ||
        `${course.title}: ${course.description || 'Core concepts and problem solving.'}`;

      const chunks = chunkPdfPages([{ pageNumber: 1, text: combinedText }], 900);
      const res = await generateKnowledgeFromChunks(chunks, { topic: course.title });
      const generated = (res?.mcqs || []).map((q, idx) => ({
        ...q,
        id: q.id || `exam-ai-${Date.now()}-${idx}`,
        moduleId: modules[idx % Math.max(1, modules.length)]?.id || 'general',
        moduleTitle: modules[idx % Math.max(1, modules.length)]?.title || 'Course Core',
      }));
      const nextAi = [...aiGeneratedQuestions, ...generated];
      setAiGeneratedQuestions(nextAi);
      persistConfig({ aiGeneratedQuestions: nextAi });
      setStatusNotice(`Generated ${generated.length} exam MCQs from course material.`);
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleAddCustomQuestion = (e) => {
    e?.preventDefault();
    const cleanPrompt = qPrompt.trim();
    const cleanOpts = qOptions.map((o) => String(o || '').trim());
    if (!cleanPrompt || cleanOpts.some((o) => !o)) return;

    const targetMod = modules.find((m) => m.id === qModuleId) || modules[0] || null;
    const newQ = {
      id: `exam-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      question: cleanPrompt,
      options: cleanOpts,
      correctIndex: qCorrectIdx,
      moduleId: targetMod?.id || 'general',
      moduleTitle: targetMod?.title || 'Course Core',
      conceptTag: targetMod?.title || course.title,
      explanation: qExplanation.trim(),
    };

    const nextCustom = [...customQuestions, newQ];
    setCustomQuestions(nextCustom);
    persistConfig({ customQuestions: nextCustom });

    setQPrompt('');
    setQOptions(['', '', '', '']);
    setQCorrectIdx(0);
    setQExplanation('');
    setShowCustomForm(false);
    setStatusNotice(`Added custom exam question (${nextCustom.length} custom total).`);
  };

  if (previewOpen) {
    return (
      <FullViewQuizArena
        userId="teacher-exam-preview"
        courseId={courseId}
        lectureId={`course-exam-${courseId}`}
        topicTitle={title || `${course.title} — Final Comprehensive Exam`}
        questions={examPreview.questions}
        mode="course_exam"
        timeLimitMinutes={timeLimitMinutes}
        isPreviewMode={true}
        fullScreen={true}
        onBack={() => setPreviewOpen(false)}
      />
    );
  }

  return (
    <div
      data-testid="course-exam-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-4xl w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5" />
              Course Exam Studio
            </p>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Configure Final Course Exam — {course.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Course Exam Studio"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {statusNotice && (
            <div
              role="status"
              className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold"
            >
              {statusNotice}
            </div>
          )}

          {/* Exam Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="sm:col-span-2">
              <label
                htmlFor="course-exam-title"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Exam Title
              </label>
              <input
                id="course-exam-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-semibold"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="course-exam-count"
                  className="font-bold text-slate-700 dark:text-slate-300"
                >
                  Question Count
                </label>
                <button
                  type="button"
                  onClick={() => setTargetCount(defaultTargetCount)}
                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Reset ({lectureVideoCount}×2)</span>
                </button>
              </div>
              <input
                id="course-exam-count"
                type="number"
                min={1}
                value={targetCount}
                onChange={(e) => setTargetCount(Math.max(1, Number(e.target.value || 1)))}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono font-bold"
              />
            </div>

            <div>
              <label
                htmlFor="course-exam-time"
                className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Time Limit (Mins)
              </label>
              <input
                id="course-exam-time"
                type="number"
                min={5}
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(Math.max(5, Number(e.target.value || 45)))}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono font-bold"
              />
            </div>
          </div>

          {/* 3 Question Source Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                const next = !useAggregated;
                setUseAggregated(next);
                persistConfig({ useAggregated: next });
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-bold border cursor-pointer transition-colors ${
                useAggregated
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Aggregate from All Module Quizzes ({useAggregated ? 'ON' : 'OFF'})</span>
            </button>

            <button
              type="button"
              disabled={generatingAi}
              onClick={handleGenerateFromCourseMaterial}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold cursor-pointer"
            >
              {generatingAi ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Generate from Course Lecture Material</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCustomForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Add Custom Exam Question</span>
            </button>
          </div>

          {/* Inline Custom Exam Question Form */}
          {showCustomForm && (
            <form
              onSubmit={handleAddCustomQuestion}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-indigo-400/40 space-y-3"
            >
              <p className="font-extrabold text-indigo-600 dark:text-indigo-400">
                Add Custom Faculty Exam MCQ
              </p>
              <textarea
                rows={2}
                required
                value={qPrompt}
                onChange={(e) => setQPrompt(e.target.value)}
                placeholder="Enter exam question prompt..."
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {LETTERS.map((letter, idx) => (
                  <div
                    key={letter}
                    className={`flex items-center gap-2 p-2 rounded-xl border ${
                      qCorrectIdx === idx
                        ? 'bg-emerald-500/15 border-emerald-500/40'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="exam-custom-correct"
                      checked={qCorrectIdx === idx}
                      onChange={() => setQCorrectIdx(idx)}
                      aria-label={`Exam Option ${letter} Correct`}
                      className="accent-emerald-600 cursor-pointer"
                    />
                    <span className="font-mono font-bold">{letter}.</span>
                    <input
                      type="text"
                      required
                      value={qOptions[idx]}
                      onChange={(e) => {
                        const next = [...qOptions];
                        next[idx] = e.target.value;
                        setQOptions(next);
                      }}
                      placeholder={`Option ${letter}`}
                      className="flex-1 bg-transparent focus:outline-none"
                    />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  aria-label="Target Module"
                  value={qModuleId}
                  onChange={(e) => setQModuleId(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                >
                  <option value="">Assign to Module (Default: Module 1)</option>
                  {modules.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.number}. {m.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  placeholder="Explanation (optional)"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomForm(false)}
                  className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                >
                  Save Exam Question
                </button>
              </div>
            </form>
          )}

          {/* Live Module Distribution Breakdown */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 dark:text-slate-100">
                Stratified Topic Distribution ({examPreview.questions.length} / {targetCount} Qs sampled from {examPreview.totalAvailable} pool)
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {examPreview.moduleBreakdown.map((mb) => (
                <div
                  key={mb.moduleId}
                  className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                >
                  <span className="font-semibold truncate">
                    {mb.moduleNumber}. {mb.moduleTitle}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-mono font-bold shrink-0">
                    {mb.selectedCount} Qs
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Custom / AI Exam Questions List */}
          {(customQuestions.length > 0 || aiGeneratedQuestions.length > 0) && (
            <div className="space-y-2">
              <h3 className="font-extrabold text-slate-800 dark:text-slate-200">
                Custom &amp; Exam-Only Questions ({customQuestions.length + aiGeneratedQuestions.length})
              </h3>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {[...customQuestions, ...aiGeneratedQuestions].map((q) => (
                  <div
                    key={q.id}
                    className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                        {q.question}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Module: {q.moduleTitle || 'General'} • Answer: {LETTERS[q.correctIndex ?? 0]}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextCustom = customQuestions.filter((c) => c.id !== q.id);
                        const nextAi = aiGeneratedQuestions.filter((a) => a.id !== q.id);
                        setCustomQuestions(nextCustom);
                        setAiGeneratedQuestions(nextAi);
                        persistConfig({
                          customQuestions: nextCustom,
                          aiGeneratedQuestions: nextAi,
                        });
                      }}
                      aria-label={`Remove exam question ${q.question}`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={examPreview.questions.length === 0}
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Preview Exam ({timeLimitMinutes}m Arena)</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              onClick={() => {
                persistConfig();
                setStatusNotice('Course exam configuration saved.');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Save Exam Settings</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
