import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('either-approves pipeline: Admin (nandalabhanadithya@gmail.com) or Teacher (mluffyzoro007@gmail.com) unlocks enrollment & clears both queues', async () => {
  const prevCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cognira-either-approves-'));
  const prevSecret = process.env.JWT_SECRET;
  process.chdir(tmpDir);
  process.env.JWT_SECRET = 'cogniraai-e2e-approval-secret-key-32-chars';

  try {
    const { handleAuthRequest, handleDbGatewayRequest } = await import(
      new URL('../server/sharedDevStore.mjs', import.meta.url)
    );
    const { matchesTeacherCourseOwnership } = await import(
      new URL('../src/services/playlistClient.js', import.meta.url)
    );

    // Legacy course owned by aris.thorne@cognira.ai is still accessible to provisioned teacher mluffyzoro007@gmail.com
    const legacyCourse = {
      id: 'pl-os-2026',
      title: 'Operating Systems',
      teacherId: 'usr-teacher-aris',
      instructorEmail: 'aris.thorne@cognira.ai',
    };
    const provisionedTeacher = {
      id: 'usr-teacher-adithya',
      email: 'mluffyzoro007@gmail.com',
      role: 'teacher',
    };
    assert.equal(matchesTeacherCourseOwnership(legacyCourse, provisionedTeacher), true);

    // 1. Student requests enrollment in two courses
    const reqRes = handleDbGatewayRequest({
      action: 'save_enrollment_request',
      studentId: 'usr-student-manas',
      studentName: 'Manas Viswanauth',
      studentEmail: 'himanasviswanauth@gmail.com',
      courses: [
        { id: 'pl-os-2026', title: 'Operating Systems', teacherId: 'usr-teacher-aris' },
        { id: 'pl-dsa-2026', title: 'DSA', teacherId: 'usr-teacher-adithya' },
      ],
    });
    assert.equal(reqRes.status, 200);
    const pendingBoth = handleDbGatewayRequest({ action: 'get_enrollments', status: 'requested' });
    assert.equal(pendingBoth.data.requests.length, 2);

    const osReq = pendingBoth.data.requests.find((r) => r.courseId === 'pl-os-2026');
    const dsaReq = pendingBoth.data.requests.find((r) => r.courseId === 'pl-dsa-2026');

    // 2. Approval by Admin (nandalabhanadithya@gmail.com) alone unlocks OS & clears Teacher queue
    const adminApprove = handleDbGatewayRequest({
      action: 'resolve_enrollment_request',
      requestId: osReq.id,
      status: 'approved',
      approvedBy: 'nandalabhanadithya@gmail.com',
      resolvedByRole: 'admin',
    });
    assert.equal(adminApprove.status, 200);
    assert.equal(adminApprove.data.ok, true);

    const pendingAfterAdmin = handleDbGatewayRequest({ action: 'get_enrollments', status: 'requested' });
    assert.equal(pendingAfterAdmin.data.requests.some((r) => r.id === osReq.id), false);

    // Duplicate teacher approval on same request reconciles cleanly with alreadyResolved: true
    const dupRes = handleDbGatewayRequest({
      action: 'resolve_enrollment_request',
      requestId: osReq.id,
      status: 'approved',
      approvedBy: 'mluffyzoro007@gmail.com',
      resolvedByRole: 'teacher',
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.data.ok, true);
    assert.equal(dupRes.data.alreadyResolved, true);

    // Fallback approval by (courseId, lowercased studentEmail) when client holds a stale local enr-* requestId
    const fallbackApprove = handleDbGatewayRequest({
      action: 'resolve_enrollment_request',
      requestId: 'enr-stale-local-id',
      courseId: 'pl-os-2026',
      courseTitle: 'Operating Systems',
      studentId: 'usr-student-bhana',
      studentName: 'Bhanadithya Nandala',
      studentEmail: 'BHANADITHYANANDALA@gmail.com',
      status: 'approved',
      approvedBy: 'nandalabhanadithya@gmail.com',
      resolvedByRole: 'admin',
    });
    assert.equal(fallbackApprove.status, 200);
    assert.equal(fallbackApprove.data.ok, true);
    assert.equal(
      fallbackApprove.data.assignments.some(
        (a) => a.courseId === 'pl-os-2026' && a.studentId === 'usr-student-bhana'
      ),
      true
    );

    // 3. Approval by Teacher (mluffyzoro007@gmail.com) alone unlocks DSA & clears Admin queue
    const teacherApprove = handleDbGatewayRequest({
      action: 'resolve_enrollment_request',
      requestId: dsaReq.id,
      status: 'approved',
      approvedBy: 'mluffyzoro007@gmail.com',
      resolvedByRole: 'teacher',
    });
    assert.equal(teacherApprove.status, 200);
    assert.equal(teacherApprove.data.ok, true);

    const pendingAfterTeacher = handleDbGatewayRequest({ action: 'get_enrollments', status: 'requested' });
    assert.equal(pendingAfterTeacher.data.requests.length, 0);

    // 4. Student reloads and sees both courses unlocked in enrollments
    const studentEnrolled = handleDbGatewayRequest({
      action: 'get_enrollments',
      studentId: 'usr-student-manas',
    });
    assert.equal(studentEnrolled.data.enrollments.some((e) => e.courseId === 'pl-os-2026'), true);
    assert.equal(studentEnrolled.data.enrollments.some((e) => e.courseId === 'pl-dsa-2026'), true);
  } finally {
    process.chdir(prevCwd);
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
