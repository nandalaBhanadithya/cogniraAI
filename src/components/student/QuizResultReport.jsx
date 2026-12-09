import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  TrendingUp,
  XCircle,
  Lock,
} from 'lucide-react';
import { sanitizeStudyText } from '../../utils/sanitizeStudyText';
import { MAX_QUIZ_ATTEMPTS } from '../../services/quizSampler';

function formatDuration(totalSeconds = 0) {
  const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s`;
}

export default function QuizResultReport({
  quizTitle = 'Topic Assessment',
  result = null,
  questions = [],
  answers = {},
  attemptsUsed = 1,
  maxAttempts = MAX_QUIZ_ATTEMPTS,
  previousAttempts = [],
  classAveragePercent = null,
  peerPercentile = null,
  unlockedCert = null,
  isPreviewMode = false,
  lockAnswers = false,
  isTeacherOrAdmin = false,
  onRetake,
  retryNotice = '',
  onContinue,
}) {
  // 100% unconditional top-level hooks
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'incorrect'
  const [expandedIds, setExpandedIds] = useState({});
  const isAnswersSanitized = Boolean(lockAnswers && !isTeacherOrAdmin);

  const normalizedRows = useMemo(() => {
    const list = Array.isArray(questions) ? questions : [];
    return list.map((q, idx) => {
      const qId = q.id || q._id || `q-${idx}`;
      const picked = answers?.[qId];
      const perQ = Array.isArray(result?.perQuestionResults)
        ? result.perQuestionResults.find((r) => r.questionId === qId)
        : null;
      const correctIdx = isAnswersSanitized
        ? null
        : Number(q.correctIndex ?? q.correct_index ?? 0);
      const isSkipped = perQ ? Boolean(perQ.isSkipped) : picked === undefined || picked === null;
      const isCorrect = perQ
        ? Boolean(perQ.isCorrect)
        : !isSkipped && correctIdx !== null && Number(picked) === correctIdx;
      const opts = Array.isArray(q.options) ? q.options : [];
      return {
        id: qId,
        index: idx,
        question: sanitizeStudyText(q.question || ''),
        options: opts.map((o) => sanitizeStudyText(o)),
        pickedIndex: isSkipped ? null : Number(picked),
        correctIndex: correctIdx,
        isSkipped,
        isCorrect,
        conceptTag: sanitizeStudyText(
          perQ?.conceptTag || q.conceptTag || q.concept_tag || q.topic || ''
        ),
        explanation: isAnswersSanitized ? '' : sanitizeStudyText(q.explanation || ''),
      };
    });
  }, [questions, answers, result, isAnswersSanitized]);

  const metrics = useMemo(() => {
    const total = result?.total_questions ?? normalizedRows.length;
    const correct =
      result?.correct_count ?? normalizedRows.filter((r) => r.isCorrect).length;
    const skipped =
      result?.skipped_count ?? normalizedRows.filter((r) => r.isSkipped).length;
    const incorrect =
      result?.incorrect_count ??
      normalizedRows.filter((r) => !r.isCorrect && !r.isSkipped).length;
    const scorePercent =
      result?.score_percentage ??
      (total > 0 ? Math.round((correct / total) * 100) : 0);
    const struggledTags = Array.from(
      new Set(
        normalizedRows
          .filter((r) => !r.isCorrect && r.conceptTag)
          .map((r) => r.conceptTag)
      )
    );
    return {
      total,
      correct,
      incorrect,
      skipped,
      scorePercent,
      struggledTags,
    };
  }, [result, normalizedRows]);

  const filteredRows = useMemo(() => {
    if (filterMode === 'incorrect') {
      return normalizedRows.filter((r) => !r.isCorrect);
    }
    return normalizedRows;
  }, [normalizedRows, filterMode]);

  if (!result) return null;

  const { total, correct, incorrect, skipped, scorePercent, struggledTags } = metrics;
  const passed = scorePercent > 60;
  const isHighScore = scorePercent >= 90;
  const timeSpent = result.time_spent_seconds ?? result.timeSpentSeconds ?? 0;
  const attemptsCapped = !isPreviewMode && attemptsUsed >= maxAttempts;

  const toggleRow = (id) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAllSolutions = () => {
    const next = {};
    normalizedRows.forEach((r) => {
      next[r.id] = true;
    });
    setExpandedIds(next);
  };

  return (
    <div
      data-testid="quiz-result-report"
      className="max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-5"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-sm text-slate-900 dark:text-slate-100">
        {/* 1. Header */}
        <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-slate-100">
              Quiz Result
            </h1>
            <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 mt-0.5">
              {quizTitle}
            </p>
          </div>
          {isPreviewMode && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                Preview Mode (Not Recorded)
              </span>
              {onContinue && (
                <button
                  type="button"
                  onClick={onContinue}
                  data-testid="quiz-result-back-to-preview"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-colors"
                >
                  <span>← Back to Preview</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* 2. Hero Score & Status Section */}
        <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4 text-center">
          <p
            data-testid="quiz-result-percentage"
            className={`text-5xl sm:text-6xl font-black tracking-tight ${
              passed
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {scorePercent}%
          </p>
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            You scored {correct} out of {total}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <span
              data-testid="quiz-result-status-pill"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                passed
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300'
              }`}
            >
              {passed ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <TrendingUp className="w-3.5 h-3.5" />
              )}
              <span>{passed ? 'Passed' : 'Needs Practice'}</span>
            </span>

            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
              <Clock className="w-3.5 h-3.5 text-indigo-500" />
              <span>Time: {formatDuration(timeSpent)}</span>
            </span>
          </div>

          {result.completionTags?.length > 0 && (
            <ul aria-label="Completion tags" className="flex flex-wrap justify-center gap-2">
              {result.completionTags.map((tag) => (
                <li key={tag} className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  {tag}
                </li>
              ))}
            </ul>
          )}

          {/* Full-width score progress bar */}
          <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                passed ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, scorePercent))}%` }}
            />
          </div>
        </div>

        {/* Certificate Unlocked Banner (when Dual-Gate just passed) */}
        {unlockedCert && (
          <div
            data-testid="certificate-unlocked-banner"
            className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex items-center gap-3 text-xs"
          >
            <Award className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <p className="font-bold text-emerald-800 dark:text-emerald-300">
                Certificate Unlocked ({unlockedCert.verificationId})
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                {unlockedCert.status === 'published'
                  ? 'Your official certificate is ready in the Certificates tab.'
                  : 'Submitted for verification! View status in your Certificates tab.'}
              </p>
            </div>
          </div>
        )}

        {/* 3. Adaptive Motivational & Cohort Context Banner */}
        {isHighScore ? (
          <div
            data-testid="adaptive-feedback-banner"
            className="p-4 rounded-2xl bg-gradient-to-r from-emerald-500/15 via-indigo-500/10 to-transparent border border-emerald-500/30 space-y-1 text-xs"
          >
            <p className="font-extrabold text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              <span>Excellent work!</span>
            </p>
            {(peerPercentile !== null || classAveragePercent !== null) && (
              <p className="text-slate-700 dark:text-slate-300 font-medium">
                {peerPercentile !== null ? `You're ahead of ${peerPercentile}% of students` : ''}
                {peerPercentile !== null && classAveragePercent !== null ? ' • ' : ''}
                {classAveragePercent !== null ? `Class Avg: ${classAveragePercent}%` : ''}
              </p>
            )}
          </div>
        ) : passed ? (
          <div
            data-testid="adaptive-feedback-banner"
            className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 space-y-1.5 text-xs"
          >
            <p className="font-extrabold text-sm text-indigo-700 dark:text-indigo-300">
              Great job — Mastery threshold (&gt;60%) cleared!
            </p>
            <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
              {classAveragePercent !== null && (
                <span className="font-semibold">Class Avg: {classAveragePercent}%</span>
              )}
              {previousAttempts.length > 0 && (
                <span className="font-mono text-[11px]">
                  {previousAttempts
                    .map((a, i) => `Attempt ${a.attemptNumber || i + 1}: ${a.scorePercent ?? a.score_percentage ?? 0}%`)
                    .join(' → ')}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div
            data-testid="adaptive-feedback-banner"
            className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-1.5 text-xs"
          >
            <p className="font-extrabold text-sm text-amber-800 dark:text-amber-300">
              Keep practicing — you&apos;re improving!
            </p>
            {struggledTags.length > 0 && (
              <p className="text-slate-700 dark:text-slate-300 font-semibold">
                Topics to review: {struggledTags.join(', ')}
              </p>
            )}
            <p className="text-slate-600 dark:text-slate-400">
              Review the weak topics and available solutions below before your next attempt.
            </p>
          </div>
        )}

        {/* 4. Performance Breakdown Card */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Correct
              </p>
              <p className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                {correct}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Incorrect
              </p>
              <p className="text-lg font-black text-rose-600 dark:text-rose-400">
                {incorrect}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <p className="text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                Skipped
              </p>
              <p className="text-lg font-black text-slate-600 dark:text-slate-300">
                {skipped}
              </p>
            </div>
          </div>

          {previousAttempts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px]">
              <span className="font-bold text-slate-500 dark:text-slate-400">
                Previous Attempts:
              </span>
              {previousAttempts.slice(0, maxAttempts).map((att, idx) => (
                <span
                  key={att.id || idx}
                  className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-semibold text-slate-700 dark:text-slate-300"
                >
                  Attempt {att.attemptNumber || idx + 1}: {att.scorePercent ?? att.score_percentage ?? 0}%
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Score-Band Outcome & Weak Topics Revision Summary */}
        {result?.score_band && (
          <div
            data-testid="score-band-outcome-card"
            className={`p-4 rounded-2xl border space-y-2 text-xs ${
              result.score_band.action === 'lock'
                ? 'bg-rose-500/10 border-rose-500/30'
                : result.score_band.action === 'unlock_with_revision'
                ? 'bg-amber-500/10 border-amber-500/30'
                : 'bg-emerald-500/10 border-emerald-500/30'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold text-sm text-slate-900 dark:text-slate-100">
                {result.score_band.title}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  result.score_band.action === 'lock'
                    ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                    : result.score_band.action === 'unlock_with_revision'
                    ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                    : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {result.score_band.action === 'lock'
                  ? 'Advancement Locked Until Retake'
                  : result.score_band.action === 'unlock_with_revision'
                  ? 'Unlocked + Revision Prompt'
                  : 'Unlocked + Mastery'}
              </span>
            </div>
            {result.score_band.guidance && (
              <p className="text-slate-700 dark:text-slate-300">{result.score_band.guidance}</p>
            )}
            {Array.isArray(result.weak_topics) && result.weak_topics.length > 0 && (
              <div className="pt-1 flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  Weak Topics Needing Revision:
                </span>
                {result.weak_topics.map((wt) => (
                  <span
                    key={wt.topic}
                    className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold text-slate-800 dark:text-slate-200"
                  >
                    {wt.topic} ({wt.missedCount} missed)
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 5. Interactive Question Review & Solutions */}
        {isAnswersSanitized ? (
          <div
            data-testid="locked-answers-notice"
            className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start gap-3 text-xs"
          >
            <Lock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold text-slate-900 dark:text-slate-100">
                Answer Keys &amp; Explanations Locked
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                Your instructor has enabled Locked Answers Mode for this assessment. Use the score-band guidance and weak topics above to revise before retaking.
              </p>
            </div>
          </div>
        ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Question Review
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                    filterMode === 'all'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  All ({total})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('incorrect')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                    filterMode === 'incorrect'
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Incorrect Only ({incorrect + skipped})
                </button>
              </div>

              <button
                type="button"
                onClick={expandAllSolutions}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 text-[11px] font-bold cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>View Detailed Solutions</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {filteredRows.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                {filterMode === 'incorrect'
                  ? 'No incorrect or skipped questions — great accuracy!'
                  : 'No questions to review.'}
              </p>
            ) : (
              filteredRows.map((row) => {
                const isExpanded = Boolean(expandedIds[row.id]);
                const pickedLabel =
                  row.pickedIndex !== null
                    ? `${String.fromCharCode(65 + row.pickedIndex)}. ${row.options[row.pickedIndex] || ''}`
                    : 'Skipped';
                const correctLabel = `${String.fromCharCode(65 + row.correctIndex)}. ${
                  row.options[row.correctIndex] || ''
                }`;

                return (
                  <div
                    key={row.id}
                    data-testid={`review-question-${row.index + 1}`}
                    className="rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => toggleRow(row.id)}
                      aria-expanded={isExpanded}
                      className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left text-xs cursor-pointer hover:bg-slate-100/70 dark:hover:bg-slate-900/60 transition-colors"
                    >
                      <span className="font-bold text-slate-900 dark:text-slate-100 flex-1">
                        Q{row.index + 1}. {row.question}
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {row.isCorrect ? (
                          <span
                            aria-label="Correct"
                            className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </span>
                        ) : (
                          <span
                            aria-label="Incorrect"
                            className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold"
                          >
                            <XCircle className="w-4 h-4" />
                          </span>
                        )}
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs bg-white dark:bg-slate-900">
                        <p
                          className={`font-semibold ${
                            row.isCorrect
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          Your Answer: {pickedLabel}
                        </p>
                        <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                          Correct Answer: {correctLabel}
                        </p>
                        {row.conceptTag && (
                          <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                            Concept: {row.conceptTag}
                          </p>
                        )}
                        {row.explanation && (
                          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            Explanation: {row.explanation}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
        )}

        {retryNotice && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">{retryNotice} Use this time to revise the weak topics above.</p>}
        {/* 6. Two Clean Primary Footer Actions */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center gap-3">
          <button
            type="button"
            title={retryNotice || undefined}
            disabled={attemptsCapped || Boolean(retryNotice)}
            onClick={onRetake}
            className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-bold border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>
              {attemptsCapped ? `Max ${maxAttempts}/${maxAttempts} Attempts Reached` : 'Retake Quiz'}
            </span>
          </button>

          <button
            type="button"
            onClick={onContinue}
            className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold shadow-sm shadow-indigo-500/20 cursor-pointer transition-colors"
          >
            <span>{isPreviewMode ? '← Back to Preview' : 'Continue Learning →'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
