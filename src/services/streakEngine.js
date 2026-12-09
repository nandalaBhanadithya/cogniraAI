// src/services/streakEngine.js
// Pure deterministic streak, 30-day consistency, and relative cohort calculation engine.

const ACTIVITY_LOG_PREFIX = 'cognira_activity_log_';

export function toUtcDateKey(input) {
  if (!input) return null;
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    return input.trim();
  }
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return toUtcDateKey(dt);
}

export function extractActivityTimestamps({
  quizAttempts = [],
  videoProgress = [],
  flashcardReviews = [],
  activityTimestamps = [],
} = {}) {
  const raw = [];

  if (Array.isArray(activityTimestamps)) {
    raw.push(...activityTimestamps);
  }

  for (const att of Array.isArray(quizAttempts) ? quizAttempts : []) {
    if (!att) continue;
    const ts = att.completedAt || att.submittedAt || att.createdAt || att.created_at || att.timestamp || att.date;
    if (ts) raw.push(ts);
  }

  const vpList = Array.isArray(videoProgress)
    ? videoProgress
    : videoProgress && typeof videoProgress === 'object'
    ? Object.values(videoProgress)
    : [];
  for (const vp of vpList) {
    if (!vp) continue;
    if (typeof vp === 'string' || typeof vp === 'number' || vp instanceof Date) {
      raw.push(vp);
      continue;
    }
    const ts = vp.completedAt || vp.watchedAt || vp.lastWatchedAt || vp.updatedAt || vp.updated_at || vp.timestamp;
    if (ts) raw.push(ts);
  }

  for (const fc of Array.isArray(flashcardReviews) ? flashcardReviews : []) {
    if (!fc) continue;
    if (typeof fc === 'string' || typeof fc === 'number' || fc instanceof Date) {
      raw.push(fc);
      continue;
    }
    // Only count flashcards that were actually reviewed (srsStage > 0 or explicit review timestamp)
    const ts =
      fc.lastReviewedAt ||
      fc.reviewedAt ||
      ((fc.srsStage ?? 0) > 0 ? fc.updatedAt || fc.createdAt : null) ||
      fc.timestamp;
    if (ts) raw.push(ts);
  }

  const uniqueKeys = new Set();
  for (const item of raw) {
    const key = toUtcDateKey(item);
    if (key) uniqueKeys.add(key);
  }
  return Array.from(uniqueKeys).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
}

export function calculateStreakStats({
  quizAttempts = [],
  videoProgress = [],
  flashcardReviews = [],
  activityTimestamps = [],
  storedLongestStreak = 0,
  now = new Date(),
} = {}) {
  const sortedDates = extractActivityTimestamps({
    quizAttempts,
    videoProgress,
    flashcardReviews,
    activityTimestamps,
  });

  const activeDateSet = new Set(sortedDates);
  const todayKey = toUtcDateKey(now);
  const yesterdayKey = todayKey ? addDaysKey(todayKey, -1) : null;

  const latestDate = sortedDates[0] || null;
  let currentStreak = 0;

  if (latestDate && (latestDate === todayKey || latestDate === yesterdayKey)) {
    let cursor = latestDate;
    while (cursor && activeDateSet.has(cursor)) {
      currentStreak += 1;
      cursor = addDaysKey(cursor, -1);
    }
  }

  // Compute historical max contiguous run across all active dates
  let maxHistoricalRun = 0;
  for (const dateKey of sortedDates) {
    const nextDay = addDaysKey(dateKey, 1);
    if (!activeDateSet.has(nextDay)) {
      let run = 0;
      let cursor = dateKey;
      while (cursor && activeDateSet.has(cursor)) {
        run += 1;
        cursor = addDaysKey(cursor, -1);
      }
      if (run > maxHistoricalRun) maxHistoricalRun = run;
    }
  }

  const longestStreak = Math.max(
    currentStreak,
    maxHistoricalRun,
    Number(storedLongestStreak || 0) || 0
  );

  // 30-day consistency window: [today - 29 days .. today]
  let activeDaysLast30 = 0;
  if (todayKey) {
    const windowStart = addDaysKey(todayKey, -29);
    for (const dateKey of activeDateSet) {
      if (dateKey >= windowStart && dateKey <= todayKey) {
        activeDaysLast30 += 1;
      }
    }
  }
  const consistency30dPct = Math.round((activeDaysLast30 / 30) * 100);

  return {
    currentStreak,
    longestStreak,
    activeDaysLast30,
    consistency30dPct,
    is21DayMilestone: currentStreak >= 21 || longestStreak >= 21,
    activeDates: sortedDates,
  };
}

export function computeCohortMetrics({
  studentId = null,
  courseId = null,
  attempts = [],
} = {}) {
  const scopedAttempts = (Array.isArray(attempts) ? attempts : []).filter((att) => {
    if (!att) return false;
    if (courseId && att.playlistId && att.playlistId !== courseId) return false;
    if (courseId && !att.playlistId && att.courseId && att.courseId !== courseId) return false;
    return true;
  });

  const toScore = (att) => {
    const raw = att?.scorePercentage ?? att?.score_percentage ?? att?.score;
    const num = Number(raw);
    return Number.isFinite(num) ? Math.round(num) : null;
  };

  const cohortScores = scopedAttempts.map(toScore).filter((s) => s !== null);
  const studentAttempts = studentId
    ? scopedAttempts.filter((a) => !a.studentId || a.studentId === studentId)
    : scopedAttempts;
  const studentScores = studentAttempts.map(toScore).filter((s) => s !== null);

  const personalBest = studentScores.length > 0 ? Math.max(...studentScores) : null;
  const cohortLeader = cohortScores.length > 0 ? Math.max(...cohortScores) : null;
  const cohortAverage =
    cohortScores.length > 0
      ? Math.round(cohortScores.reduce((sum, v) => sum + v, 0) / cohortScores.length)
      : null;

  const relativeDelta =
    personalBest !== null && cohortAverage !== null ? personalBest - cohortAverage : null;

  return {
    personalBest,
    cohortLeader,
    cohortAverage,
    relativeDelta,
  };
}

export function getStoredActivityTimestamps(studentId) {
  if (!studentId || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${ACTIVITY_LOG_PREFIX}${studentId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordActivityEvent(studentId, timestamp = new Date().toISOString()) {
  if (!studentId) return;
  try {
    const existing = getStoredActivityTimestamps(studentId);
    const key = toUtcDateKey(timestamp);
    if (key && !existing.some((t) => toUtcDateKey(t) === key)) {
      const next = [timestamp, ...existing].slice(0, 120);
      localStorage.setItem(`${ACTIVITY_LOG_PREFIX}${studentId}`, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cognira-activity-updated', { detail: { studentId } }));
  }
}
