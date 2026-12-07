// src/services/badgeService.js
// 100% deterministic, $0 API cost Module Quiz Badge engine using existing quiz attempt telemetry.

import { DEFAULT_STUDENT_ID, getCachedQuizAttempts } from './dbClient';

export const MODULE_BADGES_STORAGE_KEY = 'cognira_module_badges_v1';
const ARENA_ATTEMPTS_KEY = 'cognira_quiz_attempts';

export const BADGE_TIER_META = {
  mastery: {
    tier: 'mastery',
    rank: 1,
    label: 'Module Mastery',
    shortLabel: 'Mastery',
    description: 'Passed module assessment (>60%)',
  },
  distinction: {
    tier: 'distinction',
    rank: 2,
    label: 'Cohort Distinction',
    shortLabel: 'Top 20%',
    description: 'Scored >=85% in the top 20% of module attempts',
  },
  elite: {
    tier: 'elite',
    rank: 3,
    label: 'Top 5% Elite',
    shortLabel: 'Top 5%',
    description: 'Top 5% cohort score tie-broken by fastest completion',
  },
};

function getStudentAliases(userId) {
  const clean = String(userId || DEFAULT_STUDENT_ID).trim();
  const set = new Set(clean ? [clean] : [DEFAULT_STUDENT_ID]);
  if (clean === 'usr-student-alex' || clean === 'student-alex-liu-2026') {
    set.add('usr-student-alex');
    set.add('student-alex-liu-2026');
  }
  return set;
}

function readStoredBadges() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(MODULE_BADGES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredBadges(list) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(MODULE_BADGES_STORAGE_KEY, JSON.stringify(list));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('cognira-module-badge-updated'));
    }
  } catch {
    // ignore storage quota errors
  }
}

