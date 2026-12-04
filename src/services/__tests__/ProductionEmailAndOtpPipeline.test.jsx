// src/services/__tests__/ProductionEmailAndOtpPipeline.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import sendEmailHandler from '../../../netlify/functions/send-email.js';
import { sendEmail } from '../emailService';
import {
  generateSecureTempPassword,
  createUserWithTempPassword,
  signIn,
  resetAuthStoreForTests,
} from '../authService';
import AdminOps from '../../components/AdminOps';

describe('Production Email Relay, Cryptographic Passwords & Batch Onboarding', () => {
  beforeEach(() => {
    localStorage.clear();
    resetAuthStoreForTests();
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;
    delete process.env.EMAIL_WEBHOOK_URL;
  });

  afterEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.BREVO_API_KEY;
    delete process.env.EMAIL_WEBHOOK_URL;
    cleanup();
    vi.restoreAllMocks();
  });

  it('generates unique 12-char mixed-charset cryptographic passwords and sets mustChangePassword: true', async () => {
    const passwords = new Set();
    for (let i = 0; i < 15; i++) {
      const pw = generateSecureTempPassword();
      expect(pw).toHaveLength(12);
      expect(/[A-Z]/.test(pw)).toBe(true);
      expect(/[a-z]/.test(pw)).toBe(true);
      expect(/[0-9]/.test(pw)).toBe(true);
      expect(/[!@#$%&*]/.test(pw)).toBe(true);
      passwords.add(pw);
    }
    expect(passwords.size).toBe(15);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, messageId: 'msg-1' }), { status: 200 })
    );
    await signIn('admin@cognira.ai', 'Admin@2026!');
    const created = await createUserWithTempPassword({
      name: 'Priya Nair',
      email: 'priya@cognira.ai',
      role: 'student',
    });
    expect(created.ok).toBe(true);
    expect(created.user.mustChangePassword).toBe(true);
    expect(created.tempPassword).toHaveLength(12);
  });

  it('send-email.js generates server-side 6-digit OTPs, never leaks plaintext OTP, and verifies via HMAC token (max 5 attempts)', async () => {
    let deliveredText = '';
    process.env.EMAIL_WEBHOOK_URL = 'https://mock-relay.local/send';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, opts) => {
      const payload = JSON.parse(opts.body);
      deliveredText = payload.text;
      return new Response(JSON.stringify({ ok: true, id: 'relay-otp-1' }), { status: 200 });
    });

    const sendRes = await sendEmailHandler(
      new Request('https://localhost/.netlify/functions/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_otp', email: 'alex.liu@cognira.ai' }),
      })
    );
    expect(sendRes.status).toBe(200);
    const sendJson = await sendRes.json();
    expect(sendJson.ok).toBe(true);
    expect(sendJson.challengeToken).toBeTruthy();
    expect(JSON.stringify(sendJson)).not.toMatch(/"code"\s*:/);

    const actualCode = deliveredText.match(/\b(\d{6})\b/)?.[1];
    expect(actualCode).toMatch(/^\d{6}$/);

    // Wrong code increments attempt count (max 5)
    for (let i = 0; i < 5; i++) {
      const badRes = await sendEmailHandler(
        new Request('https://localhost/.netlify/functions/send-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'verify_otp',
            email: 'alex.liu@cognira.ai',
            code: actualCode === '000000' ? '111111' : '000000',
            challengeToken: sendJson.challengeToken,
          }),
        })
      );
      expect(badRes.status).toBe(400);
    }

    // 6th attempt even with correct code is blocked
    const lockedRes = await sendEmailHandler(
      new Request('https://localhost/.netlify/functions/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_otp',
          email: 'alex.liu@cognira.ai',
          code: actualCode,
          challengeToken: sendJson.challengeToken,
        }),
      })
    );
    expect(lockedRes.status).toBe(400);
    const lockedJson = await lockedRes.json();
    expect(lockedJson.error).toMatch(/Maximum OTP verification attempts/i);
  });

  it('emailService POSTs to /.netlify/functions/send-email and surfaces real 503 errors without dummy outbox fallback', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
      expect(url).toBe('/.netlify/functions/send-email');
      return sendEmailHandler(
        new Request('https://localhost/.netlify/functions/send-email', {
          method: opts.method,
          headers: opts.headers,
          body: opts.body,
        })
      );
    });

    const result = await sendEmail({
      to: 'student@cognira.ai',
      subject: 'Test Delivery',
      body: 'Hello world',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    expect(result.status).toBe(503);
    expect(result.error).toMatch(/not configured/i);
  });

  it('AdminOps bulk CSV onboarding processes batches of 3 and tracks per-row Delivered vs Failed statuses', async () => {
    await signIn('admin@cognira.ai', 'Admin@2026!');

    const seenPasswords = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
      if (String(url).includes('send-email')) {
        const body = JSON.parse(opts.body);
        const pwMatch = String(body.text || '').match(/Temporary Password:\s*(\S+)/);
        if (pwMatch) seenPasswords.push(pwMatch[1]);
        if (body.to === 'fail@cognira.ai') {
          return new Response(JSON.stringify({ ok: false, error: 'Mailbox rejected' }), { status: 502 });
        }
        return new Response(JSON.stringify({ ok: true, messageId: `ok-${body.to}` }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });

    render(<AdminOps />);

    const csv = [
      'name,email,role,courseCode',
      'User One,u1@cognira.ai,student,CS101',
      'User Two,u2@cognira.ai,student,CS101',
      'User Three,fail@cognira.ai,student,CS101',
      'User Four,u4@cognira.ai,teacher,CS101',
    ].join('\n');

    const fileInput = document.querySelector('input[type="file"][accept=".csv,.xlsx"]');
    const file = new File([csv], 'roster.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: async () => csv });
    fireEvent.change(fileInput, { target: { files: [file] } });

    const provisionBtn = await screen.findByRole('button', {
      name: /Provision 4 Valid User\(s\) & Email Credentials/i,
    });
    fireEvent.click(provisionBtn);

    await waitFor(
      () => {
        expect(screen.getAllByText('Delivered')).toHaveLength(3);
        expect(screen.getByText(/Failed: Mailbox rejected/i)).toBeInTheDocument();
      },
      { timeout: 5000 }
    );

    expect(screen.getByRole('button', { name: 'Resend Email' })).toBeInTheDocument();
    expect(new Set(seenPasswords).size).toBe(4);
  });
});
