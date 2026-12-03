// src/components/student/CompletionDonut.jsx
import React from 'react';

export default function CompletionDonut({
  lecturesPct = 0,
  pdfPct = 0,
  quizzesPct = 0,
  overallPct = null,
  size = 'md',
  showLegend = true,
}) {
  const clamp = (v) => Math.min(100, Math.max(0, Math.round(Number(v) || 0)));
  const lPct = clamp(lecturesPct);
  const pPct = clamp(pdfPct);
  const qPct = clamp(quizzesPct);

  const computedOverall =
    overallPct !== null && overallPct !== undefined
      ? clamp(overallPct)
      : Math.round(lPct * 0.4 + pPct * 0.25 + qPct * 0.35);

  const dim = size === 'sm' ? 76 : 108;
  const strokeWidth = size === 'sm' ? 8 : 11;
  const radius = (dim - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Weighted contribution to the 100% ring
  const segLectures = (lPct * 0.4) / 100;
  const segPdfs = (pPct * 0.25) / 100;
  const segQuizzes = (qPct * 0.35) / 100;

  const lenLectures = segLectures * circumference;
  const lenPdfs = segPdfs * circumference;
  const lenQuizzes = segQuizzes * circumference;

  const offsetLectures = 0;
  const offsetPdfs = -lenLectures;
  const offsetQuizzes = -(lenLectures + lenPdfs);

  return (
    <div
      data-testid="completion-donut"
      className={`flex items-center ${size === 'sm' ? 'gap-3' : 'gap-4'}`}
    >
      <div
        className="relative shrink-0 flex items-center justify-center"
        style={{ width: dim, height: dim }}
      >
        <svg
          width={dim}
          height={dim}
          viewBox={`0 0 ${dim} ${dim}`}
          className="-rotate-90"
          role="img"
          aria-label={`Course completion ${computedOverall}%`}
        >
          {/* Base Track */}
          <circle
            cx={dim / 2}
            cy={dim / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-slate-200 dark:text-slate-800"
            strokeWidth={strokeWidth}
          />
          {/* Lectures Watched (Indigo) */}
          {lenLectures > 0 && (
            <circle
              cx={dim / 2}
              cy={dim / 2}
              r={radius}
              fill="none"
              stroke="#6366f1"
              strokeWidth={strokeWidth}
              strokeDasharray={`${lenLectures} ${circumference}`}
              strokeDashoffset={offsetLectures}
              strokeLinecap="butt"
            />
          )}
          {/* PDF Pages Read (Amber) */}
          {lenPdfs > 0 && (
            <circle
              cx={dim / 2}
              cy={dim / 2}
              r={radius}
              fill="none"
              stroke="#f59e0b"
              strokeWidth={strokeWidth}
              strokeDasharray={`${lenPdfs} ${circumference}`}
              strokeDashoffset={offsetPdfs}
              strokeLinecap="butt"
            />
          )}
          {/* Quizzes Mastered >60% (Emerald) */}
          {lenQuizzes > 0 && (
            <circle
              cx={dim / 2}
              cy={dim / 2}
              r={radius}
              fill="none"
              stroke="#10b981"
              strokeWidth={strokeWidth}
              strokeDasharray={`${lenQuizzes} ${circumference}`}
              strokeDashoffset={offsetQuizzes}
              strokeLinecap="butt"
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span
            className={`font-extrabold text-slate-900 dark:text-slate-100 leading-none ${
              size === 'sm' ? 'text-sm' : 'text-lg'
            }`}
          >
            {computedOverall}%
          </span>
          {size !== 'sm' && (
            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mt-0.5">
              Complete
            </span>
          )}
        </div>
      </div>

      {showLegend && (
        <div className="space-y-1 text-[11px] min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-indigo-500 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400 truncate">Lectures</span>
            <span className="font-mono font-bold text-slate-700 dark:text-slate-200 ml-auto">
              {lPct}%
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400 truncate">PDFs Read</span>
            <span className="font-mono font-bold text-slate-700 dark:text-slate-200 ml-auto">
              {pPct}%
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="text-slate-500 dark:text-slate-400 truncate">Quizzes &gt;60%</span>
            <span className="font-mono font-bold text-slate-700 dark:text-slate-200 ml-auto">
              {qPct}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
