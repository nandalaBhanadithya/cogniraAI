// netlify/functions/progress.mjs
import { MongoClient } from 'mongodb';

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
  const itemsCol = db.collection('playlist_items');

  if (req.method === 'GET') {
    const studentId = url.searchParams.get('student_id') || 'student-alex-liu-2026';
    const docs = await progressCol.find({ student_id: studentId }).toArray();
    return Response.json({ configured: true, progress: docs });
  }

  if (req.method === 'POST' && subParts.length === 2) {
    const itemId = subParts[0];
    const action = subParts[1];
    let body = {};
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const studentId = body.student_id || 'student-alex-liu-2026';
    const progressId = `${studentId}_${itemId}`;

    // 1. Passive Learning: POST /api/progress/{item_id}/video-complete
    if (action === 'video-complete') {
      const now = new Date().toISOString();
      await progressCol.updateOne(
        { _id: progressId },
        {
          $set: {
            student_id: studentId,
            playlist_item_id: itemId,
            video_completed: true,
            passive_learning_completed_at: now,
          },
        },
        { upsert: true }
      );
      const updated = await progressCol.findOne({ _id: progressId });
      return Response.json({ configured: true, progress: updated });
    }

    // 2. Active Completion: POST /api/progress/{item_id}/submit-quiz
    if (action === 'submit-quiz') {
      const answers = body.answers || {};
      const item = await itemsCol.findOne({ _id: itemId });
      const mcqs = Array.isArray(body.mcqs) && body.mcqs.length > 0 ? body.mcqs : item?.cached_mcqs || [];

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

      const scorePercentage = mcqs.length > 0 ? Math.round((correct / mcqs.length) * 100) : 0;
      const passed = scorePercentage > 60; // Strictly > 60%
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

  return Response.json({ error: 'Not Found' }, { status: 404 });
};
