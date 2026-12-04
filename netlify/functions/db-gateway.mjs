// netlify/functions/db-gateway.mjs
import { MongoClient } from 'mongodb';

const DB_NAME = 'cogniraai_lms';
const MAX_PDF_BASE64_LEN = 5.6 * 1024 * 1024; // ~4 MB binary PDF limit
let cachedClient = null;

async function getDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) return null;

  if (!cachedClient) {
    cachedClient = new MongoClient(uri, {
      maxPoolSize: 3,
      maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 4000,
    });
    await cachedClient.connect();
  }
  return cachedClient.db(DB_NAME);
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method Not Allowed' }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const { action } = body || {};
  if (!action) {
    return Response.json({ error: 'Missing action' }, { status: 400 });
  }

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error('MongoDB connection error:', err?.message || err);
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  if (!db) {
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  try {
    const materialsCol = db.collection('materials');
    const pdfVaultCol = db.collection('pdf_vault');
    const quizzesCol = db.collection('quizzes');
    const questionBankCol = db.collection('question_bank');
    const studentProgressCol = db.collection('student_progress');
    const attemptsCol = db.collection('attempts');
    const flashcardsCol = db.collection('flashcards');
    const savedNotesCol = db.collection('saved_notes');

    switch (action) {
      case 'init_hydrate': {
        const studentId = body.studentId || 'student-alex-liu-2026';
        // Intentionally omit pdf_vault binary blobs so initial hydration stays tiny & fast
        const [materials, quizzes, attempts, flashcards, savedNotes, bankAgg] = await Promise.all([
          materialsCol.find({}).sort({ createdAt: -1 }).limit(30).toArray(),
          quizzesCol.find({}).sort({ createdAt: -1 }).limit(30).toArray(),
          attemptsCol.find({ studentId }).sort({ createdAt: -1 }).limit(50).toArray(),
          flashcardsCol.find({ studentId }).sort({ nextReviewAt: 1 }).limit(100).toArray(),
          savedNotesCol.find({ studentId }).sort({ createdAt: -1 }).limit(50).toArray(),
          questionBankCol.aggregate([{ $group: { _id: '$materialId', count: { $sum: 1 } } }]).toArray(),
        ]);

        const questionBankCounts = {};
        for (const row of bankAgg || []) {
          if (row?._id) questionBankCounts[row._id] = row.count;
        }

        return Response.json({
          configured: true,
          materials,
          quizzes,
          attempts,
          flashcards,
          savedNotes,
          questionBankCounts,
        });
      }

      case 'save_question_bank': {
        const { materialId, questions } = body;
        if (!materialId || !Array.isArray(questions) || questions.length === 0) {
          return Response.json({ error: 'Invalid question bank payload' }, { status: 400 });
        }

        const existingHashes = new Set(
          (await questionBankCol.find({ materialId }, { projection: { questionHash: 1 } }).toArray())
            .map((d) => d.questionHash)
            .filter(Boolean)
        );

        const toInsert = [];
        for (const q of questions) {
          if (!q.questionHash || existingHashes.has(q.questionHash)) continue;
          existingHashes.add(q.questionHash);
          toInsert.push({ ...q, materialId });
        }

        if (toInsert.length > 0) {
          await questionBankCol.insertMany(toInsert);
        }
        const totalBankCount = await questionBankCol.countDocuments({ materialId });
        return Response.json({
          configured: true,
          insertedCount: toInsert.length,
          totalBankCount,
        });
      }

      case 'draw_unique_test': {
        const studentId = body.studentId || 'student-alex-liu-2026';
        const { materialId } = body;
        if (!materialId) {
          return Response.json({ error: 'Missing materialId' }, { status: 400 });
        }

        const [bank, progressDoc] = await Promise.all([
          questionBankCol.find({ materialId }).toArray(),
          studentProgressCol.findOne({ _id: studentId }),
        ]);

        const seenSet = new Set(progressDoc?.seenQuestionIds || []);
        const weakSet = new Set(progressDoc?.weakQuestionIds || []);
        const unseen = bank.filter((q) => !seenSet.has(q._id));

        const pickRoundRobin = (pool, maxCount, excludeIds) => {
          const buckets = new Map();
          for (const q of pool) {
            if (excludeIds.has(q._id)) continue;
            const key = q.conceptTag || q.pageRef || 'General';
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(q);
          }
          const picked = [];
          const keys = Array.from(buckets.keys());
          let exhausted = false;
          while (picked.length < maxCount && !exhausted) {
            exhausted = true;
            for (const k of keys) {
              if (picked.length >= maxCount) break;
              const arr = buckets.get(k);
              if (arr && arr.length > 0) {
                const item = arr.shift();
                picked.push(item);
                excludeIds.add(item._id);
                exhausted = false;
              }
            }
          }
          return picked;
        };

        const usedIds = new Set();
        const selectedQuestions = pickRoundRobin(unseen, 6, usedIds);
        let bankRecycled = false;

        if (selectedQuestions.length < 6 && bank.length > selectedQuestions.length) {
          bankRecycled = true;
          const weakPool = bank.filter((q) => !usedIds.has(q._id) && weakSet.has(q._id));
          selectedQuestions.push(...pickRoundRobin(weakPool, 6 - selectedQuestions.length, usedIds));
          if (selectedQuestions.length < 6) {
            const restPool = bank.filter((q) => !usedIds.has(q._id));
            selectedQuestions.push(...pickRoundRobin(restPool, 6 - selectedQuestions.length, usedIds));
          }
        }

        const newlyServedIds = selectedQuestions.map((q) => q._id);
        if (newlyServedIds.length > 0) {
          await studentProgressCol.updateOne(
            { _id: studentId },
            { $addToSet: { seenQuestionIds: { $each: newlyServedIds } } },
            { upsert: true }
          );
        }

        return Response.json({
          configured: true,
          selectedQuestions,
          newlyServedIds,
          bankRecycled,
          totalBankCount: bank.length,
        });
      }

      case 'record_weak_questions': {
        const studentId = body.studentId || 'student-alex-liu-2026';
        const weakIds = Array.isArray(body.weakQuestionIds) ? body.weakQuestionIds : [];
        if (weakIds.length > 0) {
          await studentProgressCol.updateOne(
            { _id: studentId },
            { $addToSet: { weakQuestionIds: { $each: weakIds } } },
            { upsert: true }
          );
        }
        return Response.json({ configured: true, updated: true });
      }

      case 'save_material': {
        const role = String(req.headers.get('x-user-role') || body.userRole || '').toLowerCase();
        if (role && role !== 'teacher') {
          return Response.json({ error: 'Forbidden: Teacher role required.' }, { status: 403 });
        }
        const doc = body.material;
        if (!doc || !doc._id) {
          return Response.json({ error: 'Invalid material document' }, { status: 400 });
        }
        await materialsCol.updateOne({ _id: doc._id }, { $set: doc }, { upsert: true });

        if (body.pdfVaultDoc && body.pdfVaultDoc.pdfBase64) {
          if (body.pdfVaultDoc.pdfBase64.length <= MAX_PDF_BASE64_LEN) {
            await pdfVaultCol.updateOne(
              { materialId: doc._id },
              { $set: body.pdfVaultDoc },
              { upsert: true }
            );
          }
        }
        return Response.json({ configured: true, saved: true, material: doc });
      }

      case 'get_pdf_by_material': {
        const { materialId } = body;
        if (!materialId) {
          return Response.json({ error: 'Missing materialId' }, { status: 400 });
        }
        const vaultDoc = await pdfVaultCol.findOne({ materialId });
        return Response.json({
          configured: true,
          found: Boolean(vaultDoc),
          pdfVault: vaultDoc || null,
        });
      }

      case 'save_pdf_annotations': {
        const { materialId, annotationsJson } = body;
        if (!materialId) {
          return Response.json({ error: 'Missing materialId' }, { status: 400 });
        }
        await pdfVaultCol.updateOne(
          { materialId },
          {
            $set: {
              materialId,
              annotationsJson: Array.isArray(annotationsJson) ? annotationsJson : [],
              updatedAt: new Date().toISOString(),
            },
          },
          { upsert: true }
        );
        return Response.json({ configured: true, saved: true });
      }

      case 'delete_document': {
        const role = String(req.headers.get('x-user-role') || body.userRole || '').toLowerCase();
        if (role !== 'teacher') {
          return Response.json({ error: 'Forbidden: Teacher role required.' }, { status: 403 });
        }
        const documentId = body.documentId || body.document_id;
        if (!documentId) {
          return Response.json({ error: 'Missing documentId' }, { status: 400 });
        }
        const chunksCol = db.collection('document_chunks');
        const existingMat = await materialsCol.findOne({ _id: documentId });
        const existingChunks = await chunksCol.countDocuments({ document_id: documentId });
        if (!existingMat && existingChunks === 0) {
          return Response.json({ error: 'Document not found' }, { status: 404 });
        }

        const [chunkDelRes] = await Promise.all([
          chunksCol.deleteMany({ document_id: documentId }),
          materialsCol.deleteMany({ _id: documentId }),
          pdfVaultCol.deleteMany({ materialId: documentId }),
          quizzesCol.deleteMany({ materialId: documentId }),
          questionBankCol.deleteMany({ materialId: documentId }),
        ]);

        return Response.json({
          configured: true,
          status: 'deleted',
          document_id: documentId,
          chunks_removed: chunkDelRes?.deletedCount ?? existingChunks,
        });
      }

      case 'save_quiz': {
        const doc = body.quiz;
        if (!doc || !doc._id) {
          return Response.json({ error: 'Invalid quiz document' }, { status: 400 });
        }
        await quizzesCol.updateOne({ _id: doc._id }, { $set: doc }, { upsert: true });
        return Response.json({ configured: true, saved: true, quiz: doc });
      }

      case 'save_attempt': {
        const doc = body.attempt;
        if (!doc || !doc._id) {
          return Response.json({ error: 'Invalid attempt document' }, { status: 400 });
        }
        await attemptsCol.updateOne({ _id: doc._id }, { $set: doc }, { upsert: true });
        return Response.json({ configured: true, saved: true, attempt: doc });
      }

      case 'save_flashcards': {
        const docs = Array.isArray(body.flashcards) ? body.flashcards : [];
        if (docs.length > 0) {
          await flashcardsCol.insertMany(docs);
        }
        return Response.json({ configured: true, saved: true, count: docs.length });
      }

      case 'update_flashcard_srs':
      case 'update_flashcard': {
        const { cardId, srsStage, masteryLevel, nextReviewAt } = body;
        if (!cardId) {
          return Response.json({ error: 'Missing cardId' }, { status: 400 });
        }
        await flashcardsCol.updateOne(
          { _id: cardId },
          {
            $set: {
              srsStage: srsStage ?? 0,
              masteryLevel: masteryLevel ?? (srsStage ?? 0) + 1,
              nextReviewAt,
            },
          }
        );
        return Response.json({ configured: true, updated: true });
      }

      case 'save_saved_note': {
        const doc = body.note;
        if (!doc || !doc._id) {
          return Response.json({ error: 'Invalid note document' }, { status: 400 });
        }
        await savedNotesCol.updateOne({ _id: doc._id }, { $set: doc }, { upsert: true });
        return Response.json({ configured: true, saved: true, note: doc });
      }

      case 'upsert_user': {
        const rawUser = body.user;
        if (!rawUser || !rawUser.email) {
          return Response.json({ error: 'Invalid user payload' }, { status: 400 });
        }
        const usersCol = db.collection('users');
        const email = String(rawUser.email).trim().toLowerCase();
        const role = String(rawUser.role || 'student').trim().toLowerCase().replace(/[\s-]+/g, '_');
        const { password: _dropPw, _id: _dropId, ...rest } = rawUser;
        const doc = {
          ...rest,
          email,
          role: ['student', 'teacher', 'admin', 'co_admin'].includes(role) ? role : 'student',
          updatedAt: new Date().toISOString(),
        };
        await usersCol.updateOne({ email }, { $set: doc }, { upsert: true });
        const saved = await usersCol.findOne({ email });
        const { password: _p, passwordHash: _ph, _id: _mid, ...safeUser } = saved || doc;
        return Response.json({ configured: true, saved: true, user: safeUser });
      }

      case 'get_users': {
        const usersCol = db.collection('users');
        const docs = await usersCol.find({}).sort({ createdAt: -1 }).limit(500).toArray();
        const users = docs.map(({ _id, password, ...rest }) => rest);
        return Response.json({ configured: true, users });
      }

      case 'find_user_by_email': {
        const email = String(body.email || '').trim().toLowerCase();
        if (!email) {
          return Response.json({ configured: true, user: null });
        }
        const usersCol = db.collection('users');
        const found = await usersCol.findOne({ email });
        if (!found) {
          return Response.json({ configured: true, user: null });
        }
        const { _id, password, ...safeUser } = found;
        return Response.json({ configured: true, user: safeUser });
      }

      case 'get_enrollments':
      case 'list_course_assignments':
      case 'list_enrollment_requests': {
        const enrollmentsCol = db.collection('enrollments');
        const reqsCol = db.collection('enrollment_requests');
        const enrollFilter = {};
        if (body.courseId) enrollFilter.courseId = body.courseId;
        if (body.studentId) enrollFilter.studentId = body.studentId;
        const reqFilter = {};
        if (body.studentId) reqFilter.studentId = body.studentId;
        if (body.status) reqFilter.status = body.status;

        const [enrollDocs, reqDocs] = await Promise.all([
          enrollmentsCol.find(enrollFilter).sort({ assignedAt: -1 }).limit(1000).toArray(),
          reqsCol.find(reqFilter).sort({ requestedAt: -1 }).limit(1000).toArray(),
        ]);
        const enrollments = enrollDocs.map(({ _id, ...rest }) => rest);
        const requests = reqDocs.map(({ _id, ...rest }) => rest);
        return Response.json({
          configured: true,
          ok: true,
          enrollments,
          assignments: enrollments,
          requests,
        });
      }

      case 'save_enrollment_request':
      case 'request_course_enrollment': {
        const { studentId, studentName = 'Student', studentEmail = '', courses = [] } = body;
        if (!studentId || !Array.isArray(courses)) {
          return Response.json({ ok: false, error: 'Invalid enrollment request payload' }, { status: 400 });
        }
        const reqsCol = db.collection('enrollment_requests');
        const now = new Date().toISOString();
        for (const c of courses) {
          const cId = c?.id || c?._id;
          if (!cId) continue;
          const existing = await reqsCol.findOne({ studentId, courseId: cId, status: 'requested' });
          if (!existing) {
            await reqsCol.insertOne({
              id: `enr-${studentId}-${cId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              studentId,
              studentName,
              studentEmail,
              courseId: cId,
              courseTitle: c?.title || 'Course',
              status: 'requested',
              requestedAt: now,
            });
          }
        }
        const reqDocs = await reqsCol.find({ studentId }).sort({ requestedAt: -1 }).limit(500).toArray();
        const requests = reqDocs.map(({ _id, ...rest }) => rest);
        return Response.json({ configured: true, ok: true, requests });
      }

      case 'resolve_enrollment_request':
      case 'approve_enrollment_request':
      case 'reject_enrollment_request': {
        const { requestId, approvedBy = 'Instructor' } = body;
        const nextStatus =
          body.status ||
          (action === 'reject_enrollment_request' ? 'rejected' : 'approved');
        if (!requestId) {
          return Response.json({ ok: false, error: 'Missing requestId' }, { status: 400 });
        }
        const reqsCol = db.collection('enrollment_requests');
        const enrollmentsCol = db.collection('enrollments');
        const now = new Date().toISOString();

        const targetReq = await reqsCol.findOne({ id: requestId });
        if (targetReq) {
          await reqsCol.updateOne(
            { id: requestId },
            { $set: { status: nextStatus, resolvedBy: approvedBy, resolvedAt: now } }
          );
          if (nextStatus === 'approved') {
            await enrollmentsCol.updateOne(
              { studentId: targetReq.studentId, courseId: targetReq.courseId },
              {
                $setOnInsert: {
                  id: `asg-${targetReq.studentId}-${targetReq.courseId}-${Date.now()}`,
                  studentId: targetReq.studentId,
                  courseId: targetReq.courseId,
                  courseTitle: targetReq.courseTitle || 'Course',
                  assignedBy: approvedBy,
                  assignedAt: now,
                  dueDate: '',
                },
              },
              { upsert: true }
            );
          }
        }
        const [reqDocs, enrollDocs] = await Promise.all([
          reqsCol.find({}).sort({ requestedAt: -1 }).limit(1000).toArray(),
          enrollmentsCol.find({}).sort({ assignedAt: -1 }).limit(1000).toArray(),
        ]);
        const requests = reqDocs.map(({ _id, ...rest }) => rest);
        const enrollments = enrollDocs.map(({ _id, ...rest }) => rest);
        return Response.json({
          configured: true,
          ok: true,
          requests,
          enrollments,
          assignments: enrollments,
        });
      }

      case 'assign_course_students': {
        const { courseId, courseTitle = 'Course', studentIds = [], assignedBy = 'Dr. Aris Thorne', dueDate = '' } = body;
        if (!courseId || !Array.isArray(studentIds)) {
          return Response.json({ ok: false, error: 'Invalid course assignment payload' }, { status: 400 });
        }
        const enrollmentsCol = db.collection('enrollments');
        const now = new Date().toISOString();
        for (const sid of studentIds) {
          if (!sid) continue;
          await enrollmentsCol.updateOne(
            { studentId: sid, courseId },
            {
              $setOnInsert: {
                id: `asg-${sid}-${courseId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                studentId: sid,
                courseId,
                courseTitle,
                assignedBy,
                assignedAt: now,
                dueDate: dueDate || '',
              },
            },
            { upsert: true }
          );
        }
        const enrollDocs = await enrollmentsCol.find({ courseId }).sort({ assignedAt: -1 }).limit(1000).toArray();
        const enrollments = enrollDocs.map(({ _id, ...rest }) => rest);
        return Response.json({
          configured: true,
          ok: true,
          enrollments,
          assignments: enrollments,
        });
      }

      case 'unassign_course_student': {
        const { courseId, studentId } = body;
        if (!courseId || !studentId) {
          return Response.json({ ok: false, error: 'Missing courseId or studentId' }, { status: 400 });
        }
        const enrollmentsCol = db.collection('enrollments');
        await enrollmentsCol.deleteOne({ courseId, studentId });
        const enrollDocs = await enrollmentsCol.find({ courseId }).sort({ assignedAt: -1 }).limit(1000).toArray();
        const enrollments = enrollDocs.map(({ _id, ...rest }) => rest);
        return Response.json({
          configured: true,
          ok: true,
          enrollments,
          assignments: enrollments,
        });
      }

      default:
        return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }
  } catch (err) {
    console.error('MongoDB operation error:', err?.message || err);
    return Response.json({ configured: true, fallback: true, error: 'DB operation failed' }, { status: 200 });
  }
};
