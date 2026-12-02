// netlify/functions/playlists.mjs
import { MongoClient } from 'mongodb';
import { GoogleGenAI, Type } from '@google/genai';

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

function normalizeDriveUrl(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const fileDMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (fileDMatch) return `https://drive.google.com/file/d/${fileDMatch[1]}/preview`;
  const idParamMatch = trimmed.match(/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i);
  if (idParamMatch) return `https://drive.google.com/file/d/${idParamMatch[1]}/preview`;
  return trimmed;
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
  // Normalize paths after 'playlists'
  const plIdx = parts.indexOf('playlists');
  const subParts = plIdx >= 0 ? parts.slice(plIdx + 1) : parts;

  let body = null;
  if (req.method === 'POST') {
    try {
      body = await req.json();
    } catch {
      return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }
    const role = getRequesterRole(req, body);
    if (role !== 'teacher') {
      return Response.json(
        { error: 'Forbidden: Teacher role required.' },
        { status: 403 }
      );
    }
  }

  let db;
  try {
    db = await getDb();
  } catch (err) {
    console.error('MongoDB error:', err?.message || err);
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  if (!db) {
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  const playlistsCol = db.collection('playlists');
  const itemsCol = db.collection('playlist_items');
  const itemChunksCol = db.collection('playlist_item_chunks');
  const assignmentsCol = db.collection('playlist_assignments');
  const docChunksCol = db.collection('document_chunks');

  // GET /api/playlists
  if (req.method === 'GET') {
    const studentId = url.searchParams.get('student_id');
    let playlists = await playlistsCol.find({}).sort({ created_at: -1 }).toArray();
    const assignments = await assignmentsCol.find({}).toArray();

    if (studentId) {
      const assignedIds = new Set(
        assignments.filter((a) => a.student_id === studentId).map((a) => a.playlist_id)
      );
      playlists = playlists.filter((p) => assignedIds.has(p.id || p._id));
    }

    const playlistIds = playlists.map((p) => p.id || p._id);
    const items = await itemsCol
      .find({ playlist_id: { $in: playlistIds } })
      .sort({ order_index: 1 })
      .toArray();
    const itemIds = items.map((it) => it.id || it._id);
    const itemChunks = await itemChunksCol
      .find({ playlist_item_id: { $in: itemIds } })
      .toArray();

    return Response.json({
      configured: true,
      playlists,
      items,
      itemChunks,
      assignments,
    });
  }

  // All POST playlist management endpoints require teacher role
  if (req.method === 'POST') {
    const role = getRequesterRole(req, body);
    if (role !== 'teacher') {
      return Response.json(
        { error: 'Forbidden: Teacher role required.' },
        { status: 403 }
      );
    }

    // 1. POST /api/playlists
    if (subParts.length === 0) {
      const id = body.id || `pl_${Date.now()}`;
      const doc = {
        _id: id,
        id,
        title: String(body.title || 'Untitled Playlist').trim(),
        description: String(body.description || '').trim(),
        created_by: body.created_by || 'teacher',
        created_at: new Date().toISOString(),
      };
      await playlistsCol.updateOne({ _id: id }, { $set: doc }, { upsert: true });
      return Response.json({ configured: true, playlist: doc }, { status: 201 });
    }

    // 2. POST /api/playlists/{playlist_id}/items
    if (subParts.length === 2 && subParts[1] === 'items') {
      const playlistId = subParts[0];
      const itemId = body.id || `item_${Date.now()}`;
      const itemDoc = {
        _id: itemId,
        id: itemId,
        playlist_id: playlistId,
        parent_item_id: body.parent_item_id || null,
        order_index: Number(body.order_index ?? 1),
        code: String(body.code || '1.1'),
        title: String(body.title || 'Untitled Lesson'),
        video_url: normalizeDriveUrl(body.video_url || ''),
        video_metadata: body.video_metadata || {
          title: body.title || 'Lesson Video',
          description: '',
          tags: [],
          duration: '10:00',
        },
        cached_mcqs: [],
        created_at: new Date().toISOString(),
      };
      await itemsCol.updateOne({ _id: itemId }, { $set: itemDoc }, { upsert: true });

      const selectedChunks = Array.isArray(body.selected_chunks) ? body.selected_chunks : [];
      await itemChunksCol.deleteMany({ playlist_item_id: itemId });
      if (selectedChunks.length > 0) {
        const chunkLinks = selectedChunks.map((ch, idx) => ({
          _id: `${itemId}_chk_${idx}`,
          id: `${itemId}_chk_${idx}`,
          playlist_item_id: itemId,
          document_id: ch.document_id,
          chunk_id: ch.chunk_id || ch._id,
          pageRef: ch.pageRef || `Page ${ch.page_number || 1}`,
          chunk_index: ch.chunk_index ?? idx,
          preview: String(ch.preview || ch.text || '').slice(0, 260),
        }));
        await itemChunksCol.insertMany(chunkLinks);
      }

      return Response.json({ configured: true, item: itemDoc }, { status: 201 });
    }

    // 2b. POST /api/playlists/items/{item_id}/update-video
    if (subParts.length === 3 && subParts[0] === 'items' && subParts[2] === 'update-video') {
      const itemId = subParts[1];
      const normalized = normalizeDriveUrl(body.video_url || '');
      await itemsCol.updateOne({ _id: itemId }, { $set: { video_url: normalized } });
      return Response.json({ configured: true, video_url: normalized });
    }

    // 3. POST /api/playlists/{playlist_id}/assign
    if (subParts.length === 2 && subParts[1] === 'assign') {
      const playlistId = subParts[0];
      const studentIds = Array.isArray(body.student_ids) ? body.student_ids : [];
      await assignmentsCol.deleteMany({ playlist_id: playlistId });
      if (studentIds.length > 0) {
        const docs = studentIds.map((sid) => ({
          _id: `${playlistId}_${sid}`,
          id: `${playlistId}_${sid}`,
          playlist_id: playlistId,
          student_id: sid,
          assigned_by: body.assigned_by || 'teacher',
          assigned_at: new Date().toISOString(),
        }));
        await assignmentsCol.insertMany(docs);
      }
      return Response.json({ configured: true, assigned: studentIds });
    }

    // 4. POST /api/playlists/items/{item_id}/generate-mcqs
    if (subParts.length === 3 && subParts[0] === 'items' && subParts[2] === 'generate-mcqs') {
      const itemId = subParts[1];
      const item = await itemsCol.findOne({ _id: itemId });
      if (!item) {
        return Response.json({ error: 'Playlist item not found' }, { status: 404 });
      }

      if (item.cached_mcqs?.length > 0 && !body.regenerate) {
        return Response.json({ configured: true, cached: true, mcqs: item.cached_mcqs });
      }

      // Enforce 6-hour hard expiration cutoff on Gemini API
      const expiresAtRaw = process.env.GEMINI_KEY_EXPIRES_AT;
      const expiresAtMs = expiresAtRaw ? Date.parse(expiresAtRaw) : NaN;
      if (!expiresAtRaw || Number.isNaN(expiresAtMs) || Date.now() > expiresAtMs) {
        return Response.json(
          {
            fallbackRecommended: true,
            error: 'Gemini API access window (6 hours) has expired. Key disabled to prevent billing.',
          },
          { status: 503 }
        );
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return Response.json({ fallbackRecommended: true, error: 'GEMINI_API_KEY missing' }, { status: 503 });
      }

      const links = await itemChunksCol.find({ playlist_item_id: itemId }).toArray();
      const chunkIds = links.map((l) => l.chunk_id).filter(Boolean);
      const chunkDocs =
        chunkIds.length > 0
          ? await docChunksCol.find({ _id: { $in: chunkIds } }).toArray()
          : [];
      const combinedChunkText = chunkDocs.map((c) => `[${c.pageRef}] ${c.text}`).join('\n\n').slice(0, 12000);

      const ai = new GoogleGenAI({ apiKey });
      const prompt = `Generate 5 high-retention "must-know" MCQs strictly grounded in this lesson's video metadata and attached PDF chunks.
Lesson: ${item.code} ${item.title}
Video Metadata: ${JSON.stringify(item.video_metadata)}
Attached PDF Chunks:
${combinedChunkText || 'Use video metadata topic.'}`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
          systemInstruction:
            'You are cogniraAI educational assessment generator. Generate practical, conceptual MCQs strictly grounded in the provided lesson metadata and PDF chunks.',
          maxOutputTokens: 1200,
          temperature: 0.3,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              mcqs: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    conceptTag: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                  },
                  required: ['id', 'question', 'options', 'correctIndex', 'conceptTag', 'explanation'],
                },
              },
            },
            required: ['mcqs'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      const mcqs = parsed.mcqs || [];
      await itemsCol.updateOne({ _id: itemId }, { $set: { cached_mcqs: mcqs } });
      return Response.json({ configured: true, cached: false, mcqs });
    }
  }

  return Response.json({ error: 'Not Found' }, { status: 404 });
};
