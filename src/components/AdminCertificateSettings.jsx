import { CertificateSignoffReview } from './AssessmentActivityReview';
import { hydrateLearningReview } from '../services/learningReviewService';
import { isCertificatePendingSignoff, isCertificateSigned } from '../services/gatingEngine';
// src/components/AdminCertificateSettings.jsx
import React, { useEffect, useState } from 'react';
import {
  Award,
  Sliders,
  CheckSquare,
  Search,
  Eye,
  Download,
  RefreshCw,
  Ban,
  Plus,
  X,
  UploadCloud,
} from 'lucide-react';
import {
  getCertificateTemplateConfig,
  saveCertificateTemplateConfig,
  hydrateCertificateTemplates,
  syncCertificateTemplate,
  listCertificates,
  issueCertificateIfEligible,
  revokeCertificate,
  reissueCertificate,
} from '../services/certificateService';
import { downloadCertificatePdf } from '../utils/certificatePdfGenerator';
import CourseCompletionModal, { A4CertificatePreview } from './CourseCompletionModal';
import CrushDeleteButton from './CrushDeleteButton';
import { listTeacherPlaylists } from '../services/playlistClient';

const FIELD_DEFS = [
  { key: 'studentName', label: 'Student Full Name', locked: true },
  { key: 'courseName', label: 'Course Name', locked: true },
  { key: 'completionDate', label: 'Completion Date', locked: false },
  { key: 'certificateId', label: 'Certificate ID', locked: false },
  { key: 'qrCode', label: 'Verification link', locked: false },
  { key: 'instructorName', label: 'Instructor Name', locked: false },
  { key: 'gradeScore', label: 'Grade / Score', locked: false },
  { key: 'courseDuration', label: 'Course Duration', locked: false },
];

