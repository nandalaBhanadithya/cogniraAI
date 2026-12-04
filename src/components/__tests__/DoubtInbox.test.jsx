import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import DoubtInbox from '../DoubtInbox';
import {
  createUserWithTempPassword,
  listAdminAuditLogs,
  getStudentCodeForUser,
  listAllUsers,
  resetAuthStoreForTests,
  signIn,
} from '../../services/authService';
import {
  isStudentMutedInCourse,
  listAdminAlerts,
  listDoubtThreads,
  listLectureFaqs,
  resetGovernanceStoreForTests,
  sendDoubtMessage,
} from '../../services/governanceService';

describe('Student ID & Per-Thread DoubtInbox Pipeline', () => {
  const playlists = [
    { id: 'course-dsa', title: 'DSA Mastery' },
    { id: 'course-ml', title: 'Machine Learning' },
  ];

  beforeEach(() => {
    resetAuthStoreForTests();
    resetGovernanceStoreForTests();
  });

  it('assigns and persists unique STU-YYYY-XXXX Student IDs for seeded and newly created students', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');
    const users = listAllUsers();
    const alex = users.find((u) => u.id === 'usr-student-alex');
    expect(alex).toBeTruthy();
    expect(alex.studentCode).toBe('STU-2026-1042');
    expect(getStudentCodeForUser('usr-student-alex')).toBe('STU-2026-1042');

    const created = await createUserWithTempPassword({
      name: 'Priya Nair',
      email: 'priya@cognira.test',
      role: 'student',
    });
    expect(created.ok).toBe(true);
    expect(created.user.studentCode).toMatch(/^STU-\d{4}-\d{4}$/);
    expect(created.user.studentCode).not.toBe('STU-2026-1042');
    expect(getStudentCodeForUser(created.user.id)).toBe(created.user.studentCode);
  });

  it('supports independent per-thread unlimited replies, resolution toggle, filtering, and search by STU ID', () => {
    const t1 = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-student-alex',
      studentCode: 'STU-2026-1042',
      studentName: 'Alex Rivera',
      lectureTitle: 'Binary Search Trees',
      text: 'Why is AVL rotation O(1)?',
    });
    const t2 = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-student-maya',
      studentCode: 'STU-2026-2099',
      studentName: 'Maya Chen',
      lectureTitle: 'Dynamic Programming',
      text: 'How do we choose memoization vs tabulation?',
    });

    expect(t1.ok).toBe(true);
    expect(t2.ok).toBe(true);

    render(<DoubtInbox playlists={playlists} activeCourseId="course-dsa" />);

    expect(screen.getByText('STU-2026-1042')).toBeInTheDocument();
    expect(screen.getByText('STU-2026-2099')).toBeInTheDocument();

    // Reply independently to Alex's thread twice (unlimited replies)
    const alexInput = screen.getByLabelText('Reply to Alex Rivera thread');
    fireEvent.change(alexInput, { target: { value: 'Only fixed pointer swaps occur.' } });
    fireEvent.submit(alexInput.closest('form'));

    fireEvent.change(alexInput, { target: { value: 'Let me know if you want a diagram!' } });
    fireEvent.submit(alexInput.closest('form'));

    const threadsAfter = listDoubtThreads({ courseId: 'course-dsa' });
    const alexThread = threadsAfter.find((t) => t.studentId === 'usr-student-alex');
    const mayaThread = threadsAfter.find((t) => t.studentId === 'usr-student-maya');

    expect(alexThread.replies).toHaveLength(2);
    expect(alexThread.status).toBe('answered');
    expect(mayaThread.replies).toHaveLength(0);
    expect(mayaThread.status).toBe('open');

    // Filter by Unanswered -> shows only Maya
    fireEvent.click(screen.getByRole('button', { name: /Unanswered \(1\)/i }));
    expect(screen.queryByText('Alex Rivera')).not.toBeInTheDocument();
    expect(screen.getByText('Maya Chen')).toBeInTheDocument();

    // Switch back to All and search by STU-2026-1042
    fireEvent.click(screen.getByRole('button', { name: /All \(2\)/i }));
    const search = screen.getByPlaceholderText(/Search by STU-ID/i);
    fireEvent.change(search, { target: { value: 'STU-2026-1042' } });
    expect(screen.getByText('Alex Rivera')).toBeInTheDocument();
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument();
  });

  it('strips studentName, studentCode, and email when promoting a doubt thread to Lecture FAQ', () => {
    const res = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-student-alex',
      studentCode: 'STU-2026-1042',
      studentName: 'Alex Rivera',
      lectureId: 'lec-1',
      lectureTitle: 'Graph BFS',
      text: 'I am Alex Rivera (STU-2026-1042, alex@cognira.edu). Why does BFS use a queue?',
    });
    expect(res.ok).toBe(true);

    render(<DoubtInbox playlists={playlists} activeCourseId="course-dsa" />);

    const alexInput = screen.getByLabelText('Reply to Alex Rivera thread');
    fireEvent.change(alexInput, {
      target: { value: 'Great question Alex Rivera STU-2026-1042 — FIFO preserves level order.' },
    });
    fireEvent.submit(alexInput.closest('form'));

    fireEvent.click(screen.getByRole('button', { name: /Promote to Lecture FAQ/i }));
    const editor = screen.getByTestId('promote-faq-editor');
    expect(editor).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Pin Lecture FAQ/i }));

    const faqs = listLectureFaqs({ courseId: 'course-dsa' });
    expect(faqs).toHaveLength(1);
    expect(faqs[0].question).not.toContain('Alex Rivera');
    expect(faqs[0].question).not.toContain('STU-2026-1042');
    expect(faqs[0].question).not.toContain('alex@cognira.edu');
    expect(faqs[0].answer).not.toContain('Alex Rivera');
    expect(faqs[0].answer).not.toContain('STU-2026-1042');
  });

  it('enforces duplicate & rate-limit guards, flags High Activity, mutes students, and reports spam to Admin', async () => {
    const r1 = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-spam-1',
      studentCode: 'STU-2026-9001',
      studentName: 'Spam Bot',
      text: 'Question one?',
    });
    expect(r1.ok).toBe(true);

    // Duplicate within 5 minutes blocked
    const dup = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-spam-1',
      studentCode: 'STU-2026-9001',
      studentName: 'Spam Bot',
      text: 'question one?',
    });
    expect(dup.ok).toBe(false);
    expect(dup.code).toBe('DOUBT_DUPLICATE');

    const r2 = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-spam-1',
      studentCode: 'STU-2026-9001',
      studentName: 'Spam Bot',
      text: 'Question two?',
    });
    const r3 = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-spam-1',
      studentCode: 'STU-2026-9001',
      studentName: 'Spam Bot',
      text: 'Question three?',
    });
    expect(r2.ok).toBe(true);
    expect(r3.ok).toBe(true);

    // 4th post within 10 minutes blocked
    const r4 = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-spam-1',
      studentCode: 'STU-2026-9001',
      studentName: 'Spam Bot',
      text: 'Question four?',
    });
    expect(r4.ok).toBe(false);
    expect(r4.code).toBe('DOUBT_RATE_LIMIT');

    render(<DoubtInbox playlists={playlists} activeCourseId="course-dsa" />);

    // High Activity badge rendered
    const badges = screen.getAllByTestId('high-activity-usr-spam-1');
    expect(badges.length).toBeGreaterThan(0);
    expect(badges[0]).toHaveTextContent('High Activity • 3 posts');

    // Mute student
    const muteBtns = screen.getAllByRole('button', { name: /Mute Student/i });
    fireEvent.click(muteBtns[0]);
    expect(isStudentMutedInCourse({ courseId: 'course-dsa', studentId: 'usr-spam-1' })).toBe(true);

    // Muted student cannot post
    const afterMute = sendDoubtMessage({
      courseId: 'course-dsa',
      studentId: 'usr-spam-1',
      studentCode: 'STU-2026-9001',
      studentName: 'Spam Bot',
      text: 'Can I still post?',
    });
    expect(afterMute.ok).toBe(false);
    expect(afterMute.code).toBe('STUDENT_MUTED');
    expect(afterMute.error).toMatch(/paused by the instructor due to spam/i);

    // Report spam to Admin
    const reportBtns = screen.getAllByRole('button', { name: /Report Spam to Admin/i });
    fireEvent.click(reportBtns[0]);

    await signIn('admin@cognira.ai', 'Admin@2026!');
    const logs = listAdminAuditLogs();
    expect(logs.some((l) => l.action === 'DOUBT_SPAM_REPORTED' && l.targetId === 'usr-spam-1')).toBe(
      true
    );
    const alerts = listAdminAlerts();
    expect(alerts.some((a) => a.type === 'doubt_spam_reported' && a.studentId === 'usr-spam-1')).toBe(
      true
    );
  });
});
