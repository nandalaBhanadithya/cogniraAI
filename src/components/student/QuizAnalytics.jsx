// src/components/student/QuizAnalytics.jsx
import React, { useState, useMemo, useEffect } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Target,
  Award,
  BrainCircuit,
  BookOpen,
  Play,
} from 'lucide-react';
import { sanitizeStudyText } from '../../utils/sanitizeStudyText';
import { getCachedQuizAttempts, DEFAULT_STUDENT_ID } from '../../services/dbClient';

export default function QuizAnalytics({
  attempts = [],
  allAttempts = null,
  activeCourseTitle = '',
  studentId = DEFAULT_STUDENT_ID,
  onPracticeDrill,
  onReviewFlashcards,
}) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [courseFilter, setCourseFilter] = useState('current');
  const [hydratedAttempts, setHydratedAttempts] = useState(() =>
    getCachedQuizAttempts(studentId || DEFAULT_STUDENT_ID)
  );

  useEffect(() => {
    const sid = studentId || DEFAULT_STUDENT_ID;
    setHydratedAttempts(getCachedQuizAttempts(sid));
    const onSync = () => setHydratedAttempts(getCachedQuizAttempts(sid));
    window.addEventListener('cognira-quiz-telemetry-updated', onSync);
    return () => window.removeEventListener('cognira-quiz-telemetry-updated', onSync);
  }, [studentId]);

  const effectiveAttempts = useMemo(() => {
    if (courseFilter === 'all') {
      if (Array.isArray(allAttempts) && allAttempts.length > 0) return allAttempts;
      if (hydratedAttempts.length > 0) return hydratedAttempts;
      return attempts;
    }
    if (Array.isArray(attempts) && attempts.length > 0) return attempts;
    if (allAttempts === null && hydratedAttempts.length > 0) return hydratedAttempts;
    return attempts;
  }, [courseFilter, attempts, allAttempts, hydratedAttempts]);

  const orderedAttempts = useMemo(() => {
    const list = Array.isArray(effectiveAttempts) ? [...effectiveAttempts] : [];
    return list.sort(
      (a, b) =>
        new Date(a?.createdAt || 0).getTime() - new Date(b?.createdAt || 0).getTime()
    );
  }, [effectiveAttempts]);

  const metrics = useMemo(() => {
    if (orderedAttempts.length === 0) return null;

    const scores = orderedAttempts.map((a) =>
      Math.max(
        0,
        Math.min(
          100,
          Math.round(
            Number(a?.scorePercentage ?? a?.score_percentage ?? a?.score_pct ?? a?.score ?? 0)
          )
        )
      )
    );
    const latestScore = scores[scores.length - 1];
    const prevScore = scores.length > 1 ? scores[scores.length - 2] : null;
    const scoreDelta = prevScore !== null ? latestScore - prevScore : null;
    const masteredCount = scores.filter((s) => s > 60).length;
    const averageScorePct = Math.round(
      scores.reduce((sum, s) => sum + s, 0) / Math.max(1, scores.length)
    );
    const averageRatingScore = (averageScorePct / 10).toFixed(1);
    const certificateEligibleCount = scores.filter((s) => s >= 80).length;

    // Telemetry breakdown across all attempts
    let solidMastery = 0;
    let needsReview = 0;
    let highConfusion = 0;

    const conceptStats = {};

    for (const att of orderedAttempts) {
      const diag = att?.ai_diagnosis_json || att?.analysisReport || {};
      const bc = diag.behavioralCounts || {};
      solidMastery += Number(bc.solidMastery || 0);
      needsReview += Number(bc.conceptualConfusion || 0);
      highConfusion += Number(bc.rushedGuess || 0) + Number(bc.luckyGuess || 0);

      const attScore = Math.round(
        Number(
          att?.scorePercentage ?? att?.score_percentage ?? att?.score_pct ?? att?.score ?? 0
        )
      );
      const missed = Array.isArray(diag.missedDiagnoses) ? diag.missedDiagnoses : [];
      if (missed.length > 0) {
        for (const m of missed) {
          const cleanTitle = sanitizeStudyText(m?.conceptTag || m?.subtopic || 'Core Concept');
          if (!cleanTitle) continue;
          const key = cleanTitle.toLowerCase();
          if (!conceptStats[key]) {
            conceptStats[key] = {
              title: cleanTitle,
              misses: 0,
              confusionCount: 0,
              totalScoreSum: 0,
              samples: 0,
              takeaway: sanitizeStudyText(
                m?.remediationHint || m?.diagnosis || 'Review core invariants and edge cases.'
              ),
            };
          }
          conceptStats[key].misses += 1;
          if (
            m?.classification === 'Rushed Guess' ||
            m?.classification === 'Conceptual Confusion'
          ) {
            conceptStats[key].confusionCount += 1;
          }
          conceptStats[key].totalScoreSum += attScore;
          conceptStats[key].samples += 1;
        }
      } else if (Array.isArray(att?.weakTopics)) {
        for (const wt of att.weakTopics) {
          const cleanTitle = sanitizeStudyText(wt);
          if (!cleanTitle) continue;
          const key = cleanTitle.toLowerCase();
          if (!conceptStats[key]) {
            conceptStats[key] = {
              title: cleanTitle,
              misses: 0,
              confusionCount: 0,
              totalScoreSum: 0,
              samples: 0,
              takeaway: `Strengthen ${cleanTitle} through targeted practice.`,
            };
          }
          conceptStats[key].misses += 1;
          conceptStats[key].totalScoreSum += attScore;
          conceptStats[key].samples += 1;
        }
      }

      // Fallback count if behavioralCounts wasn't populated
      if (
        (bc.solidMastery || 0) +
          (bc.conceptualConfusion || 0) +
          (bc.rushedGuess || 0) +
          (bc.luckyGuess || 0) ===
        0
      ) {
        const correctApprox = Math.round((attScore / 100) * 6);
        solidMastery += correctApprox;
        needsReview += Math.max(0, 6 - correctApprox);
      }
    }

    const focusRegions = Object.values(conceptStats)
      .map((c) => {
        const avgAcc =
          c.samples > 0 ? Math.round(c.totalScoreSum / c.samples) : 0;
        const isHighPriority = avgAcc < 60 || c.confusionCount >= 2 || c.misses >= 2;
        return {
          ...c,
          accuracyPct: avgAcc,
          priority: isHighPriority ? 'High Priority' : 'Review Recommended',
        };
      })
      .sort((a, b) => a.accuracyPct - b.accuracyPct || b.misses - a.misses);

    return {
      scores,
      latestScore,
      prevScore,
      scoreDelta,
      masteredCount,
      averageScorePct,
      averageRatingScore,
      certificateEligibleCount,
      totalAttempts: orderedAttempts.length,
      solidMastery,
      needsReview,
      highConfusion,
      focusRegions,
      topFocus: focusRegions[0]?.title || 'All Topics Mastered',
    };
  }, [orderedAttempts]);

  const showCourseFilterToggle =
    Array.isArray(allAttempts) || hydratedAttempts.length > 0;

  const filterBar = showCourseFilterToggle && (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
        {courseFilter === 'current'
          ? activeCourseTitle
            ? `Showing: ${activeCourseTitle}`
            : 'Showing: Current Course'
          : 'Showing: All Enrolled Courses'}
      </span>
      <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold">
        <button
          type="button"
          onClick={() => setCourseFilter('current')}
          className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
            courseFilter === 'current'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Current Course
        </button>
        <button
          type="button"
          onClick={() => setCourseFilter('all')}
          className={`px-3 py-1 rounded-lg transition-colors cursor-pointer ${
            courseFilter === 'all'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          All Enrolled Courses
        </button>
      </div>
    </div>
  );

  if (!metrics) {
    return (
      <div
        data-testid="quiz-analytics-empty"
        className="bg-white dark:bg-slate-900 rounded-3xl p-8 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-3"
      >
        {filterBar}
        <BrainCircuit className="w-8 h-8 text-indigo-500 mx-auto" />
        <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
          Quiz Analytics
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          No quiz attempts recorded for this course yet. Complete a topic quiz to unlock performance analytics.
        </p>
      </div>
    );
  }

  // SVG Progression Chart geometry
  const chartW = 540;
  const chartH = 200;
  const padL = 36;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const points = orderedAttempts.map((att, idx) => {
    const score = metrics.scores[idx];
    const x =
      orderedAttempts.length === 1
        ? padL + plotW / 2
        : padL + (idx / (orderedAttempts.length - 1)) * plotW;
    const y = padT + plotH - (score / 100) * plotH;
    const topicName = sanitizeStudyText(
      att?.ai_diagnosis_json?.quizTitle || att?.quizTitle || `Topic Quiz ${idx + 1}`
    );
    const dateLabel = att?.createdAt
      ? new Date(att.createdAt).toLocaleDateString()
      : `Attempt ${idx + 1}`;
    return { x, y, score, topicName, dateLabel, label: idx === orderedAttempts.length - 1 ? 'Latest' : `Attempt ${idx + 1}` };
  });

  const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(' ');
  const thresholdY = padT + plotH - 0.6 * plotH;

  // SVG Donut Chart geometry
  const totalQ = Math.max(1, metrics.solidMastery + metrics.needsReview + metrics.highConfusion);
  const r = 62;
  const circ = 2 * Math.PI * r;
  const seg1 = (metrics.solidMastery / totalQ) * circ;
  const seg2 = (metrics.needsReview / totalQ) * circ;
  const seg3 = (metrics.highConfusion / totalQ) * circ;

  return (
    <div data-testid="quiz-analytics-dashboard" className="space-y-6">
      {filterBar}
      {/* 1. Top Performance Comparison Strip (3 KPI Cards) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Latest vs. Previous Score
          </p>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {metrics.latestScore}%
            </span>
            <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
              Avg Rating: {metrics.averageRatingScore} / 10
            </span>
            {metrics.scoreDelta !== null ? (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  metrics.scoreDelta >= 0
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                }`}
              >
                {metrics.scoreDelta >= 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                <span>
                  {metrics.scoreDelta >= 0 ? `+${metrics.scoreDelta}%` : `${metrics.scoreDelta}%`} vs. previous attempt
                </span>
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-slate-400">
                First attempt recorded
              </span>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Mastery Rate (&gt;60% Threshold)
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {metrics.masteredCount} / {metrics.totalAttempts} Topics Mastered
            </span>
            <Award className="w-5 h-5 text-emerald-500 shrink-0" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-slate-200 dark:border-slate-800 space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Top Focus Region
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-base sm:text-lg font-extrabold text-amber-600 dark:text-amber-400 truncate">
              {metrics.topFocus}
            </span>
            <Target className="w-5 h-5 text-amber-500 shrink-0" />
          </div>
        </div>
      </div>

      {/* 2. Interactive Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left (7 cols): Previous Performance Progression Graph */}
        <div
          data-testid="performance-progression-chart"
          className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                Previous Performance Progression
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Score trajectory across attempts vs. 60% mastery threshold
              </p>
            </div>
            {hoveredIdx !== null && points[hoveredIdx] && (
              <div className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px]">
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {points[hoveredIdx].topicName}
                </span>{' '}
                •{' '}
                <span className="font-extrabold text-indigo-500">
                  {points[hoveredIdx].score}%
                </span>{' '}
                • <span className="text-slate-400">{points[hoveredIdx].dateLabel}</span>
              </div>
            )}
          </div>

          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="w-full h-52 overflow-visible"
            role="img"
            aria-label="Quiz performance progression graph"
          >
            {/* 60% Mastery Threshold Line */}
            <line
              x1={padL}
              y1={thresholdY}
              x2={chartW - padR}
              y2={thresholdY}
              stroke="#10b981"
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
            <text
              x={chartW - padR}
              y={thresholdY - 6}
              textAnchor="end"
              className="fill-emerald-500 text-[10px] font-bold"
            >
              60% Mastery Threshold
            </text>

            {/* Y-axis labels */}
            {[0, 50, 100].map((v) => {
              const y = padT + plotH - (v / 100) * plotH;
              return (
                <text
                  key={v}
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 text-[10px]"
                >
                  {v}%
                </text>
              );
            })}

            {/* Connecting Polyline */}
            {points.length > 1 && (
              <polyline
                fill="none"
                stroke="#6366f1"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polylinePoints}
              />
            )}

            {/* Data Points */}
            {points.map((pt, idx) => (
              <g
                key={idx}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={hoveredIdx === idx ? 7 : 5}
                  className={
                    pt.score > 60
                      ? 'fill-emerald-500 stroke-white dark:stroke-slate-900'
                      : 'fill-amber-500 stroke-white dark:stroke-slate-900'
                  }
                  strokeWidth="2"
                />
                <text
                  x={pt.x}
                  y={chartH - 8}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px]"
                >
                  {pt.label}
                </text>
              </g>
            ))}
          </svg>
        </div>

        {/* Right (5 cols): Mastery & Telemetry Breakdown Pie/Donut Chart */}
        <div
          data-testid="mastery-donut-chart"
          className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4 overflow-hidden"
        >
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
              Mastery & Telemetry Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Accuracy vs. confusion & guess telemetry
            </p>
          </div>

          <div className="flex flex-col xl:flex-row items-center gap-4">
            <svg viewBox="0 0 180 180" className="w-36 h-36 shrink-0" role="img" aria-label="Mastery breakdown donut chart">
              <circle
                cx="90"
                cy="90"
                r={r}
                fill="transparent"
                stroke="currentColor"
                strokeWidth="22"
                className="text-slate-100 dark:text-slate-800"
              />
              {seg1 > 0 && (
                <circle
                  cx="90"
                  cy="90"
                  r={r}
                  fill="transparent"
                  stroke="#10b981"
                  strokeWidth="22"
                  strokeDasharray={`${seg1} ${circ}`}
                  strokeDashoffset={0}
                  transform="rotate(-90 90 90)"
                />
              )}
              {seg2 > 0 && (
                <circle
                  cx="90"
                  cy="90"
                  r={r}
                  fill="transparent"
                  stroke="#f59e0b"
                  strokeWidth="22"
                  strokeDasharray={`${seg2} ${circ}`}
                  strokeDashoffset={-seg1}
                  transform="rotate(-90 90 90)"
                />
              )}
              {seg3 > 0 && (
                <circle
                  cx="90"
                  cy="90"
                  r={r}
                  fill="transparent"
                  stroke="#f43f5e"
                  strokeWidth="22"
                  strokeDasharray={`${seg3} ${circ}`}
                  strokeDashoffset={-(seg1 + seg2)}
                  transform="rotate(-90 90 90)"
                />
              )}
              <text
                x="90"
                y="88"
                textAnchor="middle"
                className="fill-slate-900 dark:fill-slate-100 text-lg font-extrabold"
              >
                {Math.round((metrics.solidMastery / totalQ) * 100)}%
              </text>
              <text
                x="90"
                y="105"
                textAnchor="middle"
                className="fill-slate-400 text-[10px] font-bold"
              >
                Mastered
              </text>
            </svg>

            <div className="space-y-2.5 text-xs flex-1 min-w-0 w-full">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-semibold min-w-0">
                  <span className="w-3 h-3 rounded-full bg-emerald-500 shrink-0" />
                  <span className="truncate">Mastered (&gt;60%)</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 shrink-0">
                  {metrics.solidMastery}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-semibold min-w-0">
                  <span className="w-3 h-3 rounded-full bg-amber-500 shrink-0" />
                  <span className="truncate">Needs Review</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 shrink-0">
                  {metrics.needsReview}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300 font-semibold min-w-0">
                  <span className="w-3 h-3 rounded-full bg-rose-500 shrink-0" />
                  <span className="truncate">High Confusion / Guessed</span>
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 shrink-0">
                  {metrics.highConfusion}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Actionable Focus Regions (Clean Cards — Zero PDF Clutter) */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
            Actionable Focus Regions ({metrics.focusRegions.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Sorted by weakest accuracy & highest confusion
          </span>
        </div>

        {metrics.focusRegions.length === 0 ? (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
            No weak focus regions detected across your recent attempts.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {metrics.focusRegions.map((reg, idx) => (
              <div
                key={idx}
                data-testid={`focus-region-card-${idx}`}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                      {reg.title}
                    </h4>
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                        reg.priority === 'High Priority'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {reg.priority} • {reg.accuracyPct}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {reg.takeaway}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onPracticeDrill?.(reg.title)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>Practice 6-Q Drill</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onReviewFlashcards?.(reg.title)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                  >
                    <BookOpen className="w-3 h-3 text-emerald-500" />
                    <span>Review Flashcards</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
