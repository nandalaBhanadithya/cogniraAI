// src/services/assignmentService.js
import { getCurrentSession, getSeededUsers, getStoredToken, loadUsersStore } from './authService';

const ENROLLMENTS_CACHE_KEY = 'cognira_enrollments_cache_v1';
const ENROLLMENT_REQUESTS_CACHE_KEY = 'cognira_enrollment_requests_cache_v1';
const PLAYLIST_STORAGE_KEY = 'cogniraai_playlists_v1';
const ENROLLMENT_MODE_KEY = 'cognira_enrollment_data_mode';
const enrollmentWritesAndReads = new Set(['assign_course_students', 'unassign_course_student', 'get_enrollments',
  'save_enrollment_request', 'resolve_enrollment_request']);

function expandStudentIds(studentId) {
  const clean = String(studentId || '').trim();
  const set = new Set(clean ? [clean] : []);
  if (clean === 'usr-student-alex' || clean === 'student-alex-liu-2026') {
    set.add('usr-student-alex');
    set.add('student-alex-liu-2026');
  }
  return set;
}

function matchesStudentFilter(recordStudentId, filterStudentId) {
  if (!filterStudentId) return true;
  return expandStudentIds(filterStudentId).has(String(recordStudentId || '').trim());
}

function readCachedList(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedList(key, list) {
  try {
    if (Array.isArray(list)) {
      localStorage.setItem(key, JSON.stringify(list));
    }
  } catch {
    // ignore storage errors
  }
}

function syncPlaylistStoreAssignments(assignmentsList) {
  try {
    const raw = localStorage.getItem(PLAYLIST_STORAGE_KEY);
    if (!raw) return;
    const store = JSON.parse(raw);
    if (!store || typeof store !== 'object') return;
    const assignments = (assignmentsList || []).map((a) => ({
      _id: a.id || `${a.courseId}_${a.studentId}`,
      id: a.id || `${a.courseId}_${a.studentId}`,
      playlist_id: a.courseId,
      playlistId: a.courseId,
      student_id: a.studentId,
      studentId: a.studentId,
      assigned_by: a.assignedBy || 'teacher',
      assigned_at: a.assignedAt || '',
    }));
    if (JSON.stringify(store.assignments || []) === JSON.stringify(assignments)) return;
    store.assignments = assignments;
    localStorage.setItem(PLAYLIST_STORAGE_KEY, JSON.stringify(store));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cognira-playlist-updated'));
    }
  } catch {
    // ignore
  }
}

let memoryAssignments = [
  {
    id: 'asg-alex-py',
    studentId: 'usr-student-alex',
    courseId: 'pl_python_001',
    courseTitle: 'Python',
    assignedBy: 'Dr. Aris Thorne',
    assignedAt: new Date().toISOString(),
    dueDate: '',
  },
  {
    id: 'asg-alex-dsa',
    studentId: 'usr-student-alex',
    courseId: 'pl-dsa-2026',
    courseTitle: 'DSA',
    assignedBy: 'Dr. Aris Thorne',
    assignedAt: new Date().toISOString(),
    dueDate: '',
  },
  {
    id: 'asg-demo-py',
    studentId: 'student-alex-liu-2026',
    courseId: 'pl_python_001',
    courseTitle: 'Python',
    assignedBy: 'Dr. Aris Thorne',
    assignedAt: new Date().toISOString(),
    dueDate: '',
  },
  {
    id: 'asg-demo-dsa',
    studentId: 'student-alex-liu-2026',
    courseId: 'pl-dsa-2026',
    courseTitle: 'DSA',
    assignedBy: 'Dr. Aris Thorne',
    assignedAt: new Date().toISOString(),
    dueDate: '',
  },
];

let memoryNotifications = [];
let memoryEnrollmentRequests = [];

