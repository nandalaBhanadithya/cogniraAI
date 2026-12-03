// src/components/student/StreakBadge.jsx
import React from 'react';
import { Flame } from 'lucide-react';

export function getStreakVisualTier(streakDays = 0) {
  const safeStreak = Math.max(0, Number(streakDays ?? 0) || 0);

  if (safeStreak >= 21) {
    return {
      tier: 'milestone-21',
      streak: safeStreak,
      flameClass:
        'text-amber-300 fill-orange-500 scale-110 drop-shadow-[0_0_10px_rgba(251,146,60,0.85)] transition-all duration-300',
      pillClass:
        'bg-amber-500/15 dark:bg-amber-500/15 text-amber-700 dark:text-amber-200 border-amber-400/60 shadow-[0_0_20px_rgba(245,158,11,0.35)]',
      textClass: 'text-amber-600 dark:text-amber-300',
    };
  }

  if (safeStreak >= 7) {
    return {
      tier: 'blazing',
      streak: safeStreak,
      flameClass:
        'text-orange-500 fill-orange-500/50 scale-105 transition-all duration-300',
      pillClass:
        'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/35',
      textClass: 'text-orange-600 dark:text-orange-400',
    };
  }

  if (safeStreak >= 1) {
    return {
      tier: 'ember',
      streak: safeStreak,
      flameClass:
        'text-amber-400 fill-amber-400/25 scale-100 transition-all duration-300',
      pillClass:
        'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25',
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }

  return {
    tier: 'dormant',
    streak: 0,
    flameClass:
      'text-slate-500 fill-none scale-95 opacity-60 transition-all duration-300',
    pillClass:
      'bg-slate-100 dark:bg-slate-900/80 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800',
    textClass: 'text-slate-500 dark:text-slate-400',
  };
}

export default function StreakBadge({
  streakDays = 0,
  className = '',
  showLabel = true,
  labelSuffix = '-Day Streak',
}) {
  const visual = getStreakVisualTier(streakDays);

  return (
    <span
      data-testid="streak-badge"
      data-streak-tier={visual.tier}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border transition-all duration-300 ${visual.pillClass} ${className}`}
    >
      <Flame
        data-testid="streak-flame-icon"
        aria-hidden="true"
        className={`w-3.5 h-3.5 ${visual.flameClass}`}
      />
      {showLabel && (
        <span>
          {visual.streak}
          {labelSuffix}
        </span>
      )}
    </span>
  );
}
