import { enrollmentPlaybackEnabled, staffRoles, verifiedAccount } from './access.mjs';

const actions = new Set([
  'list_practical_assignments', 'save_practical_assignment',
  'submit_practical_assignment', 'grade_practical_assignment',
  'page_practical_assignments', 'get_practical_assignment_detail', 'delete_practical_assignment',
]);

export function isPracticalAssignmentAction(action) {
  return actions.has(action);
}

export async function handlePracticalAssignments(req, db, { action, record, query: requestedQuery }) {
  const query = requestedQuery || {};
  const user = await verifiedAccount(req, db);
  if (!user) return Response.json({ error: 'Sign in to sync assignments.' }, { status: 401 });
  const staff = staffRoles.includes(user.role);
  const assignments = db.collection('practical_assignments');
  const submissions = db.collection('practical_assignment_submissions');
  const aliases = ['usr-student-alex', 'student-alex-liu-2026'];
  const studentIds = aliases.includes(user.id) ? aliases : [user.id];
  let allowedCourses = null;
  if (!staff) {
    if (enrollmentPlaybackEnabled()) {
      allowedCourses = await db.collection('private_course_rosters').distinct('_id', { students: user.id });
    } else {
      const [modern, legacy] = await Promise.all([
        db.collection('enrollments').distinct('courseId', { studentId: { $in: studentIds } }),
        db.collection('playlist_assignments').distinct('playlist_id', { student_id: { $in: studentIds } }),
      ]);
      allowedCourses = [...new Set([...modern, ...legacy])];
    }
  }
  if (action === 'get_practical_assignment_detail' && staff) {
    const collection = query.kind === 'submission' ? submissions : assignments;
    const detail = typeof query.id === 'string' && await collection.findOne({ id: query.id, deletedAt: null }, { projection: { _id: 0 } });
    if (!detail) return Response.json({ error: 'Record unavailable.' }, { status: 404 });
    const assignment = query.kind === 'submission'
      ? await assignments.findOne({ id: detail.assignmentId, deletedAt: null }, { projection: { _id: 0, attachmentDataOrUrl: 0 } })
      : null;
    return Response.json({ ok: true, detail, assignment });
  }

  if (action === 'page_practical_assignments' && staff) {
    const kind = query.kind === 'submissions' ? 'submissions' : 'published';
    const page = Math.min(1_000_000, Math.max(1, Math.floor(Number(query.page) || 1)));
    const offset = (page - 1) * 25;
    const course = typeof query.courseId === 'string' && query.courseId ? { courseId: query.courseId } : {};
    const active = { deletedAt: null, ...course };
    const deadline = { $convert: { input: { $ifNull: ['$due_at', { $concat: ['$dueDate', 'T23:59:59.999Z'] }] }, to: 'date', onError: null, onNull: null } };
    const lookupAssignment = [
      { $lookup: { from: 'practical_assignments', localField: 'assignmentId', foreignField: '_id',
        pipeline: [{ $match: { deletedAt: null } }, { $project: { title: 1, due_at: 1, dueDate: 1 } }], as: 'assignment' } },
      { $unwind: '$assignment' },
    ];
    const scope = { ...course, ...(typeof query.assignmentId === 'string' && query.assignmentId ? { assignmentId: query.assignmentId } : {}) };
    const status = query.status === 'graded' ? { status: 'graded' } : query.status === 'review' ? { status: { $ne: 'graded' } } : {};
    const search = typeof query.search === 'string' && query.search.trim() ? query.search.trim().slice(0, 100) : '';
    const searchRegex = search ? new RegExp(Array.from(search, (char) => '.*+?^${}()|[]\\'.includes(char) ? '\\' + char : char).join(''), 'i') : null;
    const publishedRows = [
      { $sort: { createdAt: -1, id: 1 } }, { $skip: offset }, { $limit: 25 },
      { $project: { _id: 0, id: 1, title: 1, courseId: 1, moduleId: 1, submoduleId: 1, due_at: 1, dueDate: 1, dueInHours: 1, createdAt: 1 } },
      { $lookup: { from: 'practical_assignment_submissions', let: { assignment: '$id' },
        pipeline: [{ $match: { $expr: { $eq: ['$assignmentId', '$$assignment'] } } }, { $count: 'total' }], as: 'counts' } },
      { $set: { submissionCount: { $ifNull: [{ $first: '$counts.total' }, 0] } } },
      { $unset: 'counts' },
    ];
    const submissionMatches = [
      { $match: { ...scope, ...status, ...(searchRegex ? { $or: [{ studentName: searchRegex }, { studentId: searchRegex }, { studentEmail: searchRegex }] } : {}) } },
      { $project: { _id: 0, id: 1, studentId: 1, studentName: 1, studentEmail: 1, assignmentId: 1, courseId: 1, submittedAt: 1, status: 1, scorePct: 1, score: 1 } },
      ...lookupAssignment,
      { $set: { due: { $let: { vars: { assignment: '$assignment' }, in: {
        $convert: { input: { $ifNull: ['$$assignment.due_at', { $concat: ['$$assignment.dueDate', 'T23:59:59.999Z'] }] }, to: 'date', onError: null, onNull: null },
      } } } } },
      { $set: { late: { $and: [{ $ne: ['$due', null] }, { $gt: [{ $convert: { input: '$submittedAt', to: 'date', onError: null, onNull: null } }, '$due'] }] },
        assignmentTitle: '$assignment.title' } },
      { $unset: ['assignment', 'due'] },
      ...(query.status === 'late' ? [{ $match: { late: true } }] : []),
    ];
    const [result, catalogStats, submissionStats] = await Promise.all([
      kind === 'published'
        ? assignments.aggregate([{ $match: active }, { $facet: { rows: publishedRows, total: [{ $count: 'count' }] } }]).next()
        : submissions.aggregate([...submissionMatches, { $facet: {
            rows: [{ $sort: { submittedAt: -1, id: 1 } }, { $skip: offset }, { $limit: 25 }],
            total: [{ $count: 'count' }],
          } }]).next(),
      assignments.aggregate([{ $match: active }, { $set: { deadline } }, { $group: {
        _id: null, published: { $sum: 1 }, overdue: { $sum: { $cond: [{ $and: [{ $ne: ['$deadline', null] }, { $lt: ['$deadline', new Date()] }] }, 1, 0] } },
      } }]).next(),
      submissions.aggregate([{ $match: course },
        { $group: { _id: { assignmentId: '$assignmentId', status: '$status' }, count: { $sum: 1 } } },
        { $set: { assignmentId: '$_id.assignmentId' } }, ...lookupAssignment,
        { $group: { _id: '$_id.status', count: { $sum: '$count' } } }]).toArray(),
    ]);
    const graded = submissionStats.find((entry) => entry._id === 'graded')?.count || 0;
    return Response.json({ ok: true, rows: result?.rows || [], total: result?.total?.[0]?.count || 0, metrics: {
      published: catalogStats?.published || 0, overdue: catalogStats?.overdue || 0, graded,
      review: submissionStats.reduce((sum, row) => sum + row.count, 0) - graded,
    } });
  }

  if (action === 'list_practical_assignments') {
    const courseFilter = staff ? {} : { courseId: { $in: allowedCourses } };
    const submissionFilter = staff ? {} : { ...courseFilter, studentId: { $in: studentIds } };
    const catalogOnly = query.catalogOnly && staff;
    const [assignmentList, submissionList, counts] = await Promise.all([
      assignments.find(courseFilter).project(catalogOnly
        ? { _id: 0, attachmentDataOrUrl: 0 } : { _id: 0 }).toArray(),
      catalogOnly ? [] : submissions.find(submissionFilter).project({ _id: 0 }).toArray(),
      catalogOnly ? submissions.aggregate([
        { $match: { status: { $ne: 'graded' } } }, { $group: { _id: '$assignmentId', total: { $sum: 1 } } },
      ]).toArray() : [],
    ]);
    const byAssignment = new Map(counts.map((row) => [row._id, row.total]));
    return Response.json({ ok: true, assignments: catalogOnly
      ? assignmentList.map((entry) => ({ ...entry, needsReviewCount: byAssignment.get(entry.id) || 0 }))
      : assignmentList, submissions: submissionList });
  }

  if (typeof record?.id !== 'string' || !record.id || record.id.length > 200) {
    return Response.json({ error: 'Invalid assignment record.' }, { status: 400 });
  }
  const { _id, ...entry } = record;
  if (action === 'delete_practical_assignment' && staff) {
    const now = new Date().toISOString();
    await assignments.updateOne({ _id: record.id }, {
      $set: { deletedAt: now, updatedAt: now },
      $setOnInsert: { id: record.id, courseId: record.courseId },
    }, { upsert: true });
    return Response.json({ ok: true });
  }
  if (action === 'save_practical_assignment' && staff) {
    const courseId = record.courseId || record.course_id;
    if (typeof courseId !== 'string' || !await db.collection('playlists').findOne({ _id: courseId })) {
      return Response.json({ error: 'Course unavailable.' }, { status: 404 });
    }
    const updated = { ...entry, courseId, course_id: courseId, updatedAt: new Date().toISOString() };
    try {
      await assignments.updateOne({ _id: record.id, deletedAt: null }, { $set: updated }, { upsert: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const retried = await assignments.updateOne({ _id: record.id, deletedAt: null }, { $set: updated });
      if (!retried.matchedCount) return Response.json({ error: 'Assignment deleted.' }, { status: 409 });
    }
    return Response.json({ ok: true });
  }
  if (action === 'submit_practical_assignment' && !staff) {
    if (typeof record.assignmentId !== 'string') return Response.json({ error: 'Assignment required.' }, { status: 400 });
    const assignment = await assignments.findOne({ _id: record.assignmentId });
    if (!assignment || assignment.deletedAt || !allowedCourses.includes(assignment.courseId)) {
      return Response.json({ error: 'Assignment unavailable.' }, { status: 404 });
    }
    if (assignment.due_at && Date.parse(assignment.due_at) <= Date.now()) {
      return Response.json({ error: 'The submission deadline has passed.' }, { status: 409 });
    }
    const filter = { assignmentId: assignment.id, studentId: user.id };
    const previous = await submissions.findOne(filter);
    const id = previous?.id || record.id;
    const submission = {
      id, assignmentId: assignment.id, courseId: assignment.courseId, moduleId: assignment.moduleId || null,
      studentId: user.id, studentName: user.name || 'Student', studentEmail: user.email || '',
      submissionMode: assignment.submissionMode, content: String(record.content || ''),
      fileName: String(record.fileName || ''), fileDataOrUrl: String(record.fileDataOrUrl || ''),
      status: 'submitted', scorePct: null, gradedAt: null, submittedAt: new Date().toISOString(),
    };
    await submissions.updateOne(filter, { $set: submission }, { upsert: true });
    return Response.json({ ok: true });
  }
  if (action === 'grade_practical_assignment' && staff) {
    const { scoresByCriterion, totalEarned, totalMax, scorePct, score, feedback } = entry;
    const update = await submissions.updateOne({ id: record.id }, { $set: {
      scoresByCriterion, totalEarned, totalMax, scorePct, score, feedback,
      gradedBy: user.name, gradedAt: new Date().toISOString(), status: 'graded',
    } });
    return Response.json({ ok: Boolean(update.matchedCount) }, { status: update.matchedCount ? 200 : 404 });
  }
  return Response.json({ error: 'Assignment permission required.' }, { status: 403 });
}