function getCurrentAssignmentsList() {
  const cached = readCachedList(ENROLLMENTS_CACHE_KEY);
  const records = [...(cached || memoryAssignments)];
  try {
    const playlist = JSON.parse(localStorage.getItem(PLAYLIST_STORAGE_KEY) || '{}');
    for (const entry of playlist.assignments || []) {
      const courseId = entry.courseId || entry.playlist_id || entry.playlistId;
      const studentId = entry.studentId || entry.student_id;
      if (!courseId || !studentId || records.some((row) => row.courseId === courseId && matchesStudentFilter(row.studentId, studentId))) continue;
      records.push({ id: entry.id || entry._id, courseId, studentId, assignedBy: entry.assigned_by, assignedAt: entry.assigned_at });
    }
  } catch {
    // Keep the enrollment cache usable when the playlist cache is unreadable.
  }
  return records;
}

function getCurrentRequestsList() {
  const cached = readCachedList(ENROLLMENT_REQUESTS_CACHE_KEY);
  return Array.isArray(cached) ? cached : memoryEnrollmentRequests;
}

export function resetAssignmentStoreForTests() {
  memoryAssignments = [
    {
      id: 'asg-alex-py',
      studentId: 'usr-student-alex',
      courseId: 'pl_python_001',
      courseTitle: 'Python',
      assignedBy: 'Dr. Aris Thorne',
      assignedAt: new Date().toISOString(),
      dueDate: '',
    },
  ];
  memoryNotifications = [];
  memoryEnrollmentRequests = [];
  try {
    localStorage.removeItem(ENROLLMENTS_CACHE_KEY);
    localStorage.removeItem(ENROLLMENT_REQUESTS_CACHE_KEY);
  } catch {
    // ignore
  }
}

async function callDbGateway(payload) {
  try {
    const sessionRole = getCurrentSession()?.role;
    const res = await fetch('/api/db-gateway', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(sessionRole ? { 'x-user-role': sessionRole } : {}),
        ...(getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    const shared = res.headers?.get?.('x-cognira-data-mode') === 'shared';
    if (!contentType.includes('application/json')) return null;
    const data = await res.json();
    if (enrollmentWritesAndReads.has(payload.action) && (shared || data?.managedEnrollment || res.headers?.get?.('x-cognira-data-mode') === 'local')) {
      try { localStorage.setItem(ENROLLMENT_MODE_KEY, shared || data?.managedEnrollment ? 'shared' : 'local'); }
      catch { /* network responses still carry the mode */ }
    }
    if (shared && !data?.ok && enrollmentWritesAndReads.has(payload.action)) {
      return { managedEnrollment: true, ok: false, error: data?.error || 'The shared enrollment service did not confirm this request.' };
    }
    if (data && data.fallback) return null;
    if (!res.ok && !data?.managedEnrollment && data?.ok !== true) return null;
    return data;
  } catch {
    return null;
  }
}

export async function listActiveStudents({ includeDemo = true } = {}) {
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {}),
      },
      body: JSON.stringify({ action: 'list_users' }),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (data?.ok && Array.isArray(data.users)) {
        return data.users.filter((u) => u.role === 'student' && u.status === 'active');
      }
    }
  } catch {
    // fallback for offline unit tests
  }
  const localUsers = typeof loadUsersStore === 'function' ? loadUsersStore() : getSeededUsers();
  return localUsers
    .filter((u) => u.role === 'student' && u.status === 'active' && (includeDemo || u.id !== 'usr-student-alex'))
    .map(({ password: _pw, passwordHash: _ph, ...safe }) => safe);
}

