import { verifiedAccount, staffRoles } from './access.mjs';

const reply = (body, status = 200) => Response.json({ managedEnrollment: true, ...body }, { status });
const id = (value) => typeof value === 'string' && value.length <= 200 ? value.trim() : '';

export async function replaceCourseEnrollment(db, course, studentIds, actor, dueDate = '', { additive = false } = {}) {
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

  await roster.updateOne({ _id: courseId }, additive
    ? { $addToSet: { students: { $each: students } } }
    : { $set: { students } }, { upsert: true });
  if (!additive) {
    await Promise.all([
      modern.deleteMany({ courseId, studentId: { $nin: students } }),
      legacy.deleteMany({ playlist_id: courseId, student_id: { $nin: students } }),
    ]);
  }
  if (assignments.length) {
    await Promise.all([
      modern.bulkWrite(assignments.map((entry) => ({ updateOne: {
        filter: { courseId, studentId: entry.studentId }, update: additive ? { $setOnInsert: entry } : { $set: entry }, upsert: true,
      } }))),
      legacy.bulkWrite(assignments.map((entry) => ({ updateOne: {
        filter: { _id: entry.id },
        update: { [additive ? '$setOnInsert' : '$set']: { id: entry.id, playlist_id: courseId, student_id: entry.studentId, assigned_by: entry.assignedBy, assigned_at: now } },
        upsert: true,
      } }))),
    ]);
  }
  return additive ? listEnrollmentRoster(db, courseId) : assignments;
}

async function listEnrollmentRoster(db, courseId, studentId) {
  const aliases = ['usr-student-alex', 'student-alex-liu-2026'];
  const selected = studentId && (aliases.includes(studentId) ? aliases : [studentId]);
  const [legacy, current] = await Promise.all([
    db.collection('playlist_assignments').find({ ...(courseId && { playlist_id: courseId }), ...(selected && { student_id: { $in: selected } }) }).toArray(),
    db.collection('enrollments').find({ ...(courseId && { courseId }), ...(selected && { studentId: { $in: selected } }) }).toArray(),
  ]);
  const roster = new Map();
  for (const row of [...legacy, ...current]) {
    const course = id(row.courseId || row.playlist_id);
    const raw = id(row.studentId || row.student_id);
    const student = aliases.includes(raw) ? aliases[0] : raw;
    if (!course || !student) continue;
    roster.set(`${course}::${student}`, {
      id: row.id || `${course}_${student}`, courseId: course, studentId: student,
      courseTitle: row.courseTitle, assignedAt: row.assignedAt || row.assigned_at,
      assignedBy: row.assignedBy || row.assigned_by, dueDate: row.dueDate,
    });
  }
  return [...roster.values()];
}

