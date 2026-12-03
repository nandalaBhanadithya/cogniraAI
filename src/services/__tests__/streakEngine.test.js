// src/services/__tests__/streakEngine.test.js
import { describe, it, expect } from 'vitest';
import { calculateStreakStats, computeCohortMetrics } from '../streakEngine';

describe('streakEngine', () => {
  it('calculates exact consecutive daily streak across quiz, video, and flashcard timestamps', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    const stats = calculateStreakStats({
      now,
      quizAttempts: [{ createdAt: '2026-12-03T08:00:00Z' }, { createdAt: '2026-12-01T18:00:00Z' }],
      videoProgress: [{ updatedAt: '2026-12-02T14:00:00Z' }],
      flashcardReviews: [{ lastReviewedAt: '2026-11-30T10:00:00Z', srsStage: 1 }],
    });

    expect(stats.currentStreak).toBe(4);
    expect(stats.longestStreak).toBe(4);
    expect(stats.activeDaysLast30).toBe(4);
    expect(stats.consistency30dPct).toBe(Math.round((4 / 30) * 100));
  });

  it('continues streak if latest activity was yesterday, and resets to 0 when gap > 1 day', () => {
    const now = new Date('2026-12-03T12:00:00Z');

    const yesterdayActive = calculateStreakStats({
      now,
      quizAttempts: [
        { createdAt: '2026-12-02T09:00:00Z' },
        { createdAt: '2026-12-01T09:00:00Z' },
      ],
    });
    expect(yesterdayActive.currentStreak).toBe(2);

    const gapped = calculateStreakStats({
      now,
      quizAttempts: [
        { createdAt: '2026-12-01T09:00:00Z' },
        { createdAt: '2026-11-30T09:00:00Z' },
        { createdAt: '2026-11-29T09:00:00Z' },
      ],
    });
    expect(gapped.currentStreak).toBe(0);
    expect(gapped.longestStreak).toBe(3);
  });

  it('computes Personal Best, Cohort Leader, and Relative Delta from quiz datasets', () => {
    const metrics = computeCohortMetrics({
      studentId: 'stu-1',
      courseId: 'pl-dsa',
      attempts: [
        { studentId: 'stu-1', playlistId: 'pl-dsa', scorePercentage: 80 },
        { studentId: 'stu-1', playlistId: 'pl-dsa', scorePercentage: 90 },
        { studentId: 'stu-2', playlistId: 'pl-dsa', scorePercentage: 96 },
        { studentId: 'stu-3', playlistId: 'pl-dsa', scorePercentage: 58 },
        { studentId: 'stu-1', playlistId: 'pl-other', scorePercentage: 100 },
      ],
    });

    // Cohort scores in pl-dsa: [80, 90, 96, 58] -> avg = 324/4 = 81
    expect(metrics.personalBest).toBe(90);
    expect(metrics.cohortLeader).toBe(96);
    expect(metrics.cohortAverage).toBe(81);
    expect(metrics.relativeDelta).toBe(9);

    const emptyMetrics = computeCohortMetrics({
      studentId: 'stu-1',
      courseId: 'pl-empty',
      attempts: [],
    });
    expect(emptyMetrics.personalBest).toBeNull();
    expect(emptyMetrics.cohortLeader).toBeNull();
    expect(emptyMetrics.relativeDelta).toBeNull();
  });
});
