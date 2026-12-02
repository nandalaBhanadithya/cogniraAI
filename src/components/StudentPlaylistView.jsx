// src/components/StudentPlaylistView.jsx
import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Video,
  FileText,
  CheckCircle2,
  Award,
  AlertTriangle,
  Play,
  Sparkles,
  RotateCcw,
  Clock,
} from 'lucide-react';
import {
  DEMO_STUDENTS,
  listAssignedPlaylistsForStudent,
  getStudentLessonProgress,
  markLessonVideoCompleted,
  submitLessonQuiz,
  generateLessonMcqs,
  getEmbedVideoUrl,
} from '../services/playlistClient';
import { DEFAULT_STUDENT_ID } from '../services/dbClient';

export default function StudentPlaylistView() {
  const [activeStudentId, setActiveStudentId] = useState(DEFAULT_STUDENT_ID);
  const [data, setData] = useState(() => listAssignedPlaylistsForStudent(DEFAULT_STUDENT_ID));
  const [progressMap, setProgressMap] = useState(() => getStudentLessonProgress(DEFAULT_STUDENT_ID));
  const [expandedItemId, setExpandedItemId] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({}); // { [itemId]: { [qId]: optIdx } }
  const [quizResultByItem, setQuizResultByItem] = useState({});
  const [loadingMcqsId, setLoadingMcqsId] = useState(null);
  const [watchSecondsByItem, setWatchSecondsByItem] = useState({});

  // Track active viewing timer while an embedded iframe lesson is expanded
  useEffect(() => {
    if (!expandedItemId) return;
    const item = (data.items || []).find((it) => (it.id || it._id) === expandedItemId);
    const embed = getEmbedVideoUrl(item?.video_url);
    if (embed.type !== 'iframe') return;

    const timer = setInterval(() => {
      setWatchSecondsByItem((prev) => ({
        ...prev,
        [expandedItemId]: (prev[expandedItemId] || 0) + 1,
      }));
    }, 1000);
    return () => clearInterval(timer);
  }, [expandedItemId, data.items]);

  const refreshForStudent = (sid) => {
    setActiveStudentId(sid);
    setData(listAssignedPlaylistsForStudent(sid));
    setProgressMap(getStudentLessonProgress(sid));
    setExpandedItemId(null);
  };

  const handleExpandToggle = async (item) => {
    const itemId = item.id || item._id;
    if (expandedItemId === itemId) {
      setExpandedItemId(null);
      return;
    }
    setExpandedItemId(itemId);
    if (!item.cached_mcqs || item.cached_mcqs.length === 0) {
      setLoadingMcqsId(itemId);
      await generateLessonMcqs({ itemId, regenerate: false, userRole: 'teacher' });
      setData(listAssignedPlaylistsForStudent(activeStudentId));
      setLoadingMcqsId(null);
    }
  };

  const handleVideoComplete = async (itemId) => {
    await markLessonVideoCompleted({ itemId, studentId: activeStudentId });
    setProgressMap(getStudentLessonProgress(activeStudentId));
  };

  const handleVideoTimeUpdate = (e, itemId) => {
    const el = e.currentTarget;
    if (el.duration > 0 && el.currentTime / el.duration >= 0.9) {
      if (!progressMap[itemId]?.video_completed) {
        handleVideoComplete(itemId);
      }
    }
  };

  const handleSubmitLessonQuiz = async (item) => {
    const itemId = item.id || item._id;
    const answers = quizAnswers[itemId] || {};
    const res = await submitLessonQuiz({
      itemId,
      studentId: activeStudentId,
      answers,
      mcqs: item.cached_mcqs || [],
    });
    setQuizResultByItem((prev) => ({ ...prev, [itemId]: res }));
    setProgressMap(getStudentLessonProgress(activeStudentId));
  };

  const handleRetake = (itemId) => {
    setQuizAnswers((prev) => ({ ...prev, [itemId]: {} }));
    setQuizResultByItem((prev) => ({ ...prev, [itemId]: null }));
  };

  return (
    <div className="space-y-6">
      {/* Header + Student Switcher for Assignment Verification */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            Assigned Learning Playlists
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Watch lesson videos for Passive Learning and score &gt; 60% on Topic MCQs for Active Completion.
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Student:</span>
          <select
            value={activeStudentId}
            onChange={(e) => refreshForStudent(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            {DEMO_STUDENTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {data.playlists.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            No playlists assigned to this student yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Switch to the Teacher role to assign a playlist to this student.
          </p>
        </div>
      ) : (
        data.playlists.map((pl) => {
          const plId = pl.id || pl._id;
          const plItems = (data.items || []).filter((it) => it.playlist_id === plId);

          return (
            <div
              key={plId}
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                  {pl.title}
                </h3>
                {pl.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {pl.description}
                  </p>
                )}
              </div>

              {/* Collapsible / Minimized Accordion Lesson Tabs */}
              <div className="space-y-3">
                {plItems.map((item) => {
                  const itemId = item.id || item._id;
                  const isExpanded = expandedItemId === itemId;
                  const prog = progressMap[itemId] || {};
                  const passiveDone = Boolean(prog.video_completed);
                  const activeDone = Boolean(prog.active_learning_completed);
                  const attachedChunks = (data.itemChunks || []).filter(
                    (c) => c.playlist_item_id === itemId
                  );
                  const mcqs = item.cached_mcqs || [];
                  const result = quizResultByItem[itemId];
                  const currentAns = quizAnswers[itemId] || {};

                  return (
                    <div
                      key={itemId}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 overflow-hidden"
                    >
                      {/* Accordion Header */}
                      <button
                        type="button"
                        onClick={() => handleExpandToggle(item)}
                        className="w-full p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center space-x-3">
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-indigo-600 shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                            {item.code}
                          </span>
                          <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {item.title}
                          </span>
                        </div>

                        {/* Passive vs Active Status Badges */}
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                              passiveDone
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            <Video className="w-3 h-3" />
                            <span>
                              Passive Learning: {passiveDone ? 'Completed' : 'Pending'}
                            </span>
                          </span>

                          <span
                            className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                              activeDone
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            }`}
                          >
                            <Award className="w-3 h-3" />
                            <span>
                              Active Completion:{' '}
                              {activeDone
                                ? `Completed (${prog.latest_quiz_score ?? 100}%)`
                                : prog.latest_quiz_score !== undefined
                                ? `${prog.latest_quiz_score}% (>60% Required)`
                                : '>60% Required'}
                            </span>
                          </span>
                        </div>
                      </button>

                      {/* Expanded Lesson Body */}
                      {isExpanded && (
                        <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-6">
                          {/* Video Player + Metadata */}
                          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                            <div className="lg:col-span-7 space-y-3">
                              {(() => {
                                const embed = getEmbedVideoUrl(item.video_url);
                                const watchedSec = watchSecondsByItem[itemId] || 0;
                                if (embed.type === 'none') {
                                  return (
                                    <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 aspect-video flex flex-col items-center justify-center p-6 text-center space-y-2">
                                      <Video className="w-8 h-8 text-slate-400" />
                                      <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
                                        No video attached to this module
                                      </p>
                                    </div>
                                  );
                                }
                                if (embed.type === 'iframe') {
                                  return (
                                    <div className="space-y-2.5">
                                      <div className="rounded-2xl overflow-hidden bg-slate-950 border border-slate-800">
                                        <iframe
                                          src={embed.embedUrl}
                                          title={item.title}
                                          allow="autoplay; fullscreen"
                                          allowFullScreen
                                          className="w-full aspect-video bg-black border-0"
                                        />
                                      </div>
                                      {!passiveDone && (
                                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs">
                                          <span className="text-slate-500 dark:text-slate-400 flex items-center space-x-1.5">
                                            <Clock className="w-3.5 h-3.5 text-indigo-500" />
                                            <span>Viewing timer: {watchedSec}s</span>
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => handleVideoComplete(itemId)}
                                            className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                                          >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            <span>Mark Video as Watched (Complete Passive Learning)</span>
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                }
                                return (
                                  <div className="space-y-2.5">
                                    <div className="rounded-2xl overflow-hidden bg-slate-950 border border-slate-800">
                                      <video
                                        controls
                                        src={embed.embedUrl}
                                        onEnded={() => handleVideoComplete(itemId)}
                                        onTimeUpdate={(e) => handleVideoTimeUpdate(e, itemId)}
                                        className="w-full aspect-video bg-black"
                                      />
                                    </div>
                                    {!passiveDone && (
                                      <div className="flex justify-end">
                                        <button
                                          type="button"
                                          onClick={() => handleVideoComplete(itemId)}
                                          className="inline-flex items-center space-x-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
                                        >
                                          <Play className="w-3 h-3" />
                                          <span>Mark Watched (90%+)</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                              {item.video_metadata?.description && (
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {item.video_metadata.description}
                                </p>
                              )}
                            </div>

                            {/* Attached PDF Modules / Chunks */}
                            <div className="lg:col-span-5 space-y-2.5">
                              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center space-x-1.5">
                                <FileText className="w-3.5 h-3.5 text-indigo-500" />
                                <span>Attached PDF Modules ({attachedChunks.length})</span>
                              </h4>
                              {attachedChunks.length === 0 ? (
                                <p className="text-xs text-slate-500 dark:text-slate-400 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                                  No PDF chunks linked to this lesson yet.
                                </p>
                              ) : (
                                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                  {attachedChunks.map((ch) => (
                                    <div
                                      key={ch.id || ch._id}
                                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1"
                                    >
                                      <span className="font-bold text-indigo-700 dark:text-indigo-300">
                                        {ch.pageRef}
                                      </span>
                                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {ch.preview}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Topic-Specific MCQs */}
                          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                            <div className="flex items-center justify-between">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center space-x-1.5">
                                <Sparkles className="w-4 h-4 text-indigo-500" />
                                <span>Lesson Topic Check (&gt; 60% for Active Completion)</span>
                              </h4>
                            </div>

                            {loadingMcqsId === itemId ? (
                              <p className="text-xs text-slate-500">Preparing grounded topic MCQs...</p>
                            ) : (
                              <div className="space-y-3">
                                {mcqs.map((q, qIdx) => {
                                  const picked = currentAns[q.id];
                                  return (
                                    <div
                                      key={q.id}
                                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-2.5"
                                    >
                                      <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
                                        Q{qIdx + 1}. {q.question}
                                      </p>
                                      <div className="grid grid-cols-1 gap-1.5">
                                        {(q.options || []).map((opt, oIdx) => (
                                          <button
                                            key={oIdx}
                                            type="button"
                                            disabled={Boolean(result)}
                                            onClick={() =>
                                              setQuizAnswers((prev) => ({
                                                ...prev,
                                                [itemId]: { ...(prev[itemId] || {}), [q.id]: oIdx },
                                              }))
                                            }
                                            className={`text-left px-3 py-2 rounded-xl border text-xs cursor-pointer ${
                                              result
                                                ? oIdx === q.correctIndex
                                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-400 text-emerald-900 dark:text-emerald-200 font-bold'
                                                  : picked === oIdx
                                                  ? 'bg-rose-100 dark:bg-rose-950/60 border-rose-400 text-rose-900 dark:text-rose-200'
                                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                                                : picked === oIdx
                                                ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 font-semibold'
                                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                                            }`}
                                          >
                                            <span className="font-mono font-bold mr-2">
                                              {String.fromCharCode(65 + oIdx)}.
                                            </span>
                                            {opt}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  );
                                })}

                                {result ? (
                                  <div
                                    className={`p-4 rounded-2xl border space-y-2 text-xs ${
                                      result.active_learning_completed
                                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between">
                                      <span className="font-extrabold text-sm flex items-center space-x-1.5">
                                        {result.active_learning_completed ? (
                                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                        ) : (
                                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                                        )}
                                        <span>
                                          Score: {result.score_percentage}% —{' '}
                                          {result.active_learning_completed
                                            ? 'Active Completion Unlocked!'
                                            : 'Score <= 60% — Review Weak Concepts & Retake'}
                                        </span>
                                      </span>

                                      {!result.active_learning_completed && (
                                        <button
                                          type="button"
                                          onClick={() => handleRetake(itemId)}
                                          className="inline-flex items-center space-x-1 px-3 py-1 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer"
                                        >
                                          <RotateCcw className="w-3 h-3" />
                                          <span>Retake</span>
                                        </button>
                                      )}
                                    </div>

                                    {result.weak_concepts?.length > 0 && (
                                      <div className="space-y-1 pt-1">
                                        {result.weak_concepts.map((wc, wIdx) => (
                                          <p key={wIdx} className="text-slate-700 dark:text-slate-300">
                                            <strong>{wc.conceptTag}:</strong> {wc.explanation}
                                          </p>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitLessonQuiz(item)}
                                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer"
                                  >
                                    Submit Lesson Quiz
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
