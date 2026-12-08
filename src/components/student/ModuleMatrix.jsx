// src/components/student/ModuleMatrix.jsx
import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, FileText, Play, BookOpen, Video, Lock } from 'lucide-react';

function isPdfModule(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.type === 'pdf') return true;
  const code = String(item.code || '').trim().toUpperCase();
  const id = String(item.id || '').trim().toUpperCase();
  return code.startsWith('PDF') || id.startsWith('PDF');
}

export default function ModuleMatrix({
  modules = [],
  isLoading = false,
  onLaunchModule,
  onOpenNotes,
}) {
  const [activeTab, setActiveTab] = useState('lectures');

  const safeModules = Array.isArray(modules) ? modules.filter(Boolean) : [];
  const referenceMaterials = safeModules.filter(isPdfModule);
  const lectures = safeModules.filter((item) => !isPdfModule(item));
  const displayedModules = activeTab === 'reference' ? referenceMaterials : lectures;

  return (
    <div className="lg:col-span-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
            Course Progress
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Complete lessons and score &gt;60% on quizzes to master each topic.
          </p>
        </div>

        {/* 2-Tab Segmented Switcher */}
        <div
          role="tablist"
          aria-label="Module matrix category"
          className="inline-flex items-center p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'lectures'}
            onClick={() => setActiveTab('lectures')}
            className={`inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'lectures'
                ? 'bg-indigo-600 dark:bg-indigo-500 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800/60'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Lectures ({lectures.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'reference'}
            onClick={() => setActiveTab('reference')}
            className={`inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'reference'
                ? 'bg-indigo-600 dark:bg-indigo-500 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800/60'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Reference Material ({referenceMaterials.length})</span>
          </button>
        </div>
      </div>

      {isLoading ? (
        <div data-testid="module-matrix-skeleton" className="space-y-3 py-2">
          {[1, 2, 3].map((row) => (
            <div
              key={row}
              className="h-12 rounded-2xl bg-slate-100 dark:bg-slate-800/60 animate-pulse border border-slate-200 dark:border-slate-800"
            />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 pr-4 font-semibold">TOPIC</th>
                <th className="py-3 px-4 font-semibold">PROGRESS</th>
                <th className="py-3 px-4 font-semibold">MASTERY</th>
                <th className="py-3 pl-4 font-semibold text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-xs sm:text-sm">
              {displayedModules.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {activeTab === 'reference'
                      ? 'No PDF reference materials uploaded yet.'
                      : 'No video lectures assigned yet.'}
                  </td>
                </tr>
              ) : (
                displayedModules.map((mod, idx) => {
                  const hasActive =
                    mod?.activePct !== null &&
                    mod?.activePct !== undefined &&
                    !Number.isNaN(Number(mod.activePct));
                  const activeVal = hasActive ? Number(mod.activePct) : null;
                  const isMastered = activeVal !== null && activeVal > 60;
                  const passiveVal = Math.min(100, Math.max(0, Number(mod?.passivePct ?? 0) || 0));
                  const isRef = isPdfModule(mod);

                  return (
                    <tr
                      key={mod?.id ?? idx}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3.5 pr-4">
                        <div className="flex items-center space-x-2.5">
                          <span
                            className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded border ${
                              mod?.isReadingOnly || isRef
                                ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                                : 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-500/30'
                            }`}
                          >
                            {mod?.code || (isRef ? `PDF ${idx + 1}` : `M${idx + 1}`)}
                          </span>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-bold text-slate-900 dark:text-slate-100">
                                {mod?.title || 'Untitled Module'}
                              </p>
                              {mod?.isReadingOnly && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                  Reading Only
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {mod?.subtitle || 'Course Curriculum'}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="space-y-1 max-w-[180px]">
                          <div className="flex items-center space-x-2.5">
                            <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  passiveVal >= 100 ? 'bg-emerald-500' : 'bg-indigo-500'
                                }`}
                                style={{ width: `${passiveVal}%` }}
                              />
                            </div>
                            <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">
                              {passiveVal}%
                            </span>
                          </div>
                          {isRef && mod?.totalPages ? (
                            <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                              <span>
                                {mod.readPagesCount ?? 0} / {mod.totalPages} Pages Read
                              </span>
                              {passiveVal >= 100 && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-bold">
                                  Completed
                                </span>
                              )}
                            </div>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        {isMastered ? (
                          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{activeVal}% Mastered</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/30">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>
                              {activeVal !== null ? `${activeVal}% (<60%)` : 'Pending (>60%)'}
                            </span>
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 pl-4 text-right">
                        <div className="inline-flex items-center space-x-2">
                          <button
                            type="button"
                            onClick={() => onOpenNotes?.(mod)}
                            className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                            <span>Notes ({mod?.notesCount ?? 0})</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(mod?.isLocked)}
                            title={mod?.isLocked ? mod.lockReason : undefined}
                            onClick={() => onLaunchModule?.(mod)}
                            className={`inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl text-xs font-bold ${
                              mod?.isLocked
                                ? 'bg-slate-200 dark:bg-slate-800 text-rose-500 dark:text-rose-400 cursor-not-allowed'
                                : 'bg-indigo-500 hover:bg-indigo-600 text-white cursor-pointer'
                            }`}
                          >
                            {mod?.isLocked ? (
                              <>
                                <Lock className="w-3 h-3" />
                                <span>{mod.lockReason || 'Locked'}</span>
                              </>
                            ) : isRef ? (
                              <>
                                <BookOpen className="w-3 h-3" />
                                <span>
                                  {passiveVal >= 100
                                    ? 'Read Again'
                                    : mod?.lastPage > 1
                                    ? `Continue (Page ${mod.lastPage})`
                                    : 'Read'}
                                </span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3 h-3 fill-white" />
                                <span>Launch</span>
                              </>
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
