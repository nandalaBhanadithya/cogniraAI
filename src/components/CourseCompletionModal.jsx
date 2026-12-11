import { isCertificateSigned } from '../services/gatingEngine';
// src/components/CourseCompletionModal.jsx
import React, { useState } from 'react';
import { X, Download, Eye, Award, CheckCircle2, ArrowLeft } from 'lucide-react';
import { LinkedInIcon } from './BrandIcons';
import {
  hydrateCertificateTemplates,
  getCertificateTemplateConfig,
  logCertificateShare,
} from '../services/certificateService';
import { downloadCertificatePdf } from '../utils/certificatePdfGenerator';
import { getCertificatePresentation } from '../utils/certificatePresentation';

export function A4CertificatePreview({ certificate, template = null, compact = false, showTokens = false, editing = false }) {
  if (!certificate) return null;
  const design = getCertificatePresentation(certificate, template, showTokens);
  const hasIssueDetails = design.completionDate || design.signoffDate || design.showId;
  const footerColumns = Number(Boolean(hasIssueDetails)) + Number(Boolean(design.verifyUrl)) + Number(design.showSigner);
  return (
    <div data-testid="a4-certificate-surface"
      className={`relative isolate mx-auto aspect-[297/210] w-full overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900 ${compact ? '' : 'shadow-lg'} [container-type:inline-size]`}
      style={{ '--certificate-accent': design.accent, '--certificate-paper': design.paper }}>
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-[1.2%] bg-[var(--certificate-accent)]" />
      <div aria-hidden="true" className="absolute inset-[2.7%] border border-[var(--certificate-accent)]/30" />
      <div aria-hidden="true" className="absolute right-0 top-0 h-[33%] w-[29%] bg-[var(--certificate-paper)] [clip-path:polygon(0_0,100%_0,100%_100%)]" />
      {design.watermark && <p aria-hidden="true" data-certificate-field="watermarkText"
        className={`${editing ? 'cursor-pointer' : 'pointer-events-none'} absolute inset-x-[9%] top-[42%] select-none text-center font-serif text-[8cqw] font-bold text-slate-900/[0.045]`}>
        {design.watermark}
      </p>}
      <div className="absolute inset-x-[7%] inset-y-[6%] grid grid-rows-[auto_1fr_auto] gap-[2cqw]">
        <header className="flex min-h-[6cqw] items-start justify-between gap-[3cqw]">
          <div className="flex min-w-0 items-center gap-[1.3cqw]">
            {design.logos.map((logo, index) => <img key={index} src={logo} alt={index ? 'Secondary issuer logo' : 'Issuer logo'}
              data-certificate-field={index ? 'secondaryLogoUrl' : 'logoUrl'}
              className="h-[5.5cqw] max-w-[13cqw] object-contain" />)}
            {design.copy.issuer && <p data-certificate-field="issuer" className="max-w-[24cqw] break-words text-[1.65cqw] font-bold leading-tight text-[var(--certificate-accent)]">{design.copy.issuer}</p>}
          </div>
          {design.stamp && <img data-certificate-field="stampUrl" src={design.stamp} alt="Institutional stamp" className="h-[11cqw] w-[11cqw] shrink-0 object-contain" />}
        </header>
        <section aria-label="Certificate achievement" className="flex min-h-0 flex-col items-center justify-center gap-[1.15cqw] text-center">
          <h3 data-certificate-field="title" className="max-w-full break-words font-serif text-[4.7cqw] font-bold leading-none tracking-tight">{design.title}</h3>
          {design.copy.introduction && <p data-certificate-field="introduction" className="text-[1.8cqw] leading-tight text-slate-600">{design.copy.introduction}</p>}
          <p data-certificate-field="introduction" className="max-w-full break-words font-serif text-[5.5cqw] font-bold leading-none text-[var(--certificate-accent)]">{design.recipient}</p>
          <div aria-hidden="true" className="w-3/5 border-t border-[var(--certificate-accent)]/40" />
          {design.copy.completion && <p data-certificate-field="completion" className="text-[1.7cqw] leading-tight text-slate-600">{design.copy.completion}</p>}
          <p data-certificate-field="completion" className="max-w-full break-words text-[3cqw] font-extrabold leading-tight">{design.course}</p>
          {design.courseDetails.length > 0 && <p className="text-[1.5cqw] text-slate-600">{design.courseDetails.join(' / ')}</p>}
          {design.skills.length > 0 && (
            <ul data-certificate-field="skills" aria-label="Certificate skills" className="flex flex-wrap justify-center gap-[0.6cqw] text-[1.4cqw] font-semibold text-[var(--certificate-accent)]">
              {design.skills.map((skill) => <li key={skill} className="rounded-full bg-[var(--certificate-paper)] px-[1.1cqw] py-[0.35cqw]">{skill}</li>)}
            </ul>
          )}
        </section>
        {footerColumns > 0 && (
          <footer className="grid items-end gap-[2cqw] border-t border-slate-200 pt-[1.1cqw] text-[1.45cqw] leading-snug"
            style={{ gridTemplateColumns: `repeat(${footerColumns}, minmax(0, 1fr))` }}>
            {hasIssueDetails && (
              <div className="min-w-0 break-words">
                {design.completionDate && <p data-certificate-field="completionDate"><span className="text-slate-600">Completed </span><strong>{design.completionDate}</strong></p>}
                {design.signoffDate && <p><span className="text-slate-600">Signed off </span><strong>{design.signoffDate}</strong></p>}
                {design.showId && <p data-certificate-field="certificateId" className="font-mono text-slate-600">{design.code}</p>}
              </div>
            )}
            {design.verifyUrl && (editing ? <span data-certificate-field="qrCode" className="justify-self-center text-center">Verify certificate</span> : <a href={design.verifyUrl}
              className="justify-self-center text-center font-bold text-[var(--certificate-accent)] underline underline-offset-2">Verify certificate</a>)}
            {design.showSigner && (
              <div className="min-w-0 justify-self-end break-words text-right">
                {design.signature && <img data-certificate-field="signatureUrl" src={design.signature} alt="Signature" className="ml-auto h-[4.2cqw] max-w-full object-contain" />}
                <p data-certificate-field="signerName" className="font-bold">{design.signer}</p>
                {design.signerRole && <p data-certificate-field="signerRole" className="text-slate-600">{design.signerRole}</p>}
              </div>
            )}
          </footer>
        )}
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
  const [remoteTemplate, setRemoteTemplate] = useState(null);
  const courseId = certificate?.course_id || certificate?.courseId;
  React.useEffect(() => {
    if (!isOpen || !courseId) return undefined;
    let active = true;
    hydrateCertificateTemplates(courseId).then((value) => {
      if (active) setRemoteTemplate({ courseId, value });
    });
    const refresh = () => { if (active) setRemoteTemplate({ courseId, value: getCertificateTemplateConfig(courseId) }); };
    window.addEventListener('cognira-cert-template-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      active = false;
      window.removeEventListener('cognira-cert-template-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [isOpen, courseId]);

  React.useEffect(() => {
    if (isOpen) setView(initialView);
  }, [isOpen, initialView]);

  if (!isOpen || !isCertificateSigned(certificate)) return null;

  const tpl = remoteTemplate?.courseId === courseId
    ? remoteTemplate?.value || getCertificateTemplateConfig(courseId)
    : getCertificateTemplateConfig(courseId);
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
