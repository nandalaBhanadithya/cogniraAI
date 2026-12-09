// src/components/student/__tests__/StreakBadge.test.jsx
import React from 'react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import StreakBadge from '../StreakBadge';
import CohortStandingsCard from '../CohortStandingsCard';

afterEach(() => {
  cleanup();
});

describe('StreakBadge dynamic fire scaling & 21-day glow', () => {
  it('scales fire intensity classes across 0, 5, 14, and 21+ days', () => {
    const { rerender } = render(<StreakBadge streakDays={0} />);
    let badge = screen.getByTestId('streak-badge');
    let flame = screen.getByTestId('streak-flame-icon');
    expect(badge).toHaveAttribute('data-streak-tier', 'dormant');
    expect(flame).toHaveClass('text-slate-500', 'fill-transparent', 'scale-95', 'opacity-60');
    expect(badge).not.toHaveClass('border-amber-400/60');

    rerender(<StreakBadge streakDays={5} />);
    badge = screen.getByTestId('streak-badge');
    flame = screen.getByTestId('streak-flame-icon');
    expect(badge).toHaveAttribute('data-streak-tier', 'ember');
    expect(flame).toHaveClass('text-amber-400', 'fill-amber-400/25', 'scale-100');
    expect(badge).not.toHaveClass('border-amber-400/60');

    rerender(<StreakBadge streakDays={14} />);
    badge = screen.getByTestId('streak-badge');
    flame = screen.getByTestId('streak-flame-icon');
    expect(badge).toHaveAttribute('data-streak-tier', 'blazing');
    expect(flame).toHaveClass('text-orange-500', 'fill-orange-500/50', 'scale-105');
    expect(badge).not.toHaveClass('border-amber-400/60');

    rerender(<StreakBadge streakDays={21} />);
    badge = screen.getByTestId('streak-badge');
    flame = screen.getByTestId('streak-flame-icon');
    expect(badge).toHaveAttribute('data-streak-tier', 'milestone-21');
    expect(flame).toHaveClass(
      'text-amber-300',
      'fill-orange-500',
      'scale-110',
      'drop-shadow-[0_0_10px_rgba(251,146,60,0.85)]'
    );
    expect(badge).toHaveClass('border-amber-400/60', 'shadow-[0_0_20px_rgba(245,158,11,0.35)]');
  });
});

it('shows the monthly activity on hover and focus, and fills sparse current streak dates', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-02-10T12:00:00Z'));
  try {
    render(<StreakBadge streakDays={4} activeDates={['2026-02-06', '2026-02-10']} longestStreak={12} />);
    const button = screen.getByRole('button', { name: /4-Day Streak/i });
    fireEvent.mouseEnter(button);
    const preview = within(screen.getByRole('tooltip'));
    expect(preview.getAllByRole('img')).toHaveLength(28);
    expect(preview.getByRole('img', { name: /day 10 \(today\).*Active/ })).toBeInTheDocument();
    expect(preview.getByRole('img', { name: /day 9 .*Active/ })).toBeInTheDocument();
    expect(preview.getByRole('img', { name: /day 5 .*Inactive/ })).toBeInTheDocument();
    expect(preview.getByRole('img', { name: /day 11 .*Future/ })).toBeInTheDocument();
    expect(screen.getByRole('tooltip')).toHaveTextContent(/Active days 5 .* Longest streak 12/);
    fireEvent.mouseLeave(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(button);
    expect(button).toHaveAttribute('aria-describedby', screen.getByRole('tooltip').id);
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

describe('CohortStandingsCard relative calculations & empty fallback', () => {
  it('computes Personal Best, Cohort Leader, Relative Delta, and 21d+ glow from mock attempts', () => {
    render(
      <CohortStandingsCard
        studentId="stu-1"
        courseId="pl-dsa"
        streakDays={22}
        longestStreak={22}
        consistency30dPct={73}
        attempts={[
          { studentId: 'stu-1', playlistId: 'pl-dsa', scorePercentage: 90 },
          { studentId: 'stu-2', playlistId: 'pl-dsa', scorePercentage: 96 },
          { studentId: 'stu-3', playlistId: 'pl-dsa', scorePercentage: 57 },
        ]}
      />
    );

    expect(screen.getByText('90%')).toBeInTheDocument();
    expect(screen.getByText('96%')).toBeInTheDocument();
    expect(screen.getByTestId('relative-cohort-delta')).toHaveTextContent('+9% vs Cohort Avg');
    expect(screen.getByText('21d+ Glow Unlocked')).toBeInTheDocument();
    expect(screen.getByText('73%')).toBeInTheDocument();
  });

  it('renders -- cleanly when course attempts dataset is empty', () => {
    render(
      <CohortStandingsCard
        studentId="stu-1"
        courseId="pl-empty"
        attempts={[]}
      />
    );

    expect(screen.getAllByText('--')).toHaveLength(3);
    expect(screen.getByText('0%')).toBeInTheDocument();
  });
});
