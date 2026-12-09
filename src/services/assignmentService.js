// src/services/assignmentService.js
import { getSeededUsers, getStoredToken, loadUsersStore } from './authService';

const ENROLLMENTS_CACHE_KEY = 'cognira_enrollments_cache_v1';
const ENROLLMENT_REQUESTS_CACHE_KEY = 'cognira_enrollment_requests_cache_v1';
const PLAYLIST_STORAGE_KEY = 'cogniraai_playlists_v1';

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
    const now = new Date().toISOString();
    store.assignments = (assignmentsList || []).map((a) => ({
      _id: a.id || `${a.courseId}_${a.studentId}`,
      id: a.id || `${a.courseId}_${a.studentId}`,
      playlist_id: a.courseId,
      playlistId: a.courseId,
      student_id: a.studentId,
      studentId: a.studentId,
      assigned_by: a.assignedBy || 'teacher',
      assigned_at: a.assignedAt || now,
    }));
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
  return Array.isArray(cached) ? cached : memoryAssignments;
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
    const res = await fetch('/api/db-gateway', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(getStoredToken() ? { Authorization: `Bearer ${getStoredToken()}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const contentType = res.headers?.get?.('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = await res.json();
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

export async function listCourseAssignments({ courseId = '', studentId = '' } = {}) {
  const res = await callDbGateway({ action: 'get_enrollments', courseId, studentId });
  const serverList = res?.ok ? (res.enrollments || res.assignments) : null;
  const localList = getCurrentAssignmentsList();

  if (Array.isArray(serverList)) {
    const mergedAll =
      !courseId && !studentId
        ? serverList
        : [
            ...serverList,
            ...localList.filter(
              (a) =>
                !serverList.some(
                  (s) =>
                    (s.id && a.id && s.id === a.id) ||
                    (s.courseId === a.courseId && s.studentId === a.studentId)
                )
            ),
          ];
    memoryAssignments = mergedAll;
    writeCachedList(ENROLLMENTS_CACHE_KEY, mergedAll);
    syncPlaylistStoreAssignments(mergedAll);
    return mergedAll.filter(
      (a) =>
        (!courseId || a.courseId === courseId) &&
        matchesStudentFilter(a.studentId, studentId)
    );
  }

  return localList.filter(
    (a) =>
      (!courseId || a.courseId === courseId) &&
      matchesStudentFilter(a.studentId, studentId)
  );
}

export async function assignCourseToStudents({
  courseId,
  courseTitle,
  studentIds = [],
  assignedBy = 'Dr. Aris Thorne',
  dueDate = '',
}) {
  const res = await callDbGateway({
    action: 'assign_course_students',
    courseId,
    courseTitle,
    studentIds,
    assignedBy,
    dueDate,
  });
  if (res?.managedEnrollment && !res.ok) return res;


  const existingAll = getCurrentAssignmentsList();
  const now = new Date().toISOString();
  const createdNotifs = [];
  const nextForCourse = [];

  for (const sid of studentIds) {
    const prev = existingAll.find((a) => a.courseId === courseId && a.studentId === sid);
    nextForCourse.push(
      prev || {
        id: `asg-${sid}-${courseId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        studentId: sid,
        courseId,
        courseTitle,
        assignedBy,
        assignedAt: now,
        dueDate,
      }
    );
    if (!prev) {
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

  const serverAssignments = res?.ok ? (res.assignments || res.enrollments || []) : [];
  const effectiveCourseAssignments =
    serverAssignments.length > 0 ? serverAssignments : nextForCourse;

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
  if (res?.managedEnrollment && !res.ok) return res;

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
  if (res?.managedEnrollment && !res.ok) return res;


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
        id: `enr-${studentId}-${cId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        studentId,
        studentName,
        studentEmail,
        courseId: cId,
        courseTitle: c?.title || 'Course',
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
              !res.requests.some(
                (sr) =>
                  (sr.id && r.id && sr.id === r.id) ||
                  (sr.courseId === r.courseId &&
                    matchesStudentFilter(r.studentId, sr.studentId))
              )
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

export async function approveEnrollmentRequest({ requestId, approvedBy = 'Instructor' }) {
  const res = await callDbGateway({
    action: 'resolve_enrollment_request',
    requestId,
    status: 'approved',
    approvedBy,
  });
  if (res?.managedEnrollment && !res.ok) return res;


  const now = new Date().toISOString();
  let targetReq = null;
  const nextReqs = getCurrentRequestsList().map((r) => {
    if (r.id === requestId) {
      targetReq = { ...r, status: 'approved', approvedBy, approvedAt: now };
      return targetReq;
    }
    return r;
  });

  const mergedReqs =
    res?.ok && Array.isArray(res.requests) ? res.requests : nextReqs;
  memoryEnrollmentRequests = mergedReqs;
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, mergedReqs);

  const existingAsgs = [...getCurrentAssignmentsList()];
  if (targetReq) {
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
  const mergedAsgs = Array.isArray(serverAssignments)
    ? [
        ...serverAssignments,
        ...existingAsgs.filter(
          (a) =>
            !serverAssignments.some(
              (sa) => sa.courseId === a.courseId && sa.studentId === a.studentId
            )
        ),
      ]
    : existingAsgs;

  memoryAssignments = mergedAsgs;
  writeCachedList(ENROLLMENTS_CACHE_KEY, mergedAsgs);
  syncPlaylistStoreAssignments(mergedAsgs);

  return { ok: true, requests: mergedReqs, assignments: mergedAsgs };
}

export async function rejectEnrollmentRequest({ requestId }) {
  const res = await callDbGateway({
    action: 'resolve_enrollment_request',
    requestId,
    status: 'rejected',
  });
  if (res?.managedEnrollment && !res.ok) return res;

  const nextReqs = getCurrentRequestsList().map((r) =>
    r.id === requestId ? { ...r, status: 'rejected' } : r
  );
  const mergedReqs =
    res?.ok && Array.isArray(res.requests) ? res.requests : nextReqs;
  memoryEnrollmentRequests = mergedReqs;
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, mergedReqs);
  return { ok: true, requests: mergedReqs };
}