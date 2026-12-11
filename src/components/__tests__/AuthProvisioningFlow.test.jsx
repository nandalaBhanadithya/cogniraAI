// src/components/__tests__/AuthProvisioningFlow.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import AdminOps from '../AdminOps';
import AuthGateway from '../AuthGateway';
import sendEmailHandler from '../../../netlify/functions/send-email.js';
import {
  resetAuthStoreForTests,
  signIn,
  signOut,
  loadUsersStore,
  resolveAccountByEmail,
} from '../../services/authService';

describe('End-to-End User Provisioning, Password Hashing & Cross-Session Email OTP', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAuthStoreForTests();
    process.env.EMAIL_WEBHOOK_URL = 'https://mock-relay.local/send';
  });

  afterEach(() => {
    delete process.env.EMAIL_WEBHOOK_URL;
    cleanup();
    vi.restoreAllMocks();
  });

  it('Bulk Onboarding -> Password Sign-In -> First-Login Password Reset survives seed hydration without overwrite', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');

    const cloudUsers = [];
    let capturedTempPassword = '';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
      const target = String(url);
      if (target.includes('send-email')) {
        const body = JSON.parse(opts.body);
        const pwMatch = String(body.text || '').match(/Temporary Password:\s*(\S+)/);
        if (pwMatch) capturedTempPassword = pwMatch[1];
        return new Response(JSON.stringify({ ok: true, messageId: 'msg-bulk-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (target.includes('db-gateway')) {
        const body = JSON.parse(opts.body);
        if (body.action === 'upsert_user' && body.user) {
          cloudUsers.push(body.user);
          return new Response(JSON.stringify({ configured: true, saved: true, user: body.user }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (body.action === 'get_users') {
          return new Response(JSON.stringify({ configured: true, users: cloudUsers }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return new Response(JSON.stringify({ configured: false, fallback: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { unmount } = render(<AdminOps />);

    const csv = [
      'name,email,role,courseCode',
      'Bhanadithya Nandala,bhanadithyanandala@gmail.com,STUDENT,DSA101',
    ].join('\n');

    fireEvent.click(screen.getByRole('button', { name: 'Import Users' }));
    const fileInput = document.querySelector('input[type="file"][accept=".csv,.xlsx"]');
    const file = new File([csv], 'onboarding.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: async () => csv });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const provisionBtn = await screen.findByRole('button', {
      name: /Provision 1 Valid User\(s\) & Email Credentials/i,
    });
    fireEvent.click(provisionBtn);

    await waitFor(() => {
      expect(screen.getByText('Delivered')).toBeInTheDocument();
    });

    expect(capturedTempPassword).toHaveLength(12);

    // Verify canonical localStorage ('cognira_users') persistence with normalized role & STU-YYYY-XXXX
    const persistedRaw = JSON.parse(localStorage.getItem('cognira_users') || '[]');
    const persistedUser = persistedRaw.find((u) => u.email === 'bhanadithyanandala@gmail.com');
    expect(persistedUser).toBeTruthy();
    expect(persistedUser.role).toBe('student');
    expect(persistedUser.studentCode).toMatch(/^STU-\d{4}-\d{4}$/);
    expect(persistedUser.mustChangePassword).toBe(true);
    expect(persistedUser.passwordHash).toBeTruthy();
    expect(persistedUser.password).toBeUndefined();

    // Simulate app remount + seed hydration (must merge seeds without wiping provisioned user)
    unmount();
    signOut();
    const hydratedUsers = loadUsersStore();
    expect(hydratedUsers.some((u) => u.email === 'bhanadithyanandala@gmail.com')).toBe(true);
    expect(hydratedUsers.some((u) => u.email === 'admin@cognira.ai')).toBe(true);

    // Sign in via AuthGateway with the exact temporary password
    const onAuthSuccess = vi.fn();
    render(<AuthGateway onAuthSuccess={onAuthSuccess} enableDemoAutofill={false} />);

    fireEvent.change(screen.getByPlaceholderText('you@cognira.ai'), {
      target: { value: '  BhanadithyaNandala@gmail.com ' },
    });
    fireEvent.change(screen.getByPlaceholderText('Enter your password'), {
      target: { value: capturedTempPassword },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /Sign In/i }).pop());

    await waitFor(() => {
      expect(screen.getByText(/Create Permanent Password/i)).toBeInTheDocument();
    });
    expect(onAuthSuccess).not.toHaveBeenCalled();

    // Complete first-login permanent password setup
    fireEvent.change(screen.getByPlaceholderText('At least 8 characters'), {
      target: { value: 'PermanentPass!2026' },
    });
    fireEvent.change(screen.getByPlaceholderText('Re-enter permanent password'), {
      target: { value: 'PermanentPass!2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Password & Enter Workspace/i }));

    await waitFor(() => {
      expect(onAuthSuccess).toHaveBeenCalledTimes(1);
    });
    expect(onAuthSuccess.mock.calls[0][0].email).toBe('bhanadithyanandala@gmail.com');
    expect(onAuthSuccess.mock.calls[0][0].role).toBe('student');
    expect(onAuthSuccess.mock.calls[0][0].mustChangePassword).toBe(false);
  });

  it('Bulk Onboarding -> Cross-Session Email OTP Login (Incognito localStorage cleared) resolves user from cloud', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');

    const cloudUsers = [];
    let deliveredOtpText = '';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
      const target = String(url);
      if (target.includes('mock-relay.local/send')) {
        const body = JSON.parse(opts.body);
        deliveredOtpText = body.text || '';
        return new Response(JSON.stringify({ ok: true, id: 'relay-otp-incognito' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (target.includes('send-email')) {
        const parsed = JSON.parse(opts.body);
        if (parsed.action === 'send_otp' || parsed.action === 'verify_otp') {
          return sendEmailHandler(
            new Request('https://localhost/.netlify/functions/send-email', {
              method: opts.method,
              headers: opts.headers,
              body: opts.body,
            })
          );
        }
        return new Response(JSON.stringify({ ok: true, messageId: 'msg-welcome-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (target.includes('db-gateway')) {
        const body = JSON.parse(opts.body);
        if (body.action === 'upsert_user' && body.user) {
          const idx = cloudUsers.findIndex((u) => u.email === body.user.email);
          if (idx >= 0) cloudUsers[idx] = body.user;
          else cloudUsers.push(body.user);
          return new Response(JSON.stringify({ configured: true, saved: true, user: body.user }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (body.action === 'find_user_by_email') {
          const found = cloudUsers.find((u) => u.email === body.email) || null;
          return new Response(JSON.stringify({ configured: true, user: found }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (body.action === 'get_users') {
          return new Response(JSON.stringify({ configured: true, users: cloudUsers }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return new Response(JSON.stringify({ configured: false, fallback: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { unmount } = render(<AdminOps />);

    const csv = [
      'name,email,role,courseCode',
      'Bhanadithya Nandala,bhanadithyanandala@gmail.com,STUDENT,DSA101',
    ].join('\n');

    fireEvent.click(screen.getByRole('button', { name: 'Import Users' }));
    const fileInput = document.querySelector('input[type="file"][accept=".csv,.xlsx"]');
    const file = new File([csv], 'onboarding.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: async () => csv });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const provisionBtn = await screen.findByRole('button', {
      name: /Provision 1 Valid User\(s\) & Email Credentials/i,
    });
    fireEvent.click(provisionBtn);

    await waitFor(() => {
      expect(screen.getByText('Delivered')).toBeInTheDocument();
    });
    unmount();

    // Simulate fresh Incognito window: wipe localStorage and reset in-memory auth store
    localStorage.clear();
    resetAuthStoreForTests();

    // Verify resolveAccountByEmail fetches provisioned user from cloud sync
    const resolved = await resolveAccountByEmail('bhanadithyanandala@gmail.com');
    expect(resolved).toBeTruthy();
    expect(resolved.email).toBe('bhanadithyanandala@gmail.com');
    expect(resolved.role).toBe('student');

    // Clear localStorage again before testing AuthGateway OTP UI flow directly
    localStorage.clear();
    resetAuthStoreForTests();

    const onAuthSuccess = vi.fn();
    render(<AuthGateway onAuthSuccess={onAuthSuccess} enableDemoAutofill={false} />);

    // Switch to Email OTP mode
    fireEvent.click(screen.getByRole('button', { name: /Email OTP/i }));

    // Unknown email should NOT prefix with "Email delivery failed:"
    fireEvent.change(screen.getByPlaceholderText('you@cognira.ai'), {
      target: { value: 'nonexistent@cognira.ai' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit OTP/i }));
    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(/No account found with that email address/i);
      expect(alert).not.toHaveTextContent(/Email delivery failed:/i);
    });

    // Provisioned email in Incognito resolves from cloud and sends 6-digit OTP
    fireEvent.change(screen.getByPlaceholderText('you@cognira.ai'), {
      target: { value: 'bhanadithyanandala@gmail.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit OTP/i }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('123456')).toBeInTheDocument();
    });

    const otpCode = deliveredOtpText.match(/\b(\d{6})\b/)?.[1];
    expect(otpCode).toMatch(/^\d{6}$/);

    fireEvent.change(screen.getByPlaceholderText('123456'), {
      target: { value: otpCode },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify OTP & Sign In/i }));

    await waitFor(() => {
      expect(onAuthSuccess).toHaveBeenCalledTimes(1);
    });
    expect(onAuthSuccess.mock.calls[0][0].email).toBe('bhanadithyanandala@gmail.com');
    expect(onAuthSuccess.mock.calls[0][0].role).toBe('student');
  });
});
