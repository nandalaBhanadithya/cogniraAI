// src/components/CourseCompletionModal.jsx
import React, { useState } from 'react';
import { X, Download, Eye, Award, CheckCircle2, ArrowLeft } from 'lucide-react';
import { LinkedInIcon } from './BrandIcons';
import CertificateQrCode from './CertificateQrCode';
import {
  getCertificateTemplateConfig,
  logCertificateShare,
} from '../services/certificateService';
import { downloadCertificatePdf } from '../utils/certificatePdfGenerator';
import { getCourseBrandingConfig } from '../services/playlistClient';

export function A4CertificatePreview({ certificate, template = null, compact = false }) {
  if (!certificate) return null;
  const tpl =
    template ||
    getCertificateTemplateConfig(certificate.course_id || certificate.courseId);
  const fields = tpl?.enabledFields || {};
  const isPurple = (tpl?.accentTheme || certificate.accentTheme) === 'purple';

  const certNum =
    certificate.certificate_id || certificate.certificate_number || certificate.verificationId || 'CERT-2026-000001';
  const branding = getCourseBrandingConfig(certificate.course_id || certificate.courseId || '');
  const studentName = certificate.student_name || certificate.studentName || 'Student';
  const courseName = certificate.course_name || certificate.courseTitle || 'Course';
  const instructorName =
    certificate.instructor_name || certificate.teacherSignature || 'Course Instructor';
  const dateStr = new Date(
    certificate.completion_date || certificate.issued_at || Date.now()
  ).toLocaleDateString();
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://cognira.ai';
  const verifyUrl = `${origin}/verify/${encodeURIComponent(certNum)}`;

  const borderOuter = isPurple ? 'border-purple-700' : 'border-amber-600';
  const borderInner = isPurple ? 'border-purple-300' : 'border-amber-300';
  const accentText = isPurple ? 'text-purple-700' : 'text-amber-700';

  return (
    <div
      data-testid="a4-certificate-surface"
      className={`relative w-full aspect-[1122/794] bg-white text-slate-900 rounded-xl shadow-lg border-4 ${borderOuter} ${
        compact ? 'p-3' : 'p-6 sm:p-8'
      } flex flex-col justify-between select-none print:shadow-none overflow-hidden`}
    >
      {branding.apply_to_certificate && (branding.logoDataUrl || branding.watermarkText) && (
        <div
          aria-hidden="true"
          style={{ opacity: branding.opacity }}
          className={`pointer-events-none select-none absolute flex items-center gap-2 ${
            branding.watermarkPosition === 'top-left'
              ? 'top-6 left-6'
              : branding.watermarkPosition === 'top-right'
              ? 'top-6 right-6'
              : branding.watermarkPosition === 'bottom-right'
              ? 'bottom-6 right-6'
              : 'inset-0 justify-center'
          }`}
        >
          {branding.logoDataUrl && (
            <img src={branding.logoDataUrl} alt="" className={compact ? 'h-6 object-contain' : 'h-16 object-contain'} />
          )}
          {branding.watermarkText && (
            <span className={`${compact ? 'text-xs' : 'text-2xl'} font-mono font-extrabold text-slate-800`}>
              {branding.watermarkText}
            </span>
          )}
        </div>
      )}
      <div
        className={`w-full h-full border ${borderInner} ${
          compact ? 'p-3' : 'p-5 sm:p-7'
        } flex flex-col justify-between`}
      >
        {/* Top Header */}
        <div className="text-center space-y-1">
          {branding.apply_to_certificate && branding.logoDataUrl && (
            <img
              src={branding.logoDataUrl}
              alt="Brand Logo"
              className={`${compact ? 'h-5' : 'h-10'} mx-auto object-contain mb-1`}
            />
          )}
          <p
            className={`${
              compact ? 'text-[8px]' : 'text-[11px] sm:text-xs'
            } font-extrabold uppercase tracking-[0.22em] ${accentText}`}
          >
            cogniraAI Learning Platform
          </p>
          <h3
            className={`${
              compact ? 'text-xs' : 'text-lg sm:text-2xl'
            } font-extrabold tracking-wider text-slate-900`}
          >
            CERTIFICATE OF COMPLETION
          </h3>
        </div>

        {/* Center Recipient & Course */}
        <div className="text-center space-y-1.5 my-auto">
          <p className={`${compact ? 'text-[8px]' : 'text-xs sm:text-sm'} text-slate-500`}>
            This certifies that
          </p>
          {fields.studentName !== false && (
            <p
              className={`${
                compact ? 'text-sm' : 'text-2xl sm:text-4xl'
              } font-bold text-slate-900`}
              style={{ fontFamily: 'Georgia, serif' }}
            >
              {studentName}
            </p>
          )}
          <p className={`${compact ? 'text-[8px]' : 'text-xs sm:text-sm'} text-slate-500`}>
            has successfully completed
          </p>
          {fields.courseName !== false && (
            <p
              className={`${
                compact ? 'text-[10px]' : 'text-base sm:text-xl'
              } font-extrabold ${accentText}`}
            >
              {courseName}
            </p>
          )}
          <div
            className={`flex flex-wrap items-center justify-center gap-2 pt-1 ${
              compact ? 'text-[7px]' : 'text-[11px] sm:text-xs'
            } font-semibold text-slate-600`}
          >
            {fields.completionDate !== false && <span>Completed: {dateStr}</span>}
            {fields.gradeScore && certificate.grade && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Grade: {certificate.grade}
              </span>
            )}
            {fields.courseDuration && certificate.course_duration && (
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                Duration: {certificate.course_duration}
              </span>
            )}
          </div>
        </div>

        {/* Bottom Signature & QR */}
        <div className="flex items-end justify-between gap-3 pt-2">
          <div className="text-left">
            {fields.instructorName !== false && (
              <div>
                {(tpl?.stampUrl || certificate.stampDataUrl) && !compact && (
                  <img
                    src={tpl?.stampUrl || certificate.stampDataUrl}
                    alt="Institutional Stamp"
                    className="h-8 object-contain mb-1"
                  />
                )}
                <p
                  className={`${
                    compact ? 'text-[9px]' : 'text-sm sm:text-base'
                  } italic text-slate-900`}
                  style={{ fontFamily: 'Georgia, serif' }}
                >
                  {instructorName}
                </p>
                <div className="border-t border-slate-400 pt-0.5 mt-0.5">
                  <p
                    className={`${
                      compact ? 'text-[7px]' : 'text-[10px]'
                    } font-bold uppercase tracking-wider text-slate-500`}
                  >
                    Instructor Signature
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-end gap-2.5 text-right">
            {fields.certificateId !== false && (
              <div>
                <p
                  className={`${
                    compact ? 'text-[7px]' : 'text-[10px] sm:text-[11px]'
                  } font-mono font-bold text-slate-700`}
                >
                  Certificate ID: {certNum}
                </p>
              </div>
            )}
            {fields.qrCode !== false && !compact && (
              <CertificateQrCode value={verifyUrl} size={64} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CourseCompletionModal({
  isOpen = false,
  onClose,
  certificate = null,
  initialView = 'celebration', // 'celebration' | 'preview'
  userId = '',
}) {
  const [view, setView] = useState(initialView);
  const [downloading, setDownloading] = useState(false);

  React.useEffect(() => {
    if (isOpen) setView(initialView);
  }, [isOpen, initialView]);

  if (!isOpen || !certificate) return null;

  const tpl = getCertificateTemplateConfig(
    certificate.course_id || certificate.courseId
  );
  const certNum =
    certificate.certificate_number || certificate.verificationId || '';
  const courseName = certificate.course_name || certificate.courseTitle || 'Course';
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://cognira.ai';
  const verifyUrl = `${origin}/verify/${encodeURIComponent(certNum)}`;
  const linkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(
    verifyUrl
  )}`;

  const handleDownload = async () => {
    setDownloading(true);
    await downloadCertificatePdf(certificate, tpl, userId);
    setDownloading(false);
  };

  const handleLinkedInShare = () => {
    logCertificateShare({
      certificateId: certificate.id,
      certificateNumber: certNum,
      userId: userId || certificate.user_id || '',
      channel: 'linkedin',
    });
    if (typeof window !== 'undefined') {
      window.open(linkedInUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div
      data-testid="course-completion-modal"
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
    >
      <div
        className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full overflow-hidden text-slate-900 dark:text-slate-100 ${
          view === 'preview' ? 'max-w-3xl' : 'max-w-md'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          {view === 'preview' ? (
            <button
              type="button"
              onClick={() => setView('celebration')}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <Award className="w-4 h-4" />
              <span>Course Credential</span>
            </span>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close completion modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {view === 'celebration' ? (
          <div className="p-6 sm:p-7 text-center space-y-5">
            <div className="text-4xl" aria-hidden="true">
              🎉
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-extrabold text-slate-900 dark:text-slate-100">
                Course Completed!
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                You have successfully completed
              </p>
              <p className="text-base font-extrabold text-indigo-600 dark:text-indigo-400">
                {courseName}
              </p>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-slate-700 dark:text-slate-300">
              Certificate ID: {certNum}
            </div>

            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/25 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Generating PDF...' : 'Download Certificate'}</span>
            </button>

            <div className="flex items-center justify-center gap-4 pt-1 text-xs font-bold">
              {tpl.automation?.allowLinkedInShare !== false && (
                <button
                  type="button"
                  onClick={handleLinkedInShare}
                  className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  <LinkedInIcon className="w-4 h-4" />
                  <span>Share on LinkedIn</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setView('preview')}
                className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>View Certificate</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            <A4CertificatePreview certificate={certificate} template={tpl} />
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>Verified • {certNum}</span>
              </span>
              <button
                type="button"
                onClick={handleDownload}
                disabled={downloading}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloading ? 'Generating PDF...' : 'Download Certificate'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
