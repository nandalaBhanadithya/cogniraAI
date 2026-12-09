import { normalizeStudentId } from './apiClient.js';

const textId = (value) => value == null ? '' : String(value).trim();
const learnerId = (value) => {
  const clean = textId(value);
  return clean ? normalizeStudentId(clean) : '';
};
const seconds = (value) => Math.max(0, Number(value) || 0);
const timestamp = (record) => record.created_at || record.createdAt || record.updated_at || record.updatedAt || '';
const pairKey = (...parts) => JSON.stringify(parts);
const knownScore = (value) => value != null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
const latest = (rows) => [...rows].sort((a, b) => String(a.at).localeCompare(String(b.at)));

export function buildReviewTelemetry({ entries = [], attempts = [], progress = [], lessons = [], quizzes = [], courses = [], studentId, courseId }) {
  const courseAliases = new Map(courses.flatMap((course) => {
    const canonical = textId(course.id || course._id);
    return [course.id, course._id].filter(Boolean).map((value) => [textId(value), canonical]);
  }));
  const canonicalCourse = (value) => courseAliases.get(textId(value)) || textId(value);
  const courseByLesson = new Map(lessons.map((lesson) => [
    textId(lesson.id || lesson._id), canonicalCourse(lesson.courseId || lesson.course_id || lesson.playlist_id || lesson.playlistId),
  ]));
  for (const quiz of quizzes) {
    const course = canonicalCourse(quiz.linkedCourseId || quiz.courseId || quiz.course_id || quiz.playlistId);
    if (course) courseByLesson.set(textId(quiz.id || quiz._id), course);
  }
  const normalizedStudent = learnerId(studentId);
  const normalizedCourse = canonicalCourse(courseId);
  const scopeMatches = (row) => row.studentId &&
    (!normalizedStudent || row.studentId === normalizedStudent) &&
    (!normalizedCourse || row.courseId === normalizedCourse);

  function scope(record, lesson) {
    const declaredCourse = canonicalCourse(record.course_id || record.courseId || record.playlist_id || record.playlistId);
    return {
      studentId: learnerId(record.student_id || record.studentId || record.user_id || record.userId),
      courseId: (declaredCourse !== 'general' ? declaredCourse : '') || courseByLesson.get(lesson)
        || (lesson.startsWith('course-exam-') ? canonicalCourse(lesson.slice(12)) : '') || declaredCourse,
      lessonId: lesson,
    };
  }

  const eventsById = new Map();
  for (const event of entries) {
    const lesson = textId(event.lesson_id || event.lessonId || event.playlist_item_id);
    const ids = scope(event, lesson);
    if (!scopeMatches(ids)) continue;
    const at = timestamp(event);
    const type = event.event_type || event.eventType || 'activity';
    const key = event.id || event._id || pairKey(ids.studentId, ids.courseId, lesson, type, at);
    eventsById.set(key, {
      ...event, ...ids, id: key, event_type: type, at, created_at: at,
      duration_seconds: seconds(event.duration_seconds ?? event.durationSeconds),
    });
  }
  const timeline = latest(eventsById.values());
  const activityAttempts = new Map();
  const days = new Set();
  const addDay = (at) => { if (Number.isFinite(Date.parse(at))) days.add(new Date(at).toDateString()); };
  const times = new Map();
  function timeRow(row) {
    const key = pairKey(row.studentId, row.courseId, row.lessonId);
    if (!times.has(key)) times.set(key, { ...row, activity: 0, quiz: 0, progress: 0 });
    return times.get(key);
  }
  function mergeAttempt(existing, next, signals) {
    return {
      ...existing, ...next,
      switches: Math.max(existing?.switches || 0, seconds(signals.switches ?? signals.tabSwitchCount ?? signals.tab_switch_count)),
      focus: Math.max(existing?.focus || 0, seconds(signals.focusLosses ?? signals.focus_losses)),
      rushed: Math.max(existing?.rushed || 0, seconds(signals.rushedAnswers ?? signals.rushed_answers)),
    };
  }

  for (const event of timeline) {
    addDay(event.at);
    const row = timeRow(event);
    row.activity += event.duration_seconds;
    const meta = event.metadata || {};
    const submitted = ['quiz_submitted', 'quiz_submit'].includes(event.event_type);
    const id = textId(meta.attemptId || meta.attempt_id) || (submitted ? textId(event.id) : '');
    if (!id) continue;
    const key = pairKey(event.studentId, event.courseId, event.lessonId, id);
    const previous = activityAttempts.get(key);
    activityAttempts.set(key, mergeAttempt(previous, {
      id, at: event.at, studentId: event.studentId, courseId: event.courseId, lessonId: event.lessonId,
      title: meta.title || previous?.title || 'Assessment',
      number: Number(meta.attemptNumber || previous?.number) || null,
      state: submitted ? 'Submitted' : event.event_type === 'quiz_abandoned' ? 'Abandoned' : previous?.state || 'Started',
      score: submitted ? knownScore(meta.score ?? meta.scorePct) : previous?.score ?? null,
      recordedDuration: Math.max(previous?.recordedDuration || 0, event.duration_seconds),
    }, meta));
    event.attemptKey = key;
  }

  const processedAttempts = new Set();
  const matchedActivity = new Set();
  const attemptTimeExtras = new Map();
  for (const attempt of latest(attempts.map((record) => ({ ...record, at: timestamp(record) })))) {
    const review = attempt.review || {};
    const rawLesson = textId(attempt.quizId || attempt.quiz_id || attempt.lectureId || attempt.lesson_id);
    const lesson = rawLesson && rawLesson !== 'default-lecture' ? rawLesson
      : textId(attempt.materialId || attempt.material_id) || rawLesson;
    const ids = scope(attempt, lesson);
    if (!scopeMatches(ids)) continue;
    const rawId = textId(attempt.id || attempt._id) || pairKey(lesson, attempt.at);
    const dedupe = pairKey(ids.studentId, ids.courseId, lesson, rawId);
    if (processedAttempts.has(dedupe)) continue;
    processedAttempts.add(dedupe);
    addDay(attempt.at);
    const score = knownScore(attempt.scorePct ?? attempt.scorePercent ?? attempt.score_percentage ?? attempt.score_pct);
    const explicitId = textId(review.attemptId || attempt.reviewAttemptId || attempt.attempt_id);
    const directKey = pairKey(ids.studentId, ids.courseId, lesson, explicitId);
    const legacyMatch = explicitId ? null : [...activityAttempts].find(([key, current]) =>
      !matchedActivity.has(key) && current.studentId === ids.studentId && current.courseId === ids.courseId &&
      current.lessonId === lesson && current.state === 'Submitted' && current.score === score &&
      Math.abs(Date.parse(current.at) - Date.parse(attempt.at)) <= 30_000);
    const key = legacyMatch?.[0] || (activityAttempts.has(directKey) ? directKey : pairKey(ids.studentId, ids.courseId, lesson, explicitId || rawId));
    const previous = activityAttempts.get(key);
    matchedActivity.add(key);
    const questionTimes = attempt.telemetry || attempt.answers_telemetry_json || {};
    const elapsed = seconds(review.durationSeconds || attempt.timeSpentSeconds || attempt.time_spent_seconds) ||
      Math.max(0, ...Object.values(questionTimes).map((entry) => seconds(entry?.time_spent_sec)));
    const extra = Math.max(0, elapsed - (previous?.recordedDuration || 0));
    const countedExtra = attemptTimeExtras.get(key) || 0;
    if (extra > countedExtra) {
      timeRow(ids).quiz += extra - countedExtra;
      attemptTimeExtras.set(key, extra);
    }
    activityAttempts.set(key, mergeAttempt(previous, {
      ...ids, id: explicitId || previous?.id || rawId, at: previous?.at || attempt.at,
      number: Number(review.attemptNumber || attempt.attemptNumber || previous?.number) || null,
      title: review.title || attempt.quizTitle || attempt.analysisReport?.quizTitle || previous?.title || 'Assessment',
      state: 'Submitted', score: score ?? previous?.score ?? null,
      recordedDuration: previous?.recordedDuration || 0,
    }, {
      ...review,
      switches: review.switches ?? attempt.tabSwitchCount ?? attempt.tab_switch_count,
      rushedAnswers: review.rushedAnswers ?? attempt.analysisReport?.behavioralCounts?.rushedGuess,
    }));
  }

  const progressMap = {};
  const progressScores = [];
  let hasProgress = false;
  for (const record of progress) {
    const lesson = textId(record.playlist_item_id || record.lesson_id || record.lessonId || record.itemId);
    const ids = scope(record, lesson);
    if (!lesson || !scopeMatches(ids)) continue;
    const row = timeRow(ids);
    row.progress = Math.max(row.progress, seconds(record.time_spent_seconds ?? record.timeSpentSeconds));
    const score = knownScore(record.best_quiz_score ?? record.latest_quiz_score ?? record.quiz_score);
    if (score !== null && (score > 0 || record.latest_quiz_score != null || record.active_learning_completed || record.quiz_attempts > 0 || record.quiz_submitted_at)) progressScores.push(score);
    if (score !== null || row.progress || record.watched_pct > 0 || record.watch_percentage > 0 ||
        record.video_completed || record.active_learning_completed || record.pdf_completed) {
      hasProgress = true;
      const date = record.updated_at || record.updatedAt || timestamp(record);
      addDay(date);
      if (date > (row.progressAt || '')) row.progressAt = date;
    }
    if (normalizedStudent && normalizedCourse) {
      const previous = progressMap[lesson] || {};
      progressMap[lesson] = {
        ...previous, ...record,
        video_completed: Boolean(previous.video_completed || record.video_completed),
        active_learning_completed: Boolean(previous.active_learning_completed || record.active_learning_completed),
        pdf_completed: Boolean(previous.pdf_completed || record.pdf_completed),
        watch_percentage: Math.max(seconds(previous.watch_percentage), seconds(record.watch_percentage ?? record.watched_pct)),
      };
    }
  }

  const assessed = new Map();
  const rows = latest([...activityAttempts].map(([key, row]) => ({ ...row, key })));
  for (const attempt of rows) {
    const key = pairKey(attempt.studentId, attempt.courseId, attempt.lessonId);
    const summary = assessed.get(key) || { count: 0, firstPass: null };
    summary.count += 1;
    attempt.number ||= summary.count;
    if (attempt.score > 60 && summary.firstPass === null) summary.firstPass = attempt.number;
    attempt.assessment = summary;
    assessed.set(key, summary);
  }

  const lessonTime = new Map();
  const learnerTime = new Map();
  const learnerProgressAt = new Map();
  let totalSeconds = 0;
  for (const row of times.values()) {
    const actual = Math.max(row.activity + row.quiz, row.progress);
    totalSeconds += actual;
    learnerTime.set(row.studentId, (learnerTime.get(row.studentId) || 0) + actual);
    if (row.progressAt > (learnerProgressAt.get(row.studentId) || '')) learnerProgressAt.set(row.studentId, row.progressAt);
    const key = pairKey(row.courseId, row.lessonId);
    lessonTime.set(key, (lessonTime.get(key) || 0) + actual);
  }
  const scores = [...progressScores, ...rows.map((row) => row.score).filter((score) => score !== null)];
  return {
    courseId: normalizedCourse, entries: timeline, attempts: rows, days: days.size, totalSeconds, lessonTime, learnerTime, learnerProgressAt, progressMap, hasProgress,
    flagged: rows.filter((row) => row.switches > 4).length,
    retakes: [...assessed.values()].reduce((sum, row) => sum + row.count - 1, 0),
    bestScore: scores.length ? Math.max(...scores) : null,
    hasActivity: Boolean(timeline.length || rows.length || hasProgress),
  };
}
