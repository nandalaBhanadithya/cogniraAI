// netlify/functions/documents.mjs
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

function getRequesterRole(req, body = null) {
  const headerRole = req.headers.get('x-user-role');
  const bodyRole = body?.userRole || body?.role;
  return String(headerRole || bodyRole || '').toLowerCase().trim();
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-user-role',
      },
    });
  }

  const url = new URL(req.url);
  const pathParts = url.pathname.split('/').filter(Boolean);
  const lastSegment = pathParts[pathParts.length - 1] || '';

  // GET /api/documents/{document_id}/chunks (Teacher only)
  if (req.method === 'GET' && lastSegment === 'chunks') {
    const role = getRequesterRole(req, null);
    if (role !== 'teacher') {
      return Response.json(
        { error: 'Forbidden: Only authenticated teachers can inspect document chunks.' },
        { status: 403 }
      );
    }
    const documentId = pathParts[pathParts.length - 2] || url.searchParams.get('document_id');
    if (!documentId) {
      return Response.json({ error: 'Missing document_id' }, { status: 400 });
    }
    let db;
    try {
      db = await getDb();
    } catch {
      return Response.json({ configured: false, fallback: true }, { status: 200 });
    }
    if (!db) {
      return Response.json({ configured: false, fallback: true }, { status: 200 });
    }
    const chunks = await db
      .collection('document_chunks')
      .find({ document_id: documentId })
      .sort({ chunk_index: 1 })
      .toArray();
    return Response.json({ document_id: documentId, chunks });
  }

  let body = null;
  if (req.method === 'POST') {
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }
  }

  // Teacher-Only RBAC Enforcement
  const role = getRequesterRole(req, body);
  if (role !== 'teacher') {
    return Response.json(
      { error: 'Forbidden: Only authenticated teachers can upload or delete documents.' },
      { status: 403 }
    );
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
    const chunksCol = db.collection('document_chunks');
    const pdfVaultCol = db.collection('pdf_vault');
    const quizzesCol = db.collection('quizzes');
    const questionBankCol = db.collection('question_bank');

    // POST /api/documents/upload
    if (req.method === 'POST') {
      const { document_id, filename, uploaded_by, chunks = [], material } = body || {};
      if (!document_id || !filename) {
        return Response.json({ error: 'Missing document_id or filename' }, { status: 400 });
      }

      if (material) {
        await materialsCol.updateOne(
          { _id: document_id },
          { $set: { ...material, _id: document_id, document_id, uploaded_by: uploaded_by || 'teacher' } },
          { upsert: true }
        );
      }

      if (Array.isArray(chunks) && chunks.length > 0) {
        await chunksCol.deleteMany({ document_id });
        const chunkDocs = chunks.map((ch, idx) => ({
          _id: `${document_id}_chunk_${idx}`,
          document_id,
          filename,
          uploaded_by: uploaded_by || 'teacher',
          page_number: ch.pageNumber || ch.page_number || 1,
          chunk_index: ch.chunkIndex ?? ch.chunk_index ?? idx,
          pageRef: ch.pageRef || `Page ${ch.pageNumber || 1}`,
          text: ch.text || '',
          createdAt: new Date().toISOString(),
        }));
        await chunksCol.insertMany(chunkDocs);
      }

      return Response.json({
        status: 'uploaded',
        document_id,
        chunks_stored: chunks.length,
      });
    }

    // DELETE /api/documents/{document_id}
    if (req.method === 'DELETE') {
      const documentId =
        lastSegment && lastSegment !== 'documents' ? lastSegment : url.searchParams.get('document_id');
      if (!documentId) {
        return Response.json({ error: 'Missing document_id' }, { status: 400 });
      }

      const existingMat = await materialsCol.findOne({ $or: [{ _id: documentId }, { document_id: documentId }] });
      const existingChunksCount = await chunksCol.countDocuments({ document_id: documentId });

      if (!existingMat && existingChunksCount === 0) {
        return Response.json({ error: 'Document not found' }, { status: 404 });
      }

      const [chunkDelRes] = await Promise.all([
        chunksCol.deleteMany({ document_id: documentId }),
        materialsCol.deleteMany({ $or: [{ _id: documentId }, { document_id: documentId }] }),
        pdfVaultCol.deleteMany({ materialId: documentId }),
        quizzesCol.deleteMany({ materialId: documentId }),
        questionBankCol.deleteMany({ materialId: documentId }),
      ]);

      return Response.json({
        status: 'deleted',
        document_id: documentId,
        chunks_removed: chunkDelRes?.deletedCount ?? existingChunksCount,
      });
    }

    return Response.json({ error: 'Method Not Allowed' }, { status: 405 });
  } catch (err) {
    console.error('Documents API error:', err?.message || err);
    return Response.json({ error: 'Document operation failed' }, { status: 500 });
  }
};
