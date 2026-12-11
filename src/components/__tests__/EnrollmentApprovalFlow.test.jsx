import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import CoursesAvailableView from '../student/CoursesAvailableView';
import StudentPlaylistView from '../StudentPlaylistView';
import {
  approveEnrollmentRequest,
  listEnrollmentRequests,
} from '../../services/assignmentService';
import { matchesTeacherCourseOwnership } from '../../services/playlistClient';
import { handleDbGatewayRequest } from '../../../server/sharedDevStore.mjs';

describe('End-to-End Enrollment Approval Flow (Student -> Admin -> Student Reload)', () => {
  const dbPath = path.resolve(process.cwd(), '.cogniraai-shared-db.json');
  let prevDbContent = null;
  let origFetch;

  const seedPlaylistsStore = () => {
    localStorage.setItem(
      'cogniraai_playlists_v1',
      JSON.stringify({
        playlists: [
          {
            id: 'pl-os-2026',
            title: 'Operating Systems',
            teacherId: 'usr-teacher-aris',
            teacherName: 'Dr. Aris Thorne',
            instructorEmail: 'aris.thorne@cognira.ai',
            enrolledStudents: ['usr-student-alex'],
            enrolledIds: ['usr-student-alex'],
          },
          {
            id: 'pl-dsa-2026',
            title: 'DSA',
            teacherId: 'usr-teacher-adithya',
            teacherName: 'Adithya',
            instructorEmail: 'mluffyzoro007@gmail.com',
            enrolledStudents: ['usr-student-alex'],
            enrolledIds: ['usr-student-alex'],
          },
        ],
        modules: [],
        items: [],
        itemChunks: [],
        assignments: [
          {
            id: 'pl-os-2026_usr-student-alex',
            playlist_id: 'pl-os-2026',
            student_id: 'usr-student-alex',
            assigned_by: 'Dr. Aris Thorne',
          },
        ],
      })
    );
  };

  beforeEach(() => {
    prevDbContent = fs.existsSync(dbPath) ? fs.readFileSync(dbPath, 'utf8') : null;
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    localStorage.clear();
    sessionStorage.clear();
    seedPlaylistsStore();

    handleDbGatewayRequest({
      action: 'assign_course_students',
      courseId: 'pl-os-2026',
      courseTitle: 'Operating Systems',
      studentIds: ['usr-student-alex'],
      assignedBy: 'Dr. Aris Thorne',
    });

    origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, opts = {}) => {
      if (String(url).includes('/api/db-gateway')) {
        const body = opts?.body ? JSON.parse(opts.body) : {};
        const result = handleDbGatewayRequest(body);
        return {
          ok: result.status >= 200 && result.status < 300,
          status: result.status,
          headers: new Headers({
            'content-type': 'application/json',
            'x-cognira-data-mode': 'shared',
          }),
          json: async () => result.data,
        };
      }
      return {
        ok: false,
        status: 404,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({}),
      };
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = origFetch;
    if (prevDbContent !== null) fs.writeFileSync(dbPath, prevDbContent, 'utf8');
    else if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  });

  it('completes Student Request -> Admin Approve & Assign -> Student Courses Enrolled across reload', async () => {
    // 1. Student (bhanadithyanandala@gmail.com) requests enrollment in Operating Systems from Courses Available
    render(
      <CoursesAvailableView
        studentId="usr-student-bhana"
        studentName="Bhanadithya Nandala"
        studentEmail="BhanadithyaNandala@gmail.com"
      />
    );

    expect(await screen.findByText('Operating Systems')).toBeTruthy();
    const requestBtns = screen.getAllByRole('button', { name: /Request Enrollment/i });
    fireEvent.click(requestBtns[0]);

    await waitFor(() => {
      expect(screen.getAllByText('Awaiting Approval').length).toBeGreaterThanOrEqual(1);
    });

    // Verify request is persisted in shared store with normalized courseId & lowercased studentEmail
    const adminPending = await listEnrollmentRequests({ status: 'requested' });
    const osReq = adminPending.find(
      (r) => r.courseId === 'pl-os-2026' && r.studentEmail === 'bhanadithyanandala@gmail.com'
    );
    expect(osReq).toBeTruthy();

    // Verify Teacher (mluffyzoro007@gmail.com) also sees the request via legacy/reassigned ownership matching
    const teacherPending = adminPending.filter((r) =>
      matchesTeacherCourseOwnership(
        { id: r.courseId, teacherId: 'usr-teacher-aris', instructorEmail: 'aris.thorne@cognira.ai' },
        { id: 'usr-teacher-adithya', email: 'mluffyzoro007@gmail.com', role: 'teacher' }
      )
    );
    expect(teacherPending.some((r) => r.id === osReq.id)).toBe(true);

    // 2. Admin (nandalabhanadithya@gmail.com) clicks Approve & Assign (no "Pending request unavailable" error)
    const approveRes = await approveEnrollmentRequest({
      requestId: osReq.id,
      approvedBy: 'nandalabhanadithya@gmail.com',
      courseId: osReq.courseId,
      studentId: osReq.studentId,
      studentEmail: osReq.studentEmail,
      courseTitle: osReq.courseTitle,
      studentName: osReq.studentName,
    });
    expect(approveRes.ok).toBe(true);
    expect(approveRes.error).toBeUndefined();

    // Pending queue is cleared for both Admin and Teacher
    const pendingAfter = await listEnrollmentRequests({ status: 'requested' });
    expect(pendingAfter.some((r) => r.id === osReq.id)).toBe(false);

    // Roster preserves existing student (usr-student-alex) AND includes usr-student-bhana
    const plStore = JSON.parse(localStorage.getItem('cogniraai_playlists_v1') || '{}');
    const osCourse = (plStore.playlists || []).find((p) => p.id === 'pl-os-2026');
    expect(osCourse.enrolledStudents).toContain('usr-student-alex');
    expect(osCourse.enrolledStudents).toContain('usr-student-bhana');
    expect(osCourse.enrolledIds).toContain('usr-student-bhana');

    // 3. Simulate fresh Student session/reload (clear local caches while shared server DB persists)
    cleanup();
    localStorage.clear();
    seedPlaylistsStore();

    render(
      <>
        <StudentPlaylistView studentId="usr-student-bhana" />
        <CoursesAvailableView
          studentId="usr-student-bhana"
          studentName="Bhanadithya Nandala"
          studentEmail="bhanadithyanandala@gmail.com"
        />
      </>
    );

    // Approved course appears in Courses Enrolled and shows Enrolled / Open Course in Courses Available
    await waitFor(() => {
      expect(screen.getAllByText('Operating Systems').length).toBeGreaterThanOrEqual(2);
    }, { timeout: 10000 });
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Open Course/i }).length).toBeGreaterThanOrEqual(1);
    }, { timeout: 10000 });
  }, 15000);
});
