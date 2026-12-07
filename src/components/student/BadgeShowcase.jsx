// src/components/student/BadgeShowcase.jsx
import React from 'react';
import { Award, Lock, Sparkles, Trophy, X } from 'lucide-react';

const TIER_STYLES = {
  mastery: {
    label: 'Module Mastery',
    cardClass:
      'bg-gradient-to-br from-emerald-500/10 via-teal-500/5 to-amber-500/10 border-emerald-500/35 dark:border-emerald-400/30',
    pillClass:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    gradId: 'badgeShieldMastery',
    stops: ['#34d399', '#059669', '#b45309'],
    stroke: '#10b981',
  },
  distinction: {
    label: 'Cohort Distinction',
    cardClass:
      'bg-gradient-to-br from-indigo-500/15 via-sky-500/10 to-blue-600/10 border-indigo-500/40 dark:border-indigo-400/35',
    pillClass:
      'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35',
    gradId: 'badgeShieldDistinction',
    stops: ['#818cf8', '#4f46e5', '#0284c7'],
    stroke: '#6366f1',
  },
  elite: {
    label: 'Top 5% Elite',
    cardClass:
      'bg-gradient-to-br from-amber-400/20 via-yellow-500/10 to-orange-500/15 border-amber-400/50 dark:border-amber-300/45 shadow-lg shadow-amber-500/10',
    pillClass:
      'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-400/45',
    gradId: 'badgeShieldElite',
    stops: ['#fde047', '#f59e0b', '#ea580c'],
    stroke: '#fbbf24',
  },
};

export function BadgeShieldSvg({ tier = 'mastery', locked = false, size = 44 }) {
  const style = TIER_STYLES[tier] || TIER_STYLES.mastery;
  const uid = `${style.gradId}-${size}-${locked ? 'l' : 'u'}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="shrink-0 drop-shadow-sm"
    >
      <defs>
        <linearGradient id={uid} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={locked ? '#475569' : style.stops[0]} />
          <stop offset="55%" stopColor={locked ? '#334155' : style.stops[1]} />
          <stop offset="100%" stopColor={locked ? '#1e293b' : style.stops[2]} />
        </linearGradient>
      </defs>
      <path
        d="M24 4L40 10.5V22.5C40 32.8 33.1 40.7 24 44C14.9 40.7 8 32.8 8 22.5V10.5L24 4Z"
        fill={`url(#${uid})`}
        fillOpacity={locked ? 0.35 : 0.92}
        stroke={locked ? '#475569' : style.stroke}
        strokeWidth="2"
      />
      <path
        d="M24 8.5L35.5 13.2V22.2C35.5 30.1 30.5 36.2 24 39C17.5 36.2 12.5 30.1 12.5 22.2V13.2L24 8.5Z"
        stroke="white"
        strokeOpacity={locked ? 0.15 : 0.35}
        strokeWidth="1.2"
      />
      {locked ? (
        <rect
          x="19"
          y="21"
          width="10"
          height="8"
          rx="2"
          fill="white"
          fillOpacity="0.35"
        />
      ) : tier === 'elite' ? (
        <path
          d="M24 14L26.8 19.7L33 20.6L28.5 25L29.6 31.2L24 28.2L18.4 31.2L19.5 25L15 20.6L21.2 19.7L24 14Z"
          fill="white"
          fillOpacity="0.95"
        />
      ) : (
        <path
          d="M18.5 24.5L22.2 28.2L30 19.8"
          stroke="white"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function ModuleBadgePill({ badge }) {
  if (!badge) return null;
  const style = TIER_STYLES[badge.tier] || TIER_STYLES.mastery;
  return (
    <span
      data-testid={`module-badge-pill-${badge.moduleId}`}
      title={`${badge.tierLabel} • ${badge.scorePercent}% (P${badge.percentile ?? 80})`}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${style.pillClass}`}
    >
      <Trophy className="w-2.5 h-2.5" />
      <span>{badge.shortLabel || style.label}</span>
    </span>
  );
}

export function BadgeEarnedBanner({ badgeInfo, onDismiss }) {
  if (!badgeInfo?.badge) return null;
  const { badge, upgraded } = badgeInfo;
  const style = TIER_STYLES[badge.tier] || TIER_STYLES.mastery;

  return (
    <div
      data-testid="module-badge-earned-banner"
      role="status"
      className={`rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 backdrop-blur-md ${style.cardClass}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <BadgeShieldSvg tier={badge.tier} size={38} />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
              <Sparkles className="w-3 h-3" />
              <span>{upgraded ? 'Badge Tier Upgraded!' : 'Module Badge Unlocked!'}</span>
            </span>
            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${style.pillClass}`}>
              {badge.tierLabel}
            </span>
          </div>
          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate mt-0.5">
            {badge.moduleTitle} • {badge.scorePercent}% Score • {badge.percentile ?? 80}th Percentile
          </p>
        </div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss badge banner"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}

export default function BadgeShowcase({
  badges = [],
  upcomingModules = [],
  compact = false,
}) {
  const earnedList = Array.isArray(badges) ? badges : [];
  const earnedKeySet = new Set(earnedList.map((b) => `${b.courseId}_${b.moduleId}`));
  const lockedModules = (Array.isArray(upcomingModules) ? upcomingModules : []).filter(
    (m) => !earnedKeySet.has(`${m.courseId}_${m.moduleId}`)
  );

  return (
    <section
      data-testid="module-badge-showcase"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-amber-500" />
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Module Mastery Badges ({earnedList.length})
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Earned deterministically from module quiz scores &amp; cohort percentile rank (independent of full-course certificates).
            </p>
          </div>
        </div>
      </div>

      {earnedList.length === 0 && lockedModules.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
          Pass any module quiz (&gt;60%) in Course Theater to unlock your first Module Mastery shield.
        </p>
      ) : (
        <div
          className={`grid gap-3 ${
            compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
          }`}
        >
          {earnedList.map((badge) => {
            const style = TIER_STYLES[badge.tier] || TIER_STYLES.mastery;
            const dateStr = badge.earnedAt
              ? new Date(badge.earnedAt).toLocaleDateString()
              : '';
            return (
              <div
                key={badge.id || badge.key}
                className={`p-4 rounded-2xl border backdrop-blur-sm flex items-start gap-3.5 transition-transform hover:-translate-y-0.5 ${style.cardClass}`}
              >
                <BadgeShieldSvg tier={badge.tier} size={46} />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold uppercase tracking-wide ${style.pillClass}`}
                    >
                      {badge.tierLabel || style.label}
                    </span>
                    <span className="text-[11px] font-extrabold text-slate-900 dark:text-slate-100">
                      {badge.scorePercent}%
                    </span>
                  </div>
                  <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {badge.moduleTitle}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="truncate">{badge.courseTitle}</span>
                    <span className="shrink-0 font-semibold">
                      P{badge.percentile ?? 80} • {dateStr}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {(compact ? lockedModules.slice(0, 2) : lockedModules.slice(0, 6)).map((mod) => (
            <div
              key={`locked-${mod.courseId}-${mod.moduleId}`}
              className="p-4 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-950/40 flex items-start gap-3.5 opacity-70"
            >
              <BadgeShieldSvg locked size={44} />
              <div className="min-w-0 flex-1 space-y-1">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-bold">
                  <Lock className="w-2.5 h-2.5" />
                  <span>Locked</span>
                </span>
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
                  {mod.moduleTitle}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {mod.courseTitle} • Score &gt;60% to unlock
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
