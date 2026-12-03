// src/components/student/SpacedRepetitionCard.jsx
import React from 'react';
import { Zap, BellRing, CheckCircle2 } from 'lucide-react';

export default function SpacedRepetitionCard({
  dueCount = 0,
  maturedCount = 0,
  scheduledCount = 0,
  onStartDrill,
}) {
  const safeDue = Math.max(0, Number(dueCount ?? 0) || 0);
  const safeMatured = Math.max(0, Number(maturedCount ?? 0) || 0);
  const safeScheduled = Math.max(0, Number(scheduledCount ?? 0) || 0);

  return (
    <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-col justify-between gap-5 shadow-sm">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Spaced Repetition
          </span>
          {safeMatured > 0 && (
            <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/30">
              <BellRing className="w-3 h-3" />
              <span>{safeMatured} Matured</span>
            </span>
          )}
        </div>

        <div className="pt-1">
          <p className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            {safeDue} {safeDue === 1 ? 'Card' : 'Cards'} Due
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {safeDue > 0
              ? '4-7-30 day retention queue ready for review.'
              : safeScheduled > 0
              ? `All caught up! ${safeScheduled} card(s) scheduled on 4-7-30 cycle.`
              : 'Complete a lecture or quiz to unlock spaced-repetition cards.'}
          </p>
        </div>
      </div>

      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
        <span className="text-slate-600 dark:text-slate-400">Active Queue</span>
        <span className="font-semibold text-slate-800 dark:text-slate-200 flex items-center space-x-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>{safeScheduled} Mastered / Scheduled</span>
        </span>
      </div>

      <button
        type="button"
        onClick={() => onStartDrill?.()}
        className="w-full inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer"
      >
        <Zap className="w-4 h-4 fill-white" />
        <span>Start Flashcard Drill</span>
      </button>
    </div>
  );
}
