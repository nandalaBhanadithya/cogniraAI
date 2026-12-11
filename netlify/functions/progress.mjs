// netlify/functions/progress.mjs
import { MongoClient } from 'mongodb';
import { enrollmentPlaybackEnabled, staffRoles, verifiedAccount } from './lib/access.mjs';

const DB_NAME = 'cogniraai_lms';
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

function getStudentAliasList(studentId) {
  const clean = String(studentId || 'student-alex-liu-2026').trim();
  if (!clean) return ['student-alex-liu-2026', 'usr-student-alex'];
  if (clean === 'usr-student-alex' || clean === 'student-alex-liu-2026') {
    return ['student-alex-liu-2026', 'usr-student-alex'];
  }
  return [clean];
}

function getCanonicalStudentId(studentId) {
  const clean = String(studentId || 'student-alex-liu-2026').trim();
  if (clean === 'usr-student-alex') return 'student-alex-liu-2026';
  return clean || 'student-alex-liu-2026';
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-user-role',
      },
    });
  }

  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const progIdx = parts.indexOf('progress');
  const subParts = progIdx >= 0 ? parts.slice(progIdx + 1) : parts;

  let db;
  try {
    db = await getDb();
  } catch {
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  if (!db) {
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  const progressCol = db.collection('lesson_progress');
  const pdfProgressCol = db.collection('pdf_page_progress');
  const itemsCol = db.collection('playlist_items');

  if (req.method === 'GET') {
    let rawStudentId =
      url.searchParams.get('student_id') ||
      url.searchParams.get('studentId') ||
      'student-alex-liu-2026';
    if (enrollmentPlaybackEnabled()) {
      const account = await verifiedAccount(req, db);
      if (!account) return Response.json({ error: 'Sign in to sync learning progress.' }, { status: 401 });
      if (account.role === 'student') rawStudentId = account.id;
      else if (!staffRoles.includes(account.role)) return Response.json({ error: 'Progress sync unavailable.' }, { status: 403 });
    }
    const aliases = getStudentAliasList(rawStudentId);
    const [docs, pdfDocs] = await Promise.all([
      progressCol.find({ student_id: { $in: aliases } }).toArray(),
      pdfProgressCol.find({ student_id: { $in: aliases } }).toArray(),
    ]);

    const mergedProgressMap = new Map();
    for (const d of docs) {
      const iid = String(d.playlist_item_id || '');
      if (!iid) continue;
      const prev = mergedProgressMap.get(iid);
      if (!prev) {
        mergedProgressMap.set(iid, d);
      } else {
        mergedProgressMap.set(iid, {
          ...prev,
          ...d,
          video_completed: Boolean(prev.video_completed || d.video_completed),
          active_learning_completed: Boolean(prev.active_learning_completed || d.active_learning_completed),
          watched_pct: Math.max(Number(prev.watched_pct || 0), Number(d.watched_pct || 0)),
          best_quiz_score: Math.max(Number(prev.best_quiz_score || 0), Number(d.best_quiz_score || 0)),
        });
      }
    }

    const mergedPdfMap = new Map();
    for (const p of pdfDocs) {
      const pid = String(p.pdf_id || '');
      if (!pid) continue;
      const prev = mergedPdfMap.get(pid);
      if (!prev) {
        mergedPdfMap.set(pid, p);
      } else {
        const pages = Array.from(
          new Set([
            ...(Array.isArray(prev.readPages) ? prev.readPages : []),
            ...(Array.isArray(p.readPages) ? p.readPages : []),
          ])
        ).sort((a, b) => a - b);
        mergedPdfMap.set(pid, {
          ...prev,
          ...p,
          readPages: pages,
          totalPages: Math.max(1, Number(prev.totalPages || 1), Number(p.totalPages || 1), pages.length),
          lastPage: Math.max(1, Number(p.lastPage || prev.lastPage || 1)),
        });
      }
    }

    return Response.json({
      configured: true,
      progress: Array.from(mergedProgressMap.values()),
      pdfProgress: Array.from(mergedPdfMap.values()),
    });
  }

  if (req.method === 'POST') {
    let body = {};
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const rawStudentId =
      body.student_id || body.studentId || 'student-alex-liu-2026';
    const studentId = getCanonicalStudentId(rawStudentId);

    // POST /api/progress/pdf-progress
    if (subParts.length === 1 && subParts[0] === 'pdf-progress') {
      const pdfId = String(body.pdf_id || body.pdfId || '').trim();
      if (!pdfId) {
        return Response.json({ error: 'Missing pdf_id' }, { status: 400 });
      }
      const docId = `${studentId}_${pdfId}`;
      const existing = await pdfProgressCol.findOne({ _id: docId });
      const incomingPages = Array.isArray(body.readPages)
        ? body.readPages
        : Array.isArray(body.read_pages)
        ? body.read_pages
        : body.pageNumber
        ? [Number(body.pageNumber)]
        : [];
      const mergedPages = Array.from(
        new Set([
          ...(Array.isArray(existing?.readPages) ? existing.readPages : []),
          ...incomingPages.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 1),
        ])
      ).sort((a, b) => a - b);
      const totalPages = Math.max(
        1,
        Number(body.totalPages || body.total_pages || existing?.totalPages || 1),
        mergedPages.length
      );
      const now = new Date().toISOString();

      await pdfProgressCol.updateOne(
        { _id: docId },
        {
          $set: {
            _id: docId,
            student_id: studentId,
            pdf_id: pdfId,
            readPages: mergedPages,
            totalPages,
            lastPage: Number(body.pageNumber || body.lastPage || mergedPages[mergedPages.length - 1] || 1),
            updatedAt: now,
          },
        },
        { upsert: true }
      );
      const updated = await pdfProgressCol.findOne({ _id: docId });
      return Response.json({ configured: true, pdfProgress: updated });
    }

    if (subParts.length === 2) {
      const itemId = subParts[0];
      const action = subParts[1];
      const progressId = `${studentId}_${itemId}`;

      // 1. Passive Learning: POST /api/progress/{item_id}/video-complete
      if (action === 'video-complete') {
        const now = new Date().toISOString();
        const existing = await progressCol.findOne({ _id: progressId });
        const safeDur = Math.max(1, Number(body.duration_seconds ?? existing?.duration_seconds ?? 1));
        const safePos = Math.max(0, Math.min(safeDur, Number(body.last_position_seconds ?? 0)));
        const totalBuckets = Math.max(1, Math.ceil(safeDur / 5));
        const positionTime = typeof body.position_updated_at === 'string' && Number.isFinite(Date.parse(body.position_updated_at))
          ? new Date(Math.min(Date.parse(body.position_updated_at), Date.parse(now))).toISOString()
          : now;
        const savedPositionTime = existing?.position_updated_at || existing?.updated_at || '';
        const updatePosition = positionTime >= savedPositionTime || existing?.last_position_seconds == null;

        const prevBuckets = Array.isArray(existing?.watched_buckets) ? existing.watched_buckets : [];
        const inBuckets = Array.isArray(body.watched_buckets) ? body.watched_buckets : [];
        const bucketSet = new Set(
          [...prevBuckets, ...inBuckets]
            .map((b) => Math.floor(Number(b)))
            .filter((b) => Number.isFinite(b) && b >= 0 && b < totalBuckets)
        );
        if (safePos > 0 && !Array.isArray(body.watched_buckets)) {
          bucketSet.add(Math.min(totalBuckets - 1, Math.floor(safePos / 5)));
        }
        const mergedBuckets = Array.from(bucketSet).sort((a, b) => a - b);
        const computedPct = Math.min(100, Math.round((mergedBuckets.length / totalBuckets) * 100));
        const prevPct = Number(existing?.watch_percentage ?? existing?.watched_pct ?? 0);
        const watchPct = Math.max(prevPct, computedPct);
        const completed = Boolean(existing?.is_completed || existing?.video_completed || watchPct >= 90);

        await progressCol.updateOne(
          { _id: progressId },
          {
            $set: {
              student_id: studentId,
              course_id: String(body.course_id || existing?.course_id || ''),
              playlist_item_id: itemId,
              watched_pct: watchPct,
              watch_percentage: watchPct,
              ...(updatePosition ? {
                last_position_seconds: safePos,
                position_updated_at: positionTime,
              } : {}),
              duration_seconds: safeDur,
              watched_buckets: mergedBuckets,
              video_completed: completed,
              is_completed: completed,
              passive_learning_completed_at: completed
                ? existing?.passive_learning_completed_at || now
                : existing?.passive_learning_completed_at || null,
              updated_at: now,
            },
          },
          { upsert: true }
        );
        const updated = await progressCol.findOne({ _id: progressId });
        return Response.json({ configured: true, ok: true, progress: updated });
      }

      // 2. Active Completion: POST /api/progress/{item_id}/submit-quiz
      if (action === 'submit-quiz') {
        const answers = body.answers || {};
        const item = await itemsCol.findOne({ _id: itemId });
        const mcqs =
          Array.isArray(body.mcqs) && body.mcqs.length > 0
            ? body.mcqs
            : item?.cached_mcqs || [];

        let correct = 0;
        const weakConcepts = [];
        mcqs.forEach((q) => {
          const picked = answers[q.id];
          if (picked === q.correctIndex) {
            correct += 1;
          } else {
            weakConcepts.push({
              conceptTag: q.conceptTag || 'Lesson Concept',
              explanation: q.explanation || 'Review the attached PDF module.',
            });
          }
        });

        const scorePercentage =
          mcqs.length > 0 ? Math.round((correct / mcqs.length) * 100) : 0;
        const passed = scorePercentage > 60;
        const now = new Date().toISOString();

        const existing = await progressCol.findOne({ _id: progressId });
        const activeCompleted = passed || Boolean(existing?.active_learning_completed);

        await progressCol.updateOne(
          { _id: progressId },
          {
            $set: {
              student_id: studentId,
              playlist_item_id: itemId,
              latest_quiz_score: scorePercentage,
              active_learning_completed: activeCompleted,
              ...(passed && !existing?.active_learning_completed_at
                ? { active_learning_completed_at: now }
                : {}),
            },
          },
          { upsert: true }
        );

        const updated = await progressCol.findOne({ _id: progressId });
        return Response.json({
          configured: true,
          score_percentage: scorePercentage,
          active_learning_completed: activeCompleted,
          weak_concepts: weakConcepts,
          progress: updated,
        });
      }
    }
  }

  return Response.json({ error: 'Not Found' }, { status: 404 });
};
