import React, { useState } from 'react';
import { CheckCircle2, Copy, Pencil, Save, Tag, Trash2, X } from 'lucide-react';
import CrushDeleteButton from './CrushDeleteButton';

const LETTERS = ['A', 'B', 'C', 'D'];

export default function MCQItemCard({
  mcq,
  index = 0,
  onUpdate,
  onDuplicate,
  onDelete,
}) {
  // 100% unconditional top-level hooks
  const [isEditing, setIsEditing] = useState(false);
  const [draftQuestion, setDraftQuestion] = useState(mcq?.question || '');
  const [draftOptions, setDraftOptions] = useState(
    Array.isArray(mcq?.options) ? [...mcq.options, '', '', '', ''].slice(0, 4) : ['', '', '', '']
  );
  const [draftCorrectIndex, setDraftCorrectIndex] = useState(Number(mcq?.correctIndex ?? 0));
  const [draftConceptTag, setDraftConceptTag] = useState(mcq?.conceptTag || '');
  const [draftExplanation, setDraftExplanation] = useState(mcq?.explanation || '');

  if (!mcq) return null;

  const opts = Array.isArray(mcq.options) ? mcq.options : [];
  const correctIdx = Number(mcq.correctIndex ?? 0);

  const startEdit = () => {
    setDraftQuestion(mcq.question || '');
    setDraftOptions(
      Array.isArray(mcq.options) ? [...mcq.options, '', '', '', ''].slice(0, 4) : ['', '', '', '']
    );
    setDraftCorrectIndex(Number(mcq.correctIndex ?? 0));
    setDraftConceptTag(mcq.conceptTag || '');
    setDraftExplanation(mcq.explanation || '');
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    const cleanQ = draftQuestion.trim();
    const cleanOpts = draftOptions.map((o) => String(o || '').trim());
    if (!cleanQ || cleanOpts.some((o) => !o)) return;
    onUpdate?.(mcq.id, {
      question: cleanQ,
      options: cleanOpts,
      correctIndex: draftCorrectIndex,
      conceptTag: draftConceptTag.trim(),
      explanation: draftExplanation.trim(),
    });
    setIsEditing(false);
  };

  if (isEditing) {
    return (
      <div
        data-testid={`mcq-item-card-${mcq.id}`}
        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-indigo-400/50 space-y-3 text-xs"
      >
        <div className="flex items-center justify-between">
          <span className="font-bold text-indigo-600 dark:text-indigo-400">
            Editing Question {index + 1}
          </span>
          <button
            type="button"
            onClick={() => setIsEditing(false)}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <textarea
          rows={2}
          value={draftQuestion}
          onChange={(e) => setDraftQuestion(e.target.value)}
          aria-label={`Edit question ${index + 1} prompt`}
          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {LETTERS.map((letter, optIdx) => {
            const isCorrect = draftCorrectIndex === optIdx;
            return (
              <div
                key={letter}
                className={`flex items-center gap-2 p-2 rounded-xl border ${
                  isCorrect
                    ? 'bg-emerald-500/10 border-emerald-500/40'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}
              >
                <input
                  type="radio"
                  name={`edit-correct-${mcq.id}`}
                  checked={isCorrect}
                  onChange={() => setDraftCorrectIndex(optIdx)}
                  aria-label={`Mark Option ${letter} as correct`}
                  className="accent-emerald-600 cursor-pointer"
                />
                <span className="font-mono font-bold text-slate-500 dark:text-slate-400">{letter}.</span>
                <input
                  type="text"
                  value={draftOptions[optIdx] || ''}
                  onChange={(e) => {
                    const next = [...draftOptions];
                    next[optIdx] = e.target.value;
                    setDraftOptions(next);
                  }}
                  className="flex-1 bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={draftConceptTag}
            onChange={(e) => setDraftConceptTag(e.target.value)}
            placeholder="Concept / Topic Tag"
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          />
          <input
            type="text"
            value={draftExplanation}
            onChange={(e) => setDraftExplanation(e.target.value)}
            placeholder="Explanation (optional)"
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setIsEditing(false)}
            className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSaveEdit}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid={`mcq-item-card-${mcq.id}`}
      data-crush-source
      className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
              Q{index + 1}
            </span>
            {mcq.conceptTag && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold">
                <Tag className="w-2.5 h-2.5" />
                {mcq.conceptTag}
              </span>
            )}
          </div>
          <p className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
            {mcq.question}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={startEdit}
            aria-label={`Edit question ${index + 1}`}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicate?.(mcq)}
            aria-label={`Duplicate question ${index + 1}`}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <CrushDeleteButton
            previewTitle={`Q${index + 1}: ${mcq.question}`}
            aria-label={`Delete question ${index + 1}`}
            onDelete={() => onDelete?.(mcq.id)}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </CrushDeleteButton>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {opts.map((opt, idx) => {
          const isCorrect = idx === correctIdx;
          return (
            <div
              key={idx}
              className={`px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 ${
                isCorrect
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-200 font-semibold'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <span className="font-mono text-[11px] font-bold">{LETTERS[idx] || idx + 1}.</span>
              <span className="truncate flex-1">{opt}</span>
              {isCorrect && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
            </div>
          );
        })}
      </div>

      {mcq.explanation && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
          Explanation: {mcq.explanation}
        </p>
      )}
    </div>
  );
}
