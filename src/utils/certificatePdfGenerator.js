import { isCertificateSigned } from '../services/gatingEngine';
// src/utils/certificatePdfGenerator.js
// Zero-dependency High-DPI (2x A4 Landscape) Certificate Renderer & Native PDF 1.4 Binary Generator

import { hydrateCertificateTemplates, logCertificateShare } from '../services/certificateService';
import { getCertificatePresentation } from './certificatePresentation';

const A4_LANDSCAPE_PT_W = 841.89;
const A4_LANDSCAPE_PT_H = 595.28;

function escapePdfText(str = '') {
  return String(str || '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function buildPdfFromJpegBytes(jpegBytes, imgWidth, imgHeight, verification) {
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
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_LANDSCAPE_PT_W} ${A4_LANDSCAPE_PT_H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R${verification ? ' /Annots [6 0 R]' : ''} >>\nendobj\n`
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

  if (verification) {
    const { url, x, y, width, height } = verification;
    const rect = [
      x * A4_LANDSCAPE_PT_W / imgWidth,
      (imgHeight - y - height) * A4_LANDSCAPE_PT_H / imgHeight,
      (x + width) * A4_LANDSCAPE_PT_W / imgWidth,
      (imgHeight - y) * A4_LANDSCAPE_PT_H / imgHeight,
    ].map((value) => value.toFixed(2)).join(' ');
    offsets.push(bytePos);
    pushStr(`6 0 obj
<< /Type /Annot /Subtype /Link /Rect [${rect}] /Border [0 0 0] /A << /S /URI /URI (${escapePdfText(url)}) >> >>
endobj
`);
  }

  const xrefPos = bytePos;
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`);

  return new Blob(chunks, { type: 'application/pdf' });
}

function buildVectorFallbackPdf(design) {
  const { copy } = design;
  const line = (size, x, y, value) => value ? `/F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfText(value)}) Tj` : '';
  const content = [
    '0.9 0.83 0.74 RG 1 w 25 25 792 545 re S',
    'BT',
    line(13, 52, 530, copy.issuer),
    line(29, 190, 420, design.title),
    line(13, 190, 385, copy.introduction),
    line(30, 190, 340, design.recipient),
    line(13, 190, 300, copy.completion),
    line(21, 190, 266, design.course),
    line(11, 190, 230, design.skills.join(' / ')),
    line(11, 190, 205, design.courseDetails.join(' / ')),
    line(11, 52, 109, design.completionDate && `Completed ${design.completionDate}`),
    line(11, 52, 92, design.signoffDate && `Signed off ${design.signoffDate}`),
    line(9, 52, 73, design.showId && design.code),
    line(9, 310, 48, design.verifyUrl),
    line(13, 605, 92, design.showSigner && design.signer),
    line(11, 605, 73, design.showSigner && design.signerRole),
    'ET',
  ].filter(Boolean).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_LANDSCAPE_PT_W} ${A4_LANDSCAPE_PT_H}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R${design.verifyUrl ? ' /Annots [6 0 R]' : ''} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>
stream
${content}
endstream`,
  ];
  if (design.verifyUrl) objects.push(
    `<< /Type /Annot /Subtype /Link /Rect [310 36 780 58] /Border [0 0 0] /A << /S /URI /URI (${escapePdfText(design.verifyUrl)}) >> >>`
  );
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj
${object}
endobj
`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Root 1 0 R /Size ${offsets.length + 1} >>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([pdf], { type: 'application/pdf' });
}

async function drawCertificateAsset(ctx, src, x, y, maxWidth, maxHeight) {
  if (!src) return;
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    ctx.drawImage(image, x + (maxWidth - width) / 2, y + (maxHeight - height) / 2, width, height);
  } catch {
    // An invalid legacy image should not prevent the certificate from downloading.
  }
}

