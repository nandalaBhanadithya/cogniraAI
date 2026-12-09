import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CourseCompletionModal, { A4CertificatePreview } from '../CourseCompletionModal';
import { downloadCertificatePdf, generateCertificatePdfBlob } from '../../utils/certificatePdfGenerator';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('lays out issuer marks, achievement, verification, and signer in distinct sections', () => {
  const logo = 'data:image/png;base64,AA==';
  render(<A4CertificatePreview certificate={{
    student_name: 'Alex Liu', course_name: 'Python Fundamentals', certificate_number: 'TEST-001',
    issued_at: '2026-12-08T00:00:00Z',
  }} template={{
    logoUrl: logo, secondaryLogoUrl: logo, stampUrl: logo, signatureUrl: logo,
    copy: { signerName: 'Maya Patel', signerRole: 'Program Lead' }, skills: ['Python', 'Lists'],
  }} />);
  const surface = screen.getByTestId('a4-certificate-surface');
  const header = surface.querySelector('header');
  const footer = surface.querySelector('footer');
  expect(within(header).getByAltText('Issuer logo')).toBeTruthy();
  expect(within(header).getByAltText('Secondary issuer logo')).toBeTruthy();
  expect(within(header).getByAltText('Institutional stamp')).toBeTruthy();
  expect(screen.getByText('Python Fundamentals')).toBeTruthy();
  expect(screen.getByRole('list', { name: 'Certificate skills' }).textContent).toContain('Lists');
  expect(within(footer).getByAltText('Signature')).toBeTruthy();
  expect(within(footer).getByText('Program Lead')).toBeTruthy();
  expect(within(footer).getByRole('link').getAttribute('href')).toMatch(/\/verify\/TEST-001$/);
});

it('keeps the same recipient, skills, signer, and clickable verification in the PDF fallback', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const blob = await generateCertificatePdfBlob({
    student_name: 'Alex Liu', course_name: 'Python Fundamentals', certificate_number: 'TEST-001',
  }, { copy: { signerRole: 'Program Lead' }, skills: ['Python', 'Lists'] });
  const pdf = await blob.text();
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  expect(pdf).toContain('Alex Liu');
  expect(pdf).toContain('Python / Lists');
  expect(pdf).toContain('Program Lead');
  expect(pdf).toContain('/Subtype /Link');
  expect(pdf).toContain('/verify/TEST-001');
});

it('blocks unsigned certificate preview and download and displays signed dates once released', async () => {
  const pending = { student_name: 'Alex Liu', course_name: 'Python', certificate_number: 'CERT-2026-123456',
    status: 'pending_teacher_signoff', completion_date: '2026-12-01T05:00:00Z' };
  const { rerender } = render(<CourseCompletionModal isOpen certificate={pending} initialView="preview" />);
  expect(screen.queryByTestId('a4-certificate-surface')).toBeNull();
  expect(await downloadCertificatePdf(pending)).toBeNull();
  rerender(<CourseCompletionModal isOpen certificate={{ ...pending, status: 'published', signed_at: '2026-12-02T05:00:00Z' }} initialView="preview" />);
  const surface = screen.getByTestId('a4-certificate-surface');
  expect(surface.textContent).toContain('Completed');
  expect(surface.textContent).toContain('Signed off');
  expect(surface.textContent).toContain('CERT-2026-123456');
});
