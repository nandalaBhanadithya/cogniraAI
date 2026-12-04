// src/services/emailTemplates.js
// Branded, responsive HTML + plain-text transactional email templates for cogniraAI

function escapeHtml(value = '') {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapHtmlShell({ preheader = '', heading = '', bodyHtml = '' }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;background-color:#0f172a;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#1e293b;border:1px solid #334155;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;background:linear-gradient(135deg,#4f46e5,#6366f1);color:#ffffff;">
              <div style="font-size:18px;font-weight:800;letter-spacing:-0.02em;">cognira<span style="color:#c7d2fe;">AI</span></div>
              <div style="font-size:13px;opacity:0.9;margin-top:4px;">${escapeHtml(heading)}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-size:14px;line-height:1.6;color:#e2e8f0;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;border-top:1px solid #334155;font-size:11px;color:#94a3b8;text-align:center;">
              Sent securely by cogniraAI Learning Platform • Do not share your credentials or OTP codes.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderEmailTemplate(template, data = {}) {
  const loginUrl = String(
    data.loginUrl || (typeof window !== 'undefined' ? window.location.origin : 'https://cognira.ai')
  );

  if (template === 'welcome_credentials') {
    const name = data.name || 'Learner';
    const role = String(data.role || 'student').replace('_', ' ');
    const email = data.email || '';
    const tempPassword = data.tempPassword || '';
    const subject = 'Welcome to cogniraAI — Your Account Credentials';
    const text = [
      `Hello ${name},`,
      '',
      `Your cogniraAI (${role}) account has been provisioned.`,
      `Login Email: ${email}`,
      `Temporary Password: ${tempPassword}`,
      `Login URL: ${loginUrl}`,
      '',
      'Security Notice: You will be required to change this temporary password on your first sign-in.',
    ].join('\n');

    const html = wrapHtmlShell({
      preheader: 'Your cogniraAI account is ready with your temporary password.',
      heading: 'Welcome to cogniraAI',
      bodyHtml: `
        <p style="margin:0 0 14px;">Hello <strong>${escapeHtml(name)}</strong>,</p>
        <p style="margin:0 0 16px;">Your <strong>${escapeHtml(role)}</strong> account on cogniraAI is ready. Use the credentials below to sign in:</p>
        <div style="background-color:#0f172a;border:1px solid #334155;border-radius:12px;padding:16px;margin:0 0 18px;">
          <div style="font-size:12px;color:#94a3b8;margin-bottom:6px;">Login Email</div>
          <div style="font-family:monospace;font-size:14px;color:#f8fafc;margin-bottom:12px;">${escapeHtml(email)}</div>
          <div style="font-size:12px;color:#94a3b8;margin-bottom:6px;">Temporary Password</div>
          <div style="font-family:monospace;font-size:16px;font-weight:700;color:#a5b4fc;letter-spacing:0.04em;">${escapeHtml(tempPassword)}</div>
        </div>
        <p style="margin:0 0 18px;font-size:13px;color:#fbbf24;">Password change is required on first sign-in.</p>
        <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:10px 20px;background-color:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;border-radius:10px;font-size:13px;">Sign In to cogniraAI</a>
      `,
    });
    return { subject, html, text };
  }

  if (template === 'password_reset_temp') {
    const name = data.name || 'User';
    const tempPassword = data.tempPassword || '';
    const subject = 'Your cogniraAI Temporary Password';
    const text = [
      `Hello ${name},`,
      '',
      'An administrator approved your password reset request.',
      `Temporary Password: ${tempPassword}`,
      `Login URL: ${loginUrl}`,
      '',
      'You will be required to set a new permanent password on your first sign-in.',
    ].join('\n');

    const html = wrapHtmlShell({
      preheader: 'Your administrator-approved temporary password is inside.',
      heading: 'Password Reset Approved',
      bodyHtml: `
        <p style="margin:0 0 14px;">Hello <strong>${escapeHtml(name)}</strong>,</p>
        <p style="margin:0 0 16px;">An administrator approved your password reset request. Sign in using the temporary password below:</p>
        <div style="background-color:#0f172a;border:1px solid #334155;border-radius:12px;padding:16px;margin:0 0 18px;text-align:center;">
          <div style="font-size:12px;color:#94a3b8;margin-bottom:6px;">Temporary Password</div>
          <div style="font-family:monospace;font-size:18px;font-weight:700;color:#a5b4fc;letter-spacing:0.05em;">${escapeHtml(tempPassword)}</div>
        </div>
        <p style="margin:0 0 18px;font-size:13px;color:#fbbf24;">You will be prompted to create a new password immediately after signing in.</p>
        <a href="${escapeHtml(loginUrl)}" style="display:inline-block;padding:10px 20px;background-color:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;border-radius:10px;font-size:13px;">Sign In Now</a>
      `,
    });
    return { subject, html, text };
  }

  if (template === 'login_otp') {
    const code = data.code || '';
    const subject = 'Your cogniraAI Login Verification Code';
    const text = `Your cogniraAI one-time verification code is ${code}. It expires in 10 minutes.`;
    const html = wrapHtmlShell({
      preheader: `Your cogniraAI verification code is ${code}`,
      heading: 'One-Time Login Verification',
      bodyHtml: `
        <p style="margin:0 0 14px;">Use the 6-digit verification code below to sign in to cogniraAI:</p>
        <div style="background-color:#0f172a;border:1px solid #4f46e5;border-radius:12px;padding:18px;margin:0 0 18px;text-align:center;">
          <div style="font-family:monospace;font-size:30px;font-weight:800;letter-spacing:0.25em;color:#ffffff;">${escapeHtml(code)}</div>
        </div>
        <p style="margin:0;font-size:13px;color:#94a3b8;">This code expires in <strong>10 minutes</strong>. If you did not request this code, you can safely ignore this email.</p>
      `,
    });
    return { subject, html, text };
  }

  // Course Notifications: certificate_ready | teacher_signature_needed | student_nudge
  const title = data.subject || 'cogniraAI Notification';
  const message = data.body || data.message || '';
  const ctaUrl = data.ctaUrl || loginUrl;
  const ctaLabel = data.ctaLabel || 'Open cogniraAI';

  const html = wrapHtmlShell({
    preheader: message.slice(0, 120),
    heading: title,
    bodyHtml: `
      <p style="margin:0 0 18px;white-space:pre-line;">${escapeHtml(message)}</p>
      <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:10px 20px;background-color:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;border-radius:10px;font-size:13px;">${escapeHtml(ctaLabel)}</a>
    `,
  });

  return {
    subject: title,
    html,
    text: `${message}\n\n${ctaLabel}: ${ctaUrl}`,
  };
}
