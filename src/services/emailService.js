// src/services/emailService.js
// Production Email Delivery Client via Netlify Serverless Relay (/.netlify/functions/send-email)

import { renderEmailTemplate } from './emailTemplates.js';

const SEND_EMAIL_ENDPOINT =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_SEND_EMAIL_ENDPOINT) ||
  '/.netlify/functions/send-email';

async function postToEmailEndpoint(payload) {
  try {
    const res = await fetch(SEND_EMAIL_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'cogniraAI-client',
      },
      body: JSON.stringify(payload),
    });

    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        status: res.status,
        error: data?.error || `Email service returned HTTP ${res.status}.`,
      };
    }

    return { ok: true, status: res.status, ...data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err?.message || 'Unable to reach email delivery endpoint.',
    };
  }
}

export async function sendEmail({
  to,
  subject,
  body,
  text,
  html,
  template = null,
  templateData = {},
  category = 'general',
}) {
  const cleanTo = String(to || '').trim();
  if (!cleanTo) {
    return { ok: false, error: 'Recipient email is required.' };
  }

  let finalSubject = String(subject || 'cogniraAI Notification').trim();
  let finalText = String(text || body || '').trim();
  let finalHtml = html ? String(html) : '';

  if (template) {
    const rendered = renderEmailTemplate(template, {
      ...templateData,
      email: templateData.email || cleanTo,
      subject: finalSubject,
      body: finalText,
    });
    finalSubject = rendered.subject;
    finalHtml = rendered.html;
    finalText = rendered.text;
  } else if (!finalHtml && finalText) {
    const rendered = renderEmailTemplate('notification', {
      subject: finalSubject,
      body: finalText,
      ...templateData,
    });
    finalHtml = rendered.html;
  }

  const res = await postToEmailEndpoint({
    action: 'send',
    to: cleanTo,
    subject: finalSubject,
    text: finalText,
    html: finalHtml,
    category,
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: res.error || 'Email delivery failed.',
    };
  }

  return {
    ok: true,
    messageId: res.messageId || `msg-${Date.now()}`,
    provider: res.provider || 'relay',
  };
}

export async function requestServerOtp(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, error: 'Email address is required.' };
  }
  return postToEmailEndpoint({
    action: 'send_otp',
    to: cleanEmail,
    email: cleanEmail,
  });
}

export async function verifyServerOtp({ email, code, challengeToken, nowMs = Date.now() }) {
  return postToEmailEndpoint({
    action: 'verify_otp',
    email: String(email || '').trim().toLowerCase(),
    code: String(code || '').trim(),
    challengeToken: String(challengeToken || '').trim(),
    nowMs,
  });
}
