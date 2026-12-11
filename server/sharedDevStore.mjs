import { documentCourseId, normalizeDocumentChunk } from '../src/utils/documentChunks.js';
// server/sharedDevStore.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { bootstrapAdminRecord } from '../netlify/functions/lib/access.mjs';

const DB_FILE = path.resolve(process.cwd(), '.cogniraai-shared-db.json');
const JWT_SECRET = process.env.JWT_SECRET || 'cogniraai-rbac-hmac-key-2026';
const demoSigningSecret = crypto.randomBytes(32);
const isolatedDemo = () => process.env.LMS_ISOLATED_DEMO_MODE === 'true';
const signingSecret = () => isolatedDemo() ? demoSigningSecret : JWT_SECRET;
let demoDb;

function getSeededUsers() {
  const now = new Date().toISOString();
  return [
    {
      id: 'usr-admin-root',
      name: 'Sarah Jenkins',
      email: 'admin@cognira.ai',
      password: 'Admin@2026!',
      role: 'admin',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
    {
      id: 'usr-student-alex',
      name: 'Alex Liu',
      email: 'alex.liu@cognira.ai',
      password: 'Student@2026!',
      role: 'student',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
    {
      id: 'usr-teacher-aris',
      name: 'Dr. Aris Thorne',
      email: 'aris.thorne@cognira.ai',
      password: 'Teacher@2026!',
      role: 'teacher',
      status: 'active',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: now,
    },
  ];
}

function getSeededAssignments() {
  const now = new Date().toISOString();
  return [
    { id: 'asg-alex-py', studentId: 'usr-student-alex', courseId: 'pl_python_001', courseTitle: 'Python', assignedBy: 'Dr. Aris Thorne', assignedAt: now, dueDate: '' },
    { id: 'asg-alex-dsa', studentId: 'usr-student-alex', courseId: 'pl-dsa-2026', courseTitle: 'DSA', assignedBy: 'Dr. Aris Thorne', assignedAt: now, dueDate: '' },
    { id: 'asg-demo-py', studentId: 'student-alex-liu-2026', courseId: 'pl_python_001', courseTitle: 'Python', assignedBy: 'Dr. Aris Thorne', assignedAt: now, dueDate: '' },
    { id: 'asg-demo-dsa', studentId: 'student-alex-liu-2026', courseId: 'pl-dsa-2026', courseTitle: 'DSA', assignedBy: 'Dr. Aris Thorne', assignedAt: now, dueDate: '' },
  ];
}

function readDb() {
  if (isolatedDemo() && demoDb) return structuredClone(demoDb);
  try {
    if (!isolatedDemo() && fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        return {
          users: parsed.users,
          courseMaterials: parsed.courseMaterials || {},
          videoNotes: parsed.videoNotes || [],
          pdfPageProgress: parsed.pdfPageProgress || {},
          attempts: parsed.attempts || [],
          courseAssignments: Array.isArray(parsed.courseAssignments)
            ? parsed.courseAssignments
            : getSeededAssignments(),
          studentNotifications: Array.isArray(parsed.studentNotifications)
            ? parsed.studentNotifications
            : [],
          notifications: Array.isArray(parsed.notifications)
            ? parsed.notifications
            : Array.isArray(parsed.studentNotifications)
            ? parsed.studentNotifications.map((n) => ({
                ...n,
                recipientId: n.recipientId || n.studentId,
                targetRole: n.targetRole || 'student',
              }))
            : [],
          enrollmentRequests: Array.isArray(parsed.enrollmentRequests)
            ? parsed.enrollmentRequests
            : [],
          broadcasts: Array.isArray(parsed.broadcasts) ? parsed.broadcasts : [],
        };
      }
    }
  } catch {
    // ignore corrupt/missing file and re-seed
  }
  const initial = {
    users: getSeededUsers(),
    videoNotes: [],
    pdfPageProgress: {},
    attempts: [],
    courseAssignments: getSeededAssignments(),
    studentNotifications: [],
    notifications: [],
    enrollmentRequests: [],
    broadcasts: [],
  };
  writeDb(initial);
  return initial;
}

function writeDb(data) {
  if (isolatedDemo()) {
    demoDb = structuredClone(data);
    return;
  }
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password: _pw, passwordHash: _hash, ...safe } = u;
  return safe;
}

function matchesLocalPassword(user, password) {
  return Boolean(user && (user.passwordHash
    ? user.passwordHash === crypto.createHash('sha256').update(password).digest('hex')
    : user.password === password));
}

