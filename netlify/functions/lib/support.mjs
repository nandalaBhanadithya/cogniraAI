import { adminRoles, staffRoles, verifiedAccount } from './access.mjs';

const clean = (value, limit = 180) => String(value ?? '').trim().slice(0, limit);
const whole = (value) => Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
const respond = (data, status = 200) => Response.json({ configured: true, ...data }, { status });

export async function handleSupport(req, db, body) {
  const actor = await verifiedAccount(req, db);
  if (!actor) return respond({ error: 'Sign in to sync support requests.' }, 401);
  const admin = adminRoles.includes(actor.role);
  const staff = staffRoles.includes(actor.role);
  const scope = admin ? {} : staff ? { kind: { $ne: 'technical' } } : { studentId: actor.id };
  const tickets = db.collection('support_threads');
  const { operation, thread } = body;
  if (operation === 'list') {
    const rows = await tickets.find(scope).sort({ updatedAt: -1 }).limit(200).toArray();
    return respond({ rows });
  }
  const id = clean(thread?.id);
  if (!id) return respond({ error: 'Missing ticket ID.' }, 400);
  const existing = await tickets.findOne({ _id: id });
  const now = new Date().toISOString();
  if (operation === 'create') {
    const kind = thread.kind || 'doubt';
    const courseId = clean(thread.courseId);
    const questionText = clean(thread.questionText, 3000);
    if (actor.role !== 'student' || !['doubt', 'inconsistency', 'technical'].includes(kind) || !questionText) {
      return respond({ error: 'Invalid student support request.' }, 400);
    }
    if (existing) return existing.studentId === actor.id ? respond({ row: existing }) : respond({ error: 'Ticket already exists.' }, 409);
    if (kind !== 'technical') {
      const enrollment = [
        { courseId, studentId: actor.id },
        { playlist_id: courseId, student_id: actor.id },
      ];
      const [current, legacy] = await Promise.all([
        db.collection('enrollments').findOne({ $or: enrollment }),
        db.collection('playlist_assignments').findOne({ $or: enrollment }),
      ]);
      if (!current && !legacy) return respond({ error: 'Course enrollment is required.' }, 403);
    }
    const row = {
      _id: id, id, kind, studentId: actor.id, studentName: actor.name || 'Student', courseId,
      courseTitle: clean(thread.courseTitle), lectureId: clean(thread.lectureId),
      lectureTitle: clean(thread.lectureTitle), page: whole(thread.page), timestamp: whole(thread.timestamp),
      surface: clean(thread.surface, 50), questionText, replies: [],
      status: 'open', createdAt: now, updatedAt: now,
    };
    await tickets.updateOne({ _id: id, studentId: actor.id }, { $setOnInsert: row }, { upsert: true });
    return respond({ row });
  }
  if (operation !== 'update' || !staff || !existing || (existing.kind === 'technical' && !admin)) {
    return respond({ error: 'Support request unavailable.' }, 403);
  }
  const status = clean(thread.status);
  const reply = thread.reply;
  const text = clean(reply?.text, 3000);
  const replyId = clean(reply?.id);
  if (!['open', 'answered', 'resolved'].includes(status)) return respond({ error: 'Unknown ticket status.' }, 400);
  const update = { $set: { status, updatedAt: now } };
  if (replyId && text) {
    update.$addToSet = { replies: { id: replyId, senderRole: admin ? 'admin' : 'teacher', senderName: actor.name || 'Staff', text } };
  }
  await tickets.updateOne({ _id: id }, update);
  return respond({ row: await tickets.findOne({ _id: id }) });
}
