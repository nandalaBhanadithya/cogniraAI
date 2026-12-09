import { isCertificateSigned } from '../services/gatingEngine';
// src/components/CertificateVerifier.jsx
import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  Award,
  ArrowLeft,
  CalendarCheck2,
  UserCheck,
  Sparkles,
} from 'lucide-react';
import { findCertificateByIdOrCode } from '../services/governanceService';
import CertificateQrCode from './CertificateQrCode';

export default function CertificateVerifier({
  certificateId = '',
  onNavigate,
  onBackToLogin,
}) {
  const [lookupInput, setLookupInput] = useState(certificateId || '');
  const [activeQueryId, setActiveQueryId] = useState(certificateId || '');

  useEffect(() => {
    setLookupInput(certificateId || '');
    setActiveQueryId(certificateId || '');
  }, [certificateId]);

  const cert = activeQueryId ? findCertificateByIdOrCode(activeQueryId.trim()) : null;
  const isAuthentic = isCertificateSigned(cert);

  const handleLookupSubmit = (e) => {
    e.preventDefault();
    const trimmed = lookupInput.trim();
    if (!trimmed) return;
    setActiveQueryId(trimmed);
    onNavigate?.(`/verify/${encodeURIComponent(trimmed)}`);
  };

  return (
    <div
      data-testid="public-certificate-verifier"
      className="min-h-screen bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6 transition-colors"
    >
      <div className="w-full max-w-2xl space-y-5">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-md">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white">
                cognira<span className="text-indigo-600 dark:text-indigo-400">AI</span> Verification Portal
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Public Credential &amp; Institutional Stamp Registry
              </p>
            </div>
          </div>

          {onBackToLogin && (
            <button
              type="button"
              onClick={onBackToLogin}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Workspace Login</span>
            </button>
          )}
        </div>

        {/* Manual Lookup Form */}
        <form
          onSubmit={handleLookupSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row gap-3 shadow-sm"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Paste Certificate ID or Verification Code (e.g., CGN-...)"
              aria-label="Certificate ID lookup"
              className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0"
          >
            Verify Credential
          </button>
        </form>

        {/* Verification Result Card */}
        {activeQueryId && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-xl">
            {isAuthentic ? (
              <>
                <div
                  role="status"
                  data-testid="verify-status-authentic"
                  className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 flex items-center gap-3"
                >
                  <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div>
                    <p className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                      Authentic • Issued by cogniraAI
                    </p>
                    <p className="text-xs text-emerald-700/80 dark:text-emerald-200/80">
                      This digital credential has been cryptographically matched against our institutional registry.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
                  <div className="space-y-4 flex-1">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Awarded To
                      </p>
                      <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {cert.student_name || cert.studentName}
                      </h1>
                    </div>

                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Course Completed
                      </p>
                      <p className="text-lg font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                        {cert.course_name || cert.courseTitle}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                      <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <CalendarCheck2 className="w-3.5 h-3.5 text-indigo-500" />
                          <span>Completion Date</span>
                        </p>
                        <p className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                          {new Date(cert.publishedAt || cert.issuedAt).toLocaleDateString()}
                        </p>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                          <span>Active Learning / Score</span>
                        </p>
                        <p className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {cert.activeLearningPct}% Verified
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-2 shrink-0">
                    <CertificateQrCode
                      certificateId={cert.certificate_number || cert.id}
                      size={108}
                    />
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {cert.certificate_number || cert.verificationId || cert.id}
                    </span>
                  </div>
                </div>

                {/* Signatures & Institutional Stamp */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Certificate ID
                    </p>
                    <p className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {cert.verificationId || cert.id}
                    </p>
                  </div>

                  {cert.teacherSignature && (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                        <span>Instructor Digital Signature</span>
                      </p>
                      <p className="font-bold italic text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {cert.teacherSignature}
                      </p>
                    </div>
                  )}

                  {cert.stampDataUrl && (
                    <div className="flex items-center gap-2">
                      <img
                        src={cert.stampDataUrl}
                        alt="Official Institutional Stamp"
                        className="h-12 w-12 object-contain rounded-xl bg-white p-1 border border-slate-200"
                      />
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div
                role="alert"
                data-testid="verify-status-invalid"
                className="p-5 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-start gap-3"
              >
                <ShieldAlert className="w-6 h-6 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-rose-800 dark:text-rose-300">
                    Invalid / Revoked Certificate
                  </p>
                  <p className="text-xs text-rose-700/90 dark:text-rose-200/80">
                    No active, published credential matched ID{' '}
                    <span className="font-mono font-bold">{activeQueryId}</span>. Please double-check the certificate code or contact the issuing institution.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
