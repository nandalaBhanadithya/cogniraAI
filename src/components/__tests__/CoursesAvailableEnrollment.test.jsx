import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CoursesAvailableView from '../student/CoursesAvailableView';
import {
  requestCourseEnrollment,
  approveEnrollmentRequest,
  listCourseAssignments,
  listEnrollmentRequests,
} from '../../services/assignmentService';
import {
  matchesTeacherCourseOwnership,
  reassignCourseTeacher,
} from '../../services/playlistClient';

describe('CoursesAvailableView & either-approves enrollment', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'cogniraai_playlists_v1',
      JSON.stringify({
        playlists: [
          {
            id: 'course-ai-101',
            title: 'AI Foundations',
            teacherId: 'usr-teacher-aris',
            teacherName: 'Dr. Aris Thorne',
            description: 'Intro to AI',
          },
          {
            id: 'course-os-201',
            title: 'Operating Systems',
            teacherId: 'usr-teacher-maya',
            teacherName: 'Prof. Maya',
            description: 'OS internals',
          },
        ],
        modules: [],
        items: [],
        itemChunks: [],
        assignments: [],
      })
    );
  });

  it('renders cross-teacher courses, routes enrollment to teacher+admin, and unlocks on either approval', async () => {
    render(
      <CoursesAvailableView
        studentId="usr-student-manas"
        studentName="Manas Viswanauth"
        studentEmail="himanasviswanauth@gmail.com"
      />
    );

    expect(await screen.findByText('AI Foundations')).toBeTruthy();
    expect(screen.getByText('Operating Systems')).toBeTruthy();

    const requestBtns = screen.getAllByRole('button', { name: /Request Enrollment/i });
    expect(requestBtns.length).toBe(2);

    fireEvent.click(requestBtns[0]);

    await waitFor(() => {
      expect(screen.getAllByText('Awaiting Approval').length).toBeGreaterThanOrEqual(1);
    });

    // Verify dual-target routing + either-approves + duplicate guard
    const reqRes = await requestCourseEnrollment({
      studentId: 'usr-student-manas',
      studentName: 'Manas Viswanauth',
      studentEmail: 'himanasviswanauth@gmail.com',
      courses: [
        {
          id: 'course-os-201',
          title: 'Operating Systems',
          teacherId: 'usr-teacher-maya',
          teacherName: 'Prof. Maya',
        },
      ],
    });
    const osReq = reqRes.requests.find((r) => r.courseId === 'course-os-201');
    expect(osReq.routedTo).toEqual(['teacher', 'admin']);
    expect(osReq.teacherId).toBe('usr-teacher-maya');

    const firstApproval = await approveEnrollmentRequest({
      requestId: osReq.id,
      approvedBy: 'Prof. Maya',
    });
    expect(firstApproval.ok).toBe(true);

    const duplicateApproval = await approveEnrollmentRequest({
      requestId: osReq.id,
      approvedBy: 'Admin',
    });
    expect(duplicateApproval.ok).toBe(true);
    expect(duplicateApproval.alreadyResolved).toBe(true);

    const enrolled = await listCourseAssignments({ studentId: 'usr-student-manas' });
    expect(enrolled.some((a) => a.courseId === 'course-os-201')).toBe(true);
  });

  it('unlocks enrollment on Admin approval alone, clears Teacher pending queue, and supports course reassignment', async () => {
    await reassignCourseTeacher({
      courseId: 'course-os-201',
      teacherId: 'usr-teacher-aris',
      teacherName: 'Dr. Aris Thorne',
      instructorEmail: 'aris.thorne@cognira.ai',
      userRole: 'admin',
    });

    const reqRes = await requestCourseEnrollment({
      studentId: 'usr-student-manas',
      studentName: 'Manas Viswanauth',
      studentEmail: 'himanasviswanauth@gmail.com',
      courses: [
        {
          id: 'course-os-201',
          title: 'Operating Systems',
          teacherId: 'usr-teacher-aris',
          instructorEmail: 'aris.thorne@cognira.ai',
        },
      ],
    });
    const req = reqRes.requests.find((r) => r.courseId === 'course-os-201');
    expect(req).toBeTruthy();

    // Admin approves alone
    const adminRes = await approveEnrollmentRequest({
      requestId: req.id,
      approvedBy: 'Primary Admin',
    });
    expect(adminRes.ok).toBe(true);

    // Pending queue is now empty for both Admin and Teacher
    const pendingAfter = await listEnrollmentRequests({ status: 'requested' });
    expect(pendingAfter.some((r) => r.id === req.id)).toBe(false);

    // Student sees course unlocked in enrolled assignments + playlistStore
    const enrolled = await listCourseAssignments({ studentId: 'usr-student-manas' });
    expect(enrolled.some((a) => a.courseId === 'course-os-201')).toBe(true);

    // Provisioned teacher (by ID or lowercased email) owns the reassigned course
    const plStore = JSON.parse(localStorage.getItem('cogniraai_playlists_v1') || '{}');
    const osCourse = (plStore.playlists || []).find((p) => p.id === 'course-os-201');
    expect(
      matchesTeacherCourseOwnership(osCourse, {
        id: 'usr-teacher-aris',
        email: 'ARIS.THORNE@cognira.ai',
        role: 'teacher',
      })
    ).toBe(true);
  });
});
