// src/components/student/AISuggestedCard.jsx
import React from 'react';
import { Sparkles, ArrowRight, AlertTriangle } from 'lucide-react';

export default function AISuggestedCard({
  remediations,
  suggestions,
  onOpenPdfChunk,
  onLaunchSixQuestionDrill,
}) {
  const rawList = remediations ?? suggestions ?? [];
  const items = Array.isArray(rawList) ? rawList.filter(Boolean) : [];

  return (
    <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            AI Suggested Content
          </h3>
        </div>
        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          From Quiz Telemetry
        </span>
      </div>

      {items.length === 0 ? (
        <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              No weak concepts flagged yet
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              No quiz telemetry recorded yet. Complete a topic quiz to receive personalized AI study recommendations.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onLaunchSixQuestionDrill?.()}
            className="shrink-0 inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white font-bold text-xs cursor-pointer"
          >
            <span>Launch 6-MCQ Drill</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {items.slice(0, 3).map((item, idx) => (
            <div
              key={item?.id ?? idx}
              className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center space-x-2">
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/30">
                    <AlertTriangle className="w-3 h-3" />
                    <span>{item?.classification || 'Needs Review'}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {String(item?.pageRef || (item?.pageNum ? `Page ${item.pageNum}` : 'Pages 1–3')).replace(/â€“|â€”|\uFFFD/g, '–')}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {item?.conceptTag || item?.topic || 'Recommended Concept'}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {item?.remediationHint || item?.diagnosis || item?.reason || 'Targeted review recommended.'}
                </p>
              </div>

              <div className="flex items-center space-x-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenPdfChunk?.(item)}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs cursor-pointer"
                >
                  <span>Open PDF Chunk</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onLaunchSixQuestionDrill?.(item)}
                  className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-600 text-white font-semibold text-xs cursor-pointer"
                >
                  <span>6-MCQ Drill</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
