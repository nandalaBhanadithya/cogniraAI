// src/components/__tests__/TeacherAssignment.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import AssignCourseModal from '../AssignCourseModal';
import TeacherAssignmentHub from '../TeacherAssignmentHub';
import * as assignmentService from '../../services/assignmentService';

beforeEach(() => {
  assignmentService.resetAssignmentStoreForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Teacher Course & PDF Assignment Workflow', () => {
  it('filters AssignCourseModal targets strictly to active students (excluding pending/suspended)', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([
      { id: 'stu-active-1', name: 'Bhanadithya', email: 'bhan@cognira.ai', role: 'student', status: 'active' },
      { id: 'stu-pending-2', name: 'Pending User', email: 'pending@cognira.ai', role: 'student', status: 'pending' },
      { id: 'stu-suspended-3', name: 'Suspended User', email: 'susp@cognira.ai', role: 'student', status: 'suspended' },
      { id: 'tea-4', name: 'Dr. Aris', email: 'aris@cognira.ai', role: 'teacher', status: 'active' },
    ]);

    render(
      <AssignCourseModal
        isOpen={true}
        onClose={vi.fn()}
        courses={[{ id: 'pl-dsa-2026', title: 'DSA' }]}
        initialCourseId="pl-dsa-2026"
        existingAssignments={[]}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Bhanadithya')).toBeInTheDocument();
    });
    expect(screen.queryByText('Pending User')).not.toBeInTheDocument();
    expect(screen.queryByText('Suspended User')).not.toBeInTheDocument();
    expect(screen.queryByText('Dr. Aris')).not.toBeInTheDocument();
  });

  it('persists course assignment and creates an unread student notification', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([
      { id: 'stu-bhan', name: 'Bhanadithya', email: 'bhan@cognira.ai', role: 'student', status: 'active' },
    ]);
    const onAssigned = vi.fn();

    render(
      <AssignCourseModal
        isOpen={true}
        onClose={vi.fn()}
        courses={[{ id: 'pl-dsa-2026', title: 'DSA' }]}
        initialCourseId="pl-dsa-2026"
        existingAssignments={[]}
        assignedBy="Dr. Aris Thorne"
        onAssigned={onAssigned}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Bhanadithya')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Assign \(1\) Student/i }));

    await waitFor(() => {
      expect(onAssigned).toHaveBeenCalledTimes(1);
    });

    const studentAssignments = await assignmentService.listCourseAssignments({ studentId: 'stu-bhan' });
    expect(studentAssignments.some((a) => a.courseId === 'pl-dsa-2026')).toBe(true);

    const notifs = await assignmentService.listStudentNotifications('stu-bhan');
    expect(notifs.length).toBeGreaterThanOrEqual(1);
    expect(notifs[0].title).toContain('New Course Assigned: DSA');
    expect(notifs[0].read).toBe(false);
  });

  it('unassigns a student cleanly and keeps Teacher roster strictly read-only', async () => {
    render(<TeacherAssignmentHub userRole="teacher" />);

    await waitFor(() => {
      expect(screen.getByText('Alex Liu')).toBeInTheDocument();
    });

    // Strict Integrity Guardrail: zero score-editing inputs or sliders
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument();

    // Unassign student
    fireEvent.click(screen.getByRole('button', { name: /Unassign/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Unassign/i }));

    await waitFor(() => {
      expect(screen.queryByText('Alex Liu')).not.toBeInTheDocument();
    });
  });
});
