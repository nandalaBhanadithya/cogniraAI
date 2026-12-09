// src/components/student/StreakBadge.jsx
import React, { useId, useState } from 'react';
import { Flame } from 'lucide-react';
import { addDaysKey, toUtcDateKey } from '../../services/streakEngine';

export function getStreakVisualTier(streakDays = 0, consistency30dPct = 0) {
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

  if (safeStreak >= 7 || (safeStreak > 0 && consistency30dPct >= 50)) {
    return {
      tier: 'blazing',
      streak: safeStreak,
      flameClass:
        'text-orange-500 fill-orange-500/50 scale-105 drop-shadow-[0_0_5px_rgba(249,115,22,0.55)] transition-all duration-300',
      pillClass:
        'bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/35 shadow-[0_0_10px_rgba(249,115,22,0.15)]',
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
      'text-slate-500 fill-transparent scale-95 opacity-60 transition-all duration-300',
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
  activeDates,
  longestStreak = 0,
  consistency30dPct = 0,
}) {
  const visual = getStreakVisualTier(streakDays, consistency30dPct);
  const previewId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const canPreview = Array.isArray(activeDates);
  const showPreview = canPreview && !dismissed && (hovered || focused);
  const pill = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border motion-safe:transition-all motion-safe:duration-500 motion-safe:ease-out ${visual.pillClass}`;
  const content = (
    <>
      <Flame data-testid="streak-flame-icon" aria-hidden="true"
        className={`w-3.5 h-3.5 motion-reduce:transition-none ${visual.flameClass}`} />
      {showLabel && <span>{visual.streak}{labelSuffix}</span>}
    </>
  );

  if (!canPreview) {
    return <span data-testid="streak-badge" data-streak-tier={visual.tier} className={`${pill} ${className}`}>{content}</span>;
  }

  return (
    <div className={`relative ${className}`}
      onMouseEnter={() => { setDismissed(false); setHovered(true); }}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && showPreview) {
          event.stopPropagation();
          setDismissed(true);
        }
      }}>
      <button type="button" data-testid="streak-badge" data-streak-tier={visual.tier}
        aria-label={`${visual.streak}${labelSuffix}, monthly activity`}
        aria-describedby={showPreview ? previewId : undefined}
        className={`${pill} whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500`}
        onFocus={() => { setDismissed(false); setFocused(true); }}
        onBlur={() => setFocused(false)}>
        {content}
      </button>
      {showPreview && <MonthlyStreakPreview id={previewId} activeDates={activeDates}
        streakDays={visual.streak} longestStreak={longestStreak} />}
    </div>
  );
}

const dotStyles = {
  Active: 'bg-orange-500 dark:bg-orange-400',
  Inactive: 'bg-slate-400 dark:bg-slate-500',
  Future: 'border border-dashed border-slate-400 dark:border-slate-500',
};

function MonthlyStreakPreview({ id, activeDates, streakDays, longestStreak }) {
  const today = toUtcDateKey(new Date());
  const month = today.slice(0, 7);
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const active = new Set(activeDates.map(toUtcDateKey).filter((date) => date && date <= today));
  const yesterday = addDaysKey(today, -1);
  const latest = [...active].sort().at(-1);
  if (!latest || latest >= yesterday) {
    const anchor = latest || today;
    for (let offset = 0; offset < Math.min(streakDays, lastDay + 1); offset += 1) {
      active.add(addDaysKey(anchor, -offset));
    }
  }
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const count = [...active].filter((date) => date.startsWith(month)).length;

  return (
    <div id={id} role="tooltip" className="absolute right-0 top-full z-50 w-60 pt-2">
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 text-slate-700 shadow-lg dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
        <p className="text-sm font-bold">{monthLabel}</p>
        <div className="grid grid-cols-7 items-center justify-items-center gap-y-2">
          {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day} aria-hidden="true" className="text-[10px]">{day}</span>)}
          {Array.from({ length: first.getUTCDay() }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
          {Array.from({ length: lastDay }, (_, index) => {
            const day = index + 1;
            const date = toUtcDateKey(new Date(Date.UTC(year, monthNumber - 1, day)));
            const state = date > today ? 'Future' : active.has(date) ? 'Active' : 'Inactive';
            const isToday = date === today;
            const label = `${monthLabel}, day ${day}${isToday ? ' (today)' : ''} ? ${state}`;
            return <span role="img" key={date} aria-label={label} title={label}
              className={`h-2.5 w-2.5 rounded-full ${dotStyles[state]} ${isToday ? 'outline-2 outline-offset-2 outline-indigo-500' : ''}`} />;
          })}
        </div>
        <div className="flex flex-wrap gap-x-2 gap-y-1 text-[10px]">
          {Object.entries(dotStyles).map(([label, style]) => (
            <span key={label} className="inline-flex items-center gap-1">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${style}`} />{label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1"><span aria-hidden="true" className="h-2 w-2 rounded-full border-2 border-indigo-500" />Today</span>
        </div>
        <p className="border-t border-slate-200 pt-2 text-xs dark:border-slate-700">
          Active days <strong>{count}</strong> ? Longest streak <strong>{Math.max(streakDays, longestStreak)}</strong>
        </p>
      </div>
    </div>
  );
}