function signServerJwt(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      status: user.status,
      mustChangePassword: Boolean(user.mustChangePassword),
      iat: nowSec,
      exp: nowSec + 60 * 60 * 8,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', signingSecret()).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function authenticatedAccount(authorization, users) {
  const token = authorization?.match(/^Bearer ([^.]+\.[^.]+\.[^.]+)$/i)?.[1];
  if (!token) return null;
  const [header, payload, signature] = token.split('.');
  if (!/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
  const expected = crypto.createHmac('sha256', signingSecret()).update(`${header}.${payload}`).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000) return null;
    return users.find((user) => user.id === claims.sub &&
      String(user.email).trim().toLowerCase() === String(claims.email).trim().toLowerCase() &&
      user.status === 'active' && !user.mustChangePassword) || null;
  } catch {
    return null;
  }
}

function authenticatedAdmin(authorization, users) {
  const user = authenticatedAccount(authorization, users);
  return ['admin', 'co_admin'].includes(user?.role) ? user : null;
}

export function handleAuthRequest(body, authorization = '') {
  if (body?.action === 'auth_mode') return { status: 200, data: { ok: true, demoAvailable: true } };
  const db = readDb();
  if (body?.action === 'current_session') {
    const user = authenticatedAccount(authorization, db.users);
    return user ? { status: 200, data: { ok: true, user: sanitizeUser(user) } }
      : { status: 200, data: { configured: false, fallback: true } };
  }
  const { action } = body || {};

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    let user = db.users.find((u) => u.email.toLowerCase() === email);
    const bootstrapEmail = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
    if (!isolatedDemo() && (!user || !matchesLocalPassword(user, String(body.password || '').trim())) &&
        (bootstrapEmail === email || !user) && (process.env.BOOTSTRAP_ADMIN_EMAIL !== undefined || process.env.BOOTSTRAP_ADMIN_PASSWORD !== undefined)) {
      try {
        const bootstrap = bootstrapAdminRecord();
        if (bootstrap?.email === email) {
          if (user && (user.role !== 'admin' || user.status !== 'active')) throw new Error('Bootstrap email belongs to an existing account that is not an active Admin.');
          if (!user) {
            user = bootstrap;
            db.users.push(user);
            writeDb(db);
          } else if (user.id === bootstrap.id && matchesLocalPassword(bootstrap, String(body.password || '').trim()) && (
            user.passwordHash !== bootstrap.passwordHash ||
            user.mustChangePassword ||
            user.name !== bootstrap.name
          )) {
            user.name = bootstrap.name;
            user.passwordHash = bootstrap.passwordHash;
            user.mustChangePassword = false;
            delete user.password;
            writeDb(db);
          }
        }
      } catch (error) {
        return { status: 503, data: { ok: false, error: error.message } };
      }
    }
    const submittedPassword = String(body.password || '');
    if (!matchesLocalPassword(user, submittedPassword) &&
        !(email === bootstrapEmail && matchesLocalPassword(user, submittedPassword.trim()))) {
      return { status: 401, data: { ok: false, error: 'Invalid email or password.' } };
    }
    if (user.status === 'pending') {
      return { status: 403, data: { ok: false, gate: 'pending', user: sanitizeUser(user), error: 'Access Pending Admin Approval.' } };
    }
    if (user.status === 'suspended') {
      return {
        status: 403,
        data: {
          ok: false,
          gate: 'suspended',
          user: sanitizeUser(user),
          error: user.suspensionReason ? `Account Suspended: ${user.suspensionReason}` : 'Account Suspended — Contact Administrator.',
        },
      };
    }
    if (user.mustChangePassword) {
      return { status: 200, data: { ok: false, gate: 'must_change_password', user: sanitizeUser(user) } };
    }
    const token = signServerJwt(user);
    return { status: 200, data: { ok: true, gate: 'active', token, user: sanitizeUser(user) } };
  }

  if (action === 'request_access') {
    const cleanName = String(body.name || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanPassword = String(body.password || '');
    const cleanRole = body.role === 'teacher' ? 'teacher' : 'student';
    if (!cleanName || !cleanEmail || cleanPassword.length < 6) {
      return { status: 400, data: { ok: false, error: 'Please enter full name, valid email, and password (min 6 chars).' } };
    }
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return { status: 409, data: { ok: false, error: 'An account with this email already exists.' } };
    }
    const newUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanEmail,
      password: cleanPassword,
      role: cleanRole,
      status: 'pending',
      mustChangePassword: false,
      suspensionReason: '',
      createdAt: new Date().toISOString(),
    };
    db.users = [newUser, ...db.users];
    const admins = (db.users || []).filter((u) => u.role === 'admin');
    const now = new Date().toISOString();
    const adminNotifs = admins.map((adm) => ({
      id: `notif-reg-${adm.id}-${newUser.id}`,
      recipientId: adm.id,
      targetRole: 'admin',
      title: `New registration request: ${cleanName}`,
      desc: `${cleanEmail} (${cleanRole}) is awaiting admin approval.`,
      time: 'Just now',
      createdAt: now,
      read: false,
      target: { type: 'admin_pending_queue', userId: newUser.id },
    }));
    db.notifications = [...adminNotifs, ...(db.notifications || [])];
    writeDb(db);
    return { status: 201, data: { ok: true, user: sanitizeUser(newUser) } };
  }

  if (action === 'change_temp_password') {
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const idx = db.users.findIndex((u) => u.email.toLowerCase() === cleanEmail);
    if (idx === -1 || !matchesLocalPassword(db.users[idx], String(body.currentTempPassword || ''))) {
      return { status: 401, data: { ok: false, error: 'Invalid credentials for password update.' } };
    }
    const cleanNew = String(body.newPermanentPassword || '');
    if (cleanNew.length < 8) {
      return { status: 400, data: { ok: false, error: 'Permanent password must be at least 8 characters.' } };
    }
    db.users[idx] = { ...db.users[idx], passwordHash: crypto.createHash('sha256').update(cleanNew).digest('hex'), mustChangePassword: false, status: 'active' };
    delete db.users[idx].password;
    writeDb(db);
    const token = signServerJwt(db.users[idx]);
    return { status: 200, data: { ok: true, token, user: sanitizeUser(db.users[idx]) } };
  }

  if (action === 'list_users') {
    return { status: 200, data: { ok: true, users: db.users.map(sanitizeUser) } };
  }

  if (action === 'approve_user') {
    const admin = authenticatedAdmin(authorization, db.users);
    const target = db.users.find((user) => user.id === body.userId && user.status === 'pending');
    if (!admin || !target || (admin.role === 'co_admin' && ['admin', 'co_admin'].includes(target.role))) {
      return { status: 403, data: { ok: false, error: 'No eligible pending account was found.' } };
    }
    db.users = db.users.map((u) => (u.id === body.userId ? { ...u, status: 'active', suspensionReason: '' } : u));
    writeDb(db);
    return { status: 200, data: { ok: true, users: db.users.map(sanitizeUser) } };
  }

  if (action === 'delete_user') {
    const admin = authenticatedAdmin(authorization, db.users);
    if (!admin) return { status: 403, data: { ok: false, error: 'Sign in as an administrator on this local server.' } };
    const target = db.users.find((user) => user.id === body.userId)
      || (typeof body.email === 'string' && db.users.find((user) => user.email.toLowerCase() === body.email.trim().toLowerCase()));
    if (!target) return { status: 404, data: { ok: false, error: 'Account not found in the local database.' } };
    if (target.id === admin.id || getSeededUsers().some((user) => user.id === target.id) ||
        (admin.role === 'co_admin' && ['admin', 'co_admin'].includes(target.role))) {
      return { status: 403, data: { ok: false, error: 'This account cannot be deleted.' } };
    }
    db.users = db.users.filter((user) => user.id !== target.id);
    writeDb(db);
    return { status: 200, data: { ok: true, deletedUserId: body.userId, canonicalUserId: target.id } };
  }

  if (action === 'reject_user') {
    db.users = db.users.filter((u) => u.id !== body.userId || u.status !== 'pending');
    writeDb(db);
    return { status: 200, data: { ok: true, users: db.users.map(sanitizeUser) } };
  }

  if (action === 'create_user_temp') {
    const cleanName = String(body.name || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanRole = ['student', 'teacher', 'admin', 'co_admin'].includes(body.role) ? body.role : 'student';
    const admin = authenticatedAdmin(authorization, db.users);
    if (!admin || (['admin', 'co_admin'].includes(cleanRole) && admin.role !== 'admin')) {
      return { status: 403, data: { ok: false, error: 'An authorized administrator is required.' } };
    }
    const cleanPass = String(body.tempPassword || '').trim();
    if (!cleanName || !cleanEmail || cleanPass.length < 6) {
      return { status: 400, data: { ok: false, error: 'Name, email, and temporary password (min 6 chars) are required.' } };
    }
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return { status: 409, data: { ok: false, error: 'A user with this email already exists.' } };
    }
    const provisioned = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      email: cleanEmail,
      passwordHash: crypto.createHash('sha256').update(cleanPass).digest('hex'),
      role: cleanRole,
      status: 'active',
      mustChangePassword: true,
      suspensionReason: '',
      createdAt: new Date().toISOString(),
    };
    db.users = [provisioned, ...db.users];
    writeDb(db);
    return { status: 201, data: { ok: true, user: sanitizeUser(provisioned), users: db.users.map(sanitizeUser) } };
  }

  if (action === 'promote_user_role') {
    const admin = authenticatedAdmin(authorization, db.users);
    const target = db.users.find((user) => user.id === body.userId && user.status === 'active');
    if (!admin || !target || target.id === admin.id || !['student', 'teacher', 'admin', 'co_admin'].includes(body.role) ||
        (admin.role !== 'admin' && (['admin', 'co_admin'].includes(body.role) || ['admin', 'co_admin'].includes(target.role)))) {
      return { status: 403, data: { ok: false, error: 'This role change is not permitted.' } };
    }
    target.role = body.role;
    writeDb(db);
    return { status: 200, data: { ok: true, user: sanitizeUser(target) } };
  }

  if (action === 'suspend_user') {
    const cleanReason = String(body.reason || '').trim();
    if (!cleanReason) {
      return { status: 400, data: { ok: false, error: 'A suspension reason is required.' } };
    }
    db.users = db.users.map((u) => (u.id === body.userId ? { ...u, status: 'suspended', suspensionReason: cleanReason } : u));
    writeDb(db);
    return { status: 200, data: { ok: true, users: db.users.map(sanitizeUser) } };
  }

  if (action === 'reactivate_user') {
    db.users = db.users.map((u) => (u.id === body.userId ? { ...u, status: 'active', suspensionReason: '' } : u));
    writeDb(db);
    return { status: 200, data: { ok: true, users: db.users.map(sanitizeUser) } };
  }

  return { status: 400, data: { ok: false, error: 'Unsupported auth action' } };
}

