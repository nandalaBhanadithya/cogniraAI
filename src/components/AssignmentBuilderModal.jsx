// src/components/AssignmentBuilderModal.jsx
import React, { useState } from 'react';
import { X, Plus, Trash2, ClipboardCheck } from 'lucide-react';
import { createPracticalAssignment, updatePracticalAssignment } from '../services/practicalAssignmentService';

const DEFAULT_RUBRIC = [
  { id: 'c-1', criterion: 'Correctness & Functionality', description: 'Meets all functional requirements and edge cases', maxPoints: 40 },
  { id: 'c-2', criterion: 'Code Structure & Clarity', description: 'Modular, readable, and well-commented solution', maxPoints: 30 },
  { id: 'c-3', criterion: 'Testing & Documentation', description: 'Includes tests or clear usage explanation', maxPoints: 30 },
];

export default function AssignmentBuilderModal({
  isOpen = false,
  onClose,
  courseId,
  moduleId,
  moduleTitle = 'Module',
  onCreated,
  assignment,
}) {
  const [title, setTitle] = useState(assignment?.title || '');
  const [prompt, setPrompt] = useState(assignment?.prompt || '');
  const [submissionMode, setSubmissionMode] = useState(assignment?.submissionMode || 'github_url');
  const [dueAt, setDueAt] = useState(() => {
    const date = new Date(assignment?.due_at || assignment?.dueDate || '');
    return Number.isFinite(date.getTime())
      ? new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
      : '';
  });
  const [dueInHours, setDueInHours] = useState(null);
  const [deadlineEdited, setDeadlineEdited] = useState(false);
  const [passingScore, setPassingScore] = useState(assignment?.passingScore ?? 60);
  const [attachmentName, setAttachmentName] = useState(assignment?.attachmentName || '');
  const [attachmentDataOrUrl, setAttachmentDataOrUrl] = useState(assignment?.attachmentDataOrUrl || '');
  const [rubric, setRubric] = useState(assignment?.rubric?.length ? assignment.rubric : DEFAULT_RUBRIC);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (!isOpen) return null;

  const handleAddCriterion = () => {
    if (rubric.length >= 5) return;
    setRubric((prev) => [
      ...prev,
      {
        id: `c-${Date.now()}`,
        criterion: '',
        description: '',
        maxPoints: 20,
      },
    ]);
  };

  const handleRemoveCriterion = (idx) => {
    if (rubric.length <= 3) return;
    setRubric((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setError('');
    const values = {
      courseId,
      moduleId,
      title,
      prompt,
      submissionMode,
      due_at: dueAt,
      dueInHours,
      passingScore,
      attachmentName,
      attachmentDataOrUrl,
      rubric,
    };
    const res = assignment
      ? updatePracticalAssignment({ ...values, assignmentId: assignment.id,
          ...(deadlineEdited ? { dueDate: '', due_at: dueInHours ? new Date(Date.now() + dueInHours * 3_600_000).toISOString() : dueAt } :
            { due_at: undefined, dueInHours: undefined }) })
      : createPracticalAssignment(values);
    if (!res.ok) {
      setError(res.error || 'Could not create assignment.');
      return;
    }
    setSaving(true);
    const remote = await res.sync;
    onCreated?.(res.assignment, Boolean(remote?.ok));
    onClose?.();
  };

  return (
    <div
      data-testid="assignment-builder-modal"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full max-h-[calc(100dvh-2rem)] flex flex-col shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <div>
              <h2 className="text-base font-extrabold">{assignment ? 'Edit Practical Assignment' : 'Add Practical Assignment'}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{moduleId ? `Module ? ${moduleTitle}` : `Course ? ${moduleTitle}`}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close assignment builder" className="p-1.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {error && (
            <p className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 font-semibold">
              {error}
            </p>
          )}

          <div>
            <label className="block font-bold mb-1">Assignment Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Implement Raft Leader Election"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>

          <div>
            <label className="block font-bold mb-1">Assignment Prompt / Instructions</label>
            <textarea
              rows={3}
              required
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe deliverables, constraints, and expected behavior..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">Accepted Submission Mode</label>
              <select
                value={submissionMode}
                onChange={(e) => setSubmissionMode(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              >
                <option value="github_url">GitHub Repository URL</option>
                <option value="code_text">Code / Written Solution</option>
                <option value="file_upload">File Upload</option>
              </select>
            </div>
            <div>
              <label htmlFor="assignment-due-at" className="block font-bold mb-1">Due Date and Time (Optional)</label>
              <input
                id="assignment-due-at"
                type="datetime-local"
                value={dueAt}
                onChange={(e) => { setDueAt(e.target.value); setDueInHours(null); setDeadlineEdited(true); }}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {[24, 72].map((hours) => (
                  <button key={hours} type="button" aria-pressed={dueInHours === hours}
                    className="rounded-lg border border-indigo-300 px-2.5 py-1 font-bold text-indigo-700 aria-pressed:bg-indigo-100 dark:border-indigo-700 dark:text-indigo-300 dark:aria-pressed:bg-indigo-950"
                    onClick={() => {
                      const preview = new Date(Date.now() + hours * 3_600_000);
                      setDueAt(new Date(preview.getTime() - preview.getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
                      setDueInHours(hours);
                      setDeadlineEdited(true);
                    }}>
                    +{hours}h
                  </button>
                ))}
              </div>
              {dueInHours && <p className="mt-1 text-slate-500">Due {dueInHours} hours after saving.</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">Passing Score (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={passingScore}
                onChange={(e) => setPassingScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">Brief Attachment (Optional)</label>
              <input
                type="file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setAttachmentName(f.name);
                  const reader = new FileReader();
                  reader.onload = () => setAttachmentDataOrUrl(String(reader.result || ''));
                  reader.readAsDataURL(f);
                }}
                className="w-full text-xs text-slate-500 dark:text-slate-400"
              />
              {attachmentName && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">
                  Attached: {attachmentName}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <div className="flex items-center justify-between">
              <span className="font-bold">Grading Rubric ({rubric.length}/5 Criteria, min 3)</span>
              {rubric.length < 5 && (
                <button
                  type="button"
                  onClick={handleAddCriterion}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Criterion</span>
                </button>
              )}
            </div>

            {rubric.map((crit, idx) => (
              <div
                key={crit.id}
                className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    required
                    value={crit.criterion}
                    onChange={(e) =>
                      setRubric((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, criterion: e.target.value } : c))
                      )
                    }
                    placeholder={`Criterion ${idx + 1} title`}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-semibold"
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={crit.maxPoints}
                    onChange={(e) =>
                      setRubric((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, maxPoints: Number(e.target.value || 10) } : c))
                      )
                    }
                    aria-label={`Max points for criterion ${idx + 1}`}
                    className="w-20 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-center"
                  />
                  {rubric.length > 3 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCriterion(idx)}
                      className="p-1.5 text-rose-500 cursor-pointer"
                      aria-label="Remove criterion"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={crit.description}
                  onChange={(e) =>
                    setRubric((prev) =>
                      prev.map((c, i) => (i === idx ? { ...c, description: e.target.value } : c))
                    )
                  }
                  placeholder="Rubric expectation description..."
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px]"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer">
            {saving ? 'Saving?' : 'Save Assignment'}
          </button>
        </div>
      </form>
    </div>
  );
}
