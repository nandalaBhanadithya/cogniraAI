// src/components/__tests__/CertificateVerifierAndQr.test.jsx
import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import App from '../../App';
import { resetAuthStoreForTests } from '../../services/authService';
import {
  resetGovernanceStoreForTests,
  saveCertificateTemplate,
  issueOrEvaluateCourseCertificate,
  teacherSignCertificate,
} from '../../services/governanceService';
import { generateQrSvgString, generateQrSvgDataUrl } from '../../utils/qrSvgGenerator';
import CertificateQrCode from '../CertificateQrCode';

beforeEach(() => {
  localStorage.clear();
  resetAuthStoreForTests();
  resetGovernanceStoreForTests();
  window.history.pushState({}, '', '/');
});

afterEach(() => {
  cleanup();
});

describe('Public Certificate Verification Portal (/verify/:certificateId)', () => {
  it('renders authentic certificate details unauthenticated and displays Invalid for unknown IDs', () => {
    saveCertificateTemplate({
      courseId: 'pl_ml_01',
      courseTitle: 'Applied Machine Learning',
      mode: 'cohort',
      stampDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    const cert = issueOrEvaluateCourseCertificate({
      studentId: 'stu-ver-1',
      studentName: 'Maya Patel',
      courseId: 'pl_ml_01',
      courseTitle: 'Applied Machine Learning',
      activeLearningPct: 92,
      examPassed: true,
    });
    teacherSignCertificate({
      certId: cert.id,
      teacherId: 'usr-teacher-aris',
      teacherName: 'Dr. Aris Thorne',
      signatureText: 'Dr. Aris Thorne',
    });

    // Unauthenticated navigation to /verify/:certificateId
    window.history.pushState({}, '', `/verify/${cert.id}`);
    render(<App />);

    expect(screen.getByTestId('public-certificate-verifier')).toBeInTheDocument();
    expect(screen.getByTestId('verify-status-authentic')).toHaveTextContent(
      'Authentic • Issued by cogniraAI'
    );
    expect(screen.getByText('Maya Patel')).toBeInTheDocument();
    expect(screen.getByText('Applied Machine Learning')).toBeInTheDocument();
    expect(screen.getByText('92% Verified')).toBeInTheDocument();
    expect(screen.getByText('Dr. Aris Thorne')).toBeInTheDocument();
    expect(screen.getByAltText('Official Institutional Stamp')).toBeInTheDocument();
    expect(screen.getByTestId('certificate-qr-code')).toBeInTheDocument();

    // Manual lookup for unknown certificate ID -> Invalid / Revoked Certificate
    const input = screen.getByLabelText('Certificate ID lookup');
    fireEvent.change(input, { target: { value: 'UNKNOWN-CERT-999' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify Credential/i }));
    expect(screen.getByTestId('verify-status-invalid')).toHaveTextContent(
      'Invalid / Revoked Certificate'
    );
  });

  it('supports ?verify= fallback query parameter without login', () => {
    window.history.pushState({}, '', '/?verify=NONEXISTENT-ID');
    render(<App />);
    expect(screen.getByTestId('public-certificate-verifier')).toBeInTheDocument();
    expect(screen.getByTestId('verify-status-invalid')).toBeInTheDocument();
  });
});

describe('Zero-Dependency SVG QR Code Generator', () => {
  it('outputs deterministic, valid <svg> markup encoding the exact verification URL', () => {
    const url = 'https://cognira-ai-lms.netlify.app/verify/cert-12345';
    const svg1 = generateQrSvgString(url, { size: 100 });
    const svg2 = generateQrSvgString(url, { size: 100 });

    expect(svg1).toBe(svg2);
    expect(svg1.startsWith('<svg ')).toBe(true);
    expect(svg1.endsWith('</svg>')).toBe(true);
    expect(svg1).toContain(`data-qr-value="${url}"`);

    const dataUrl = generateQrSvgDataUrl(url);
    expect(dataUrl.startsWith('data:image/svg+xml;utf8,')).toBe(true);

    render(<CertificateQrCode certificateId="cert-12345" />);
    const qrEl = screen.getByTestId('certificate-qr-code');
    expect(qrEl.getAttribute('data-qr-url')).toContain('/verify/cert-12345');
    expect(qrEl.querySelector('svg')).toBeTruthy();
  });
});
