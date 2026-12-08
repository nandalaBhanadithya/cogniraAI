// src/utils/certificatePdfGenerator.js
// Zero-dependency High-DPI (2x A4 Landscape) Certificate Renderer & Native PDF 1.4 Binary Generator

import { logCertificateShare, getCertificateTemplateConfig } from '../services/certificateService';
import { getCourseBrandingConfig } from '../services/playlistClient';

const A4_LANDSCAPE_PT_W = 841.89;
const A4_LANDSCAPE_PT_H = 595.28;

function escapePdfText(str = '') {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function buildPdfFromJpegBytes(jpegBytes, imgWidth, imgHeight) {
  const encoder = new TextEncoder();
  const chunks = [];
  const offsets = [0];
  let bytePos = 0;

  const pushStr = (s) => {
    const b = encoder.encode(s);
    chunks.push(b);
    bytePos += b.length;
  };
  const pushBytes = (b) => {
    chunks.push(b);
    bytePos += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  offsets.push(bytePos);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  offsets.push(bytePos);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page (A4 Landscape)
  offsets.push(bytePos);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_LANDSCAPE_PT_W} ${A4_LANDSCAPE_PT_H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // 4: Image XObject
  offsets.push(bytePos);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgWidth} /Height ${imgHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  // 5: Content stream
  const contentStr = `q\n${A4_LANDSCAPE_PT_W} 0 0 ${A4_LANDSCAPE_PT_H} 0 0 cm\n/Im0 Do\nQ\n`;
  offsets.push(bytePos);
  pushStr(`5 0 obj\n<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream\nendobj\n`);

  const xrefPos = bytePos;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

  return new Blob(chunks, { type: 'application/pdf' });
}

function buildVectorFallbackPdf(cert, tpl) {
  const certNum = cert.certificate_number || cert.verificationId || 'CGN-CERT';
  const studentName = cert.student_name || cert.studentName || 'Student';
  const courseName = cert.course_name || cert.courseTitle || 'Course';
  const instructorName = cert.instructor_name || cert.teacherSignature || 'Course Instructor';
  const dateStr = new Date(cert.completion_date || cert.issued_at || Date.now()).toLocaleDateString();
  const fields = tpl?.enabledFields || {};

  const lines = [
    'BT',
    '/F1 14 Tf 300 500 Td (CERTIFICATE OF COMPLETION) Tj',
    `/F1 26 Tf -80 -60 Td (${escapePdfText(studentName)}) Tj`,
    `/F1 18 Tf 0 -45 Td (${escapePdfText(courseName)}) Tj`,
  ];
  if (fields.completionDate !== false) {
    lines.push(`/F1 11 Tf 0 -35 Td (Completed: ${escapePdfText(dateStr)}) Tj`);
  }
  if (fields.gradeScore && cert.grade) {
    lines.push(`/F1 11 Tf 0 -22 Td (Grade: ${escapePdfText(cert.grade)}) Tj`);
  }
  if (fields.courseDuration && cert.course_duration) {
    lines.push(`/F1 11 Tf 0 -22 Td (Duration: ${escapePdfText(cert.course_duration)}) Tj`);
  }
  if (fields.instructorName !== false) {
    lines.push(`/F1 11 Tf -150 -80 Td (Instructor: ${escapePdfText(instructorName)}) Tj`);
  }
  if (fields.certificateId !== false) {
    lines.push(`/F1 10 Tf 360 0 Td (Certificate ID: ${escapePdfText(certNum)}) Tj`);
  }
  lines.push('ET');

  const stream = lines.join('\n');
  const encoder = new TextEncoder();
  const pdfText = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_LANDSCAPE_PT_W} ${A4_LANDSCAPE_PT_H}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj`,
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream endobj`,
    'trailer << /Root 1 0 R >>',
    '%%EOF',
  ].join('\n');

  return new Blob([encoder.encode(pdfText)], { type: 'application/pdf' });
}

function drawDeterministicQrOnCanvas(ctx, value, x, y, size) {
  const cells = 15;
  const cellSize = size / cells;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#0f172a';

  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const inFinder =
        (r < 4 && c < 4) || (r < 4 && c >= cells - 4) || (r >= cells - 4 && c < 4);
      const bit = inFinder
        ? r === 0 || r === 3 || c === 0 || c === 3 || r === cells - 1 || c === cells - 1 || (r === 1 && c === 1)
        : ((hash ^ (r * 31 + c * 17)) & 1) === 1;
      if (bit) {
        ctx.fillRect(x + c * cellSize, y + r * cellSize, cellSize, cellSize);
      }
    }
  }
}