export async function listCourseAssignments({ courseId = '', studentId = '', requireShared = false } = {}) {
  const res = await callDbGateway({ action: 'get_enrollments', courseId, studentId });
  const serverList = res?.ok ? (res.enrollments || res.assignments) : null;
  const localList = getCurrentAssignmentsList();

  if (Array.isArray(serverList)) {
    const mergedAll = [...serverList, ...localList.filter((entry) =>
      (courseId && entry.courseId !== courseId) ||
      (studentId && !matchesStudentFilter(entry.studentId, studentId)))];
    memoryAssignments = mergedAll;
    writeCachedList(ENROLLMENTS_CACHE_KEY, mergedAll);
    syncPlaylistStoreAssignments(mergedAll);
    return mergedAll.filter(
      (a) =>
        (!courseId || a.courseId === courseId) &&
        matchesStudentFilter(a.studentId, studentId)
    );
  }
  if (requireShared) throw new Error(res?.error || 'Could not refresh the shared roster.');

  return localList.filter(
    (a) =>
      (!courseId || a.courseId === courseId) &&
      matchesStudentFilter(a.studentId, studentId)
  );
}

const sharedWriteFailure = (res) => {
  if (res?.managedEnrollment && !res.ok) return res;
  const host = typeof window === 'undefined' ? '' : window.location.hostname;
  let shared = Boolean(host && !['localhost', '127.0.0.1', '[::1]'].includes(host));
  try { shared ||= localStorage.getItem(ENROLLMENT_MODE_KEY) === 'shared'; } catch { /* use host */ }
  if (!res?.ok && shared) {
    return { ok: false, error: 'The shared database did not confirm this roster change. Refresh the roster before retrying.' };
  }
  return null;
};

