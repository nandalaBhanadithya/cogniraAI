// netlify/functions/send-email.js
// Production serverless email relay (Gmail SMTP primary + Resend/Brevo/Webhook fallback)
// + server-side HMAC OTP generator/verifier
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

// Per-warm-instance attempt counter keyed by challenge nonce
const otpAttemptCounts = new Map();

let cachedTransporter = null;
let cachedTransporterKey = '';

function getGmailTransporter(user, pass) {
  const key = `${user}:${pass}`;
  if (!cachedTransporter || cachedTransporterKey !== key) {
    cachedTransporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    cachedTransporterKey = key;
  }
  return cachedTransporter;
}

function getOtpSecret() {
  return process.env.OTP_SECRET || 'cogniraai-otp-hmac-secret-2026';
}

function buildCorsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
  };
}

function jsonResponse(payload, status = 200, origin = '*') {
  return Response.json(payload, {
    status,
    headers: buildCorsHeaders(origin),
  });
}

function hashOtp(code, nonce) {
  return crypto
    .createHash('sha256')
    .update(`${String(code)}:${String(nonce)}`)
    .digest('hex');
}

function signChallengePayload(payloadObj) {
  const encoded = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOtpSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyChallengeToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return null;
  }
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getOtpSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function renderOtpHtml(code) {
  return `<div style="font-family:sans-serif;padding:24px;background:#0f172a;color:#f8fafc;border-radius:12px;max-width:480px;">
    <h2 style="margin:0 0 12px;color:#818cf8;">cogniraAI Verification Code</h2>
    <p style="margin:0 0 16px;font-size:14px;">Use this 6-digit code to sign in. It expires in <strong>10 minutes</strong>.</p>
    <div style="font-family:monospace;font-size:28px;font-weight:800;letter-spacing:6px;background:#1e293b;padding:14px 20px;border-radius:8px;text-align:center;">${code}</div>
  </div>`;
}

async function dispatchToProvider({ to, subject, html, text }) {
  const gmailUser = String(process.env.GMAIL_USER || '').trim();
  const gmailPass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  const resendKey = process.env.RESEND_API_KEY;
  const brevoKey = process.env.BREVO_API_KEY;
  const webhookUrl = process.env.EMAIL_WEBHOOK_URL;
  const fromEmail = process.env.EMAIL_FROM || 'cogniraAI <onboarding@cognira.ai>';

  if (!gmailUser && !resendKey && !brevoKey && !webhookUrl) {
    return {
      ok: false,
      status: 503,
      error:
        'Email service keys are not configured on the server (GMAIL_USER + GMAIL_APP_PASSWORD, RESEND_API_KEY, BREVO_API_KEY, or EMAIL_WEBHOOK_URL required).',
    };
  }

  // Primary: Gmail SMTP (allows sending to any recipient with no custom domain required)
  if (gmailUser && gmailPass) {
    try {
      const transporter = getGmailTransporter(gmailUser, gmailPass);
      const info = await transporter.sendMail({
        from: `"cogniraAI" <${gmailUser}>`,
        to,
        subject,
        text: text || subject,
        html: html || `<p>${text || subject}</p>`,
      });
      return {
        ok: true,
        status: 200,
        messageId: info?.messageId || `gmail-${Date.now()}`,
        provider: 'gmail-smtp',
      };
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error: err?.message || 'Gmail SMTP delivery failed',
      };
    }
  }

  if (resendKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [to],
          subject,
          html: html || `<p>${text}</p>`,
          text: text || subject,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          status: 502,
          error: data?.message || data?.error || `Resend provider error (${res.status})`,
        };
      }
      return { ok: true, status: 200, messageId: data?.id || `resend-${Date.now()}`, provider: 'resend' };
    } catch (err) {
      return { ok: false, status: 502, error: err?.message || 'Resend network error' };
    }
  }

  if (brevoKey) {
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'cogniraAI', email: fromEmail.replace(/.*<([^>]+)>.*/, '$1') },
          to: [{ email: to }],
          subject,
          htmlContent: html || `<p>${text}</p>`,
          textContent: text || subject,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          status: 502,
          error: data?.message || `Brevo provider error (${res.status})`,
        };
      }
      return { ok: true, status: 200, messageId: data?.messageId || `brevo-${Date.now()}`, provider: 'brevo' };
    } catch (err) {
      return { ok: false, status: 502, error: err?.message || 'Brevo network error' };
    }
  }

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromEmail, to, subject, html, text }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: 502,
        error: data?.error || `Email webhook failed (${res.status})`,
      };
    }
    return { ok: true, status: 200, messageId: data?.messageId || data?.id || `webhook-${Date.now()}`, provider: 'webhook' };
  } catch (err) {
    return { ok: false, status: 502, error: err?.message || 'Email webhook network error' };
  }
}

