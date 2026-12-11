import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, RotateCcw, Save, UploadCloud, X } from 'lucide-react';
import { A4CertificatePreview } from './CourseCompletionModal';
import { certificateTokens } from '../utils/certificatePresentation';
import { getCertificateTemplateConfig, hydrateCertificateTemplates, saveCertificateTemplateConfig, syncCertificateTemplate } from '../services/certificateService';

const styles = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';
const secondary = `${styles} inline-flex items-center gap-1.5 font-semibold disabled:opacity-50`;
const copyFields = {
  issuer: ['Issuer name', 'cogniraAI Learning Platform'],
  title: ['Certificate title', 'Certificate of Completion'],
  introduction: ['Text before learner name', 'This certifies that'],
  completion: ['Text before course name', 'has successfully completed'],
  signatureLabel: ['Default signer role', 'Course Instructor'],
  signerName: ['Signer name override', 'Dr. Aris Thorne'],
  signerRole: ['Signer role or organization', 'Lead Instructor'],
};
const templateSample = {
  certificate_number: 'CERT-2026-884210', student_name: 'Alex Liu',
  instructor_name: 'Dr. Aris Thorne', completion_date: '2026-06-10',
  signed_at: '2026-06-12', grade: '94%', course_duration: '12 hours',
};

export default function CertificateStudio({ courses = [], initialScope = '__default__', allowGlobal = true, onClose, onSaved }) {
  const firstScope = allowGlobal ? initialScope : (courses.some((course) => (course.id || course._id) === initialScope)
    ? initialScope : courses[0]?.id || courses[0]?._id || '');
  const [scope, setScope] = useState(firstScope);
  const [drafts, setDrafts] = useState({});
  const [saved, setSaved] = useState(() => getCertificateTemplateConfig(firstScope));
  const [zoom, setZoom] = useState('fit');
  const [previewMode, setPreviewMode] = useState('sample');
  const [selected, setSelected] = useState('title');
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fitWidth, setFitWidth] = useState(null);
  const stage = useRef(null);
  const fields = useRef({});
  const form = useRef(null);
  const closeButton = useRef(null);
  const busy = saving || uploading;
  const draft = drafts[scope] || (saved.courseId === scope ? saved : getCertificateTemplateConfig(scope));
  const course = courses.find((item) => (item.id || item._id) === scope);
  const sample = { ...templateSample, course_id: scope, course_name: course?.title || 'Data Structures & Algorithms' };

  useEffect(() => {
    const prior = document.activeElement;
    closeButton.current?.focus();
    return () => { prior?.focus(); };
  }, []);

  useEffect(() => {
    let active = true;
    hydrateCertificateTemplates(scope).then((value) => { if (active) setSaved(value); });
    return () => { active = false; };
  }, [scope]);

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !stage.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setFitWidth(Math.max(1, Math.min(width - 24, (height - 24) * 297 / 210, 1123)));
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  function change(patch) {
    setDrafts((current) => ({ ...current, [scope]: { ...(current[scope] || draft), ...patch } }));
    setFeedback('');
  }
  function focusField(key) {
    if (!key || !fields.current[key]) return;
    setSelected(key);
    fields.current[key].focus();
  }
  function insertToken(key) {
    const target = selected in copyFields || selected === 'watermarkText' ? selected : 'title';
    const input = fields.current[target];
    const text = input?.value || '';
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? start;
    const token = `{{${key}}}`;
    const next = text.slice(0, start) + token + text.slice(end);
    if (next.length > Number(input?.maxLength || 120)) {
      setFeedback('There is not enough space for this token in the selected field.');
      return;
    }
    change(target === 'watermarkText' ? { watermarkText: next } : { copy: { ...draft.copy, [target]: next } });
    requestAnimationFrame(() => {
      focusField(target);
      input?.setSelectionRange(start + token.length, start + token.length);
    });
  }
  async function upload(event, key) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setFeedback('Choose a PNG, JPEG or WebP image up to 5 MB.');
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
      if (dataUrl.length > 500000) throw new Error('Image is too large.');
      change({ [key]: dataUrl });
    } catch {
      setFeedback('Could not use this image. Try a smaller PNG, JPEG, or WebP.');
    } finally {
      URL.revokeObjectURL(url);
      setUploading(false);
    }
  }
  async function save() {
    if (busy || !draft.copy.title.trim()) return;
    setSaving(true);
    try {
      const { skillsText, ...patch } = draft;
      const updated = saveCertificateTemplateConfig(scope, patch);
      setSaved(updated);
      const response = await syncCertificateTemplate(updated);
      onSaved?.(scope, updated, response);
      if (response?.ok || !response) {
        onClose?.();
      } else {
        setFeedback(`Saved on this device. ${response.error || 'Shared sync is unavailable.'}`);
      }
    } catch {
      setFeedback('Could not save the template. Check browser storage and try again.');
    } finally {
      setSaving(false);
    }
  }
  function bindField(key) {
    return { ref: (node) => { fields.current[key] = node; }, onFocus: () => setSelected(key) };
  }
  function textField(key) {
    const [label, example] = copyFields[key];
    return <label key={key} className="grid gap-1 text-sm font-semibold">
      {label}
      <input {...bindField(key)} className={styles} value={draft.copy[key]} placeholder={example}
        maxLength={key === 'title' ? 80 : 120} onChange={(event) => change({ copy: { ...draft.copy, [key]: event.target.value } })} />
    </label>;
  }
  function imageField(key, label) {
    return <div className="flex flex-wrap items-center gap-2">
      <label className={`${secondary} cursor-pointer focus-within:ring-2 focus-within:ring-indigo-600`}>
        <UploadCloud className="h-4 w-4" aria-hidden="true" />Upload {label}
        <input type="file" {...bindField(key)} disabled={busy} accept="image/png,image/jpeg,image/webp" className="sr-only"
          onChange={(event) => void upload(event, key)} />
      </label>
      {draft[key] && <button type="button" disabled={busy} aria-label={`Remove ${label}`}
        onClick={() => change({ [key]: '' })} className="text-xs font-semibold text-rose-700 dark:text-rose-300">Remove</button>}
    </div>;
  }

  return createPortal(<div ref={form} role="dialog" aria-modal="true" aria-label="Certificate Studio"
    className="fixed inset-0 z-[100] grid h-dvh w-full grid-rows-[auto_minmax(0,1fr)] bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    onKeyDown={(event) => {
      if (event.key === 'Escape' && !busy) { event.stopPropagation(); onClose?.(); }
      if (event.key !== 'Tab') return;
      const stops = form.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled])');
      const first = stops?.[0];
      const last = stops?.[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
    <header className="relative z-10 flex flex-wrap items-end gap-2 border-b border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950 sm:px-5">
      <h2 className="mr-auto flex items-center gap-2 self-center text-base font-extrabold"><Award className="h-5 w-5 text-indigo-600" aria-hidden="true" />Certificate Studio</h2>
      <label className="grid min-w-0 gap-1 text-xs font-semibold">Template Scope
        <select className={`${styles} max-w-[14rem]`} value={scope} disabled={busy} onChange={(event) => { setScope(event.target.value); setFeedback(''); }}>
          {allowGlobal && <option value="__default__">Default for all courses</option>}
          {courses.map((item) => <option key={item.id || item._id} value={item.id || item._id}>{item.title}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-xs font-semibold">Preview
        <select className={styles} value={previewMode} onChange={(event) => setPreviewMode(event.target.value)}>
          <option value="sample">Sample Data</option><option value="tokens">Tokens</option>
        </select>
      </label>
      <button type="button" className={secondary} disabled={busy} title="Restore the last saved version"
        onClick={() => { setDrafts((current) => ({ ...current, [scope]: null })); setFeedback(''); }}>
        <RotateCcw className="h-4 w-4" aria-hidden="true" />Reset
      </button>
      <button ref={closeButton} type="button" className={secondary} disabled={busy} onClick={onClose}>
        <X className="h-4 w-4" aria-hidden="true" />Cancel
      </button>
      <button type="button" onClick={save} disabled={busy || !scope || !draft.copy.title.trim()}
        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-50">
        <Save className="h-4 w-4" aria-hidden="true" />{saving ? 'Saving…' : 'Save Template'}
      </button>
      {feedback && <p role="alert" className="w-full text-xs font-semibold text-amber-800 dark:text-amber-200">{feedback}</p>}
    </header>
    <div className="grid min-h-0 grid-rows-[minmax(9rem,40%)_minmax(0,1fr)] lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:grid-rows-[minmax(0,1fr)]">
      <section aria-label="Live certificate preview" className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] bg-slate-100 dark:bg-slate-900">
        <div className="flex items-center justify-end gap-2 border-b border-slate-200 p-2 dark:border-slate-800">
          {['fit', 'actual'].map((value) => <button type="button" key={value} onClick={() => setZoom(value)}
            aria-pressed={zoom === value} className={`${secondary} ${zoom === value ? 'ring-2 ring-indigo-500' : ''}`}>{value === 'fit' ? 'Fit' : '100%'}</button>)}
        </div>
        <div ref={stage} className="min-h-0 min-w-0 overflow-auto" onClick={(event) => focusField(event.target.closest?.('[data-certificate-field]')?.dataset.certificateField)}>
          <div className="mx-auto my-3 [&_[data-certificate-field]]:cursor-pointer [&_[data-certificate-field]:hover]:outline [&_[data-certificate-field]:hover]:outline-indigo-500"
            style={{ width: zoom === 'fit' ? fitWidth || 'calc(100% - 24px)' : 1123 }}>
            <A4CertificatePreview certificate={sample} template={draft} showTokens={previewMode === 'tokens'} editing />
          </div>
        </div>
      </section>
      <aside aria-label="Template editor" className="min-h-0 min-w-0 overflow-y-auto border-t border-slate-200 dark:border-slate-800 lg:border-l lg:border-t-0">
        <div className="sticky top-0 z-10 space-y-2 border-b border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
          <p className="text-xs text-slate-600 dark:text-slate-300">Insert a token into the selected text field.</p>
          <div className="flex flex-wrap gap-1">
            {certificateTokens.map((key) => <button type="button" key={key} disabled={busy} onMouseDown={(event) => event.preventDefault()}
              onClick={() => insertToken(key)} className="rounded-md bg-indigo-50 px-1.5 py-1 font-mono text-[11px] text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
              {`{{${key}}}`}
            </button>)}
          </div>
        </div>
        <fieldset disabled={busy} className="space-y-5 p-4">
          <section className="space-y-3">
            <h3 className="font-bold">Branding &amp; Watermark</h3>
            {textField('issuer')}
            <label className="grid gap-1 text-sm font-semibold">Accent theme
              <select className={styles} value={draft.accentTheme} onChange={(event) => change({ accentTheme: event.target.value })}>
                <option value="gold">Gold</option><option value="purple">Purple</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold">Watermark text
              <input {...bindField('watermarkText')} className={styles} value={draft.watermarkText ?? ''} maxLength={120}
                placeholder="e.g. cogniraAI" onChange={(event) => change({ watermarkText: event.target.value })} />
            </label>
            {imageField('logoUrl', 'Primary logo')}{imageField('secondaryLogoUrl', 'Secondary logo')}{imageField('stampUrl', 'Institutional stamp')}
          </section>
          <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="font-bold">Titles &amp; Body Copy</h3>
            {['title', 'introduction', 'completion'].map(textField)}
            <label className="grid gap-1 text-sm font-semibold">Skills (up to six)
              <input {...bindField('skills')} className={styles} value={draft.skillsText ?? draft.skills.join(', ')} maxLength={200}
                placeholder="e.g. Python, Data analysis" onChange={(event) => change({
                  skillsText: event.target.value,
                  skills: event.target.value.split(',').map((skill) => skill.trim().slice(0, 32)).filter(Boolean).slice(0, 6),
                })} />
            </label>
          </section>
          <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h3 className="font-bold">Signatory &amp; Footer</h3>
            {['signatureLabel', 'signerName', 'signerRole'].map(textField)}
            {imageField('signatureUrl', 'Signature image')}
            {[
              ['completionDate', 'Show completion date'],
              ['certificateId', 'Show certificate ID'],
              ['qrCode', 'Show verification link'],
            ].map(([key, label]) => <label key={key} className="flex items-center gap-2 text-sm font-semibold">
              <input {...bindField(key)} type="checkbox" checked={draft.enabledFields[key] !== false}
                onChange={(event) => change({ enabledFields: { ...draft.enabledFields, [key]: event.target.checked } })} />
              {label}
            </label>)}
            {allowGlobal && <label className="grid gap-1 text-sm font-semibold">Approval Mode
              <select className={styles} value={draft.approvalMode} onChange={(event) => change({ approvalMode: event.target.value })}>
                <option value="universal">Universal (Auto-Issue)</option><option value="cohort">Cohort (Teacher Signature Required)</option>
              </select>
            </label>}
          </section>
        </fieldset>
      </aside>
    </div>
  </div>, document.body);
}
