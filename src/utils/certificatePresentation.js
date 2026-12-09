import { CERTIFICATE_COPY, getCertificateTemplateConfig } from '../services/certificateService';
import { getCourseBrandingConfig } from '../services/playlistClient';

export function getCertificatePresentation(certificate = {}, template) {
  const courseId = certificate.course_id || certificate.courseId;
  const resolved = template || getCertificateTemplateConfig(courseId);
  const copy = { ...CERTIFICATE_COPY, ...resolved.copy };
  const fields = resolved.enabledFields || {};
  const branding = getCourseBrandingConfig(courseId || '');
  const code = certificate.certificate_id || certificate.certificate_number || certificate.verificationId || '';
  const origin = typeof window === 'undefined' ? 'https://cognira-ai-lms.netlify.app' : window.location.origin;
  const dateLabel = (date) => date && Number.isFinite(Date.parse(date))
    ? new Date(date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : '';

  return {
    copy, code,
    title: copy.title,
    recipient: certificate.student_name || certificate.studentName || 'Student',
    course: certificate.course_name || certificate.courseTitle || 'Course',
    signer: certificate.teacherSignature || copy.signerName || certificate.instructor_name || 'Course Instructor',
    signerRole: copy.signerRole || copy.signatureLabel,
    completionDate: fields.completionDate !== false
      ? dateLabel(certificate.completion_date || certificate.issued_at || certificate.issuedAt) : '',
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
    watermark: branding.apply_to_certificate ? branding.watermarkText : '',
    skills: [...new Set((Array.isArray(resolved.skills) ? resolved.skills : []).map((skill) => String(skill).trim()).filter(Boolean))].slice(0, 6),
    courseDetails: [
      fields.gradeScore && certificate.grade ? `Grade: ${certificate.grade}` : '',
      fields.courseDuration && certificate.course_duration ? `Duration: ${certificate.course_duration}` : '',
    ].filter(Boolean),
    accent: resolved.accentTheme === 'purple' ? '#5b36a0' : '#805523',
    paper: resolved.accentTheme === 'purple' ? '#f8f5ff' : '#fcf8f1',
  };
}
