import { CERTIFICATE_COPY, getCertificateTemplateConfig } from '../services/certificateService';
import { getCourseBrandingConfig } from '../services/playlistClient';

export const certificateTokens = ['student_name', 'course_title', 'grade', 'duration', 'completion_date', 'certificate_id'];

export function getCertificatePresentation(certificate = {}, template, showTokens = false) {
  const courseId = certificate.course_id || certificate.courseId;
  const resolved = template || getCertificateTemplateConfig(courseId);
  const rawCopy = { ...CERTIFICATE_COPY, ...resolved.copy };
  const fields = resolved.enabledFields || {};
  const branding = getCourseBrandingConfig(courseId || '');
  const code = certificate.certificate_id || certificate.certificate_number || certificate.verificationId || '';
  const origin = typeof window === 'undefined' ? 'https://cognira-ai-lms.netlify.app' : window.location.origin;
  const dateLabel = (date) => date && Number.isFinite(Date.parse(date))
    ? new Date(date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : '';
  const values = {
    student_name: certificate.student_name || certificate.studentName || 'Student',
    course_title: certificate.course_name || certificate.courseTitle || 'Course',
    grade: certificate.grade || '', duration: certificate.course_duration || '',
    completion_date: dateLabel(certificate.completion_date || certificate.issued_at || certificate.issuedAt),
    certificate_id: code,
  };
  const value = (key) => showTokens ? `{{${key}}}` : values[key];
  const interpolate = (text) => String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (token, key) =>
    certificateTokens.includes(key) ? value(key) : token);
  const copy = Object.fromEntries(Object.entries(rawCopy).map(([key, text]) => [key, interpolate(text)]));

  return {
    copy, code: value('certificate_id'),
    title: copy.title,
    recipient: value('student_name'),
    course: value('course_title'),
    signer: certificate.teacherSignature || copy.signerName || certificate.instructor_name || 'Course Instructor',
    signerRole: copy.signerRole || copy.signatureLabel,
    completionDate: fields.completionDate !== false
      ? value('completion_date') : '',
    signoffDate: dateLabel(certificate.signed_at),
    showId: fields.certificateId !== false && Boolean(code),
    showSigner: fields.instructorName !== false,
    verifyUrl: fields.qrCode !== false && code ? `${origin}/verify/${encodeURIComponent(code)}` : '',
    logos: [
      resolved.logoUrl || (branding.apply_to_certificate ? branding.logoDataUrl : ''),
      resolved.secondaryLogoUrl,
    ].filter(Boolean),
    stamp: resolved.stampUrl || certificate.stampDataUrl || '',
    signature: resolved.signatureUrl || '',
    watermark: interpolate(resolved.watermarkText ?? (branding.apply_to_certificate ? branding.watermarkText : '')),
    skills: [...new Set((Array.isArray(resolved.skills) ? resolved.skills : []).map((skill) => String(skill).trim()).filter(Boolean))].slice(0, 6),
    courseDetails: [
      fields.gradeScore && value('grade') ? `Grade: ${value('grade')}` : '',
      fields.courseDuration && value('duration') ? `Duration: ${value('duration')}` : '',
    ].filter(Boolean),
    accent: resolved.accentTheme === 'purple' ? '#5b36a0' : '#805523',
    paper: resolved.accentTheme === 'purple' ? '#f8f5ff' : '#fcf8f1',
  };
}
