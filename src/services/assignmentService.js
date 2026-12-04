// src/services/assignmentService.js
import { getSeededUsers, getStoredToken, loadUsersStore } from './authService';

const ENROLLMENTS_CACHE_KEY = 'cognira_enrollments_cache_v1';
const ENROLLMENT_REQUESTS_CACHE_KEY = 'cognira_enrollment_requests_cache_v1';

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
    if (!res.ok && data?.ok !== true) return null;
    return data;
  } catch {
    return null;
  }
}

export async function listActiveStudents() {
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
    .filter((u) => u.role === 'student' && u.status === 'active')
    .map(({ password: _pw, passwordHash: _ph, ...safe }) => safe);
}

export async function listCourseAssignments({ courseId = '', studentId = '' } = {}) {
  const res = await callDbGateway({ action: 'get_enrollments', courseId, studentId });
  const serverList = res?.ok ? (res.enrollments || res.assignments) : null;
  if (Array.isArray(serverList)) {
    if (!courseId && !studentId) {
      memoryAssignments = serverList;
      writeCachedList(ENROLLMENTS_CACHE_KEY, serverList);
    }
    return serverList;
  }
  const cached = readCachedList(ENROLLMENTS_CACHE_KEY);
  const source = cached || memoryAssignments;
  return source.filter(
    (a) => (!courseId || a.courseId === courseId) && (!studentId || a.studentId === studentId)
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
  if (res?.ok) {
    const serverAssignments = res.assignments || res.enrollments || [];
    const others = (readCachedList(ENROLLMENTS_CACHE_KEY) || memoryAssignments).filter(
      (a) => a.courseId !== courseId
    );
    const merged = [...serverAssignments, ...others];
    memoryAssignments = merged;
    writeCachedList(ENROLLMENTS_CACHE_KEY, merged);
    return { ...res, assignments: serverAssignments };
  }

  const cached = readCachedList(ENROLLMENTS_CACHE_KEY);
  if (cached) memoryAssignments = cached;

  const now = new Date().toISOString();
  const createdNotifs = [];
  for (const sid of studentIds) {
    if (!memoryAssignments.some((a) => a.studentId === sid && a.courseId === courseId)) {
      memoryAssignments.unshift({
        id: `asg-${sid}-${courseId}-${Date.now()}`,
        studentId: sid,
        courseId,
        courseTitle,
        assignedBy,
        assignedAt: now,
        dueDate,
      });
      const notif = {
        id: `notif-${sid}-${Date.now()}`,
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
      createdNotifs.push(notif);
    }
  }
  writeCachedList(ENROLLMENTS_CACHE_KEY, memoryAssignments);
  memoryNotifications = [...createdNotifs, ...memoryNotifications];
  return {
    ok: true,
    assignments: memoryAssignments.filter((a) => !courseId || a.courseId === courseId),
    notificationsCreated: createdNotifs.length,
  };
}

export async function unassignCourseStudent({ courseId, studentId }) {
  const res = await callDbGateway({
    action: 'unassign_course_student',
    courseId,
    studentId,
  });
  if (res?.ok) {
    const serverAssignments = res.assignments || res.enrollments || [];
    const others = (readCachedList(ENROLLMENTS_CACHE_KEY) || memoryAssignments).filter(
      (a) => a.courseId !== courseId
    );
    const merged = [...serverAssignments, ...others];
    memoryAssignments = merged;
    writeCachedList(ENROLLMENTS_CACHE_KEY, merged);
    return { ...res, assignments: serverAssignments };
  }
  const cached = readCachedList(ENROLLMENTS_CACHE_KEY);
  if (cached) memoryAssignments = cached;
  memoryAssignments = memoryAssignments.filter(
    (a) => !(a.courseId === courseId && a.studentId === studentId)
  );
  writeCachedList(ENROLLMENTS_CACHE_KEY, memoryAssignments);
  return {
    ok: true,
    assignments: memoryAssignments.filter((a) => !courseId || a.courseId === courseId),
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
    return recip === userId && nRole === role;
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
    if (userId && recip !== userId) return n;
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
    const matchesUser = !userId || recip === userId;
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
  if (res?.ok && Array.isArray(res.requests)) {
    const others = (readCachedList(ENROLLMENT_REQUESTS_CACHE_KEY) || memoryEnrollmentRequests).filter(
      (r) => r.studentId !== studentId
    );
    const merged = [...res.requests, ...others];
    memoryEnrollmentRequests = merged;
    writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, merged);
    return res;
  }

  const cached = readCachedList(ENROLLMENT_REQUESTS_CACHE_KEY);
  if (cached) memoryEnrollmentRequests = cached;

  const now = new Date().toISOString();
  for (const c of courses) {
    const cId = c?.id || c?._id;
    if (!cId) continue;
    const already = memoryEnrollmentRequests.some(
      (r) => r.studentId === studentId && r.courseId === cId && r.status === 'requested'
    );
    if (!already) {
      memoryEnrollmentRequests.unshift({
        id: `enr-${studentId}-${cId}-${Date.now()}`,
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
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, memoryEnrollmentRequests);
  return {
    ok: true,
    requests: memoryEnrollmentRequests.filter((r) => !studentId || r.studentId === studentId),
  };
}

export async function listEnrollmentRequests({ studentId = '', status = '' } = {}) {
  const res = await callDbGateway({ action: 'get_enrollments', studentId, status });
  if (res?.ok && Array.isArray(res.requests)) {
    if (!studentId && !status) {
      memoryEnrollmentRequests = res.requests;
      writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, res.requests);
    }
    return res.requests;
  }
  const cached = readCachedList(ENROLLMENT_REQUESTS_CACHE_KEY);
  const source = cached || memoryEnrollmentRequests;
  return source.filter(
    (r) => (!studentId || r.studentId === studentId) && (!status || r.status === status)
  );
}

export async function approveEnrollmentRequest({ requestId, approvedBy = 'Instructor' }) {
  const res = await callDbGateway({
    action: 'resolve_enrollment_request',
    requestId,
    status: 'approved',
    approvedBy,
  });
  if (res?.ok) {
    if (Array.isArray(res.requests)) {
      memoryEnrollmentRequests = res.requests;
      writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, res.requests);
    }
    const serverAssignments = res.assignments || res.enrollments;
    if (Array.isArray(serverAssignments)) {
      memoryAssignments = serverAssignments;
      writeCachedList(ENROLLMENTS_CACHE_KEY, serverAssignments);
    }
    return res;
  }

  const cachedReqs = readCachedList(ENROLLMENT_REQUESTS_CACHE_KEY);
  if (cachedReqs) memoryEnrollmentRequests = cachedReqs;
  const cachedAsgs = readCachedList(ENROLLMENTS_CACHE_KEY);
  if (cachedAsgs) memoryAssignments = cachedAsgs;

  const now = new Date().toISOString();
  let targetReq = null;
  memoryEnrollmentRequests = memoryEnrollmentRequests.map((r) => {
    if (r.id === requestId) {
      targetReq = { ...r, status: 'approved' };
      return targetReq;
    }
    return r;
  });
  if (targetReq) {
    if (!memoryAssignments.some((a) => a.studentId === targetReq.studentId && a.courseId === targetReq.courseId)) {
      memoryAssignments.unshift({
        id: `asg-${targetReq.studentId}-${targetReq.courseId}-${Date.now()}`,
        studentId: targetReq.studentId,
        courseId: targetReq.courseId,
        courseTitle: targetReq.courseTitle,
        assignedBy: approvedBy,
        assignedAt: now,
        dueDate: '',
      });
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
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, memoryEnrollmentRequests);
  writeCachedList(ENROLLMENTS_CACHE_KEY, memoryAssignments);
  return { ok: true, requests: memoryEnrollmentRequests, assignments: memoryAssignments };
}

export async function rejectEnrollmentRequest({ requestId }) {
  const res = await callDbGateway({
    action: 'resolve_enrollment_request',
    requestId,
    status: 'rejected',
  });
  if (res?.ok) {
    if (Array.isArray(res.requests)) {
      memoryEnrollmentRequests = res.requests;
      writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, res.requests);
    }
    return res;
  }
  const cachedReqs = readCachedList(ENROLLMENT_REQUESTS_CACHE_KEY);
  if (cachedReqs) memoryEnrollmentRequests = cachedReqs;
  memoryEnrollmentRequests = memoryEnrollmentRequests.map((r) =>
    r.id === requestId ? { ...r, status: 'rejected' } : r
  );
  writeCachedList(ENROLLMENT_REQUESTS_CACHE_KEY, memoryEnrollmentRequests);
  return { ok: true, requests: memoryEnrollmentRequests };
}
