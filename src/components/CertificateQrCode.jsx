// src/components/CertificateQrCode.jsx
import React, { useMemo } from 'react';
import { generateQrSvgString } from '../utils/qrSvgGenerator';

export function buildCertificateVerifyUrl(certificateId) {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://cognira-ai-lms.netlify.app';
  return `${origin}/verify/${encodeURIComponent(certificateId || '')}`;
}

export default function CertificateQrCode({
  certificateId = '',
  url = '',
  size = 88,
  className = '',
}) {
  const targetUrl = url || buildCertificateVerifyUrl(certificateId);
  const svgMarkup = useMemo(
    () => generateQrSvgString(targetUrl, { size, fg: '#0f172a', bg: '#ffffff' }),
    [targetUrl, size]
  );

  return (
    <div
      data-testid="certificate-qr-code"
      data-qr-url={targetUrl}
      className={`inline-flex items-center justify-center rounded-xl bg-white p-1.5 border border-slate-200 shadow-xs ${className}`}
      dangerouslySetInnerHTML={{ __html: svgMarkup }}
    />
  );
}
