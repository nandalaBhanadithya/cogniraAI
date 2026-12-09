// src/components/PublishedContentEditor.jsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Save,
  Check,
  Search,
  Trash2,
  ArrowUp,
  ArrowDown,
  FileText,
  HelpCircle,
} from 'lucide-react';
import {
  getQuestionBank,
  updatePublishedQuizAndMaterial,
} from '../services/dbClient';
import { updatePlaylistDetails } from '../services/playlistClient';
import CrushDeleteButton from './CrushDeleteButton';

const MCQS_PER_PAGE = 5;

export default function PublishedContentEditor({
  isOpen = false,
  onClose,
  mode = 'quiz', // 'course' | 'quiz'
  course = null,
  courseItems = [],
  quiz = null,
  courses = [],
  materials = [],
  onSaved,
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [courseCode, setCourseCode] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [linkedCourseId, setLinkedCourseId] = useState('');
  const [editableItems, setEditableItems] = useState([]);
  const [linkedMaterialIds, setLinkedMaterialIds] = useState([]);
  const [mcqs, setMcqs] = useState([]);
  const [mcqSearch, setMcqSearch] = useState('');
  const [mcqPage, setMcqPage] = useState(1);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const quizMatId = quiz?.materialId || quiz?.material_id || '';
  const quizId = quiz?.id || quiz?._id || '';

  useEffect(() => {
    if (!isOpen) return;
    setSavedToast(false);
    setMcqSearch('');
    setMcqPage(1);

    if (mode === 'course' && course) {
      setTitle(course.title || '');
      setDescription(course.description || '');
      setCourseCode(course.courseCode || '');
      setCoverImageUrl(course.coverImageUrl || '');
      setEditableItems(
        (courseItems || []).map((it) => ({ ...it }))
      );
      setLinkedMaterialIds(
        Array.isArray(course.linkedMaterialIds) ? course.linkedMaterialIds : []
      );
    } else if (mode === 'quiz' && quiz) {
      setTitle(quiz.courses_materials?.title || quiz.title || '');
      setDescription(
        quiz.courses_materials?.description || quiz.description || ''
      );
      setLinkedCourseId(quiz.linkedCourseId || '');
      const bank = getQuestionBank(quizMatId);
      setMcqs(
        (Array.isArray(bank) ? bank : []).map((q, idx) => ({
          ...q,
          id: q.id || `mcq-${idx}`,
          question: q.question || '',
          options: Array.isArray(q.options)
            ? [...q.options, '', '', '', ''].slice(0, 4)
            : ['', '', '', ''],
          correctIndex: Number(q.correctIndex ?? 0),
          explanation: q.explanation || '',
        }))
      );
    }
  }, [isOpen, mode, course, courseItems, quiz, quizMatId]);

  const filteredMcqs = useMemo(() => {
    const q = mcqSearch.trim().toLowerCase();
    if (!q) return mcqs;
    return mcqs.filter(
      (m) =>
        (m.question || '').toLowerCase().includes(q) ||
        (m.conceptTag || '').toLowerCase().includes(q)
    );
  }, [mcqs, mcqSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredMcqs.length / MCQS_PER_PAGE));
  const safePage = Math.min(mcqPage, totalPages);
  const pageMcqs = filteredMcqs.slice(
    (safePage - 1) * MCQS_PER_PAGE,
    safePage * MCQS_PER_PAGE
  );

  if (!isOpen) return null;

  const handleMoveLecture = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= editableItems.length) return;
    setEditableItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleToggleMaterial = (matId) => {
    setLinkedMaterialIds((prev) =>
      prev.includes(matId) ? prev.filter((id) => id !== matId) : [...prev, matId]
    );
  };

  const handleMcqChange = (mcqId, patch) => {
    setMcqs((prev) => prev.map((m) => (m.id === mcqId ? { ...m, ...patch } : m)));
  };

  const handleMcqOptionChange = (mcqId, optIdx, val) => {
    setMcqs((prev) =>
      prev.map((m) => {
        if (m.id !== mcqId) return m;
        const nextOpts = [...(m.options || ['', '', '', ''])];
        nextOpts[optIdx] = val;
        return { ...m, options: nextOpts };
      })
    );
  };

  const handleDeleteMcq = (mcqId) => {
    setMcqs((prev) => prev.filter((m) => m.id !== mcqId));
  };

  const handleSave = async () => {
    setSaving(true);
    if (mode === 'course' && course) {
      await updatePlaylistDetails({
        playlistId: course.id || course._id,
        title,
        description,
        courseCode,
        coverImageUrl,
        items: editableItems,
        linkedMaterialIds,
      });
    } else if (mode === 'quiz' && quiz) {
      await updatePublishedQuizAndMaterial({
        quizId,
        materialId: quizMatId,
        title,
        description,
        linkedCourseId,
        questions: mcqs,
      });
    }
    setSaving(false);
    setSavedToast(true);
    onSaved?.();
    setTimeout(() => setSavedToast(false), 1800);
  };

  return (
    <div
      data-testid="published-content-editor"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-3xl w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              {mode === 'course' ? 'Published Course Editor' : 'Published Quiz & PDF Editor'}
            </p>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Review & Edit Published Content
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Metadata & Naming Cleanup */}
          <div className="space-y-3">
            <div>
              <label
                htmlFor="editor-display-title"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Display Title
              </label>
              <input
                id="editor-display-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Clean course or quiz title"
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="editor-description"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                Description
              </label>
              <textarea
                id="editor-description"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short summary for students..."
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {mode === 'course' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label
                    htmlFor="editor-course-code"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Course Code
                  </label>
                  <input
                    id="editor-course-code"
                    type="text"
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    placeholder="e.g., DSA"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="editor-cover-url"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Cover Image URL
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="editor-cover-url"
                      type="text"
                      value={coverImageUrl}
                      onChange={(e) => setCoverImageUrl(e.target.value)}
                      placeholder="https://... or upload image"
                      className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                    <label className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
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
                              setCoverImageUrl(reader.result);
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {mode === 'quiz' && courses.length > 0 && (
              <div>
                <label
                  htmlFor="editor-course-map"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Link / Remap to Course
                </label>
                <select
                  id="editor-course-map"
                  value={linkedCourseId}
                  onChange={(e) => setLinkedCourseId(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="">Unassigned / Standalone Quiz Bank</option>
                  {courses.map((c) => (
                    <option key={c.id || c._id} value={c.id || c._id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Course Mode: Lectures & Reference PDFs */}
          {mode === 'course' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Lectures ({editableItems.length})
                </h3>
                {editableItems.map((it, idx) => (
                  <div
                    key={it.id || it._id || idx}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  >
                    <span className="text-xs font-mono font-bold text-indigo-500 px-1.5">
                      {it.code || `${idx + 1}.0`}
                    </span>
                    <input
                      type="text"
                      value={it.title || ''}
                      onChange={(e) =>
                        setEditableItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx ? { ...row, title: e.target.value } : row
                          )
                        )
                      }
                      aria-label={`Lecture ${idx + 1} title`}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => handleMoveLecture(idx, -1)}
                      disabled={idx === 0}
                      aria-label="Move lecture up"
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveLecture(idx, 1)}
                      disabled={idx === editableItems.length - 1}
                      aria-label="Move lecture down"
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {materials.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Attached Reference PDFs
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {materials.map((m) => {
                      const mid = m._id || m.id;
                      const checked = linkedMaterialIds.includes(mid);
                      return (
                        <label
                          key={mid}
                          className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleMaterial(mid)}
                            className="rounded accent-indigo-600"
                          />
                          <FileText className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                          <span className="truncate text-slate-800 dark:text-slate-200 font-semibold">
                            {m.title}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Quiz Mode: Searchable & Paginated MCQ Bank Editor */}
          {mode === 'quiz' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <HelpCircle className="w-3.5 h-3.5 text-indigo-500" />
                  <span>MCQ Question Bank ({filteredMcqs.length})</span>
                </h3>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={mcqSearch}
                    onChange={(e) => {
                      setMcqSearch(e.target.value);
                      setMcqPage(1);
                    }}
                    placeholder="Filter MCQs..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {pageMcqs.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                  No MCQs found in this bank.
                </p>
              ) : (
                <div className="space-y-4">
                  {pageMcqs.map((q, idx) => (
                    <div
                      key={q.id}
                      data-crush-source
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[11px] font-bold text-indigo-500">
                          MCQ #{(safePage - 1) * MCQS_PER_PAGE + idx + 1}
                        </span>
                        <CrushDeleteButton
                          previewTitle={q.question}
                          onDelete={() => handleDeleteMcq(q.id)}
                          aria-label={`Delete MCQ ${idx + 1}`}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </CrushDeleteButton>
                      </div>

                      <input
                        type="text"
                        value={q.question}
                        onChange={(e) =>
                          handleMcqChange(q.id, { question: e.target.value })
                        }
                        aria-label={`MCQ ${idx + 1} Stem`}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {(q.options || []).map((opt, oIdx) => (
                          <div key={oIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`correct-${q.id}`}
                              checked={Number(q.correctIndex) === oIdx}
                              onChange={() =>
                                handleMcqChange(q.id, { correctIndex: oIdx })
                              }
                              aria-label={`MCQ ${idx + 1} Option ${oIdx + 1} Correct`}
                              className="accent-emerald-500"
                            />
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) =>
                                handleMcqOptionChange(q.id, oIdx, e.target.value)
                              }
                              aria-label={`MCQ ${idx + 1} Option ${oIdx + 1}`}
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        ))}
                      </div>

                      <textarea
                        rows={2}
                        value={q.explanation || ''}
                        onChange={(e) =>
                          handleMcqChange(q.id, { explanation: e.target.value })
                        }
                        placeholder="Explanation..."
                        aria-label={`MCQ ${idx + 1} Explanation`}
                        className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-700 dark:text-slate-300"
                      />
                    </div>
                  ))}
                </div>
              )}

              {totalPages > 1 && (
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Page {safePage} of {totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setMcqPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setMcqPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs text-emerald-500 font-semibold">
            {savedToast ? 'Changes saved to shared database.' : ''}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={saving || !title.trim()}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {savedToast ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{saving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