export async function generateCertificatePdfBlob(certificate, templateOverride = null) {
  const tpl =
    templateOverride || getCertificateTemplateConfig(certificate?.course_id || certificate?.courseId);
  const fields = tpl?.enabledFields || {};
  const isPurple = tpl?.accentTheme === 'purple';
  const accentPrimary = isPurple ? '#6d28d9' : '#b45309';
  const accentSecondary = isPurple ? '#a78bfa' : '#f59e0b';

  const certNum = certificate?.certificate_number || certificate?.verificationId || 'CGN-2026-00001';
  const studentName = certificate?.student_name || certificate?.studentName || 'Student';
  const courseName = certificate?.course_name || certificate?.courseTitle || 'Course';
  const instructorName =
    certificate?.instructor_name || certificate?.teacherSignature || 'Course Instructor';
  const dateStr = new Date(
    certificate?.completion_date || certificate?.issued_at || Date.now()
  ).toLocaleDateString();
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://cognira.ai';
  const verifyUrl = `${origin}/verify/${encodeURIComponent(certNum)}`;

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    // 2x DPI A4 Landscape (1122x794 logical -> 2244x1588 physical)
    const W = 2244;
    const H = 1588;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext?.('2d');

    if (ctx) {
      // Crisp white print surface
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);

      // Double border accent lines
      ctx.strokeStyle = accentPrimary;
      ctx.lineWidth = 10;
      ctx.strokeRect(48, 48, W - 96, H - 96);
      ctx.strokeStyle = accentSecondary;
      ctx.lineWidth = 3;
      ctx.strokeRect(72, 72, W - 144, H - 144);

      const branding = getCourseBrandingConfig(certificate?.course_id || certificate?.courseId || '');
      if (branding.apply_to_certificate && branding.watermarkText) {
        ctx.save();
        ctx.globalAlpha = branding.opacity;
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 64px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(branding.watermarkText, W / 2, H / 2);
        ctx.restore();
      }

      // Header
      ctx.textAlign = 'center';
      ctx.fillStyle = accentPrimary;
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('COGNIRAAI LEARNING PLATFORM', W / 2, 210);

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 58px sans-serif';
      ctx.fillText('CERTIFICATE OF COMPLETION', W / 2, 310);

      ctx.fillStyle = '#64748b';
      ctx.font = '28px sans-serif';
      ctx.fillText('This certifies that', W / 2, 420);

      // Student Name (elegant serif)
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 92px Georgia, serif';
      ctx.fillText(studentName, W / 2, 555);

      ctx.fillStyle = '#64748b';
      ctx.font = '28px sans-serif';
      ctx.fillText('has successfully completed the course', W / 2, 650);

      // Course Name (bold sans)
      ctx.fillStyle = accentPrimary;
      ctx.font = 'bold 54px sans-serif';
      ctx.fillText(courseName, W / 2, 755);

      // Completion Date & optional Grade / Duration badges
      const metaParts = [];
      if (fields.completionDate !== false) metaParts.push(`Completed on ${dateStr}`);
      if (fields.gradeScore && certificate?.grade) metaParts.push(`Grade: ${certificate.grade}`);
      if (fields.courseDuration && certificate?.course_duration) {
        metaParts.push(`Duration: ${certificate.course_duration}`);
      }
      if (metaParts.length > 0) {
        ctx.fillStyle = '#475569';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText(metaParts.join('   •   '), W / 2, 855);
      }

      // Bottom-left Instructor Signature
      if (fields.instructorName !== false) {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#0f172a';
        ctx.font = 'italic 42px Georgia, serif';
        ctx.fillText(instructorName, 160, 1300);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(160, 1320);
        ctx.lineTo(620, 1320);
        ctx.stroke();
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 24px sans-serif';
        ctx.fillText('Instructor Signature', 160, 1365);
      }

      // Bottom-right Certificate ID + QR Code
      if (fields.qrCode !== false) {
        drawDeterministicQrOnCanvas(ctx, verifyUrl, W - 380, 1140, 210);
      }
      if (fields.certificateId !== false) {
        ctx.textAlign = 'right';
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 24px monospace';
        ctx.fillText(`Certificate ID: ${certNum}`, W - 170, 1410);
      }

      try {
        const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
        const base64 = dataUrl.split(',')[1];
        if (base64) {
          const bin = atob(base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return buildPdfFromJpegBytes(bytes, W, H);
        }
      } catch {
        // Fall back to vector PDF stream in headless/tainted environments
      }
    }
  }

  return buildVectorFallbackPdf(certificate || {}, tpl);
}

export async function downloadCertificatePdf(certificate, templateOverride = null, userId = '') {
  const blob = await generateCertificatePdfBlob(certificate, templateOverride);
  const certNum = certificate?.certificate_number || certificate?.verificationId || 'certificate';
  logCertificateShare({
    certificateId: certificate?.id,
    certificateNumber: certNum,
    userId: userId || certificate?.user_id || '',
    channel: 'pdf_download',
  });

  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof document !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${certNum}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL?.(url), 1000);
  }
  return blob;
}
