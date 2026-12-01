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
    const attemptsCol = db.collection('attempts');
    const flashcardsCol = db.collection('flashcards');
    const savedNotesCol = db.collection('saved_notes');

    switch (action) {
      case 'init_hydrate': {
        const studentId = body.studentId || 'student-alex-liu-2026';
        // Intentionally omit pdf_vault binary blobs so initial hydration stays tiny & fast
        const [materials, quizzes, attempts, flashcards, savedNotes] = await Promise.all([
          materialsCol.find({}).sort({ createdAt: -1 }).limit(30).toArray(),
          quizzesCol.find({}).sort({ createdAt: -1 }).limit(30).toArray(),
          attemptsCol.find({ studentId }).sort({ createdAt: -1 }).limit(50).toArray(),
          flashcardsCol.find({ studentId }).sort({ nextReviewAt: 1 }).limit(100).toArray(),
          savedNotesCol.find({ studentId }).sort({ createdAt: -1 }).limit(50).toArray(),
        ]);

        return Response.json({
          configured: true,
          materials,
          quizzes,
          attempts,
          flashcards,
          savedNotes,
        });
      }

      case 'save_material': {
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

      default:
        return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }
  } catch (err) {
    console.error('MongoDB operation error:', err?.message || err);
    return Response.json({ configured: true, fallback: true, error: 'DB operation failed' }, { status: 200 });
  }
};
