// server/sharedDevStore.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DB_FILE = path.resolve(process.cwd(), '.cogniraai-shared-db.json');
const JWT_SECRET = process.env.JWT_SECRET || 'cogniraai-rbac-hmac-key-2026';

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
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        return {
          users: parsed.users,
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
  };
  writeDb(initial);
  return initial;
}

function writeDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password: _pw, ...safe } = u;
  return safe;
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
  const sig = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function authenticatedAdmin(authorization, users) {
  const token = authorization?.match(/^Bearer ([^.]+\.[^.]+\.[^.]+)$/i)?.[1];
  if (!token) return null;
  const [header, payload, signature] = token.split('.');
  if (!/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
  const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${payload}`).digest();
  if (!crypto.timingSafeEqual(expected, Buffer.from(signature, 'base64url'))) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000) return null;
    return users.find((user) => user.id === claims.sub && user.email === claims.email &&
      user.status === 'active' && !user.mustChangePassword && ['admin', 'co_admin'].includes(user.role)) || null;
  } catch {
    return null;
  }
}

export function handleAuthRequest(body, authorization = '') {
  const db = readDb();
  const { action } = body || {};

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || user.password !== String(body.password || '')) {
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
    const cleanRole = ['student', 'teacher', 'admin'].includes(body.role) ? body.role : 'student';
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
    if (idx === -1 || db.users[idx].password !== String(body.currentTempPassword || '')) {
      return { status: 401, data: { ok: false, error: 'Invalid credentials for password update.' } };
    }
    const cleanNew = String(body.newPermanentPassword || '');
    if (cleanNew.length < 8) {
      return { status: 400, data: { ok: false, error: 'Permanent password must be at least 8 characters.' } };
    }
    db.users[idx] = { ...db.users[idx], password: cleanNew, mustChangePassword: false, status: 'active' };
    writeDb(db);
    const token = signServerJwt(db.users[idx]);
    return { status: 200, data: { ok: true, token, user: sanitizeUser(db.users[idx]) } };
  }

  if (action === 'list_users') {
    return { status: 200, data: { ok: true, users: db.users.map(sanitizeUser) } };
  }

  if (action === 'approve_user') {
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
    const cleanRole = ['student', 'teacher'].includes(body.role) ? body.role : 'student';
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
      password: cleanPass,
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

export function handleDbGatewayRequest(body) {
  const db = readDb();
  const { action } = body || {};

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

  if (action === 'list_course_assignments') {
    let list = db.courseAssignments || [];
    if (body.courseId) {
      list = list.filter((a) => a.courseId === body.courseId);
    }
    if (body.studentId) {
      list = list.filter((a) => a.studentId === body.studentId);
    }
    return { status: 200, data: { ok: true, assignments: list } };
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

  if (action === 'list_notifications' || action === 'list_student_notifications') {
    const userId = body.userId || body.studentId;
    const role = action === 'list_student_notifications' ? 'student' : body.role;
    const source = db.notifications || db.studentNotifications || [];
    const list = source.filter((n) => {
      const recip = n.recipientId || n.studentId;
      const nRole = n.targetRole || 'student';
      if (userId && recip !== userId) return false;
      if (role && nRole !== role) return false;
      return true;
    });
    return { status: 200, data: { ok: true, notifications: list } };
  }

  if (action === 'mark_notifications_read' || action === 'mark_student_notifications_read') {
    const userId = body.userId || body.studentId;
    const role = action === 'mark_student_notifications_read' ? 'student' : body.role;
    const notifId = body.notificationId;
    const markMatch = (n) => {
      const recip = n.recipientId || n.studentId;
      const nRole = n.targetRole || 'student';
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

  if (action === 'request_course_enrollment') {
    const studentId = String(body.studentId || '').trim();
    const studentName = String(body.studentName || 'Student').trim();
    const studentEmail = String(body.studentEmail || '').trim();
    const courses = Array.isArray(body.courses) ? body.courses : [];
    const now = new Date().toISOString();
    const existing = db.enrollmentRequests || [];

    for (const c of courses) {
      const cId = c?.id || c?._id;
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

  if (action === 'list_enrollment_requests') {
    let list = db.enrollmentRequests || [];
    if (body.studentId) list = list.filter((r) => r.studentId === body.studentId);
    if (body.status) list = list.filter((r) => r.status === body.status);
    return { status: 200, data: { ok: true, requests: list } };
  }

  if (action === 'approve_enrollment_request') {
    const requestId = String(body.requestId || '').trim();
    const approvedBy = String(body.approvedBy || 'Instructor').trim();
    const now = new Date().toISOString();
    let targetReq = null;
    db.enrollmentRequests = (db.enrollmentRequests || []).map((r) => {
      if (r.id === requestId) {
        targetReq = { ...r, status: 'approved' };
        return targetReq;
      }
      return r;
    });
    if (targetReq) {
      const currentAsg = db.courseAssignments || [];
      if (!currentAsg.some((a) => a.studentId === targetReq.studentId && a.courseId === targetReq.courseId)) {
        currentAsg.unshift({
          id: `asg-${targetReq.studentId}-${targetReq.courseId}-${Date.now()}`,
          studentId: targetReq.studentId,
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
    return { status: 200, data: { ok: true, requests: db.enrollmentRequests } };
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
