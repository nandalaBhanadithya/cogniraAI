import { lessonChunkRows, normalizeDocumentChunk, documentCourseId } from '../../src/utils/documentChunks.js';
import { handleLearningReview, isLearningReviewAction } from './lib/learning-review.mjs';
import { handleSupport } from './lib/support.mjs';
import { handleCertificateTemplates, isCertificateTemplateAction } from './lib/certificate-templates.mjs';
import { handlePracticalAssignments, isPracticalAssignmentAction } from './lib/practical-assignments.mjs';
import { handleBroadcastOrNotification, isBroadcastOrNotificationAction } from './lib/broadcasts.mjs';
import { enrollmentPlaybackEnabled, staffRoles, verifiedAccount } from './lib/access.mjs';
import { handleCourseEnrollmentAction, isEnrollmentAction, replaceCourseEnrollment } from './lib/course-enrollment.mjs';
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

function getStudentAliasSet(studentId) {
  const clean = String(studentId || '').trim();
  const aliases = new Set(clean ? [clean] : []);
  if (clean === 'usr-student-alex' || clean === 'student-alex-liu-2026') {
    aliases.add('usr-student-alex');
    aliases.add('student-alex-liu-2026');
  }
  return aliases;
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

const materialActions = new Set(['save_material', 'list_course_materials', 'get_pdf_by_material']);
const courseQuery = (ids) => ({ $or: ['courseId', 'course_id', 'playlistId', 'playlist_id']
  .map((key) => ({ [key]: { $in: ids } })) });

export async function handleCourseMaterials(req, db, body) {
  const actor = await verifiedAccount(req, db);
  if (!actor) return Response.json({ error: 'Sign in to access course materials.' }, { status: 401 });
  const staff = staffRoles.includes(actor.role);
  const materials = db.collection('materials');
  const vault = db.collection('pdf_vault');
  const chunks = db.collection('document_chunks');
  if (body.action === 'save_material') {
    if (!staff) return Response.json({ error: 'Instructor required.' }, { status: 403 });
    const material = body.material;
    const courseId = documentCourseId(material);
    const id = material?.id || material?._id;
    if (!courseId || !id) return Response.json({ error: 'Course and document are required.' }, { status: 400 });
    if (await db.collection('deleted_documents').findOne({ _id: id })) {
      return Response.json({ error: 'This document was deleted.' }, { status: 409 });
    }
    const scope = { document_id: id, courseId, moduleId: material.moduleId || null, lectureId: material.lectureId || null };
    const { _id, ...record } = material;
    if (body.pdfVaultDoc) {
      const { _id: vaultId, ...payload } = body.pdfVaultDoc;
      await vault.updateOne({ _id: id }, { $set: { ...payload, ...scope, pdfId: id, materialId: id } }, { upsert: true });
    }
    if (Array.isArray(body.chunks)) {
      const ids = [];
      for (const [index, chunk] of body.chunks.entries()) {
        const { _id: incomingId, ...content } = chunk;
        const chunkId = id + '_chunk_' + index;
        ids.push(chunkId);
        await chunks.updateOne({ _id: chunkId }, { $set: normalizeDocumentChunk(content, index, scope) }, { upsert: true });
      }
      await chunks.deleteMany({ document_id: id, _id: { $nin: ids } });
    }
    await materials.updateOne({ _id: id }, { $set: { ...record, ...scope, id } }, { upsert: true });
    return Response.json({ configured: true, ok: true });
  }

  const material = body.action === 'get_pdf_by_material' && typeof body.materialId === 'string'
    ? await materials.findOne({ _id: body.materialId }) : null;
  const requested = body.action === 'list_course_materials' && Array.isArray(body.courseIds)
    ? body.courseIds.filter((id) => typeof id === 'string').slice(0, 200) : [documentCourseId(material)].filter(Boolean);
  let allowed = requested;
  if (!staff && requested.length) {
    const aliases = [...getStudentAliasSet(actor.id || actor._id), actor.email].filter(Boolean);
    const query = { $or: ['studentId', 'student_id', 'studentEmail'].map((key) => ({ [key]: { $in: aliases } })) };
    const enrollments = await Promise.all(['enrollments', 'playlist_assignments']
      .map((name) => db.collection(name).find(query).toArray()));
    const enrolledIds = new Set(enrollments.flat().map(documentCourseId));
    allowed = requested.filter((id) => enrolledIds.has(id));
  }
  if (body.action === 'list_course_materials') {
    const rows = allowed.length ? await materials.find(courseQuery(allowed), { projection: { extractedText: 0 } }).toArray() : [];
    return Response.json({ configured: true, materials: rows });
  }
  if (!material || !allowed.length) return Response.json({ configured: true, found: false });
  const pdfVault = await vault.findOne({ $or: [{ _id: body.materialId }, { materialId: body.materialId }, { pdfId: body.materialId }] });
  return Response.json({ configured: true, found: Boolean(pdfVault), pdfVault });
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-user-role, Authorization',
      },
    });
  }

  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const plIdx = parts.indexOf('playlists');
  const subParts = plIdx >= 0 ? parts.slice(plIdx + 1) : parts;

  let body = null;
  if (req.method !== 'GET') {
    try {
      body = await req.json();
    } catch {
      body = {};
    }
    const role = getRequesterRole(req, body);
    if (!materialActions.has(body?.action) && body?.action !== 'support_threads' && !isEnrollmentAction(body?.action) && !isLearningReviewAction(body?.action) && !isCertificateTemplateAction(body?.action) && !isPracticalAssignmentAction(body?.action) && !isBroadcastOrNotificationAction(body?.action) && !enrollmentPlaybackEnabled() && !staffRoles.includes(role)) {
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
    if (isEnrollmentAction(body?.action)) {
      return Response.json({ managedEnrollment: true, ok: false, error: 'Shared enrollment database is temporarily unavailable.' }, { status: 503 });
    }
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  if (!db) {
    if (isEnrollmentAction(body?.action)) {
      return Response.json({ managedEnrollment: true, ok: false, error: 'Shared enrollment database is not configured.' }, { status: 503 });
    }
    return Response.json({ configured: false, fallback: true }, { status: 200 });
  }

  if (materialActions.has(body?.action)) return handleCourseMaterials(req, db, body);

  if (req.method === 'POST' && body?.action === 'support_threads') return handleSupport(req, db, body);
  if (req.method === 'POST' && isEnrollmentAction(body?.action)) {
    try {
      return await handleCourseEnrollmentAction(req, db, body);
    } catch (error) {
      console.error('Enrollment operation failed', body.action, error?.name);
      return Response.json({ managedEnrollment: true, ok: false, error: 'The enrollment change could not be confirmed. Refresh and retry.' }, { status: 503 });
    }
  }

  if (req.method === 'POST' && isLearningReviewAction(body?.action)) {
    return handleLearningReview(req, db, body);
  }

  if (req.method === 'POST' && isCertificateTemplateAction(body?.action)) {
    return handleCertificateTemplates(req, db, body);
  }

  if (req.method === 'POST' && isPracticalAssignmentAction(body?.action)) {
    return handlePracticalAssignments(req, db, body);
  }

  if (req.method === 'POST' && isBroadcastOrNotificationAction(body?.action)) {
    return handleBroadcastOrNotification(req, db, body);
  }

  let actor = null;
  if (enrollmentPlaybackEnabled() && req.method !== 'GET') {
    actor = await verifiedAccount(req, db);
    if (!actor || !staffRoles.includes(actor.role)) {
      return Response.json({ error: 'An authenticated teacher or administrator is required.' }, { status: 403 });
    }
  }

  const playlistsCol = db.collection('playlists');
  const modulesCol = db.collection('playlist_modules');
  const itemsCol = db.collection('playlist_items');
  const itemChunksCol = db.collection('playlist_item_chunks');
  const assignmentsCol = db.collection('playlist_assignments');
  const enrollmentsCol = db.collection('enrollments');
  const docChunksCol = db.collection('document_chunks');

  // GET /api/playlists
  if (req.method === 'GET') {
    const studentId = url.searchParams.get('student_id') || url.searchParams.get('studentId');
    let playlists = await playlistsCol.find({}).sort({ created_at: -1 }).toArray();
    const [legacyAssignments, modernEnrollments] = await Promise.all([
      assignmentsCol.find({}).toArray(),
      enrollmentsCol.find({}).toArray(),
    ]);

    const mergedAssignmentsMap = new Map();
    for (const a of legacyAssignments) {
      const pid = String(a.playlist_id || a.playlistId || a.courseId || '');
      const sid = String(a.student_id || a.studentId || '');
      if (pid && sid) {
        mergedAssignmentsMap.set(`${pid}::${sid}`, {
          _id: `${pid}_${sid}`,
          id: `${pid}_${sid}`,
          playlist_id: pid,
          student_id: sid,
          assigned_by: a.assigned_by || a.assignedBy || 'teacher',
          assigned_at: a.assigned_at || a.assignedAt || new Date().toISOString(),
        });
      }
    }
    for (const e of modernEnrollments) {
      const pid = String(e.courseId || e.playlist_id || e.playlistId || '');
      const sid = String(e.studentId || e.student_id || '');
      if (pid && sid) {
        mergedAssignmentsMap.set(`${pid}::${sid}`, {
          _id: `${pid}_${sid}`,
          id: `${pid}_${sid}`,
          playlist_id: pid,
          student_id: sid,
          assigned_by: e.assignedBy || e.assigned_by || 'teacher',
          assigned_at: e.assignedAt || e.assigned_at || new Date().toISOString(),
        });
      }
    }
    const assignments = Array.from(mergedAssignmentsMap.values());

    if (studentId) {
      const aliases = getStudentAliasSet(studentId);
      const assignedIds = new Set(
        assignments
          .filter((a) => aliases.has(String(a.student_id || '')))
          .map((a) => String(a.playlist_id || ''))
      );
      playlists = playlists.filter((p) => assignedIds.has(String(p.id || p._id)));
    }

    const playlistIds = playlists.map((p) => String(p.id || p._id));
    const [modules, items] = await Promise.all([
      modulesCol
        .find({ $or: [{ playlistId: { $in: playlistIds } }, { playlist_id: { $in: playlistIds } }] })
        .sort({ orderIndex: 1 })
        .toArray(),
      itemsCol
        .find({ $or: [{ playlist_id: { $in: playlistIds } }, { playlistId: { $in: playlistIds } }] })
        .sort({ order_index: 1 })
        .toArray(),
    ]);
    const itemIds = items.map((it) => String(it.id || it._id));
    const itemChunks = await itemChunksCol
      .find({ playlist_item_id: { $in: itemIds } })
      .toArray();

    return Response.json({
      configured: true,
      playlists,
      modules,
      items,
      itemChunks,
      assignments,
    });
  }

  // POST / PUT / PATCH / DELETE playlist management endpoints
  if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
    // 0. POST /api/playlists/sync (full state reconciliation from client)
    if (subParts.length === 1 && subParts[0] === 'sync') {
      const playlists = Array.isArray(body.playlists) ? body.playlists : [];
      const modules = Array.isArray(body.modules) ? body.modules : [];
      const items = Array.isArray(body.items) ? body.items : [];
      const itemChunks = Array.isArray(body.itemChunks) ? body.itemChunks : [];
      const assignments = Array.isArray(body.assignments) ? body.assignments : [];

      for (const p of playlists) {
        const pid = String(p.id || p._id || '');
        if (!pid) continue;
        await playlistsCol.updateOne({ _id: pid }, { $set: { ...p, _id: pid, id: pid } }, { upsert: true });
      }
      for (const m of modules) {
        const mid = String(m.id || m._id || '');
        if (!mid) continue;
        await modulesCol.updateOne({ _id: mid }, { $set: { ...m, _id: mid, id: mid } }, { upsert: true });
      }
      for (const it of items) {
        const iid = String(it.id || it._id || '');
        if (!iid) continue;
        const pid = String(it.playlist_id || it.playlistId || '');
        await itemsCol.updateOne(
          { _id: iid },
          { $set: { ...it, _id: iid, id: iid, playlist_id: pid, playlistId: pid } },
          { upsert: true }
        );
      }
      const syncedItemIds = items.map((it) => String(it.id || it._id || '')).filter(Boolean);
      const syncedChunkIds = itemChunks
        .map((ch) => String(ch.id || ch._id || `${ch.playlist_item_id}_${ch.chunk_id || ch.chunk_index}`))
        .filter(Boolean);
      if (syncedItemIds.length > 0) {
        await itemChunksCol.deleteMany({
          playlist_item_id: { $in: syncedItemIds },
          ...(syncedChunkIds.length > 0 ? { _id: { $nin: syncedChunkIds } } : {}),
        });
      }
      for (const ch of itemChunks) {
        const cid = String(ch.id || ch._id || `${ch.playlist_item_id}_${ch.chunk_id || ch.chunk_index}`);
        if (!cid) continue;
        await itemChunksCol.updateOne({ _id: cid }, { $set: { ...ch, _id: cid, id: cid } }, { upsert: true });
      }
      for (const a of assignments) {
        const pid = String(a.playlist_id || a.playlistId || a.courseId || '');
        const sid = String(a.student_id || a.studentId || '');
        if (!pid || !sid) continue;
        const aid = `${pid}_${sid}`;
        await assignmentsCol.updateOne(
          { _id: aid },
          {
            $set: {
              _id: aid,
              id: aid,
              playlist_id: pid,
              student_id: sid,
              assigned_by: a.assigned_by || a.assignedBy || 'teacher',
              assigned_at: a.assigned_at || a.assignedAt || new Date().toISOString(),
            },
          },
          { upsert: true }
        );
        await enrollmentsCol.updateOne(
          { studentId: sid, courseId: pid },
          {
            $setOnInsert: {
              id: `asg-${sid}-${pid}-${Date.now()}`,
              studentId: sid,
              courseId: pid,
              courseTitle: playlists.find((pl) => String(pl.id || pl._id) === pid)?.title || 'Course',
              assignedBy: a.assigned_by || a.assignedBy || 'teacher',
              assignedAt: a.assigned_at || a.assignedAt || new Date().toISOString(),
              dueDate: '',
            },
          },
          { upsert: true }
        );
      }
      return Response.json({ configured: true, synced: true });
    }

    // 1. POST /api/playlists
    if (subParts.length === 0) {
      const id = String(body.id || body._id || `pl_${Date.now()}`);
      const doc = {
        _id: id,
        id,
        title: String(body.title || 'Untitled Playlist').trim(),
        description: String(body.description || '').trim(),
        courseCode: String(body.courseCode || '').trim(),
        coverImageUrl: String(body.coverImageUrl || '').trim(),
        created_by: body.created_by || 'teacher',
        created_at: body.created_at || new Date().toISOString(),
      };
      await playlistsCol.updateOne({ _id: id }, { $set: doc }, { upsert: true });
      return Response.json({ configured: true, playlist: doc }, { status: 201 });
    }

    // 1b. POST/PUT /api/playlists/{playlist_id}/update or DELETE /api/playlists/{playlist_id}
    if (subParts.length === 1 && (req.method === 'DELETE' || body?.action === 'delete')) {
      const playlistId = subParts[0];
      const existingItems = await itemsCol
        .find({ $or: [{ playlist_id: playlistId }, { playlistId }] })
        .toArray();
      const itemIds = existingItems.map((it) => String(it.id || it._id));
      await Promise.all([
        playlistsCol.deleteOne({ _id: playlistId }),
        modulesCol.deleteMany({ $or: [{ playlistId }, { playlist_id: playlistId }] }),
        itemsCol.deleteMany({ $or: [{ playlist_id: playlistId }, { playlistId }] }),
        itemChunksCol.deleteMany({ playlist_item_id: { $in: itemIds } }),
        assignmentsCol.deleteMany({ playlist_id: playlistId }),
        enrollmentsCol.deleteMany({ courseId: playlistId }),
        db.collection('private_course_rosters').deleteOne({ _id: playlistId }),
      ]);
      return Response.json({ configured: true, deletedPlaylistId: playlistId });
    }

    if (subParts.length === 2 && subParts[1] === 'update') {
      const playlistId = subParts[0];
      const patch = {
        ...(body.title !== undefined ? { title: String(body.title).trim() } : {}),
        ...(body.description !== undefined ? { description: String(body.description) } : {}),
        ...(body.courseCode !== undefined ? { courseCode: String(body.courseCode).trim() } : {}),
        ...(body.coverImageUrl !== undefined ? { coverImageUrl: String(body.coverImageUrl).trim() } : {}),
        ...(Array.isArray(body.linkedMaterialIds) ? { linkedMaterialIds: body.linkedMaterialIds } : {}),
      };
      await playlistsCol.updateOne({ _id: playlistId }, { $set: patch }, { upsert: true });
      return Response.json({ configured: true, ok: true });
    }

    // 1c. POST /api/playlists/{playlist_id}/modules (create/update/delete module)
    if (subParts.length === 2 && subParts[1] === 'modules') {
      const playlistId = subParts[0];
      if (body.action === 'delete' && body.moduleId) {
        await Promise.all([
          modulesCol.deleteOne({ _id: body.moduleId }),
          itemsCol.deleteMany({ moduleId: body.moduleId }),
        ]);
        return Response.json({ configured: true, deletedModuleId: body.moduleId });
      }
      const modId = String(body.id || body.moduleId || `mod_${playlistId}_${Date.now()}`);
      const modDoc = {
        _id: modId,
        id: modId,
        playlistId,
        playlist_id: playlistId,
        ...(body.number !== undefined ? { number: String(body.number) } : {}),
        ...(body.title !== undefined ? { title: String(body.title).trim() } : {}),
        ...(body.orderIndex !== undefined ? { orderIndex: Number(body.orderIndex) } : {}),
        ...(body.unlockRule !== undefined ? { unlockRule: body.unlockRule } : {}),
      };
      await modulesCol.updateOne({ _id: modId }, { $set: modDoc }, { upsert: true });
      return Response.json({ configured: true, module: modDoc }, { status: 201 });
    }

    // 2. POST /api/playlists/{playlist_id}/items
    if (subParts.length === 2 && subParts[1] === 'items') {
      const playlistId = subParts[0];
      const itemId = String(body.id || body._id || `item_${Date.now()}`);
      const resolvedUrl = normalizeDriveUrl(body.embedUrl || body.video_url || body.videoUrl || '');
      const itemDoc = {
        _id: itemId,
        id: itemId,
        playlist_id: playlistId,
        playlistId,
        moduleId: body.moduleId || null,
        parent_item_id: body.parent_item_id || null,
        order_index: Number(body.order_index ?? 1),
        code: String(body.code || '1.1'),
        title: String(body.title || 'Untitled Lesson'),
        video_url: resolvedUrl,
        embedUrl: resolvedUrl,
        providerType: body.providerType || 'direct',
        thumbnailUrl: body.thumbnailUrl || '',
        duration: body.duration || body.video_metadata?.duration || '10:00',
        isFreePreview: Boolean(body.isFreePreview),
        video_metadata: body.video_metadata || {
          title: body.title || 'Lesson Video',
          description: body.summary || '',
          tags: [],
          duration: body.duration || '10:00',
        },
        attached_notes: body.attached_notes || body.lectureNotes || '',
        attached_pdf_id: body.attached_pdf_id || '',
        attached_pdf_title: body.attached_pdf_title || '',
        attachedPdfs: Array.isArray(body.attachedPdfs) ? body.attachedPdfs : [],
        transcriptText: body.transcriptText || '',
        subtitlesVtt: body.subtitlesVtt || '',
        transcriptSegments: Array.isArray(body.transcriptSegments) ? body.transcriptSegments : [],
        transcriptionStatus: body.transcriptionStatus || 'idle',
        kind: body.kind || null,
        content_type: body.content_type || body.contentType || (body.kind === 'quiz' ? 'quiz' : 'video'),
        primary_document: body.primary_document || body.primaryDocument || null,
        assets: Array.isArray(body.assets) ? body.assets : [],
        cached_mcqs: Array.isArray(body.cached_mcqs) ? body.cached_mcqs : [],
        created_at: body.created_at || new Date().toISOString(),
      };
      await itemsCol.updateOne({ _id: itemId }, { $set: itemDoc }, { upsert: true });

      const selectedChunks = Array.isArray(body.selected_chunks) ? body.selected_chunks : [];
      if (selectedChunks.length > 0) {
        await itemChunksCol.deleteMany({ playlist_item_id: itemId });
        const chunkLinks = lessonChunkRows(selectedChunks, itemDoc);
        await itemChunksCol.insertMany(chunkLinks);
      }

      return Response.json({ configured: true, item: itemDoc }, { status: 201 });
    }

    // 2b. POST /api/playlists/items/{item_id}/update-video
    if (subParts.length === 3 && subParts[0] === 'items' && subParts[2] === 'update-video') {
      const itemId = subParts[1];
      const normalized = normalizeDriveUrl(body.video_url || '');
      await itemsCol.updateOne(
        { _id: itemId },
        { $set: { video_url: normalized, embedUrl: normalized } }
      );
      return Response.json({ configured: true, video_url: normalized });
    }

    // 2c. POST /api/playlists/items/{item_id}/update or delete
    if (subParts.length === 3 && subParts[0] === 'items' && subParts[2] === 'update') {
      const itemId = subParts[1];
      if (body.action === 'delete') {
        await Promise.all([
          itemsCol.deleteOne({ _id: itemId }),
          itemChunksCol.deleteMany({ playlist_item_id: itemId }),
        ]);
        return Response.json({ configured: true, deletedItemId: itemId });
      }
      const { action: _act, userRole: _role, _id: _dropId, ...patch } = body || {};
      if (patch.video_url !== undefined || patch.embedUrl !== undefined) {
        const norm = normalizeDriveUrl(patch.embedUrl ?? patch.video_url);
        patch.video_url = norm;
        patch.embedUrl = norm;
      }
      await itemsCol.updateOne({ _id: itemId }, { $set: patch }, { upsert: true });
      if (Array.isArray(body.attachedChunks)) {
        await itemChunksCol.deleteMany({ playlist_item_id: itemId });
        if (body.attachedChunks.length > 0) {
          const lesson = await itemsCol.findOne({ _id: itemId });
          await itemChunksCol.insertMany(lessonChunkRows(body.attachedChunks, lesson));
        }
      }
      return Response.json({ configured: true, ok: true });
    }

    // 3. POST /api/playlists/{playlist_id}/assign
    if (subParts.length === 2 && subParts[1] === 'assign') {
      const playlistId = subParts[0];
      const studentIds = Array.isArray(body.student_ids) ? body.student_ids : [];
      const playlistDoc = await playlistsCol.findOne({ _id: playlistId });
      if (actor) {
        if (!playlistDoc || !Array.isArray(body.student_ids)) {
          return Response.json({ error: 'Course and student IDs required.' }, { status: 400 });
        }
        const assignments = await replaceCourseEnrollment(db, playlistDoc, studentIds, actor);
        return Response.json({ configured: true, assigned: assignments.map((entry) => entry.studentId) });
      }
      await assignmentsCol.deleteMany({ playlist_id: playlistId });
      if (studentIds.length > 0) {
        const now = new Date().toISOString();
        const docs = studentIds.map((sid) => ({
          _id: `${playlistId}_${sid}`,
          id: `${playlistId}_${sid}`,
          playlist_id: playlistId,
          student_id: sid,
          assigned_by: body.assigned_by || 'teacher',
          assigned_at: now,
        }));
        await assignmentsCol.insertMany(docs);
        for (const sid of studentIds) {
          await enrollmentsCol.updateOne(
            { studentId: sid, courseId: playlistId },
            {
              $setOnInsert: {
                id: `asg-${sid}-${playlistId}-${Date.now()}`,
                studentId: sid,
                courseId: playlistId,
                courseTitle: playlistDoc?.title || 'Course',
                assignedBy: body.assigned_by || 'teacher',
                assignedAt: now,
                dueDate: '',
              },
            },
            { upsert: true }
          );
        }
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
      const combinedChunkText = chunkDocs
        .map((c) => `[${c.pageRef}]\n${c.text}`)
        .join('\n\n')
        .slice(0, 12000);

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
