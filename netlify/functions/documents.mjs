import { documentCourseId, normalizeDocumentChunk } from '../../src/utils/documentChunks.js';
import { expandDocumentIds, lessonDocumentRecords, stripDocumentReferences } from '../../src/utils/documentReferences.js';
import { enrollmentPlaybackEnabled, staffRoles, verifiedAccount } from './lib/access.mjs';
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

async function deleteSupabasePdfObjects(records, ids) {
  const base = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const objectPrefix = '/storage/v1/object/public/course-pdfs/';
  const paths = new Set();
  for (const record of records) {
    for (const value of [record?.pdfUrl, record?.url]) {
      if (typeof value !== 'string') continue;
      const url = URL.canParse(value) ? new URL(value) : null;
      if (!url || !url.pathname.startsWith(objectPrefix)) continue;
      if (base && url.origin !== new URL(base).origin) continue;
      const path = decodeURIComponent(url.pathname.slice(objectPrefix.length));
      if (/^[\w.-]+\.pdf$/i.test(path) && ids.has(path.slice(0, -4))) paths.add(path);
    }
  }
  if (!paths.size) return;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Supabase PDF deletion credentials are unavailable.');
  const response = await fetch(`${base}/storage/v1/object/course-pdfs`, {
    method: 'DELETE',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: [...paths] }),
    signal: AbortSignal.timeout(3500),
  });
  if (!response.ok) throw new Error(`Supabase PDF deletion returned HTTP ${response.status}.`);
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-user-role, Authorization',
      },
    });
  }

  const url = new URL(req.url);
  const pathParts = url.pathname.split('/').filter(Boolean);
  const lastSegment = pathParts[pathParts.length - 1] || '';

  // GET /api/documents/{document_id}/chunks (Teacher only)
  if (req.method === 'GET' && lastSegment === 'chunks') {
    const role = getRequesterRole(req, null);
    if (!['teacher', 'admin'].includes(role)) {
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
    const actor = await verifiedAccount(req, db);
    if (!actor || !staffRoles.includes(actor.role)) return Response.json({ error: 'An authenticated instructor is required.' }, { status: 403 });
    const chunks = await db
      .collection('document_chunks')
      .find({ document_id: documentId })
      .sort({ chunk_index: 1 })
      .toArray();
    return Response.json({ document_id: documentId, chunks: chunks.map((chunk, index) => normalizeDocumentChunk(chunk, index)) });
  }

  let body = null;
  if (req.method === 'POST') {
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }
  }

  // Teacher/Admin RBAC Enforcement
  const role = getRequesterRole(req, body);
  if (!['teacher', 'admin'].includes(role)) {
    return Response.json(
      { error: 'Forbidden: Only authenticated teachers or administrators can upload or delete documents.' },
      { status: 403 }
    );
  }

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error('MongoDB connection error:', err?.message || err);
    return Response.json({ error: 'Document database is unavailable.' }, { status: 503 });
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

      if (await db.collection('deleted_documents').findOne({ _id: document_id })) {
        return Response.json({ error: 'This document was deleted. Upload it as a new document.' }, { status: 409 });
      }
      if (body.replaceOriginal) {
        const actor = await verifiedAccount(req, db);
        if (!actor || !staffRoles.includes(actor.role)) {
          return Response.json({ error: 'An authenticated instructor is required.' }, { status: 403 });
        }
        const { pdfUrl, fileSize, mimeType } = material || {};
        if (typeof pdfUrl !== 'string' || !pdfUrl.startsWith('https://')) {
          return Response.json({ error: 'A hosted replacement file is required.' }, { status: 400 });
        }
        await materialsCol.updateOne({ _id: document_id }, {
          $set: { filename, pdfUrl, fileSize, mimeType, updatedAt: new Date().toISOString() },
          $setOnInsert: { id: document_id, document_id, title: material.title || filename, courseId: material.courseId || null },
        }, { upsert: true });
        return Response.json({ status: 'uploaded', document_id });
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
          ...normalizeDocumentChunk(ch, idx, { document_id, courseId: documentCourseId(material),
            moduleId: material?.moduleId || null, lectureId: material?.lectureId || null }),
          _id: document_id + '_chunk_' + idx,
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
      if (enrollmentPlaybackEnabled()) {
        const actor = await verifiedAccount(req, db);
        if (!actor || !staffRoles.includes(actor.role)) {
          return Response.json({ error: 'An authenticated teacher or administrator is required.' }, { status: 403 });
        }
      }
      const documentId = String(lastSegment && lastSegment !== 'documents'
        ? decodeURIComponent(lastSegment) : url.searchParams.get('document_id') || '').trim();
      if (!documentId) return Response.json({ error: 'Missing document_id' }, { status: 400 });

      const fields = ['_id', 'id', 'docId', 'documentId', 'document_id'];
      const queryFor = (keys, ids) => ({ $or: keys.map((key) => ({ [key]: { $in: ids } })) });
      const tombstones = db.collection('deleted_documents');
      const existingDeletion = await tombstones.findOne({ _id: documentId });
      const materials = await materialsCol.find(queryFor(fields, [documentId])).toArray();
      const itemsCol = db.collection('playlist_items');
      const itemChunksCol = db.collection('playlist_item_chunks');
      const lessonFields = ['attached_pdf_id', ...['primary_document', 'primaryDocument', 'attachedPdfs', 'assets']
        .flatMap((prefix) => fields.map((field) => `${prefix}.${field}`))];
      const ids = expandDocumentIds(new Set([documentId, ...(existingDeletion?.aliases || [])]), materials);
      const linked = await itemsCol.find(queryFor(lessonFields, [...ids])).toArray();
      expandDocumentIds(ids, linked.flatMap(lessonDocumentRecords));
      const aliases = [...ids];
      await tombstones.bulkWrite(aliases.map((id) => ({
        updateOne: { filter: { _id: id }, update: { $set: { aliases } }, upsert: true },
      })));

      const affected = await itemsCol.find(queryFor(lessonFields, aliases)).toArray();
      const { items } = stripDocumentReferences({ items: affected }, ids);
      const refs = ['materialId', 'material_id', 'documentId', 'document_id'];
      const chunks = queryFor(['document_id', 'documentId'], aliases);
      const materialQuery = queryFor(fields, aliases);
      const vaultQuery = queryFor([...fields, ...refs], aliases);
      const [matchedMaterials, matchedVault] = await Promise.all([
        materialsCol.find(materialQuery).toArray(),
        pdfVaultCol.find(vaultQuery, { projection: { pdfUrl: 1, url: 1 } }).toArray(),
      ]);
      try {
        await deleteSupabasePdfObjects([...matchedMaterials, ...matchedVault], ids);
      } catch (error) {
        return Response.json({ error: error.message }, { status: 503 });
      }
      const [chunkResult, linkResult] = await Promise.all([
        chunksCol.deleteMany(chunks),
        itemChunksCol.deleteMany(chunks),
        materialsCol.deleteMany(materialQuery),
        pdfVaultCol.deleteMany(vaultQuery),
        quizzesCol.deleteMany(queryFor(refs, aliases)),
        questionBankCol.deleteMany(queryFor(refs, aliases)),
        db.collection('flashcards').deleteMany(queryFor(refs, aliases)),
        ...items.map((item) => {
          const { primary_document, primaryDocument, attached_pdf_id, attached_pdf_title,
            attachedPdfs, assets, document_removed } = item;
          const updates = { primary_document, primaryDocument, attached_pdf_id, attached_pdf_title,
            attachedPdfs, assets, document_removed };
          for (const key of Object.keys(updates)) if (updates[key] === undefined) delete updates[key];
          return itemsCol.updateOne({ _id: item._id }, { $set: updates });
        }),
      ]);
      return Response.json({
        status: 'deleted', document_id: documentId, deleted_ids: aliases,
        chunks_removed: chunkResult.deletedCount + linkResult.deletedCount,
      });
    }

    return Response.json({ error: 'Method Not Allowed' }, { status: 405 });
  } catch (err) {
    console.error('Documents API error:', err?.message || err);
    return Response.json({ error: 'Document operation failed' }, { status: 500 });
  }
};