function readArenaAttempts() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(ARENA_ATTEMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeAttemptRecord(att) {
  if (!att || typeof att !== 'object') return null;
  const score = Number(
    att.scorePercent ?? att.scorePercentage ?? att.score_percentage ?? att.score_pct ?? 0
  );
  const duration = Number(
    att.timeSpentSeconds ?? att.durationSec ?? att.time_spent_sec ?? att.durationSeconds ?? 9999
  );
  return {
    id: String(att.id || att._id || ''),
    userId: String(att.userId || att.studentId || att.student_id || ''),
    courseId: String(att.courseId || att.playlistId || att.playlist_id || ''),
    moduleId: String(att.moduleId || att.module_id || ''),
    lectureId: String(att.lectureId || att.playlist_item_id || att.quizId || ''),
    scorePercent: Number.isFinite(score) ? Math.max(0, Math.min(100, score)) : 0,
    durationSec: Number.isFinite(duration) && duration > 0 ? duration : 9999,
    createdAt: att.createdAt || att.created_at || new Date().toISOString(),
  };
}

function collectModuleCohortAttempts({
  courseId = '',
  moduleId = '',
  lectureId = '',
  moduleLectureIds = [],
  extraAttempts = [],
}) {
  const lecSet = new Set(
    [lectureId, ...(Array.isArray(moduleLectureIds) ? moduleLectureIds : [])]
      .filter(Boolean)
      .map(String)
  );
  const rawPool = [
    ...getCachedQuizAttempts(),
    ...readArenaAttempts(),
    ...(Array.isArray(extraAttempts) ? extraAttempts : []),
  ];

  const seen = new Set();
  const cohort = [];
  for (const raw of rawPool) {
    const norm = normalizeAttemptRecord(raw);
    if (!norm) continue;
    if (courseId && norm.courseId && norm.courseId !== String(courseId)) continue;
    const matchesModule = moduleId && norm.moduleId && norm.moduleId === String(moduleId);
    const matchesLec = norm.lectureId && lecSet.has(norm.lectureId);
    if (!matchesModule && !matchesLec) continue;

    const dedupeKey =
      norm.id || `${norm.userId}_${norm.lectureId}_${norm.scorePercent}_${norm.createdAt}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    cohort.push(norm);
  }
  return cohort;
}

function computeTierAndPercentile({ bestScore, bestDurationSec, cohortAttempts }) {
  if (bestScore <= 60) {
    return { eligible: false, tier: null, percentile: 0 };
  }

  const cohortCount = cohortAttempts.length;
  // Higher score ranks better; faster (smaller) duration breaks ties
  const belowCount = cohortAttempts.filter((a) => {
    if (a.scorePercent < bestScore) return true;
    if (a.scorePercent === bestScore && a.durationSec > bestDurationSec) return true;
    return false;
  }).length;

  const percentile =
    cohortCount > 1 ? Math.round((belowCount / cohortCount) * 100) : bestScore === 100 ? 99 : bestScore >= 90 ? 88 : 70;

  let tier = 'mastery';
  if (
    (cohortCount < 10 && bestScore === 100) ||
    (cohortCount >= 10 && percentile >= 95)
  ) {
    tier = 'elite';
  } else if (
    (cohortCount < 10 && bestScore >= 90) ||
    (cohortCount >= 10 && bestScore >= 85 && percentile >= 80)
  ) {
    tier = 'distinction';
  }

  return { eligible: true, tier, percentile, cohortCount };
}

export function evaluateAndAwardModuleBadge({
  userId = DEFAULT_STUDENT_ID,
  courseId = '',
  courseTitle = 'Course',
  moduleId = '',
  moduleTitle = 'Module',
  lectureId = '',
  moduleLectureIds = [],
  scorePercent = null,
  durationSec = null,
  extraAttempts = [],
}) {
  const sid = String(userId || DEFAULT_STUDENT_ID).trim();
  const cid = String(courseId || '').trim();
  const mid = String(moduleId || lectureId || '').trim();
  if (!sid || !cid || !mid) return null;

  const aliases = getStudentAliases(sid);
  const cohortAttempts = collectModuleCohortAttempts({
    courseId: cid,
    moduleId: mid,
    lectureId,
    moduleLectureIds,
    extraAttempts,
  });

  if (scorePercent !== null && scorePercent !== undefined) {
    cohortAttempts.push({
      id: `live-${Date.now()}`,
      userId: sid,
      courseId: cid,
      moduleId: mid,
      lectureId: String(lectureId || ''),
      scorePercent: Math.max(0, Math.min(100, Number(scorePercent) || 0)),
      durationSec: Math.max(1, Number(durationSec) || 60),
      createdAt: new Date().toISOString(),
    });
  }

  const mine = cohortAttempts.filter((a) => aliases.has(a.userId));
  if (mine.length === 0) return null;

  mine.sort((a, b) => {
    if (b.scorePercent !== a.scorePercent) return b.scorePercent - a.scorePercent;
    return a.durationSec - b.durationSec;
  });
  const best = mine[0];

  const evalRes = computeTierAndPercentile({
    bestScore: best.scorePercent,
    bestDurationSec: best.durationSec,
    cohortAttempts,
  });
  if (!evalRes.eligible || !evalRes.tier) return null;

  const meta = BADGE_TIER_META[evalRes.tier];
  const canonicalSid = sid === 'usr-student-alex' ? 'student-alex-liu-2026' : sid;
  const badgeKey = `${canonicalSid}_${cid}_${mid}`;
  const allBadges = readStoredBadges();
  const existingIdx = allBadges.findIndex(
    (b) =>
      b.key === badgeKey ||
      (aliases.has(String(b.userId || '')) &&
        String(b.courseId || '') === cid &&
        String(b.moduleId || '') === mid)
  );
  const now = new Date().toISOString();

  if (existingIdx >= 0) {
    const existing = allBadges[existingIdx];
    const existingRank = BADGE_TIER_META[existing.tier]?.rank || 0;
    const isUpgrade =
      meta.rank > existingRank ||
      (meta.rank === existingRank && best.scorePercent > Number(existing.scorePercent || 0)) ||
      (meta.rank === existingRank &&
        best.scorePercent === Number(existing.scorePercent || 0) &&
        best.durationSec < Number(existing.durationSec || 9999));

    if (!isUpgrade) {
      return { badge: existing, upgraded: false, isNew: false };
    }

    const upgradedBadge = {
      ...existing,
      tier: evalRes.tier,
      tierLabel: meta.label,
      shortLabel: meta.shortLabel,
      scorePercent: best.scorePercent,
      percentile: evalRes.percentile,
      durationSec: best.durationSec,
      moduleTitle: moduleTitle || existing.moduleTitle,
      courseTitle: courseTitle || existing.courseTitle,
      updatedAt: now,
    };
    const nextList = [...allBadges];
    nextList[existingIdx] = upgradedBadge;
    writeStoredBadges(nextList);
    return { badge: upgradedBadge, upgraded: meta.rank > existingRank, isNew: false };
  }

  const newBadge = {
    id: `badge-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    key: badgeKey,
    userId: canonicalSid,
    courseId: cid,
    courseTitle: courseTitle || 'Course',
    moduleId: mid,
    moduleTitle: moduleTitle || 'Module',
    tier: evalRes.tier,
    tierLabel: meta.label,
    shortLabel: meta.shortLabel,
    scorePercent: best.scorePercent,
    percentile: evalRes.percentile,
    durationSec: best.durationSec,
    earnedAt: now,
    updatedAt: now,
  };
  writeStoredBadges([newBadge, ...allBadges]);
  return { badge: newBadge, upgraded: false, isNew: true };
}

export function listUserModuleBadges(userId = DEFAULT_STUDENT_ID, courseId = '') {
  const aliases = getStudentAliases(userId);
  return readStoredBadges().filter((b) => {
    if (!b || !aliases.has(String(b.userId || ''))) return false;
    if (courseId && String(b.courseId || '') !== String(courseId)) return false;
    return true;
  });
}

export function getModuleBadgeForLesson({
  userId = DEFAULT_STUDENT_ID,
  courseId = '',
  moduleId = '',
  lectureId = '',
}) {
  const badges = listUserModuleBadges(userId, courseId);
  return (
    badges.find(
      (b) =>
        (moduleId && String(b.moduleId) === String(moduleId)) ||
        (lectureId && String(b.moduleId) === String(lectureId))
    ) || null
  );
}