export function handleDbGatewayRequest(body, authorization = '') {
  const db = readDb();
  const { action } = body || {};

  if (['save_material', 'list_course_materials', 'get_pdf_by_material'].includes(action)) {
    const actor = authenticatedAccount(authorization, db.users);
    if (!actor) return { status: 401, data: { error: 'Sign in to access course materials.' } };
    const staff = ['teacher', 'admin', 'co_admin'].includes(actor.role);
    const records = db.courseMaterials ||= {};
    if (action === 'save_material') {
      if (!staff) return { status: 403, data: { error: 'Instructor required.' } };
      const material = body.material;
      const courseId = documentCourseId(material);
      const id = material?.id || material?._id;
      if (!courseId || !id) return { status: 400, data: { error: 'Course and document are required.' } };
      const scope = { document_id: id, courseId, moduleId: material.moduleId || null, lectureId: material.lectureId || null };
      const previous = Object.hasOwn(records, id) ? records[id] : null;
      const pdfVault = body.pdfVaultDoc && { ...previous?.pdfVault, ...body.pdfVaultDoc, ...scope,
        chunks: Array.isArray(body.chunks) ? body.chunks.map((chunk, index) => normalizeDocumentChunk(chunk, index, scope)) : previous?.pdfVault?.chunks };
      Object.defineProperty(records, id, { enumerable: true, writable: true, configurable: true,
        value: { material: { ...material, ...scope }, pdfVault: pdfVault || previous?.pdfVault } });
      writeDb(db);
      return { data: { configured: true, ok: true } };
    }
    const ids = new Set(db.courseAssignments.filter((row) => (row.studentId || row.student_id) === actor.id).map(documentCourseId));
    const canRead = (material) => Boolean(material && (staff || ids.has(documentCourseId(material))));
    if (action === 'list_course_materials') {
      const requested = new Set(Array.isArray(body.courseIds) ? body.courseIds : []);
      return { data: { configured: true, materials: Object.values(records).map(({material}) => material)
        .filter((material) => requested.has(documentCourseId(material)) && canRead(material)) } };
    }
    const entry = Object.hasOwn(records, body.materialId) ? records[body.materialId] : null;
    const pdfVault = canRead(entry?.material) ? entry.pdfVault : null;
    return { data: { configured: true, found: Boolean(pdfVault), pdfVault } };
  }

  if (action === 'list_video_notes') {
    const studentId = body.userId || body.studentId || 'student-alex-liu-2026';
    const courseId = body.courseId;
    const lectureId = body.lectureId || body.videoId;
    const notes = db.videoNotes.filter((n) => {
      const nUser = n.userId || n.studentId;
      const nLecture = n.lectureId || n.videoId;
      if (nUser !== studentId) return false;
      if (courseId && n.courseId && n.courseId !== courseId) return false;
      if (lectureId && nLecture !== lectureId) return false;
      return true;
    });
    return { status: 200, data: { ok: true, notes } };
  }

  if (action === 'get_lecture_note') {
    const userId = body.userId || body.studentId || 'student-alex-liu-2026';
    const courseId = body.courseId || 'general';
    const lectureId = body.lectureId || body.videoId || 'general';
    const noteKey = `${userId}::${courseId}::${lectureId}`;
    const note =
      db.videoNotes.find(
        (n) =>
          n.noteKey === noteKey ||
          ((n.userId || n.studentId) === userId &&
            (n.courseId || 'general') === courseId &&
            (n.lectureId || n.videoId) === lectureId)
      ) || null;
    return { status: 200, data: { ok: true, note } };
  }

  if (action === 'save_video_note' || action === 'save_lecture_note') {
    const userId = body.userId || body.studentId || 'student-alex-liu-2026';
    const note = body.note || body;
    const courseId = note.courseId || body.courseId || 'general';
    const lectureId = note.lectureId || note.videoId || body.lectureId || 'general';
    const noteKey = `${userId}::${courseId}::${lectureId}`;
    const now = new Date().toISOString();
    const id =
      action === 'save_lecture_note'
        ? `lnote-${noteKey}`
        : note.id || `vnote-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record = {
      id,
      noteKey,
      userId,
      studentId: userId,
      courseId,
      lectureId,
      videoId: lectureId,
      title: String(note.title || 'Lecture Note').trim() || 'Lecture Note',
      content: String(note.content ?? note.typedText ?? ''),
      strokesJson: Array.isArray(note.strokesJson) ? note.strokesJson : [],
      timestampLabel: note.timestampLabel || '00:00',
      updatedAt: now,
    };
    const idx = db.videoNotes.findIndex(
      (n) => n.id === id || (action === 'save_lecture_note' && n.noteKey === noteKey)
    );
    if (idx >= 0) db.videoNotes[idx] = record;
    else db.videoNotes = [record, ...db.videoNotes];
    writeDb(db);
    return { status: 200, data: { ok: true, note: record } };
  }

  if (action === 'delete_video_note') {
    db.videoNotes = db.videoNotes.filter((n) => n.id !== body.noteId);
    writeDb(db);
    return { status: 200, data: { ok: true } };
  }

  if (action === 'get_pdf_page_progress') {
    const studentId = body.studentId || 'student-alex-liu-2026';
    const pdfId = body.pdfId;
    const key = `${studentId}::${pdfId}`;
    const entry = db.pdfPageProgress[key] || { readPages: [], totalPages: body.totalPages || 1 };
    return { status: 200, data: { ok: true, progress: entry } };
  }

  if (action === 'save_pdf_page_progress') {
    const studentId = body.studentId || 'student-alex-liu-2026';
    const pdfId = body.pdfId;
    const key = `${studentId}::${pdfId}`;
    const existing = db.pdfPageProgress[key] || { readPages: [], totalPages: body.totalPages || 1 };
    const pageSet = new Set(existing.readPages || []);
    if (body.pageNumber) pageSet.add(Number(body.pageNumber));
    const totalPages = Math.max(Number(body.totalPages || existing.totalPages || 1), pageSet.size);
    const updated = {
      readPages: Array.from(pageSet).sort((a, b) => a - b),
      totalPages,
      updatedAt: new Date().toISOString(),
    };
    db.pdfPageProgress[key] = updated;
    writeDb(db);
    return { status: 200, data: { ok: true, progress: updated } };
  }

  if (action === 'list_course_assignments' || action === 'get_enrollments') {
    let list = db.courseAssignments || [];
    if (body.courseId) {
      list = list.filter((a) => a.courseId === body.courseId);
    }
    if (body.studentId) {
      list = list.filter((a) => a.studentId === body.studentId);
    }
    const requests = (db.enrollmentRequests || []).filter(
      (r) =>
        (!body.courseId || r.courseId === body.courseId) &&
        (!body.studentId || r.studentId === body.studentId) &&
        (!body.status || r.status === body.status)
    );
    return { status: 200, data: { ok: true, assignments: list, enrollments: list, requests } };
  }

  if (action === 'assign_course_students') {
    const courseId = String(body.courseId || '').trim();
    const courseTitle = String(body.courseTitle || 'Course').trim();
    const assignedBy = String(body.assignedBy || 'Dr. Aris Thorne').trim();
    const dueDate = String(body.dueDate || '').trim();
    const studentIds = Array.isArray(body.studentIds) ? body.studentIds : [];
    const now = new Date().toISOString();

    const current = db.courseAssignments || [];
    const createdNotifications = [];

    for (const sid of studentIds) {
      const already = current.some((a) => a.studentId === sid && a.courseId === courseId);
      if (!already) {
        current.unshift({
          id: `asg-${sid}-${courseId}-${Date.now()}`,
          studentId: sid,
          courseId,
          courseTitle,
          assignedBy,
          assignedAt: now,
          dueDate,
        });
        const notif = {
          id: `notif-${sid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recipientId: sid,
          studentId: sid,
          targetRole: 'student',
          title: `New Course Assigned: ${courseTitle}`,
          desc: `Assigned by ${assignedBy}. Click to launch Course Theater.`,
          time: 'Just now',
          createdAt: now,
          read: false,
          target: { type: 'course', courseId },
          targetTab: 'playlists',
          courseId,
        };
        createdNotifications.push(notif);
      }
    }

    db.courseAssignments = current;
    db.notifications = [...createdNotifications, ...(db.notifications || [])];
    db.studentNotifications = [...createdNotifications, ...(db.studentNotifications || [])];
    writeDb(db);
    return {
      status: 200,
      data: {
        ok: true,
        assignments: current.filter((a) => !courseId || a.courseId === courseId),
        notificationsCreated: createdNotifications.length,
      },
    };
  }

  if (action === 'unassign_course_student') {
    const courseId = String(body.courseId || '').trim();
    const studentId = String(body.studentId || '').trim();
    db.courseAssignments = (db.courseAssignments || []).filter(
      (a) => !(a.courseId === courseId && a.studentId === studentId)
    );
    writeDb(db);
    return {
      status: 200,
      data: {
        ok: true,
        assignments: db.courseAssignments.filter((a) => !courseId || a.courseId === courseId),
      },
    };
  }

  if (action === 'list_broadcasts') {
    const userId = String(body.userId || body.studentId || '').trim();
    const broadcasts = Array.isArray(db.broadcasts) ? db.broadcasts : [];
    const activeBanner =
      broadcasts.find(
        (b) => b.active && (!userId || !(Array.isArray(b.dismissedBy) && b.dismissedBy.includes(userId)))
      ) || null;
    return { status: 200, data: { ok: true, configured: true, activeBanner, broadcasts } };
  }

  if (action === 'publish_broadcast') {
    const cleanMsg = String(body.message || '').trim();
    if (!cleanMsg) return { status: 400, data: { ok: false, error: 'Broadcast message is required.' } };
    const now = new Date().toISOString();
    const id = String(body.id || `bc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    const doc = {
      id,
      message: cleanMsg,
      tone: body.tone || 'info',
      active: true,
      updatedBy: body.updatedBy || 'Admin',
      updatedAt: body.updatedAt || now,
      dismissedBy: [],
    };
    db.broadcasts = [doc, ...(db.broadcasts || []).map((b) => ({ ...b, active: false }))];
    const notif = {
      id: `notif-${id}`,
      broadcastId: id,
      type: 'broadcast',
      targetRole: 'all',
      recipientId: '',
      title: 'Broadcast Announcement',
      message: cleanMsg,
      tone: doc.tone,
      updatedBy: doc.updatedBy,
      createdAt: doc.updatedAt,
      readBy: [],
      deletedBy: [],
    };
    db.notifications = [notif, ...(db.notifications || [])];
    writeDb(db);
    return { status: 200, data: { ok: true, configured: true, banner: doc } };
  }

  if (action === 'clear_broadcast') {
    db.broadcasts = (db.broadcasts || []).map((b) => ({ ...b, active: false }));
    writeDb(db);
    return { status: 200, data: { ok: true, configured: true } };
  }

  if (action === 'dismiss_broadcast') {
    const userId = String(body.userId || body.studentId || '').trim();
    const broadcastId = String(body.broadcastId || '').trim();
    if (!userId) return { status: 400, data: { ok: false, error: 'userId is required.' } };
    let matched = null;
    db.broadcasts = (db.broadcasts || []).map((b) => {
      if ((broadcastId && b.id === broadcastId) || (!broadcastId && b.active)) {
        matched = b;
        const dismissedBy = Array.isArray(b.dismissedBy) ? [...new Set([...b.dismissedBy, userId])] : [userId];
        return { ...b, dismissedBy };
      }
      return b;
    });
    if (matched) {
      const notifId = `notif-${matched.id}`;
      const exists = (db.notifications || []).some((n) => n.id === notifId);
      if (!exists) {
        db.notifications = [
          {
            id: notifId,
            broadcastId: matched.id,
            type: 'broadcast',
            targetRole: 'all',
            recipientId: '',
            title: 'Broadcast Announcement',
            message: matched.message,
            tone: matched.tone || 'info',
            updatedBy: matched.updatedBy || 'Admin',
            createdAt: matched.updatedAt || new Date().toISOString(),
            readBy: [userId],
            deletedBy: [],
          },
          ...(db.notifications || []),
        ];
      } else {
        db.notifications = (db.notifications || []).map((n) =>
          n.id === notifId ? { ...n, readBy: [...new Set([...(n.readBy || []), userId])] } : n
        );
      }
    }
    writeDb(db);
    return { status: 200, data: { ok: true, configured: true } };
  }

  if (action === 'list_notifications' || action === 'list_student_notifications') {
    const userId = body.userId || body.studentId;
    const role = action === 'list_student_notifications' ? 'student' : body.role;
    const source = db.notifications || db.studentNotifications || [];
    const list = source
      .filter((n) => {
        if (userId && Array.isArray(n.deletedBy) && n.deletedBy.includes(userId)) return false;
        const nRole = n.targetRole || 'student';
        if (nRole === 'all') return true;
        const recip = n.recipientId || n.studentId;
        if (userId && recip && recip !== userId) return false;
        if (role && nRole !== role) return false;
        return true;
      })
      .map((n) => ({
        ...n,
        read: Boolean(n.read || (userId && Array.isArray(n.readBy) && n.readBy.includes(userId))),
      }));
    return { status: 200, data: { ok: true, notifications: list } };
  }

  if (action === 'mark_notifications_read' || action === 'mark_student_notifications_read') {
    const userId = body.userId || body.studentId;
    const role = action === 'mark_student_notifications_read' ? 'student' : body.role;
    const notifId = body.notificationId;
    const markMatch = (n) => {
      const nRole = n.targetRole || 'student';
      if (nRole === 'all') {
        if (notifId && n.id !== notifId) return n;
        return userId ? { ...n, readBy: [...new Set([...(n.readBy || []), userId])] } : n;
      }
      const recip = n.recipientId || n.studentId;
      if (userId && recip !== userId) return n;
      if (role && nRole !== role) return n;
      if (notifId && n.id !== notifId) return n;
      return { ...n, read: true };
    };
    db.notifications = (db.notifications || []).map(markMatch);
    db.studentNotifications = (db.studentNotifications || []).map(markMatch);
    writeDb(db);
    return { status: 200, data: { ok: true } };
  }

  if (action === 'delete_notifications') {
    const userId = body.userId || body.studentId;
    const role = body.role;
    const notifId = body.notificationId;
    const updateAll = (list) =>
      (list || [])
        .map((n) => {
          const nRole = n.targetRole || 'student';
          if (nRole === 'all') {
            if (!userId) return n;
            const isRead = Array.isArray(n.readBy) && n.readBy.includes(userId);
            if ((notifId && n.id === notifId) || (!notifId && isRead)) {
              return { ...n, deletedBy: [...new Set([...(n.deletedBy || []), userId])] };
            }
            return n;
          }
          return n;
        })
        .filter((n) => {
          const nRole = n.targetRole || 'student';
          if (nRole === 'all') return true;
          const recip = n.recipientId || n.studentId;
          const matchesUser = !userId || recip === userId;
          const matchesRole = !role || nRole === role;
          if (!matchesUser || !matchesRole) return true;
          if (notifId) return n.id !== notifId;
          return !n.read;
        });
    db.notifications = updateAll(db.notifications);
    db.studentNotifications = updateAll(db.studentNotifications);
    writeDb(db);
    return { status: 200, data: { ok: true } };
  }

  if (action === 'save_enrollment_request' || action === 'request_course_enrollment') {
    const studentId = String(body.studentId || '').trim();
    const studentName = String(body.studentName || 'Student').trim();
    const studentEmail = String(body.studentEmail || '').trim().toLowerCase();
    const courses = Array.isArray(body.courses) ? body.courses : [];
    const now = new Date().toISOString();
    const existing = db.enrollmentRequests || [];

    for (const c of courses) {
      const cId = String(c?.id || c?._id || '').trim();
      if (!cId) continue;
      const already = existing.some(
        (r) => r.studentId === studentId && r.courseId === cId && r.status === 'requested'
      );
      if (!already) {
        const reqRecord = {
          id: `enr-${studentId}-${cId}-${Date.now()}`,
          studentId,
          studentName,
          studentEmail,
          courseId: cId,
          courseTitle: c?.title || 'Course',
          status: 'requested',
          requestedAt: now,
        };
        existing.unshift(reqRecord);

        const teachers = (db.users || []).filter((u) => u.role === 'teacher');
        const targetTeacherIds = c?.teacherId
          ? [c.teacherId]
          : teachers.map((t) => t.id);
        const teacherNotifs = targetTeacherIds.map((tId) => ({
          id: `notif-enr-${tId}-${cId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          recipientId: tId,
          targetRole: 'teacher',
          title: `${studentName} requested enrollment in ${c?.title || 'Course'}`,
          desc: 'Review and approve this student enrollment request.',
          time: 'Just now',
          createdAt: now,
          read: false,
          target: { type: 'enrollment_requests', courseId: cId, requestId: reqRecord.id },
        }));
        db.notifications = [...teacherNotifs, ...(db.notifications || [])];
      }
    }
    db.enrollmentRequests = existing;
    writeDb(db);
    return {
      status: 200,
      data: {
        ok: true,
        requests: existing.filter((r) => !studentId || r.studentId === studentId),
      },
    };
  }

  if (action === 'reassign_course_teacher') {
    const courseId = String(body.courseId || '').trim();
    const teacherId = String(body.teacherId || '').trim();
    const teacherName = String(body.teacherName || '').trim();
    const instructorEmail = String(body.instructorEmail || '').trim().toLowerCase();
    if (!courseId || !teacherId) {
      return { status: 400, data: { ok: false, error: 'courseId and teacherId are required.' } };
    }
    db.enrollmentRequests = (db.enrollmentRequests || []).map((r) =>
      r.courseId === courseId && r.status === 'requested'
        ? { ...r, teacherId, teacherName, instructorEmail }
        : r
    );
    writeDb(db);
    return { status: 200, data: { ok: true, courseId, teacherId, teacherName, instructorEmail } };
  }

  if (action === 'list_enrollment_requests') {
    let list = db.enrollmentRequests || [];
    if (body.studentId) list = list.filter((r) => r.studentId === body.studentId);
    if (body.status) list = list.filter((r) => r.status === body.status);
    return { status: 200, data: { ok: true, requests: list } };
  }

  if (action === 'resolve_enrollment_request' || action === 'approve_enrollment_request') {
    const requestId = String(body.requestId || '').trim();
    const reqCourseId = String(body.courseId || '').trim();
    const reqStudentId = String(body.studentId || '').trim();
    const reqStudentEmail = String(body.studentEmail || '').trim().toLowerCase();
    const nextStatus = action === 'approve_enrollment_request' ? 'approved' : String(body.status || 'approved');
    const approvedBy = String(body.approvedBy || 'Instructor').trim();
    const resolvedByRole = String(body.resolvedByRole || 'teacher').trim();
    const resolvedByEmail = String(body.resolvedByEmail || '').trim().toLowerCase();
    const now = new Date().toISOString();

    const existingReq = (db.enrollmentRequests || []).find(
      (r) =>
        (requestId && r.id === requestId) ||
        (reqCourseId && reqStudentId && r.courseId === reqCourseId && r.studentId === reqStudentId) ||
        (reqCourseId && reqStudentEmail && r.courseId === reqCourseId && String(r.studentEmail || '').trim().toLowerCase() === reqStudentEmail)
    );
    if (!existingReq) return { status: 404, data: { managedEnrollment: true, ok: false, error: 'Pending request unavailable.' } };
    if (existingReq.status !== 'requested') {
      return {
        status: 200,
        data: {
          ok: true,
          alreadyResolved: true,
          requests: db.enrollmentRequests,
          assignments: db.courseAssignments || [],
        },
      };
    }
    let targetReq = null;
    db.enrollmentRequests = (db.enrollmentRequests || []).map((r) => {
      if (r.id === existingReq.id) {
        targetReq = {
          ...r,
          status: nextStatus,
          approvedBy,
          approvedByRole: resolvedByRole,
          approvedAt: now,
          resolvedBy: approvedBy,
          resolvedByRole,
          resolvedByEmail,
          resolvedAt: now,
        };
        return targetReq;
      }
      return r;
    });
    if (targetReq && nextStatus === 'approved') {
      const currentAsg = db.courseAssignments || [];
      if (!currentAsg.some((a) => a.studentId === targetReq.studentId && a.courseId === targetReq.courseId)) {
        currentAsg.unshift({
          id: `asg-${targetReq.studentId}-${targetReq.courseId}-${Date.now()}`,
          studentId: targetReq.studentId,
          studentEmail: String(targetReq.studentEmail || '').trim().toLowerCase(),
          courseId: targetReq.courseId,
          courseTitle: targetReq.courseTitle,
          assignedBy: approvedBy,
          assignedAt: now,
          dueDate: '',
        });
        db.courseAssignments = currentAsg;
      }
      const approvalNotif = {
        id: `notif-${targetReq.studentId}-${Date.now()}`,
        recipientId: targetReq.studentId,
        studentId: targetReq.studentId,
        targetRole: 'student',
        title: `Enrollment Approved: ${targetReq.courseTitle}`,
        desc: `Approved by ${approvedBy}. Click to open Course Theater.`,
        time: 'Just now',
        createdAt: now,
        read: false,
        target: { type: 'course', courseId: targetReq.courseId },
        courseId: targetReq.courseId,
      };
      db.notifications = [approvalNotif, ...(db.notifications || [])];
      db.studentNotifications = [approvalNotif, ...(db.studentNotifications || [])];
    }
    writeDb(db);
    return { status: 200, data: { ok: true, requests: db.enrollmentRequests, assignments: db.courseAssignments || [] } };
  }

  if (action === 'reject_enrollment_request') {
    const requestId = String(body.requestId || '').trim();
    db.enrollmentRequests = (db.enrollmentRequests || []).map((r) =>
      r.id === requestId ? { ...r, status: 'rejected' } : r
    );
    writeDb(db);
    return { status: 200, data: { ok: true, requests: db.enrollmentRequests } };
  }

  if (action === 'update_published_quiz') {
    const overrides = db.publishedQuizOverrides || {};
    const key = body.materialId || body.quizId;
    if (key) {
      overrides[key] = {
        quizId: body.quizId,
        materialId: body.materialId,
        title: body.title,
        description: body.description,
        linkedCourseId: body.linkedCourseId,
        questions: body.questions,
        updatedAt: new Date().toISOString(),
      };
      db.publishedQuizOverrides = overrides;
      writeDb(db);
    }
    return { status: 200, data: { ok: true, override: key ? overrides[key] : null } };
  }

  if (action === 'get_student_completion_metrics') {
    const studentId = body.studentId;
    const pdfEntries = Object.entries(db.pdfPageProgress || {})
      .filter(([k]) => !studentId || k.startsWith(`${studentId}::`))
      .map(([k, v]) => ({ pdfId: k.split('::')[1], ...v }));
    return { status: 200, data: { ok: true, pdfProgress: pdfEntries } };
  }

  return { status: 200, data: { configured: false, fallback: true } };
}
