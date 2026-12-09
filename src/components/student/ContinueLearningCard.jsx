// src/components/student/ContinueLearningCard.jsx
import React from 'react';
import { Play, FileCheck2, CheckCircle2, Clock, BookOpen } from 'lucide-react';

export default function ContinueLearningCard({
  activeVideo = null,
  activeMaterial = null,
  resumeTarget = null,
  passivePct = 0,
  activeMasteryPct = null,
  onResumeVideo,
  onLaunchQuiz,
  onStartFirstModule,
  onOpenCertificate,
}) {
  const safePassivePct = Math.min(100, Math.max(0, Number(passivePct ?? 0) || 0));
  const hasMasteryScore = activeMasteryPct !== null && activeMasteryPct !== undefined && !Number.isNaN(Number(activeMasteryPct));
  const safeMasteryPct = hasMasteryScore ? Math.min(100, Math.max(0, Number(activeMasteryPct))) : null;
  const masteryPassed = safeMasteryPct !== null && safeMasteryPct > 60;
  const isAllCompleted = Boolean(resumeTarget?.allCompleted);
  const displayTitle =
    resumeTarget?.lesson?.title ||
    activeVideo?.title ||
    activeMaterial?.title ||
    'Untitled Module';
  const primaryLabel = isAllCompleted
    ? 'Course Completed'
    : resumeTarget?.ctaLabel || 'Resume Video';
  const PrimaryIcon = isAllCompleted
    ? CheckCircle2
    : resumeTarget?.actionType === 'reading'
    ? BookOpen
    : resumeTarget?.actionType === 'quiz' || resumeTarget?.actionType === 'assignment'
    ? FileCheck2
    : Play;

  if (!activeVideo && !activeMaterial) {
    return (
      <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-col justify-between gap-6 shadow-sm">
        <div className="space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Continue Learning
          </span>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            Start First Module
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            No active video or PDF session found yet. Launch your first module to begin tracking passive progress and active mastery.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <button
            type="button"
            onClick={() => (onStartFirstModule || onResumeVideo)?.()}
            className="inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            <span>Start First Module</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 flex flex-col justify-between gap-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Continue Learning
          </span>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            {displayTitle}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {activeVideo?.instructor || activeMaterial?.subject || 'Course Curriculum'}
          </p>
        </div>

        <span
          className={`shrink-0 inline-flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
            masteryPassed
              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
              : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/30'
          }`}
        >
          {masteryPassed ? (
            <CheckCircle2 className="w-3.5 h-3.5" />
          ) : (
            <Clock className="w-3.5 h-3.5" />
          )}
          <span>{masteryPassed ? 'Active Mastery Verified' : '>60% Quiz Threshold'}</span>
        </span>
      </div>

      {/* Explicit Separation: Passive Progress vs Active Mastery */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-600 dark:text-slate-400">Passive Progress (Video / PDF)</span>
            <span className="text-indigo-600 dark:text-indigo-400 font-bold">{safePassivePct}%</span>
          </div>
          <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-500 rounded-full transition-all"
              style={{ width: `${safePassivePct}%` }}
            />
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-600 dark:text-slate-400">Active Mastery (&gt;60% Required)</span>
            <span
              className={`font-bold ${
                masteryPassed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {hasMasteryScore ? `${safeMasteryPct}%` : 'Pending'}
            </span>
          </div>
          <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                masteryPassed ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-amber-500 dark:bg-amber-400'
              }`}
              style={{ width: `${safeMasteryPct ?? 0}%` }}
            />
          </div>
        </div>
      </div>
      {/* Two Prominent Side-by-Side CTAs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <button
          type="button"
          onClick={() => (isAllCompleted && onOpenCertificate ? onOpenCertificate() : onResumeVideo?.())}
          className={`flex-1 inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-2xl text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer ${
            isAllCompleted
              ? 'bg-emerald-600 hover:bg-emerald-500'
              : 'bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600'
          }`}
        >
          <PrimaryIcon className="w-4 h-4" />
          <span>{primaryLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => onLaunchQuiz?.()}
          className="flex-1 inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
        >
          <FileCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>
            {safeMasteryPct !== null ? 'Retake 6-Q Quiz' : 'Take 6-Q Quiz'}
          </span>
        </button>
      </div>
    </div>
  );
}
