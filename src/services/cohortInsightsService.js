// src/services/cohortInsightsService.js
// Teacher Cohort Weak-Spots Aggregator & Inactive Student Radar (>= 5 days)
import { sendEmail } from './emailService';

/**
 * Aggregates quiz_attempts across enrolled students to surface the Top 5 Confused Concepts
 * ranked by Conceptual Confusion + Rushed Guess counts.
 */
export function aggregateCohortWeakSpots({ attempts = [], courseId = null } = {}) {
  const conceptMap = new Map();

  for (const att of Array.isArray(attempts) ? attempts : []) {
    if (courseId && att?.playlistId && att.playlistId !== courseId && att.courseId !== courseId) {
      continue;
    }
    const diag = att?.ai_diagnosis_json || att?.analysisReport || {};
    const missed = Array.isArray(diag.missedDiagnoses) ? diag.missedDiagnoses : [];

    for (const m of missed) {
      const concept = String(m?.conceptTag || m?.subtopic || '').trim();
      if (!concept) continue;
      const key = concept.toLowerCase();
      if (!conceptMap.has(key)) {
        conceptMap.set(key, {
          concept,
          conceptualConfusion: 0,
          rushedGuess: 0,
          totalMisses: 0,
          lectureId: att?.quizId || att?.lectureId || null,
          materialId: att?.materialId || null,
          remediationHint: m?.remediationHint || m?.diagnosis || '',
        });
      }
      const entry = conceptMap.get(key);
      entry.totalMisses += 1;
      if (m?.classification === 'Conceptual Confusion') entry.conceptualConfusion += 1;
      else if (m?.classification === 'Rushed Guess') entry.rushedGuess += 1;
      else entry.conceptualConfusion += 0.5;
    }

    if (missed.length === 0 && Array.isArray(att?.weakTopics)) {
      for (const wt of att.weakTopics) {
        const concept = String(wt || '').trim();
        if (!concept) continue;
        const key = concept.toLowerCase();
        if (!conceptMap.has(key)) {
          conceptMap.set(key, {
            concept,
            conceptualConfusion: 0,
            rushedGuess: 0,
            totalMisses: 0,
            lectureId: att?.quizId || att?.lectureId || null,
            materialId: att?.materialId || null,
            remediationHint: `Review core principles of ${concept}.`,
          });
        }
        const entry = conceptMap.get(key);
        entry.totalMisses += 1;
        entry.conceptualConfusion += 1;
      }
    }
  }

  return Array.from(conceptMap.values())
    .map((item) => ({
      ...item,
      confusionScore: item.conceptualConfusion + item.rushedGuess,
    }))
    .sort((a, b) => b.confusionScore - a.confusionScore || b.totalMisses - a.totalMisses)
    .slice(0, 5);
}

/**
 * Flags enrolled students with >= 5 days of inactivity.
 */
export function detectInactiveStudents({
  students = [],
  attempts = [],
  now = new Date(),
  minInactiveDays = 5,
} = {}) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const thresholdMs = minInactiveDays * 24 * 60 * 60 * 1000;
  const flagged = [];

  for (const stu of Array.isArray(students) ? students : []) {
    const sid = stu.id || stu.studentId;
    if (!sid) continue;

    let latestMs = stu.lastActiveAt ? new Date(stu.lastActiveAt).getTime() : 0;
    for (const att of Array.isArray(attempts) ? attempts : []) {
      if (att?.studentId === sid && att?.createdAt) {
        const t = new Date(att.createdAt).getTime();
        if (t > latestMs) latestMs = t;
      }
    }
    if (!latestMs && stu.createdAt) {
      latestMs = new Date(stu.createdAt).getTime();
    }

    const diffMs = latestMs ? nowMs - latestMs : thresholdMs;
    if (diffMs >= thresholdMs) {
      flagged.push({
        studentId: sid,
        name: stu.name || 'Student',
        email: stu.email || '',
        daysInactive: Math.floor(diffMs / (24 * 60 * 60 * 1000)),
        lastActiveAt: latestMs ? new Date(latestMs).toISOString() : null,
      });
    }
  }

  return flagged.sort((a, b) => b.daysInactive - a.daysInactive);
}

export async function sendInactivityNudge({
  studentId,
  studentName = 'Student',
  studentEmail,
  courseTitle = 'your course',
}) {
  let emailResult = { ok: true };
  if (studentEmail) {
    emailResult = await sendEmail({
      to: studentEmail,
      template: 'student_nudge',
      templateData: {
        subject: `Quick check-in on ${courseTitle}`,
        body: `Hi ${studentName}, we noticed you haven't checked into ${courseTitle} in a few days. Jump back in for a 2-minute flashcard or video review whenever you're ready!`,
        ctaLabel: 'Resume Course',
      },
      category: 'nudge',
    });
  }

  try {
    const key = 'cognira_inapp_nudges_v1';
    const raw = localStorage.getItem(key);
    const list = raw ? JSON.parse(raw) : [];
    const next = [
      {
        id: `nudge-${Date.now()}`,
        studentId,
        message: `Instructor reminder: Continue your progress in ${courseTitle}!`,
        createdAt: new Date().toISOString(),
      },
      ...(Array.isArray(list) ? list : []),
    ];
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore
  }

  return { ok: true };
}
