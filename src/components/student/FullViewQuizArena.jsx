// src/components/student/FullViewQuizArena.jsx
import React, { useState, useRef } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { sanitizeStudyText } from '../../utils/sanitizeStudyText';
import { recordQuizAttempt } from '../../services/quizTelemetryService';
import { recordCorrectlyAnsweredQuestions } from '../../services/quizSampler';
import { DEFAULT_STUDENT_ID } from '../../services/dbClient';

export default function FullViewQuizArena({
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  lectureId = 'default-lecture',
  materialId = null,
  topicTitle = 'Topic Assessment',
  questions = [],
  isPreviewMode = false,
  onBack,
  onCompleted,
}) {
  const [answers, setAnswers] = useState({});
  const [telemetry, setTelemetry] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const startTimeRef = useRef(Date.now());

  const cleanQuestions = Array.isArray(questions) ? questions : [];
  const cleanTopic = sanitizeStudyText(topicTitle) || 'Topic Assessment';

  const handleSelectOption = (qId, optionIndex) => {
    if (result) return;
    const elapsed = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    setAnswers((prev) => ({ ...prev, [qId]: optionIndex }));
    setTelemetry((prev) => {
      const existing = prev[qId] || { option_switches: 0, time_spent_sec: elapsed };
      const hadPick = answers[qId] !== undefined && answers[qId] !== optionIndex;
      return {
        ...prev,
        [qId]: {
          time_spent_sec: elapsed,
          option_switches: hadPick
            ? (existing.option_switches || 0) + 1
            : existing.option_switches || 0,
        },
      };
    });
  };

  const handleSubmit = async () => {
    if (cleanQuestions.length === 0 || submitting) return;
    setSubmitting(true);
    const res = await recordQuizAttempt({
      userId,
      courseId,
      lectureId,
      materialId,
      topicTitle: cleanTopic,
      questions: cleanQuestions,
      answers,
      telemetry,
      isPreviewMode,
    });
    setSubmitting(false);
    setResult(res);
    if (!isPreviewMode) {
      const correctIds = cleanQuestions
        .filter((q) => {
          const picked = answers[q.id];
          const corr = Number(q.correctIndex ?? q.correct_index ?? 0);
          return picked !== undefined && Number(picked) === corr;
        })
        .map((q) => q.id);
      recordCorrectlyAnsweredQuestions({ userId, courseId, questionIds: correctIds });
    }
    onCompleted?.(res);
  };

  return (
    <div
      data-testid="theater-fullview-quiz"
      className="flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-5"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-5">
        <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              {isPreviewMode
                ? 'Teacher Quiz Preview (No Telemetry Recorded)'
                : 'Full-View Topic Assessment'}
            </p>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
              {cleanTopic}
            </h2>
          </div>
          {isPreviewMode && (
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
              Preview Mode
            </span>
          )}
        </div>

        {cleanQuestions.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No questions available for this topic yet.
          </p>
        ) : (
          <div className="space-y-4">
            {cleanQuestions.map((q, qIdx) => {
              const picked = answers[q.id];
              const correctIdx = q.correctIndex ?? q.correct_index ?? 0;
              return (
                <div
                  key={q.id || qIdx}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                    Q{qIdx + 1}. {sanitizeStudyText(q.question)}
                  </p>
                  <div className="space-y-1.5">
                    {(q.options || []).map((opt, oIdx) => (
                      <button
                        key={oIdx}
                        type="button"
                        disabled={Boolean(result)}
                        onClick={() => handleSelectOption(q.id, oIdx)}
                        className={`w-full text-left px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors ${
                          result
                            ? oIdx === correctIdx
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-bold'
                              : picked === oIdx
                              ? 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400'
                            : picked === oIdx
                            ? 'bg-indigo-500/20 border-indigo-500 text-slate-900 dark:text-slate-100 font-semibold'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {String.fromCharCode(65 + oIdx)}. {sanitizeStudyText(opt)}
                      </button>
                    ))}
                  </div>
                  {result && q.explanation && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 pt-1">
                      {sanitizeStudyText(q.explanation)}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {result ? (
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <CheckCircle2
                className={`w-4 h-4 ${
                  result.active_learning_completed ? 'text-emerald-500' : 'text-amber-500'
                }`}
              />
              <span>
                {isPreviewMode
                  ? `Preview Score: ${result.score_percentage}% (Not Recorded)`
                  : `Score: ${result.score_percentage}% — ${
                      result.active_learning_completed
                        ? 'Mastered (>60%)'
                        : 'Pending (>60% Required)'
                    }`}
              </span>
            </span>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                Back to Lecture
              </button>
            )}
          </div>
        ) : (
          cleanQuestions.length > 0 && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isPreviewMode ? 'Check Preview Answers (No Telemetry Saved)' : 'Submit Topic Quiz'}</span>
            </button>
          )
        )}
      </div>
    </div>
  );
}
