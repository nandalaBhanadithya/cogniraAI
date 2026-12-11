// src/components/__tests__/RbacAuth.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import AuthGateway from '../AuthGateway';
import ProtectedRoute from '../ProtectedRoute';
import AdminOps from '../AdminOps';
import {
  resetAuthStoreForTests,
  signIn,
  createUserWithTempPassword,
  suspendUser,
} from '../../services/authService';

beforeEach(() => {
  resetAuthStoreForTests();
});

afterEach(() => {
  cleanup();
});

describe('RBAC Authentication, Route Isolation & Admin Governance', () => {
  it('auto-assigns role student on public sign-up without a role picker and blocks pending login', async () => {
    const onAuthSuccess = vi.fn();
    render(<AuthGateway onAuthSuccess={onAuthSuccess} enableDemoAutofill={false} />);

    // Self-register as student (no role picker rendered)
    fireEvent.click(screen.getByRole('button', { name: /Request Access/i }));
    expect(screen.queryByText(/Requested Role/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Teacher/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Admin/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Jordan Rivera'), {
      target: { value: 'Jordan Rivera' },
    });
    fireEvent.change(screen.getByPlaceholderText('jordan@university.edu'), {
      target: { value: 'jordan@cognira.ai' },
    });
    fireEvent.change(screen.getByPlaceholderText('Minimum 6 characters'), {
      target: { value: 'Pass1234!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Access Request/i }));

    await waitFor(() => {
      expect(screen.getByText(/Access Request Submitted/i)).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(/student/i);
    });

    // Attempt sign in while pending
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));
    fireEvent.change(screen.getByPlaceholderText('you@cognira.ai'), {
      target: { value: 'jordan@cognira.ai' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), {
      target: { value: 'Pass1234!' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Sign In/i }).pop());

    await waitFor(() => {
      expect(screen.getByText(/Access Pending Admin Approval/i)).toBeInTheDocument();
    });
    expect(onAuthSuccess).not.toHaveBeenCalled();
  }, 10000);

  it('blocks suspended users from entering any dashboard', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');
    await suspendUser('usr-student-alex', 'Academic integrity hold');

    const onAuthSuccess = vi.fn();
    render(<AuthGateway onAuthSuccess={onAuthSuccess} enableDemoAutofill={false} />);

    fireEvent.change(screen.getByPlaceholderText('you@cognira.ai'), {
      target: { value: 'alex.liu@cognira.ai' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), {
      target: { value: 'Student@2026!' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Sign In/i }).pop());

    await waitFor(() => {
      expect(screen.getByText(/Account Suspended — Contact Administrator/i)).toBeInTheDocument();
    });
    expect(onAuthSuccess).not.toHaveBeenCalled();
  }, 10000);

  it('prevents a logged-in student from accessing /teacher or /admin routes', async () => {
    const loginRes = await signIn('alex.liu@cognira.ai', 'Student@2026!');
    expect(loginRes.ok).toBe(true);

    const onRedirect = vi.fn();
    render(
      <ProtectedRoute allowedRoles={['teacher', 'admin']} token={loginRes.token} onRedirect={onRedirect}>
        <div>Restricted Teacher Studio</div>
      </ProtectedRoute>
    );

    expect(screen.queryByText('Restricted Teacher Studio')).not.toBeInTheDocument();
    expect(onRedirect).toHaveBeenCalledWith('/student');
  });

  it('forces users created with a temporary password to reset password on first login', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');
    const created = await createUserWithTempPassword({
      name: 'Maya Patel',
      email: 'maya@cognira.ai',
      role: 'teacher',
      tempPassword: 'TempPass!99',
    });
    expect(created.ok).toBe(true);
    expect(created.user.mustChangePassword).toBe(true);

    const onAuthSuccess = vi.fn();
    render(<AuthGateway onAuthSuccess={onAuthSuccess} enableDemoAutofill={false} />);

    fireEvent.change(screen.getByPlaceholderText('you@cognira.ai'), {
      target: { value: 'maya@cognira.ai' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), {
      target: { value: 'TempPass!99' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Sign In/i }).pop());

    await waitFor(() => {
      expect(screen.getByText(/Create Permanent Password/i)).toBeInTheDocument();
    });
    expect(onAuthSuccess).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), {
      target: { value: 'MayaPerm!2026' },
    });
    fireEvent.change(screen.getByPlaceholderText('Re-enter permanent password'), {
      target: { value: 'MayaPerm!2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Password & Enter Workspace/i }));

    await waitFor(() => {
      expect(onAuthSuccess).toHaveBeenCalledTimes(1);
    });
    expect(onAuthSuccess.mock.calls[0][0].role).toBe('teacher');
    expect(onAuthSuccess.mock.calls[0][0].mustChangePassword).toBe(false);
  });

  it('exposes user governance controls in AdminOps with zero student metric tampering controls', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');
    render(<AdminOps />);

    expect(screen.getByRole('navigation', { name: 'Admin workspace' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create User/i })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'User directory' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Pending Access Requests/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter users by role'), { target: { value: 'teacher' } });
    expect(screen.queryByRole('button', { name: 'Alex Liu' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dr. Aris Thorne' }));
    expect(screen.getByRole('dialog', { name: 'Account for Dr. Aris Thorne' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close account' }));
    fireEvent.click(screen.getByRole('button', { name: /^Approvals/ }));
    expect(screen.getByRole('heading', { name: 'Approvals' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Certificates' }));
    expect(screen.getByText(/student completion and quiz mastery are read-only/i)).toBeInTheDocument();

    // Verify zero sliders or inputs for altering student mastery/growth percentages
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('spinbutton', { name: /student growth|student mastery|student score/i })).not.toBeInTheDocument();
  });
});
