// src/components/student/CohortStandingsCard.jsx
import React from 'react';
import { Flame, Trophy, Award, TrendingUp, CalendarCheck2, Sparkles } from 'lucide-react';
import { calculateStreakStats, computeCohortMetrics } from '../../services/streakEngine';
import { getStreakVisualTier } from './StreakBadge';

export default function CohortStandingsCard({
  title = "Cohort Standings",
  streakDays = null,
  longestStreak = null,
  consistency30dPct = null,
  cohortLeaderScore = null,
  cohortAverageScore = null,
  personalBestScore = null,
  studentId = null,
  courseId = null,
  attempts = null,
  videoProgress = null,
  flashcardReviews = null,
  storedLongestStreak = 0,
  now = undefined,
}) {
  // Derive streak metrics from real activity if raw datasets are passed, otherwise use explicit props
  const hasActivityInputs =
    Array.isArray(attempts) ||
    Boolean(videoProgress) ||
    Array.isArray(flashcardReviews);

  const computedStreak = hasActivityInputs
    ? calculateStreakStats({
        quizAttempts: attempts || [],
        videoProgress: videoProgress || [],
        flashcardReviews: flashcardReviews || [],
        storedLongestStreak,
        now: now || new Date(),
      })
    : null;

  const safeStreak = Math.max(
    0,
    Number(streakDays ?? computedStreak?.currentStreak ?? 0) || 0
  );
  const safeLongest = Math.max(
    safeStreak,
    Number(longestStreak ?? computedStreak?.longestStreak ?? 0) || 0
  );
  const safeConsistency = Math.max(
    0,
    Math.min(
      100,
      Number(consistency30dPct ?? computedStreak?.consistency30dPct ?? 0) || 0
    )
  );
  const unlocked21 = safeStreak >= 21 || safeLongest >= 21;
  const visual = getStreakVisualTier(safeStreak);

  // Derive cohort metrics from real attempts dataset if provided, otherwise use explicit props
  const computedCohort = Array.isArray(attempts)
    ? computeCohortMetrics({ studentId, courseId, attempts })
    : null;

  const resolveScore = (explicit, computed) => {
    const val = explicit !== null && explicit !== undefined ? explicit : computed;
    if (val === null || val === undefined || val === '' || Number.isNaN(Number(val))) {
      return null;
    }
    const num = Math.round(Number(val));
    return num;
  };

  const safeLeader = resolveScore(cohortLeaderScore, computedCohort?.cohortLeader);
  const safeBest = (() => {
    if (personalBestScore !== null && personalBestScore !== undefined) {
      const n = Number(personalBestScore);
      return !Number.isNaN(n) && n > 0 ? Math.round(n) : null;
    }
    return computedCohort?.personalBest ?? null;
  })();
  const safeAverage = resolveScore(cohortAverageScore, computedCohort?.cohortAverage);

  const relativeDelta =
    safeBest !== null && safeAverage !== null
      ? safeBest - safeAverage
      : computedCohort?.relativeDelta ?? null;

  const deltaLabel =
    relativeDelta === null
      ? '--'
      : relativeDelta > 0
      ? `+${relativeDelta}% vs Cohort Avg`
      : relativeDelta < 0
      ? `${relativeDelta}% vs Cohort Avg`
      : 'On par with Cohort Avg';

  const isConsistentLearner = safeStreak >= 2 || safeConsistency >= 20;
  const studentScoreList = Array.isArray(attempts)
    ? attempts
        .filter((a) => !studentId || !a?.studentId || a.studentId === studentId)
        .map((a) =>
          Number(a?.scorePercentage ?? a?.score_percentage ?? a?.score_pct ?? a?.score ?? NaN)
        )
        .filter((n) => !Number.isNaN(n))
    : [];
  const avgScorePct =
    studentScoreList.length > 0
      ? Math.round(studentScoreList.reduce((s, x) => s + x, 0) / studentScoreList.length)
      : safeBest;
  const avgRatingOutOfTen = avgScorePct !== null ? (avgScorePct / 10).toFixed(1) : null;

  if (title === 'Cohort Rankings') return (
    <section aria-label={title} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <h2 className="flex items-center gap-2 text-sm font-bold"><Trophy className="size-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />{title}</h2>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
        {safeLeader == null ? 'Cohort-wide rankings are unavailable with the quiz data currently shared with your account.' : 'Benchmarks across your cohort.'}
      </p>
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-3 text-sm">
        <div><dt className="text-slate-600 dark:text-slate-400">Study streak</dt><dd className="font-bold">{safeStreak} {safeStreak === 1 ? 'day' : 'days'}</dd></div>
        {safeBest != null && <div><dt className="text-slate-600 dark:text-slate-400">Your best quiz score</dt><dd className="font-bold">{safeBest}%</dd></div>}
      </dl>
    </section>
  );

  return (
    <div
      className={`lg:col-span-4 bg-white dark:bg-slate-900 border rounded-3xl p-6 flex flex-col justify-between gap-4 transition-all ${
        unlocked21
          ? 'border-amber-400/50 shadow-[0_0_24px_rgba(245,158,11,0.12)]'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            Cohort Standings
          </span>
          <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            Personal Best & Benchmarks
          </h3>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {isConsistentLearner && (
            <span
              data-testid="consistent-learner-badge"
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30"
            >
              <Sparkles className="w-3 h-3" />
              <span>Consistent Learner</span>
            </span>
          )}
          {unlocked21 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-400/50">
              <Sparkles className="w-3 h-3" />
              <span>21d+ Glow Unlocked</span>
            </span>
          )}
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <Flame className={`w-4 h-4 ${visual.flameClass}`} />
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Current Streak
            </span>
          </div>
          <span className={`text-sm font-extrabold ${visual.textClass}`}>
            {safeStreak} {safeStreak === 1 ? 'Day' : 'Days'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Longest Streak
            </p>
            <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100 mt-0.5">
              {safeLongest} {safeLongest === 1 ? 'Day' : 'Days'}
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <CalendarCheck2 className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
              <span>30d Consistency</span>
            </p>
            <p className="text-sm font-extrabold text-indigo-600 dark:text-indigo-400 mt-0.5">
              {safeConsistency}%
            </p>
          </div>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <Trophy className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Cohort Leader Score
            </span>
          </div>
          <span className="text-sm font-extrabold text-indigo-600 dark:text-indigo-400">
            {safeLeader !== null ? `${safeLeader}%` : '--'}
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Personal Best Score
            </span>
          </div>
          <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
            {safeBest !== null ? `${safeBest}%` : '--'}
          </span>
        </div>

        {avgRatingOutOfTen !== null && (
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Course Avg Rating
            </span>
            <span className="text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
              {avgRatingOutOfTen} / 10
            </span>
          </div>
        )}

        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <TrendingUp className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Relative Cohort Delta
            </span>
          </div>
          <span
            data-testid="relative-cohort-delta"
            className={`text-xs font-bold ${
              relativeDelta === null
                ? 'text-slate-400'
                : relativeDelta > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : relativeDelta < 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-indigo-600 dark:text-indigo-400'
            }`}
          >
            {deltaLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