export async function assignCourseToStudents({
  courseId,
  courseTitle,
  studentIds = [],
  assignedBy = 'Dr. Aris Thorne',
  dueDate = '',
}) {
  studentIds = [...new Set(studentIds.map((id) => String(id || '').trim()).filter(Boolean))];
  const res = await callDbGateway({
    action: 'assign_course_students',
    courseId,
    courseTitle,
    studentIds,
    assignedBy,
    dueDate,
  });
  const failure = sharedWriteFailure(res);
  if (failure) return failure;


  const existingAll = getCurrentAssignmentsList();
  const now = new Date().toISOString();
  const createdNotifs = [];
  const nextForCourse = existingAll.filter((entry) => entry.courseId === courseId);

  for (const sid of studentIds) {
    const prev = nextForCourse.find((a) => matchesStudentFilter(a.studentId, sid));
    if (!prev) {
      nextForCourse.push({
        id: `asg-${sid}-${courseId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        studentId: sid,
        courseId,
        courseTitle,
        assignedBy,
        assignedAt: now,
        dueDate,
      });
      createdNotifs.push({
        id: `notif-${sid}-${Date.now()}`,
        recipientId: sid,
        studentId: sid,
        targetRole: 'student',
        title: `New Course Assigned: ${courseTitle}`,
        desc: `Assigned by ${assignedBy}. Click to open Course Theater.`,
        time: 'Just now',
        createdAt: now,
        read: false,
        target: { type: 'course', courseId },
        targetTab: 'playlists',
        courseId,
      });
    }
  }

  const serverAssignments = res?.ok ? (res.assignments || res.enrollments) : null;
  const effectiveCourseAssignments = Array.isArray(serverAssignments) ? serverAssignments : nextForCourse;

  const mergedAll = [
    ...effectiveCourseAssignments,
    ...existingAll.filter((a) => a.courseId !== courseId),
  ];
  memoryAssignments = mergedAll;
  writeCachedList(ENROLLMENTS_CACHE_KEY, mergedAll);
  syncPlaylistStoreAssignments(mergedAll);

  if (createdNotifs.length > 0) {
    memoryNotifications = [...createdNotifs, ...memoryNotifications];
  }

  return {
    ok: true,
    syncStatus: res?.ok ? 'synced' : 'local',
    assignments: mergedAll.filter((a) => !courseId || a.courseId === courseId),
    notificationsCreated: createdNotifs.length,
  };
}

export async function unassignCourseStudent({ courseId, studentId }) {
  const res = await callDbGateway({
    action: 'unassign_course_student',
    courseId,
    studentId,
  });
  const failure = sharedWriteFailure(res);
  if (failure) return failure;

  const existingAll = getCurrentAssignmentsList();
  const filteredLocal = existingAll.filter(
    (a) => !(a.courseId === courseId && matchesStudentFilter(a.studentId, studentId))
  );

  const serverAssignments = res?.ok ? (res.assignments || res.enrollments) : null;
  const mergedAll = Array.isArray(serverAssignments)
    ? [
        ...serverAssignments.filter(
          (a) => !(a.courseId === courseId && matchesStudentFilter(a.studentId, studentId))
        ),
        ...existingAll.filter((a) => a.courseId !== courseId),
      ]
    : filteredLocal;

  memoryAssignments = mergedAll;
  writeCachedList(ENROLLMENTS_CACHE_KEY, mergedAll);
  syncPlaylistStoreAssignments(mergedAll);

  return {
    ok: true,
    syncStatus: res?.ok ? 'synced' : 'local',
    assignments: mergedAll.filter((a) => !courseId || a.courseId === courseId),
  };
}

export async function listNotifications(userId, role = 'student') {
  if (!userId || !role) return [];
  const res = await callDbGateway({ action: 'list_notifications', userId, role });
  if (res?.ok && Array.isArray(res.notifications)) {
    return res.notifications;
  }
  return memoryNotifications.filter((n) => {
    const recip = n.recipientId || n.studentId;
    const nRole = n.targetRole || 'student';
    return matchesStudentFilter(recip, userId) && nRole === role;
  });
}

export async function markNotificationsRead(userId, role = 'student', notificationId = null) {
  const res = await callDbGateway({
    action: 'mark_notifications_read',
    userId,
    role,
    notificationId,
  });
  if (res?.ok) return true;
  memoryNotifications = memoryNotifications.map((n) => {
    const recip = n.recipientId || n.studentId;
    const nRole = n.targetRole || 'student';
    if (userId && !matchesStudentFilter(recip, userId)) return n;
    if (role && nRole !== role) return n;
    if (notificationId && n.id !== notificationId) return n;
    return { ...n, read: true };
  });
  return true;
}

export async function deleteNotifications(userId, role = 'student', notificationId = null) {
  const res = await callDbGateway({
    action: 'delete_notifications',
    userId,
    role,
    notificationId,
  });
  if (res?.ok) return true;
  memoryNotifications = memoryNotifications.filter((n) => {
    const recip = n.recipientId || n.studentId;
    const nRole = n.targetRole || 'student';
    const matchesUser = !userId || matchesStudentFilter(recip, userId);
    const matchesRole = !role || nRole === role;
    if (!matchesUser || !matchesRole) return true;
    if (notificationId) return n.id !== notificationId;
    return !n.read;
  });
  return true;
}

export async function listStudentNotifications(studentId) {
  return listNotifications(studentId, 'student');
}

export async function markStudentNotificationsRead(studentId, notificationId = null) {
  return markNotificationsRead(studentId, 'student', notificationId);
}

export async function requestCourseEnrollment({
  studentId,
  studentName = 'Student',
  studentEmail = '',
  courses = [],
}) {
  const res = await callDbGateway({
    action: 'save_enrollment_request',
    studentId,
    studentName,
    studentEmail,
    courses,
  });
  const failure = sharedWriteFailure(res);
  if (failure) return failure;
  if (res?.ok && Array.isArray(res.requests)) {
    const requested = courses.every((course) => res.requests.some((entry) =>
      String(entry.courseId) === String(course.id || course._id) && entry.status === 'requested'));
    if (!requested) return { ok: false, error: 'A new request was not recorded. Refresh to check the current enrollment status.' };
  }


  const existingAll = [...getCurrentRequestsList()];
  const now = new Date().toISOString();

  for (const c of courses) {
    const cId = c?.id || c?._id;
    if (!cId) continue;
    const already = existingAll.some(
      (r) =>
        matchesStudentFilter(r.studentId, studentId) &&
        r.courseId === cId &&
        r.status === 'requested'
    );
    if (!already) {
      existingAll.unshift({
        id: `${cId}_${studentId}`,
        studentId,
        studentName,
        studentEmail: String(studentEmail || '').trim().toLowerCase(),
        courseId: cId,
        courseTitle: c?.title || 'Course',
        teacherId: c?.teacherId || c?.createdBy || c?.ownerId || '',
        teacherName: c?.teacherName || c?.instructor || '',
        routedTo: ['teacher', 'admin'],
        status: 'requested',
        requestedAt: now,
      });
    }
  }

  const mergedAll =
    res?.ok && Array.isArray(res.requests)
      ? [
          ...res.requests,
          ...existingAll.filter(
            (r) =>
              !res.requests.some(
                (sr) =>
                  (sr.id && r.id && sr.id === r.id) ||
                  (sr.courseId === r.courseId &&
                    matchesStudentFilter(r.studentId, sr.studentId))
              )
          ),
        ]
      : existingAll;

  memoryEnrollmentRequests = mergedAll;
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, mergedAll);

  return {
    ok: true,
    requests: mergedAll.filter((r) => matchesStudentFilter(r.studentId, studentId)),
  };
}

export async function listEnrollmentRequests({ studentId = '', status = '' } = {}) {
  const res = await callDbGateway({ action: 'get_enrollments', studentId, status });
  const localList = getCurrentRequestsList();

  const mergedAll =
    res?.ok && Array.isArray(res.requests)
      ? [
          ...res.requests,
          ...localList.filter(
            (r) =>
              (studentId && !matchesStudentFilter(r.studentId, studentId)) && !res.requests.some((sr) => sr.id === r.id)
          ),
        ]
      : localList;

  memoryEnrollmentRequests = mergedAll;
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, mergedAll);

  return mergedAll.filter(
    (r) =>
      matchesStudentFilter(r.studentId, studentId) &&
      (!status || r.status === status)
  );
}

export async function approveEnrollmentRequest({
  requestId,
  approvedBy = 'Instructor',
  courseId = '',
  studentId = '',
  studentEmail = '',
  courseTitle = '',
  studentName = '',
}) {
  const existingLocal = getCurrentRequestsList().find(
    (r) =>
      r.id === requestId ||
      (courseId && studentId && r.courseId === courseId && matchesStudentFilter(r.studentId, studentId))
  );
  const res = await callDbGateway({
    action: 'resolve_enrollment_request',
    requestId,
    status: 'approved',
    approvedBy,
    courseId: courseId || existingLocal?.courseId || '',
    studentId: studentId || existingLocal?.studentId || '',
    studentEmail: String(studentEmail || existingLocal?.studentEmail || '').trim().toLowerCase(),
    courseTitle: courseTitle || existingLocal?.courseTitle || '',
    studentName: studentName || existingLocal?.studentName || '',
  });
  const failure = sharedWriteFailure(res);
  if (failure) return failure;
  if (!res?.ok && !existingLocal) return { ok: false, error: 'Pending request unavailable. Refresh the queue.' };
  if (!res?.ok && existingLocal.status === 'rejected') return { ok: false, error: 'This request was rejected.' };


  const now = new Date().toISOString();
  let targetReq = null;
  const nextReqs = getCurrentRequestsList().map((r) => {
    if (r.id === requestId) {
      targetReq = {
        ...r,
        status: 'approved',
        approvedBy,
        approvedAt: now,
        resolvedBy: approvedBy,
        resolvedAt: now,
      };
      return targetReq;
    }
    return r;
  });

  const mergedReqs =
    res?.ok && Array.isArray(res.requests) ? res.requests : nextReqs;
  if (!targetReq) {
    targetReq = mergedReqs.find((r) => r.id === requestId) || null;
  }
  memoryEnrollmentRequests = mergedReqs;
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, mergedReqs);

  const existingAsgs = [...getCurrentAssignmentsList()];
  if (targetReq && !res?.ok) {
    const idsToEnroll = Array.from(expandStudentIds(targetReq.studentId));
    for (const sid of idsToEnroll) {
      if (!existingAsgs.some((a) => a.studentId === sid && a.courseId === targetReq.courseId)) {
        existingAsgs.unshift({
          id: `asg-${sid}-${targetReq.courseId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          studentId: sid,
          courseId: targetReq.courseId,
          courseTitle: targetReq.courseTitle,
          assignedBy: approvedBy,
          assignedAt: now,
          dueDate: '',
        });
      }
    }
    memoryNotifications = [
      {
        id: `notif-${targetReq.studentId}-${Date.now()}`,
        studentId: targetReq.studentId,
        title: `Enrollment Approved: ${targetReq.courseTitle}`,
        desc: `Approved by ${approvedBy}. Click to open Course Theater.`,
        time: 'Just now',
        createdAt: now,
        read: false,
        target: { type: 'course', courseId: targetReq.courseId },
        courseId: targetReq.courseId,
      },
      ...memoryNotifications,
    ];
  }

  const serverAssignments = res?.ok ? (res.assignments || res.enrollments) : null;
  const mergedAsgs = Array.isArray(serverAssignments) ? serverAssignments : existingAsgs;

  memoryAssignments = mergedAsgs;
  writeCachedList(ENROLLMENTS_CACHE_KEY, mergedAsgs);
  syncPlaylistStoreAssignments(mergedAsgs);
  try {
    if (typeof window !== 'undefined') {
      if (targetReq) {
        const rawPl = localStorage.getItem(PLAYLIST_STORAGE_KEY);
        if (rawPl) {
          const plStore = JSON.parse(rawPl);
          const idsToEnroll = Array.from(expandStudentIds(targetReq.studentId));
          const nextPlaylists = (plStore.playlists || []).map((pl) => {
            const pid = String(pl.id || pl._id || '');
            if (pid !== String(targetReq.courseId || '')) return pl;
            return {
              ...pl,
              enrolledStudents: [...new Set([...(pl.enrolledStudents || []), ...idsToEnroll])],
              enrolledIds: [...new Set([...(pl.enrolledIds || []), ...idsToEnroll])],
            };
          });
          localStorage.setItem(PLAYLIST_STORAGE_KEY, JSON.stringify({ ...plStore, playlists: nextPlaylists }));
        }
      }
      window.dispatchEvent(new Event('cognira-playlist-updated'));
    }
  } catch {
    // ignore storage errors
  }

  return { ok: true, requests: mergedReqs, assignments: mergedAsgs,
    alreadyResolved: Boolean(res?.alreadyResolved || existingLocal?.status === 'approved') };
}

export async function rejectEnrollmentRequest({
  requestId,
  courseId = '',
  studentId = '',
  studentEmail = '',
}) {
  const existingLocal = getCurrentRequestsList().find((r) => r.id === requestId);
  const res = await callDbGateway({
    action: 'resolve_enrollment_request',
    requestId,
    status: 'rejected',
    courseId: courseId || existingLocal?.courseId || '',
    studentId: studentId || existingLocal?.studentId || '',
    studentEmail: String(studentEmail || existingLocal?.studentEmail || '').trim().toLowerCase(),
  });
  const failure = sharedWriteFailure(res);
  if (failure) return failure;

  const nextReqs = getCurrentRequestsList().map((r) =>
    r.id === requestId ? { ...r, status: 'rejected' } : r
  );
  const mergedReqs =
    res?.ok && Array.isArray(res.requests) ? res.requests : nextReqs;
  memoryEnrollmentRequests = mergedReqs;
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, mergedReqs);
  return { ok: true, requests: mergedReqs };
}