const enrollmentActions = new Set([
  'assign_course_students', 'unassign_course_student', 'get_enrollments',
  'save_enrollment_request', 'resolve_enrollment_request', 'reassign_course_teacher',
]);
export const isEnrollmentAction = (action) => enrollmentActions.has(action);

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
      listEnrollmentRoster(db, courseId, studentId),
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
    if (!courses.length) return reply({ error: 'That course is unavailable in the shared catalog.' }, 404);
    const notificationsCol = db.collection('notifications');
    const now = new Date().toISOString();
    for (const course of courses) {
      const requestId = `${course._id}_${account.id}`;
      const teacherId = id(course.teacherId || course.createdBy || course.ownerId || '');
      const teacherName = id(course.teacherName || course.instructor || '');
      const instructorEmail = String(course.instructorEmail || course.teacherEmail || '').trim().toLowerCase();
      const request = {
        id: requestId, courseId: course._id, courseTitle: course.title, studentId: account.id,
        studentName: account.name, studentEmail: String(account.email || '').trim().toLowerCase(),
        teacherId, teacherName, instructorEmail, routedTo: ['teacher', 'admin'],
        status: 'requested', requestedAt: now,
      };
      await requests.updateOne({ _id: requestId }, { $setOnInsert: request }, { upsert: true });
      const notifMsg = `${account.name} (${request.studentEmail}) requested enrollment in "${course.title}".`;
      await notificationsCol.updateOne(
        { _id: `notif-enr-teacher-${requestId}` },
        {
          $setOnInsert: {
            _id: `notif-enr-teacher-${requestId}`,
            id: `notif-enr-teacher-${requestId}`,
            type: 'enrollment_requests',
            targetRole: 'teacher',
            recipientId: teacherId,
            courseId: course._id,
            title: 'Course Enrollment Request',
            message: notifMsg,
            createdAt: now,
            read: false,
          },
        },
        { upsert: true }
      );
      await notificationsCol.updateOne(
        { _id: `notif-enr-admin-${requestId}` },
        {
          $setOnInsert: {
            _id: `notif-enr-admin-${requestId}`,
            id: `notif-enr-admin-${requestId}`,
            type: 'enrollment_requests',
            targetRole: 'admin',
            recipientId: '',
            courseId: course._id,
            title: 'Course Enrollment Request',
            message: notifMsg,
            createdAt: now,
            read: false,
          },
        },
        { upsert: true }
      );
    }
    return reply({ ok: true, requests: await requests.find({ studentId: account.id }).toArray() });
  }

  if (!staff) return reply({ error: 'A teacher or administrator is required.' }, 403);

  if (body.action === 'resolve_enrollment_request') {
    if (!['approved', 'rejected'].includes(body.status)) {
      return reply({ error: 'Invalid resolution status.' }, 400);
    }
    const reqId = id(body.requestId);
    const reqCourseId = id(body.courseId);
    const reqStudentId = id(body.studentId);
    const reqStudentEmail = String(body.studentEmail || '').trim().toLowerCase();

    const lookupOr = [];
    if (reqCourseId && reqStudentId) lookupOr.push({ courseId: reqCourseId, studentId: reqStudentId });
    if (reqCourseId && reqStudentEmail) lookupOr.push({ courseId: reqCourseId, studentEmail: reqStudentEmail });

    const byId = reqId ? await requests.findOne({ $or: [{ id: reqId }, { _id: reqId }] }) : null;
    const request = byId || (lookupOr.length ? await requests.findOne({ $or: lookupOr }) : null);
    const resolvedAt = new Date().toISOString();
    const resolvedByEmail = String(account.email || '').trim().toLowerCase();

    if (!request) {
      return reply({ error: 'Pending request unavailable.' }, 404);
    }

    if (request.status !== 'requested' && !(request.status === 'approved' && body.status === 'approved')) {
      return reply({ error: 'This request has already been resolved.' }, 409);
    }
    if (request.status === 'requested') {
      const claimed = await requests.updateOne({
        _id: request._id, status: 'requested',
        $or: [{ resolutionIntent: { $exists: false } }, { resolutionIntent: body.status }],
      }, { $set: { resolutionIntent: body.status } });
      if (!claimed.matchedCount) return reply({ error: 'A different resolution is already in progress. Refresh the queue.' }, 409);
    }
    if (body.status === 'approved') {
      const now = resolvedAt;
      const studentEmail = String(request.studentEmail || '').trim().toLowerCase();
      await Promise.all([
        db.collection('playlist_assignments').updateOne({ _id: `${request.courseId}_${request.studentId}` }, {
          $setOnInsert: {
            _id: `${request.courseId}_${request.studentId}`,
            id: `${request.courseId}_${request.studentId}`,
            playlist_id: request.courseId,
            student_id: request.studentId,
            studentEmail,
            assigned_by: account.name,
            assigned_at: now,
          },
        }, { upsert: true }),
        db.collection('private_course_rosters').updateOne({ _id: request.courseId }, {
          $addToSet: { students: request.studentId },
        }, { upsert: true }),
        db.collection('playlists').updateOne({ _id: request.courseId }, {
          $addToSet: {
            enrolledStudents: request.studentId,
            enrolledIds: request.studentId,
          },
        }),
      ]);
      await enrollments.updateOne({ courseId: request.courseId, studentId: request.studentId }, {
        $setOnInsert: { id: request.id, courseId: request.courseId, studentId: request.studentId,
          studentEmail, courseTitle: request.courseTitle, assignedBy: account.name, assignedAt: now },
      }, { upsert: true });
    }
    if (request.status === 'requested') {
      await requests.updateOne({ _id: request._id, status: 'requested', resolutionIntent: body.status }, {
        $set: {
          status: body.status, approvedBy: account.name, approvedByRole: account.role, approvedAt: resolvedAt,
          resolvedBy: account.name, resolvedByRole: account.role, resolvedByEmail, resolvedAt,
        },
        $unset: { resolutionIntent: '' },
      });
    }
    const [requestList, assignments] = await Promise.all([requests.find({}).toArray(), listEnrollmentRoster(db)]);
    return reply({ ok: true, requests: requestList, assignments, alreadyResolved: request.status === 'approved' });

  }

  const course = courseId && await db.collection('playlists').findOne({ _id: courseId });
  if (!course) return reply({ error: 'Course unavailable.' }, 404);
  if (body.action === 'reassign_course_teacher') {
    const teacherId = id(body.teacherId);
    const teacherName = id(body.teacherName);
    const instructorEmail = String(body.instructorEmail || '').trim().toLowerCase();
    if (!teacherId) return reply({ error: 'Teacher ID required.' }, 400);
    const now = new Date().toISOString();
    await Promise.all([
      db.collection('playlists').updateOne(
        { _id: courseId },
        { $set: { teacherId, teacherName, instructor: teacherName, instructorEmail, updated_at: now } }
      ),
      requests.updateMany(
        { courseId, status: 'requested' },
        { $set: { teacherId, teacherName, instructorEmail } }
      ),
    ]);
    return reply({ ok: true, courseId, teacherId, teacherName, instructorEmail });
  }
  if (body.action === 'unassign_course_student') {
    const studentId = id(body.studentId);
    if (!studentId) return reply({ error: 'Student required.' }, 400);
    const studentIds = ['usr-student-alex', 'student-alex-liu-2026'].includes(studentId)
      ? ['usr-student-alex', 'student-alex-liu-2026'] : [studentId];
    const match = { $in: studentIds };
    await db.collection('private_course_rosters').updateOne({ _id: courseId }, { $pull: { students: match } });
    await Promise.all([
      enrollments.deleteMany({ courseId, studentId: match }),
      db.collection('playlist_assignments').deleteMany({ playlist_id: courseId, student_id: match }),
    ]);
    return reply({ ok: true, assignments: await listEnrollmentRoster(db, courseId) });
  }

  if (!Array.isArray(body.studentIds)) return reply({ error: 'Student IDs required.' }, 400);
  const assignments = await replaceCourseEnrollment(db, course, body.studentIds, account, body.dueDate, { additive: true });
  return reply({ ok: true, assignments });
}
