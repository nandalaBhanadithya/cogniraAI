import { verifiedAccount, staffRoles } from './access.mjs';

const reply = (body, status = 200) => Response.json({ managedEnrollment: true, ...body }, { status });
const id = (value) => typeof value === 'string' && value.length <= 200 ? value.trim() : '';

export async function replaceCourseEnrollment(db, course, studentIds, actor, dueDate = '') {
  const courseId = String(course._id);
  const students = [...new Set(studentIds.map(id).filter(Boolean))];
  const now = new Date().toISOString();
  const assignments = students.map((studentId) => ({
    id: `${courseId}_${studentId}`,
    courseId,
    studentId,
    courseTitle: course.title || 'Course',
    assignedBy: actor.name || actor.id,
    assignedAt: now,
    dueDate: typeof dueDate === 'string' ? dueDate : '',
  }));
  const roster = db.collection('private_course_rosters');
  const modern = db.collection('enrollments');
  const legacy = db.collection('playlist_assignments');

  await roster.updateOne({ _id: courseId }, { $set: { students } }, { upsert: true });
  await Promise.all([
    modern.deleteMany({ courseId, studentId: { $nin: students } }),
    legacy.deleteMany({ playlist_id: courseId, student_id: { $nin: students } }),
  ]);
  if (assignments.length) {
    await Promise.all([
      modern.bulkWrite(assignments.map((entry) => ({ updateOne: {
        filter: { courseId, studentId: entry.studentId }, update: { $set: entry }, upsert: true,
      } }))),
      legacy.bulkWrite(assignments.map((entry) => ({ updateOne: {
        filter: { _id: entry.id },
        update: { $set: { id: entry.id, playlist_id: courseId, student_id: entry.studentId, assigned_by: entry.assignedBy, assigned_at: now } },
        upsert: true,
      } }))),
    ]);
  }
  return assignments;
}

const enrollmentActions = new Set([
  'assign_course_students', 'unassign_course_student', 'get_enrollments',
  'save_enrollment_request', 'resolve_enrollment_request',
]);

export async function handleCourseEnrollmentAction(req, db, body) {
  if (!enrollmentActions.has(body?.action)) return null;
  const account = await verifiedAccount(req, db);
  if (!account) return reply({ error: 'Sign in with an active LMS account.' }, 401);
  const staff = staffRoles.includes(account.role);
  const courseId = id(body.courseId);
  const enrollments = db.collection('enrollments');
  const requests = db.collection('enrollment_requests');

  if (body.action === 'get_enrollments') {
    const studentId = staff ? id(body.studentId) : account.id;
    const [assignments, requestList] = await Promise.all([
      enrollments.find({ ...(courseId && { courseId }), ...(studentId && { studentId }) }).toArray(),
      requests.find({ ...(courseId && { courseId }), ...(studentId && { studentId }) }).toArray(),
    ]);
    return reply({ ok: true, assignments, enrollments: assignments, requests: requestList });
  }

  if (body.action === 'save_enrollment_request') {
    if (account.role !== 'student' || !Array.isArray(body.courses)) {
      return reply({ error: 'Student account and courses required.' }, 403);
    }
    const courseIds = [...new Set(body.courses.map((course) => id(course?.id || course?._id)).filter(Boolean))];
    const courses = await db.collection('playlists').find({ _id: { $in: courseIds } }).toArray();
    for (const course of courses) {
      const requestId = `${course._id}_${account.id}`;
      const request = {
        id: requestId, courseId: course._id, courseTitle: course.title, studentId: account.id,
        studentName: account.name, studentEmail: account.email,
        status: 'requested', requestedAt: new Date().toISOString(),
      };
      await requests.updateOne({ _id: requestId }, { $setOnInsert: request }, { upsert: true });
    }
    return reply({ ok: true, requests: await requests.find({ studentId: account.id }).toArray() });
  }

  if (!staff) return reply({ error: 'A teacher or administrator is required.' }, 403);

  if (body.action === 'resolve_enrollment_request') {
    const request = await requests.findOne({ id: id(body.requestId), status: 'requested' });
    if (!request || !['approved', 'rejected'].includes(body.status)) {
      return reply({ error: 'Pending request unavailable.' }, 404);
    }
    const result = await requests.updateOne({ _id: request._id, status: 'requested' }, {
      $set: { status: body.status, approvedBy: account.name, approvedAt: new Date().toISOString() },
    });
    if (!result.matchedCount) return reply({ error: 'Request already resolved.' }, 409);
    if (body.status === 'approved') {
      const now = new Date().toISOString();
      await enrollments.updateOne({ courseId: request.courseId, studentId: request.studentId }, {
        $setOnInsert: { id: request.id, courseId: request.courseId, studentId: request.studentId,
          courseTitle: request.courseTitle, assignedBy: account.name, assignedAt: now },
      }, { upsert: true });
      await db.collection('private_course_rosters').updateOne({ _id: request.courseId }, {
        $addToSet: { students: request.studentId },
      }, { upsert: true });
    }
    const [requestList, assignments] = await Promise.all([requests.find({}).toArray(), enrollments.find({}).toArray()]);
    return reply({ ok: true, requests: requestList, assignments });
  }

  const course = courseId && await db.collection('playlists').findOne({ _id: courseId });
  if (!course) return reply({ error: 'Course unavailable.' }, 404);
  if (body.action === 'unassign_course_student') {
    const studentId = id(body.studentId);
    if (!studentId) return reply({ error: 'Student required.' }, 400);
    await db.collection('private_course_rosters').updateOne({ _id: courseId }, { $pull: { students: studentId } });
    await Promise.all([
      enrollments.deleteMany({ courseId, studentId }),
      db.collection('playlist_assignments').deleteMany({ playlist_id: courseId, student_id: studentId }),
    ]);
    return reply({ ok: true, assignments: await enrollments.find({ courseId }).toArray() });
  }

  if (!Array.isArray(body.studentIds)) return reply({ error: 'Student IDs required.' }, 400);
  const assignments = await replaceCourseEnrollment(db, course, body.studentIds, account, body.dueDate);
  return reply({ ok: true, assignments });
}