export async function generateCertificatePdfBlob(certificate, templateOverride = null) {
  const design = getCertificatePresentation(certificate || {}, templateOverride);
  if (typeof document === 'undefined') return buildVectorFallbackPdf(design);

  const canvas = document.createElement('canvas');
  const W = 2244;
  const H = 1588;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return buildVectorFallbackPdf(design);
  const left = 156;
  const right = W - left;
  const center = W / 2;
  const { accent, paper, copy } = design;
  const label = (value, x, y, font, color, align = 'center', maxWidth = W - 2 * left) => {
    if (!value) return;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(value, x, y, maxWidth);
  };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.moveTo(W - 650, 0);
  ctx.lineTo(W, 0);
  ctx.lineTo(W, 520);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 27, H);
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 2;
  ctx.strokeRect(60, 60, W - 120, H - 120);
  ctx.globalAlpha = 1;
  label(design.watermark, center, 840, 'bold 145px Georgia, serif', '#f4f1ee');

  const issuerX = left + design.logos.length * 295;
  const detailCount = Number(Boolean(design.completionDate || design.signoffDate || design.showId));
  const footerCount = detailCount + Number(Boolean(design.verifyUrl)) + Number(design.showSigner);
  const columnWidth = (right - left) / Math.max(1, footerCount);
  const verifyX = left + columnWidth * (detailCount + 0.5);
  await Promise.all([
    ...design.logos.map((logo, index) => drawCertificateAsset(ctx, logo, left + index * 295, 112, 260, 118)),
    drawCertificateAsset(ctx, design.stamp, right - 230, 100, 230, 230),
    drawCertificateAsset(ctx, design.showSigner ? design.signature : '', right - 410, 1305, 410, 94),
  ]);
  label(copy.issuer, issuerX, 187, 'bold 37px sans-serif', accent, 'left', 535);
  const shift = design.skills.length ? 0 : 44;
  label(design.title, center, 470 + shift, 'bold 106px Georgia, serif', '#142138');
  label(copy.introduction, center, 573 + shift, '39px sans-serif', '#475569');
  label(design.recipient, center, 735 + shift, 'bold 122px Georgia, serif', accent);

  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.moveTo(center - 610, 780 + shift);
  ctx.lineTo(center + 610, 780 + shift);
  ctx.stroke();
  ctx.globalAlpha = 1;
  label(copy.completion, center, 870 + shift, '38px sans-serif', '#475569');
  label(design.course, center, 965 + shift, 'bold 69px sans-serif', '#142138');
  label(design.courseDetails.join('   /   '), center, 1040 + shift, '32px sans-serif', '#475569');
  if (design.skills.length) {
    ctx.fillStyle = paper;
    ctx.fillRect(center - 760, 1081, 1520, 72);
    label(design.skills.join('   /   '), center, 1129, 'bold 32px sans-serif', accent, 'center', 1460);
  }

  if (footerCount) {
    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(left, 1270);
    ctx.lineTo(right, 1270);
    ctx.stroke();
  }
  label(design.completionDate && `Completed ${design.completionDate}`, left, 1393, 'bold 31px sans-serif', '#142138', 'left', columnWidth - 30);
  label(design.signoffDate && `Signed off ${design.signoffDate}`, left, 1434, 'bold 31px sans-serif', '#142138', 'left', columnWidth - 30);
  label(design.showId && design.code, left, 1480, '26px monospace', '#475569', 'left', columnWidth - 30);
  label(design.verifyUrl && 'Verify certificate', verifyX, 1434, 'bold 33px sans-serif', accent, 'center', columnWidth - 30);
  label(design.verifyUrl.replace(/^https?:\/\//, ''), verifyX, 1478, '23px sans-serif', '#475569', 'center', columnWidth - 30);
  if (design.showSigner) {
    label(design.signer, right, 1434, 'bold 35px sans-serif', '#142138', 'right', columnWidth - 30);
    label(design.signerRole, right, 1480, '30px sans-serif', '#475569', 'right', columnWidth - 30);
  }

  try {
    const base64 = canvas.toDataURL('image/jpeg', 0.94).split(',')[1];
    if (base64) {
      const bytes = Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0));
      const link = design.verifyUrl ? {
        url: design.verifyUrl, x: verifyX - columnWidth / 2, y: 1397, width: columnWidth, height: 95,
      } : null;
      return buildPdfFromJpegBytes(bytes, W, H, link);
    }
  } catch {
    // A legacy external image can prevent canvas export.
  }
  return buildVectorFallbackPdf(design);
}

export async function downloadCertificatePdf(certificate, templateOverride = null, userId = '') {
  if (!isCertificateSigned(certificate)) return null;
  const template = templateOverride || await hydrateCertificateTemplates(certificate?.course_id || certificate?.courseId);
  const blob = await generateCertificatePdfBlob(certificate, template);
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
