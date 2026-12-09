import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReviewTelemetry } from '../src/services/reviewTelemetry.js';

test('normalizes learner and course aliases and joins activity, quiz attempts and cumulative progress', () => {
  const at = '2026-12-01T12:00:00.000Z';
  const journey = { student_id: 'usr-student-alex', course_id: 'old-course-id', lesson_id: 'lesson', created_at: at };
  const result = buildReviewTelemetry({
    studentId: 'student-alex-liu-2026',
    courseId: 'course',
    courses: [{ id: 'course', _id: 'old-course-id' }],
    lessons: [{ id: 'lesson', playlist_id: 'old-course-id' }],
    entries: [
      { ...journey, id: 'video', event_type: 'video_watch', duration_seconds: 50 },
      { ...journey, id: 'video', event_type: 'video_watch', duration_seconds: 50 },
      { ...journey, id: 'submit', event_type: 'quiz_submitted', duration_seconds: 30,
        metadata: { attemptId: 'tracked-attempt', switches: 5, score: 80, attemptNumber: 2 } },
    ],
    attempts: [
      { id: 'new', studentId: 'student-alex-liu-2026', playlistId: 'course', quizId: 'lesson', createdAt: at,
        scorePct: 80, review: { attemptId: 'tracked-attempt', durationSeconds: 30 } },
      { id: 'old', userId: 'usr-student-alex', lectureId: 'lesson', createdAt: '2026-11-30T12:00:00.000Z',
        scorePercent: 40, timeSpentSeconds: 20 },
      { id: 'outside', studentId: 'another-learner', quizId: 'lesson', scorePct: 100, createdAt: at },
    ],
    progress: [
      { student_id: 'usr-student-alex', playlist_item_id: 'lesson', time_spent_seconds: 100, video_completed: true },
      { studentId: 'student-alex-liu-2026', lessonId: 'lesson', timeSpentSeconds: 110, best_quiz_score: 80 },
    ],
  });
  assert.equal(result.attempts.length, 2);
  assert.equal(result.retakes, 1);
  assert.equal(result.flagged, 1);
  assert.equal(result.bestScore, 80);
  assert.equal(result.days, 2);
  assert.equal(result.totalSeconds, 110);
  assert.equal(result.lessonTime.get('["course","lesson"]'), 110);
  assert.equal(result.progressMap.lesson.video_completed, true);
  assert.equal(result.attempts[1].assessment.firstPass, 2);
});

test('empty reviews preserve missing evidence instead of inventing a completion or quiz score', () => {
  const result = buildReviewTelemetry({ studentId: 'new-user', courseId: 'course' });
  assert.equal(result.hasActivity, false);
  assert.equal(result.bestScore, null);
  assert.deepEqual(result.progressMap, {});
});
