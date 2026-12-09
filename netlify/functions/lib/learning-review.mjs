import { createHash, randomInt } from 'node:crypto';
import { enrollmentPlaybackEnabled, staffRoles, verifiedAccount } from './access.mjs';

const actions = new Set(['save_attempt', 'save_learning_activity', 'get_learning_review', 'request_certificate_signoff',
  'sign_certificate', 'revoke_signed_certificate']);
export const isLearningReviewAction = (action) => actions.has(action);
const events = new Set(['video_watch', 'tab_switch', 'assignment_submit', 'quiz_started', 'quiz_departure', 'quiz_submitted', 'quiz_abandoned', 'pdf_read']);
const id = (value) => typeof value === 'string' ? value.trim().slice(0, 200) : '';
const number = (value, max) => Math.max(0, Math.min(max, Math.round(Number(value) || 0)));
const response = (data, status = 200) => Response.json({ managedReview: true, ...data }, { status });

const learnerAliases = (studentId) => ['usr-student-alex', 'student-alex-liu-2026'].includes(studentId)
  ? ['usr-student-alex', 'student-alex-liu-2026'] : [studentId];
const anyOf = (fields, values) => ({ $or: fields.map((field) => ({ [field]: { $in: values } })) });

export async function handleLearningReview(req, db, body) {
  const user = await verifiedAccount(req, db);
  if (!user) return response({ error: 'Sign in to access learning records.' }, 401);
  const staff = staffRoles.includes(user.role);
  const logs = db.collection('activity_logs');
  const certificates = db.collection('course_certificates');
  const courseId = id(body.courseId);
  const studentId = staff ? id(body.studentId) : user.id;

  if (body.action === 'save_attempt') {
    const attempt = body.attempt;
    const key = id(attempt?.id || attempt?._id);
    if (staff || !key || !learnerAliases(user.id).includes(attempt.studentId || attempt.student_id)) {
      return response({ error: 'Learner attempt required.' }, 403);
    }
    const created = Date.parse(attempt.createdAt || attempt.created_at);
    const review = attempt.review || {};
    const entry = {
      id: key, studentId: user.id, playlistId: id(attempt.playlistId || attempt.courseId),
      quizId: id(attempt.quizId), materialId: id(attempt.materialId),
      scorePct: number(attempt.scorePct, 100),
      createdAt: Number.isFinite(created) ? new Date(Math.min(created, Date.now())).toISOString() : new Date().toISOString(),
      review: {
        attemptId: id(review.attemptId), attemptNumber: number(review.attemptNumber, 4),
        durationSeconds: number(review.durationSeconds, 7200), switches: number(review.switches, 500),
        focusLosses: number(review.focusLosses, 500), rushedAnswers: number(review.rushedAnswers, 500),
        title: id(review.title || attempt.analysisReport?.quizTitle),
      },
    };
    await db.collection('quiz_attempts').updateOne({ _id: `${user.id}:${key}` }, { $setOnInsert: entry }, { upsert: true });
    return response({ ok: true, configured: true });
  }

  if (body.action === 'save_learning_activity') {
    if (staff || !Array.isArray(body.entries)) return response({ error: 'Learner activity required.' }, 403);
    const entries = body.entries.slice(0, 50).filter((entry) =>
      id(entry?.id) && learnerAliases(user.id).includes(entry.student_id || entry.studentId) && events.has(entry.event_type)
    ).map((entry) => {
      const metadata = entry.metadata || {};
      const switches = number(metadata.switches, 500);
      const created = Date.parse(entry.created_at);
      return {
        id: id(entry.id), student_id: user.id, course_id: id(entry.course_id),
        module_id: id(entry.module_id), lesson_id: id(entry.lesson_id),
        event_type: entry.event_type, duration_seconds: number(entry.duration_seconds, 7200),
        created_at: Number.isFinite(created) ? new Date(Math.min(created, Date.now())).toISOString() : new Date().toISOString(),
        metadata: {
          attemptId: id(metadata.attemptId), title: id(metadata.title),
          attemptNumber: number(metadata.attemptNumber, 4),
          score: number(metadata.score, 100), switches, focusLosses: number(metadata.focusLosses, 500),
          rushedAnswers: number(metadata.rushedAnswers, 500), flagged: switches > 4,
          weakTopics: Array.isArray(metadata.weakTopics) ? metadata.weakTopics.slice(0, 8).map(id).filter(Boolean) : [],
        },
      };
    });
    if (entries.length) await logs.bulkWrite(entries.map((entry) => ({ updateOne: {
      filter: { _id: `${user.id}:${entry.id}` }, update: { $setOnInsert: entry }, upsert: true,
    } })), { ordered: false });
    return response({ ok: true });
  }

  if (body.action === 'get_learning_review') {
    const aliases = studentId ? learnerAliases(studentId) : [];
    const studentFilter = aliases.length ? [anyOf(['student_id', 'studentId', 'user_id', 'userId'], aliases)] : [];
    const course = staff && courseId ? await db.collection('playlists').findOne({ $or: [{ _id: courseId }, { id: courseId }] }) : null;
    const courseIds = courseId ? [...new Set([courseId, course?.id, course?._id].filter(Boolean).map(String))] : [];
    const courseFilter = courseIds.length ? [anyOf(['course_id', 'courseId', 'playlist_id', 'playlistId'], courseIds)] : [];
    const combine = (filters) => filters.length ? { $and: filters } : {};
    const filter = combine([...studentFilter, ...courseFilter]);
    const records = await certificates.find(filter).project({ _id: 0 }).sort({ updated_at: -1 }).limit(1000).toArray();
    if (!staff) {
      const quizId = id(body.quizId);
      const entries = quizId && courseId
        ? await logs.find(combine([...studentFilter, ...courseFilter, {
            event_type: { $in: ['quiz_started', 'quiz_submitted', 'quiz_abandoned'] },
            lesson_id: quizId,
          }])).project({ _id: 0 }).sort({ created_at: -1 }).limit(12).toArray()
        : [];
      return response({ ok: true, entries, certificates: records });
    }

    const lessons = courseId ? await db.collection('playlist_items').find(combine(courseFilter))
      .project({ id: 1, _id: 1, course_id: 1, courseId: 1, playlist_id: 1, playlistId: 1, module_id: 1, moduleId: 1,
        title: 1, code: 1, video_url: 1, embedUrl: 1, duration: 1, duration_seconds: 1, required_time_seconds: 1,
        video_metadata: 1, content_type: 1, 'primary_document.id': 1, 'primary_document.pageCount': 1,
        'primaryDocument.id': 1, 'primaryDocument.pageCount': 1, attached_pdf_id: 1, 'attachedPdfs.id': 1,
        'cached_mcqs.id': 1, quizTitle: 1 }).toArray() : [];
    const lessonIds = lessons.flatMap((lesson) => [lesson.id, lesson._id]).filter(Boolean).map(String);
    lessonIds.push(...courseIds.map((value) => `course-exam-${value}`));
    const scopedCourse = courseId ? [{ $or: [
      courseFilter[0],
      anyOf(['playlist_item_id', 'lesson_id', 'lessonId', 'quiz_id', 'quizId', 'lectureId'], lessonIds),
    ] }] : [];
    const dataFilter = combine([...studentFilter, ...scopedCourse]);
    const pdfIds = lessons.flatMap((lesson) => [lesson.primary_document?.id, lesson.primaryDocument?.id,
      lesson.attached_pdf_id, ...((lesson.attachedPdfs || []).map((pdf) => pdf.id)), `pdf-${lesson.id || lesson._id}`]).filter(Boolean);
    const [entries, attempts, progress, learner, modules, pdfProgress] = await Promise.all([
      logs.find(dataFilter).project({ _id: 0 }).sort({ created_at: -1 }).limit(2000).toArray(),
      db.collection('quiz_attempts').find(dataFilter).project({ telemetry: 0, answers: 0, answers_telemetry_json: 0 })
        .sort({ createdAt: -1 }).limit(1000).toArray(),
      db.collection('lesson_progress').find(dataFilter).sort({ updated_at: -1 }).limit(2000).toArray(),
      studentId ? db.collection('users').findOne({ id: { $in: aliases } }, { projection: { id: 1, name: 1, email: 1 } }) : null,
      courseId ? db.collection('playlist_modules').find(combine(courseFilter)).toArray() : [],
      studentId && pdfIds.length ? db.collection('pdf_page_progress').find(combine([
        ...studentFilter, { pdf_id: { $in: pdfIds } },
      ])).limit(1000).toArray() : [],
    ]);
    return response({ ok: true, entries, attempts, progress, learner, course, lessons, modules, pdfProgress, certificates: records });
  }

  if (body.action === 'request_certificate_signoff') {
    const record = body.certificate || {};
    const learnerId = staff ? id(record.studentId || record.user_id) : user.id;
    if (!courseId || !learnerId) return response({ error: 'Course and learner required.' }, 400);
    const course = await db.collection('playlists').findOne({ _id: courseId });
    const learner = staff ? await db.collection('users').findOne({ id: learnerId, status: 'active' }) : user;
    if (!course || !learner) return response({ error: 'Course or learner unavailable.' }, 404);
    if (!staff) {
      const enrolled = enrollmentPlaybackEnabled()
        ? await db.collection('private_course_rosters').findOne({ _id: courseId, students: learnerId })
        : await db.collection('enrollments').findOne({ courseId, studentId: learnerId }) ||
          await db.collection('playlist_assignments').findOne({ playlist_id: courseId, student_id: learnerId });
      if (!enrolled) return response({ error: 'Course enrollment required.' }, 403);
    }
    const key = createHash('sha256').update(JSON.stringify([learnerId, courseId])).digest('hex');
    const now = new Date().toISOString();
    const existing = await certificates.findOne({ _id: key });
    const certNumber = `CERT-${now.slice(0, 4)}-${randomInt(100000, 1000000)}`;
    const pending = {
      id: `cert-${key}`, student_id: learnerId, user_id: learnerId, studentId: learnerId,
      course_id: courseId, courseId, studentName: learner.name || 'Student', studentEmail: learner.email || '',
      courseTitle: course.title || 'Course', certificate_id: certNumber, verificationId: certNumber,
      status: 'pending_teacher_signoff', signed_at: null, completion_date: now, updated_at: now,
    };
    if (existing?.status === 'revoked' && staff) {
      await certificates.updateOne({ _id: key, status: 'revoked' }, { $set: pending, $unset: { signedByTeacherId: '', teacherSignature: '', issued_at: '' } });
    } else {
      await certificates.updateOne({ _id: key }, { $setOnInsert: pending }, { upsert: true });
    }
    const certificate = await certificates.findOne({ _id: key }, { projection: { _id: 0 } });
    return response({ ok: true, certificate });
  }

  if (!staff) return response({ error: 'Teacher or administrator sign-off required.' }, 403);
  const certificateId = id(body.certificateId);
  if (!certificateId) return response({ error: 'Certificate required.' }, 400);
  const now = new Date().toISOString();
  const update = body.action === 'sign_certificate'
    ? { status: 'published', signed_at: now, issued_at: now, publishedAt: now,
        teacherSignature: user.name || 'Course Instructor', signedByTeacherId: user.id, updated_at: now }
    : { status: 'revoked', updated_at: now, revokedAt: now };
  const filter = { id: certificateId, ...(body.action === 'sign_certificate' && { status: 'pending_teacher_signoff' }) };
  const certificate = await certificates.findOneAndUpdate(filter,
    { $set: update }, { returnDocument: 'after', projection: { _id: 0 } });
  if (!certificate) return response({ error: 'Certificate is unavailable for this action.' }, 404);
  return response({ ok: true, certificate });
}