export default async function handler(req) {
  const origin = req.headers?.get?.('origin') || '*';

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(origin) });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed' }, 405, origin);
  }

  // Basic origin/client header check
  const reqWithHeader =
    req.headers?.get?.('x-requested-with') ||
    req.headers?.get?.('authorization') ||
    req.headers?.get?.('origin') ||
    req.headers?.get?.('content-type');
  if (!reqWithHeader) {
    return jsonResponse({ ok: false, error: 'Missing required request headers' }, 400, origin);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body' }, 400, origin);
  }

  const action = String(body?.action || 'send').trim();

  // 1. Server-Side 6-Digit OTP Generation + Delivery (never returns plaintext OTP)
  if (action === 'send_otp') {
    const to = String(body?.to || body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(to)) {
      return jsonResponse({ ok: false, error: 'Invalid recipient email address.' }, 400, origin);
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const nonce = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + OTP_TTL_MS;
    const challengeToken = signChallengePayload({
      email: to,
      otpHash: hashOtp(otpCode, nonce),
      nonce,
      expiresAt,
      maxAttempts: MAX_OTP_ATTEMPTS,
    });
    otpAttemptCounts.set(nonce, 0);

    const delivery = await dispatchToProvider({
      to,
      subject: body?.subject || 'Your cogniraAI Login Verification Code',
      html: renderOtpHtml(otpCode),
      text: `Your cogniraAI one-time verification code is ${otpCode}. It expires in 10 minutes.`,
    });

    if (!delivery.ok) {
      return jsonResponse(
        { ok: false, error: delivery.error },
        delivery.status || 502,
        origin
      );
    }

    return jsonResponse(
      {
        ok: true,
        challengeToken,
        expiresAt,
        messageId: delivery.messageId,
        provider: delivery.provider,
      },
      200,
      origin
    );
  }

  // 2. Server-Side HMAC OTP Verification (enforces TTL & max 5 attempts)
  if (action === 'verify_otp') {
    const email = String(body?.email || '').trim().toLowerCase();
    const code = String(body?.code || '').trim();
    const challengeToken = String(body?.challengeToken || '').trim();
    const nowMs = Number(body?.nowMs || Date.now());

    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code) || !challengeToken) {
      return jsonResponse({ ok: false, error: 'Valid email, 6-digit code, and challengeToken are required.' }, 400, origin);
    }

    const payload = verifyChallengeToken(challengeToken);
    if (!payload || payload.email !== email) {
      return jsonResponse({ ok: false, error: 'Invalid or tampered OTP challenge token.' }, 400, origin);
    }

    if (nowMs > Number(payload.expiresAt)) {
      otpAttemptCounts.delete(payload.nonce);
      return jsonResponse({ ok: false, error: 'OTP has expired. Please request a new 6-digit code.' }, 400, origin);
    }

    const usedAttempts = otpAttemptCounts.get(payload.nonce) || 0;
    const maxAttempts = Number(payload.maxAttempts || MAX_OTP_ATTEMPTS);
    if (usedAttempts >= maxAttempts) {
      return jsonResponse({ ok: false, error: 'Maximum OTP verification attempts exceeded. Please request a new code.' }, 400, origin);
    }

    const expectedHash = hashOtp(code, payload.nonce);
    const actualBuf = Buffer.from(expectedHash, 'hex');
    const targetBuf = Buffer.from(String(payload.otpHash || ''), 'hex');
    const matched =
      actualBuf.length === targetBuf.length && crypto.timingSafeEqual(actualBuf, targetBuf);

    if (!matched) {
      otpAttemptCounts.set(payload.nonce, usedAttempts + 1);
      const remaining = Math.max(0, maxAttempts - (usedAttempts + 1));
      return jsonResponse(
        {
          ok: false,
          error:
            remaining > 0
              ? `Invalid 6-digit OTP code. ${remaining} attempt(s) remaining.`
              : 'Maximum OTP verification attempts exceeded. Please request a new code.',
        },
        400,
        origin
      );
    }

    otpAttemptCounts.delete(payload.nonce);
    return jsonResponse({ ok: true, verified: true, email }, 200, origin);
  }

  // 3. Standard Transactional Email Dispatch
  const to = String(body?.to || '').trim();
  const subject = String(body?.subject || 'cogniraAI Notification').trim();
  const text = String(body?.text || body?.body || '').trim();
  const html = body?.html ? String(body.html) : '';

  if (!EMAIL_RE.test(to)) {
    return jsonResponse({ ok: false, error: 'Invalid recipient email address.' }, 400, origin);
  }
  if (!text && !html) {
    return jsonResponse({ ok: false, error: 'Email content (text or html) is required.' }, 400, origin);
  }

  const delivery = await dispatchToProvider({ to, subject, html, text });
  if (!delivery.ok) {
    return jsonResponse(
      { ok: false, error: delivery.error },
      delivery.status || 502,
      origin
    );
  }

  return jsonResponse(
    {
      ok: true,
      messageId: delivery.messageId,
      provider: delivery.provider,
    },
    200,
    origin
  );
}