export default function AdminCertificateSettings({ users = [], onNotify }) {
  const [template, setTemplate] = useState(() => getCertificateTemplateConfig('__default__'));
  const [templateCourseId, setTemplateCourseId] = useState('__default__');
  const [draft, setDraft] = useState(null);
  const [templateError, setTemplateError] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  useEffect(() => {
    let active = true;
    hydrateCertificateTemplates(templateCourseId).then(() => {
      if (active) setTemplate(getCertificateTemplateConfig(templateCourseId));
    });
    return () => { active = false; };
  }, [templateCourseId]);
  const [uploading, setUploading] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [certs, setCerts] = useState(() => listCertificates());
  const [searchQuery, setSearchQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');
  const [previewCert, setPreviewCert] = useState(null);
  const [reviewCert, setReviewCert] = useState(null);
  useEffect(() => {
    let active = true;
    hydrateLearningReview().then(() => { if (active) setCerts(listCertificates()); });
    return () => { active = false; };
  }, []);

  // Manual Issue modal state
  const [manualOpen, setManualOpen] = useState(false);
  const [manualStudentId, setManualStudentId] = useState('');
  const [manualCourseId, setManualCourseId] = useState('');

  const courses = listTeacherPlaylists()?.playlists || [];
  const students = users.filter((u) => u.role === 'student' || !u.role);

  const refreshCerts = () => setCerts(listCertificates());

  const updateTemplate = (patch) => {
    if (savingTemplate) return false;
    try {
      const updated = saveCertificateTemplateConfig(templateCourseId, patch);
      setTemplate(updated);
      setTemplateError('');
      setSavingTemplate(true);
      void syncCertificateTemplate(updated).then((result) => {
        if (result?.ok) {
          setTemplate(getCertificateTemplateConfig(templateCourseId));
          onNotify?.('Certificate template saved to the database.');
        } else {
          setTemplateError(result?.error || 'Template saved in this browser. Database sync is unavailable.');
        }
      }).finally(() => setSavingTemplate(false));
      return true;
    } catch {
      setTemplateError('Could not save the template. Browser storage may be full.');
      return false;
    }
  };

  const toggleField = (key) => {
    if (key === 'studentName' || key === 'courseName') return;
    updateTemplate({
      enabledFields: {
        ...template.enabledFields,
        [key]: !template.enabledFields[key],
      },
    });
  };

  const toggleAutomation = (key) => {
    updateTemplate({
      automation: {
        ...template.automation,
        [key]: !template.automation[key],
      },
    });
  };

  const uploadAsset = async (event, key) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setTemplateError('Choose a PNG, JPEG or WebP image up to 5 MB.');
      return;
    }
    setUploading(true);
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const scale = Math.min(1, 500 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/webp', 0.88);
      setDraft((current) => ({ ...current, [key]: dataUrl }));
      setTemplateError('');
    } catch {
      setTemplateError('This image could not be opened. Choose another file.');
    } finally {
      URL.revokeObjectURL(url);
      setUploading(false);
    }
  };

  const handleManualIssueSubmit = async (e) => {
    e.preventDefault();
    const stu = students.find((s) => s.id === manualStudentId) || {
      id: manualStudentId || 'stu-manual',
      name: 'Enrolled Student',
      email: '',
    };
    const course = courses.find((c) => (c.id || c._id) === manualCourseId) || courses[0];
    const res = await issueCertificateIfEligible({
      userId: stu.id,
      studentName: stu.name,
      studentEmail: stu.email,
      courseId: course?.id || course?._id || 'course-default',
      courseName: course?.title || 'cogniraAI Course',
      instructorName: 'Course Instructor',
      forceManual: true,
    });
    if (res.ok) {
      refreshCerts();
      setManualOpen(false);
      onNotify?.(`Requested certificate sign-off for ${stu.name}.`);
    }
  };

  const sampleCert = {
    id: 'preview-sample',
    certificate_number: 'DSA-2026-88421',
    student_name: 'Alex Liu',
    course_name: 'Data Structures & Algorithms',
    instructor_name: 'Dr. Aris Thorne',
    completion_date: new Date().toISOString(),
    grade: '94%',
    course_duration: '12 hrs',
    accentTheme: template.accentTheme,
  };

  const filteredCerts = certs.filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    const matchesQ =
      !q ||
      String(c.student_name || '').toLowerCase().includes(q) ||
      String(c.course_name || '').toLowerCase().includes(q) ||
      String(c.certificate_number || '').toLowerCase().includes(q);
    const matchesCourse =
      courseFilter === 'all' || (c.course_id || c.courseId) === courseFilter;
    return matchesQ && matchesCourse;
  });

  return (
    <div data-testid="admin-certificate-settings" className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Award className="w-5 h-5 text-indigo-500" />
            <span>Certificate Settings &amp; Issuance</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure A4 templates, Dual-Gate automation rules, visible fields, and manage issued credentials.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setManualStudentId(students[0]?.id || '');
            setManualCourseId(courses[0]?.id || courses[0]?._id || '');
            setManualOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Manual Issue Certificate</span>
        </button>
      </div>

      {/* Top 3-Column Grid: 1. Template Card | 2. Automation Settings | 3. Certificate Fields */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 1. Template Card */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Template Preview
            </h3>
            <button
              type="button"
              disabled={uploading}
              onClick={() => {
                setDraft(editingTemplate ? null : template);
                setTemplateError('');
                setEditingTemplate(!editingTemplate);
              }}
              className="px-3 py-1 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 text-xs font-bold cursor-pointer"
            >
              {editingTemplate ? 'Cancel Editing' : 'Edit Template'}
            </button>
          </div>

          <label className="block text-xs font-bold">
            Certificate template
            <select
              value={templateCourseId}
              disabled={editingTemplate || savingTemplate}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-700"
              onChange={(event) => {
                setTemplateCourseId(event.target.value);
                setTemplate(getCertificateTemplateConfig(event.target.value));
                setTemplateError('');
              }}
            >
              <option value="__default__">Default for all courses</option>
              {courses.map((course) => (
                <option key={course.id || course._id} value={course.id || course._id}>{course.title}</option>
              ))}
            </select>
          </label>
          <A4CertificatePreview certificate={sampleCert} template={draft || template} compact />
          {templateError && <p role="alert" className="text-xs text-rose-600">{templateError}</p>}

          {editingTemplate && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 dark:text-slate-300">Accent Theme</span>
                <div className="inline-flex gap-1.5">
                  {['gold', 'purple'].map((theme) => (
                    <button
                      key={theme}
                      type="button"
                      onClick={() => setDraft({ ...draft, accentTheme: theme })}
                      className={`px-3 py-1 rounded-lg font-bold capitalize cursor-pointer ${
                        draft.accentTheme === theme
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {theme}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-700 dark:text-slate-300">Approval Mode</span>
                <select
                  aria-label="Approval Mode"
                  value={draft.approvalMode}
                  onChange={(e) => setDraft({ ...draft, approvalMode: e.target.value })}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  <option value="universal">Universal (Auto-Issue)</option>
                  <option value="cohort">Cohort (Teacher Signature Required)</option>
                </select>
              </div>

              {[
                ['issuer', 'Issuer name'],
                ['title', 'Certificate title'],
                ['introduction', 'Text before learner name'],
                ['completion', 'Text before course name'],
                ['signatureLabel', 'Default signer role'],
                ['signerName', 'Signer name override'],
                ['signerRole', 'Signer role or organization'],
              ].map(([key, label]) => (
                <label key={key} className="block font-semibold">
                  {label}
                  <input
                    value={draft.copy[key]}
                    maxLength={key === 'title' ? 80 : 120}
                    onChange={(event) => setDraft({ ...draft, copy: { ...draft.copy, [key]: event.target.value } })}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-700"
                  />
                </label>
              ))}
              <label className="block font-semibold">
                Skills (comma-separated, up to six)
                <input
                  value={draft.skillsText ?? (draft.skills || []).join(', ')}
                  maxLength={200}
                  onChange={(event) => {
                    const skillsText = event.target.value;
                    const skills = skillsText.split(',').map((skill) => skill.trim().slice(0, 32)).filter(Boolean).slice(0, 6);
                    setDraft({ ...draft, skillsText, skills });
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent p-2 dark:border-slate-700"
                />
              </label>
              {[
                ['logoUrl', 'Primary logo'],
                ['secondaryLogoUrl', 'Secondary logo'],
                ['signatureUrl', 'Signature image'],
                ['stampUrl', 'Institutional stamp'],
              ].map(([key, label]) => (
                <div key={key} className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 font-semibold dark:border-slate-700">
                    <UploadCloud className="w-3.5 h-3.5 text-indigo-500" />
                    Upload {label}
                    <input type="file" disabled={uploading} accept="image/png,image/jpeg,image/webp" className="sr-only"
                      onChange={(event) => uploadAsset(event, key)} />
                  </label>
                  {draft[key] && (
                    <button type="button" disabled={uploading} aria-label={`Remove ${label}`}
                      className="rounded-lg px-2 py-1 text-rose-600" onClick={() => setDraft({ ...draft, [key]: '' })}>
                      Remove
                    </button>
                  )}
                </div>
              ))}
              <button type="button" disabled={uploading || savingTemplate || !draft.copy.title.trim()}
                className="rounded-lg bg-indigo-600 px-3 py-2 font-bold text-white disabled:opacity-50"
                onClick={() => {
                  const { copy, logoUrl, secondaryLogoUrl, signatureUrl, stampUrl, accentTheme, approvalMode, skills } = draft;
                  if (updateTemplate({ copy, logoUrl, secondaryLogoUrl, signatureUrl, stampUrl, accentTheme, approvalMode, skills })) {
                    setDraft(null);
                    setEditingTemplate(false);
                  }
                }}>
                Save Template
              </button>
            </div>
          )}
        </section>

        {/* 2. Automation Settings */}
        <section className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-indigo-500" />
            <span>Automation Settings</span>
          </h3>
          <div className="space-y-3 text-xs">
            {[
              {
                key: 'autoGenerateOnComplete',
                label: 'Auto-generate certificate on course completion',
              },
              {
                key: 'autoEmailStudent',
                label: "Automatically send certificate to student's email",
              },
              {
                key: 'allowLinkedInShare',
                label: 'Allow students to share certificate on LinkedIn',
              },
            ].map((item) => {
              const checked = Boolean(template.automation?.[item.key]);
              return (
                <label
                  key={item.key}
                  className="flex items-start justify-between gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  <span className="font-semibold text-slate-700 dark:text-slate-300 leading-snug">
                    {item.label}
                  </span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAutomation(item.key)}
                    className="w-4 h-4 rounded accent-indigo-600 mt-0.5 shrink-0"
                  />
                </label>
              );
            })}
          </div>
        </section>

        {/* 3. Certificate Fields Checkboxes */}
        <section className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-indigo-500" />
            <span>Certificate Fields</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {FIELD_DEFS.map((f) => {
              const checked = Boolean(template.enabledFields?.[f.key]);
              return (
                <label
                  key={f.key}
                  className={`flex items-center gap-2 p-2.5 rounded-xl border ${
                    f.locked
                      ? 'bg-slate-100/70 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 opacity-80 cursor-not-allowed'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 cursor-pointer hover:border-indigo-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={f.locked}
                    onChange={() => toggleField(f.key)}
                    className="w-4 h-4 rounded accent-indigo-600 shrink-0"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {f.label}
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      </div>

      {/* 4. Issued Certificates Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Issued Certificates ({filteredCerts.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student, course, ID..."
                aria-label="Search issued certificates"
                className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              />
            </div>
            <select
              aria-label="Filter certificates by course"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold"
            >
              <option value="all">All Courses</option>
              {courses.map((c) => (
                <option key={c.id || c._id} value={c.id || c._id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredCerts.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
            No issued certificates match your filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Student</th>
                  <th className="py-2.5 px-3">Course</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Certificate ID</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredCerts.map((cert) => (
                  <tr key={cert.id} data-crush-source>
                    <td className="py-2.5 px-3 font-semibold">{cert.student_name}</td>
                    <td className="py-2.5 px-3">{cert.course_name}</td>
                    <td className="py-2.5 px-3 text-slate-500">
                      {new Date(cert.completion_date || cert.issued_at).toLocaleDateString()}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      {cert.certificate_number}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          cert.status === 'issued' || cert.status === 'published'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : cert.status === 'revoked'
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {cert.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewCert(cert)}
                          title="View"
                          disabled={!isCertificateSigned(cert)}
                          className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-indigo-500" />
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadCertificatePdf(cert)}
                          title="Download PDF"
                          disabled={!isCertificateSigned(cert)}
                          className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-emerald-500" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const result = await reissueCertificate(cert.id);
                            refreshCerts();
                            onNotify?.(result?.ok ? `Requested another sign-off for ${cert.student_name}.` : result?.error);
                          }}
                          title="Re-issue"
                          className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
                        </button>
                        {isCertificatePendingSignoff(cert) && <button type="button"
                          onClick={() => setReviewCert(cert)}
                          className="rounded-lg bg-indigo-100 px-2 py-1 text-xs font-bold text-indigo-800">
                          Review sign-off
                        </button>}
                        {cert.status !== 'revoked' && (
                          <CrushDeleteButton
                            previewTitle={cert.certificate_number}
                            title="Revoke"
                            aria-label={`Revoke ${cert.certificate_number}`}
                            onDelete={async () => {
                              const result = await revokeCertificate(cert.id);
                              refreshCerts();
                              onNotify?.(result?.error || `Revoked certificate ${cert.certificate_number}.`);
                            }}
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </CrushDeleteButton>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Manual Issue Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleManualIssueSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Manual Issue Certificate</h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Student</label>
              <select
                value={manualStudentId}
                onChange={(e) => setManualStudentId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Course</label>
              <select
                value={manualCourseId}
                onChange={(e) => setManualCourseId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              >
                {courses.map((c) => (
                  <option key={c.id || c._id} value={c.id || c._id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
              >
                Issue Certificate
              </button>
            </div>
          </form>
        </div>
      )}

      {reviewCert && <section className="space-y-2 rounded-xl bg-slate-50 p-4 dark:bg-slate-900">
        <button type="button" className="text-xs font-bold" onClick={() => setReviewCert(null)}>Close review</button>
        <CertificateSignoffReview key={reviewCert.id} certificate={reviewCert} students={students} courses={courses}
          onSigned={() => { setReviewCert(null); refreshCerts(); onNotify?.('Certificate signed and released.'); }} />
      </section>}

      <CourseCompletionModal
        isOpen={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        certificate={previewCert}
        initialView="preview"
      />
    </div>
  );
}
