import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CircleHelp, LifeBuoy, X } from 'lucide-react';
import { getCurrentSession } from '../services/authService';
import { sendDoubtMessage } from '../services/governanceService';
import { listSupportThreads, saveSupportChange, SUPPORT_CHANGED, supportStatus, syncSupportThreads } from '../services/supportService';

const input = 'w-full rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950';
const button = 'rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';

export function useSupportSync(enabled = true, onChange) {
  useEffect(() => {
    if (!enabled) return;
    const sync = () => { if (!document.hidden) void syncSupportThreads(); };
    sync();
    const interval = setInterval(sync, 30000);
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    if (onChange) window.addEventListener(SUPPORT_CHANGED, onChange);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
      if (onChange) window.removeEventListener(SUPPORT_CHANGED, onChange);
    };
  }, [enabled, onChange]);
}

export function SupportContext({ row }) {
  const details = [row.courseTitle || row.courseId, row.lectureTitle || row.lectureId,
    row.page != null && `Page ${row.page}`, row.timestamp != null && `${Math.floor(row.timestamp)}s`, row.surface];
  return <p className="break-words text-xs text-slate-600 dark:text-slate-400">{details.filter(Boolean).join(' · ') || 'General workspace'}</p>;
}

function Ticket({ row, admin, onContext }) {
  const [status, setStatus] = useState(row.status);
  const [note, setNote] = useState('');
  return <article className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-semibold">{row.kind === 'technical' ? 'Technical issue' : row.kind === 'inconsistency' ? 'Content inconsistency' : 'Subject doubt'}</span>
      <span className="rounded-full bg-indigo-100 px-2 py-0.5 font-semibold text-indigo-900">{supportStatus(row.status)}</span>
      {row.pendingSync && <span className="text-amber-700 dark:text-amber-300">Pending sync</span>}
      {admin && <span>{row.studentName}</span>}
    </div>
    <SupportContext row={row} />
    <p className="whitespace-pre-wrap break-words text-sm">{row.questionText}</p>
    {(row.replies || []).map((reply) => <p key={reply.id} className="break-words rounded-lg bg-slate-100 p-2 text-sm dark:bg-slate-800"><strong>{reply.senderName}</strong> {reply.text}</p>)}
    {admin && <form className="space-y-2" onSubmit={(event) => {
      event.preventDefault();
      const reply = note.trim() ? { id: crypto.randomUUID(), text: note.trim(), senderRole: 'admin', senderName: getCurrentSession()?.name || 'Admin' } : null;
      saveSupportChange('update', { ...row, status, updatedAt: new Date().toISOString(), replies: reply ? [...(row.replies || []), reply] : row.replies }, reply);
      setNote('');
    }}>
      {row.lectureId && onContext && <button type="button" className="text-sm font-semibold text-indigo-700 dark:text-indigo-300" onClick={() => onContext(row)}>Open lesson context</button>}
      <label className="block text-xs font-semibold">Status<select className={input} value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="open">Open</option><option value="answered">In Review</option><option value="resolved">Resolved</option>
      </select></label>
      <label className="block text-xs font-semibold">Resolution note<textarea className={input} value={note} maxLength={3000} onChange={(event) => setNote(event.target.value)} /></label>
      <button className={button} type="submit" disabled={status === row.status && !note.trim()}>Save update</button>
    </form>}
  </article>;
}

export default function SupportDesk({ mode, context = {}, courses = [], onClose, onContext }) {
  const reducedMotion = useReducedMotion();
  const admin = mode === 'admin';
  const technical = mode === 'technical';
  const Icon = technical || admin ? LifeBuoy : CircleHelp;
  const [kind, setKind] = useState(technical ? 'technical' : mode === 'inconsistency' ? 'inconsistency' : 'doubt');
  const [courseId, setCourseId] = useState(context.courseId || '');
  const [message, setMessage] = useState('');
  const [feedback, setFeedback] = useState('');
  const [retrying, setRetrying] = useState(false);
  const [filter, setFilter] = useState('technical');
  const [version, setVersion] = useState(0);
  const update = React.useCallback(() => setVersion((value) => value + 1), []);
  useSupportSync(true, update);
  const session = getCurrentSession();
  const rows = React.useMemo(() => listSupportThreads(), [version]);
  const selectedContext = courseId === context.courseId ? context
    : { courseId, courseTitle: courses.find((course) => String(course.id || course._id) === courseId)?.title, surface: context.surface };
  const visible = rows.filter((row) => admin ? filter === 'all' || row.kind === filter
    : technical ? row.kind === 'technical' : row.kind !== 'technical');

  function submit(event) {
    event.preventDefault();
    if (!session || !message.trim() || (!technical && !courseId)) return;
    const draft = { ...selectedContext, courseId, kind, studentId: session.sub, studentName: session.name, questionText: message.trim() };
    try {
      if (technical) {
        const now = new Date().toISOString();
        saveSupportChange('create', { ...draft, id: crypto.randomUUID(), status: 'open', replies: [], createdAt: now, updatedAt: now });
      } else {
        const result = sendDoubtMessage({ ...draft, text: draft.questionText, context: selectedContext });
        if (!result.ok) { setFeedback(result.error); return; }
      }
      setMessage('');
      setFeedback('Request saved. Its status appears below.');
    } catch {
      setFeedback('The request could not be saved. Please try again.');
    }
  }
  const title = admin ? 'Support Inbox' : technical ? 'Technical Support' : 'Ask or Report';
  const content = <>
    <header className="flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Icon className="h-5 w-5 text-indigo-600" aria-hidden="true" />{title}</h2>
      {onClose && <button type="button" onClick={onClose} aria-label="Close support"><X className="h-5 w-5" /></button>}
    </header>
    {admin ? <label className="block text-xs font-semibold">Request type<select className={input} value={filter} onChange={(event) => setFilter(event.target.value)}>
      <option value="technical">Technical issues</option><option value="inconsistency">Content inconsistencies</option><option value="doubt">Subject doubts</option><option value="all">All requests</option>
    </select></label> : <form className="space-y-3" onSubmit={submit}>
      {!technical && <>
        <label className="block text-xs font-semibold">Request type<select className={input} value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="doubt">Ask a Course Question</option><option value="inconsistency">Report a Content Issue</option>
        </select></label>
        {courses.length > 0 && <label className="block text-xs font-semibold">Course<select className={input} value={courseId} onChange={(event) => setCourseId(event.target.value)}>
          <option value="">Choose a course</option>
          {courses.map((course) => <option key={course.id || course._id} value={course.id || course._id}>{course.title}</option>)}
        </select></label>}
      </>}
      <SupportContext row={selectedContext} />
      <label className="block text-xs font-semibold">{technical ? 'Describe the technical issue' : 'Describe your question or the inconsistency'}
        <textarea className={input} rows={3} required maxLength={3000} value={message} onChange={(event) => setMessage(event.target.value)} />
      </label>
      <button type="submit" className={button} disabled={!session || !message.trim() || (!technical && !courseId)}>
        {technical ? 'Send to Admin' : 'Send to Teacher'}
      </button>
      {feedback && <p role="status" className="text-sm">{feedback}</p>}
    </form>}
    <section aria-label="Support requests" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{admin ? 'Requests' : 'Your requests'}</h3>
        {visible.some((row) => row.pendingSync) && <button type="button" disabled={retrying}
          className="text-xs font-semibold text-indigo-600 underline" onClick={async () => {
            setRetrying(true);
            const synced = await syncSupportThreads();
            setFeedback(synced ? 'Requests synced.' : 'Sync unavailable. Requests remain saved on this device.');
            setRetrying(false);
          }}>{retrying ? 'Syncing…' : 'Retry sync'}</button>}
      </div>
      {admin && feedback && <p role="status" className="text-sm">{feedback}</p>}
      {visible.length ? visible.map((row) => <Ticket key={`${row.id}-${row.status}`} row={row} admin={admin} onContext={onContext} />)
        : <p className="text-sm text-slate-500">No requests yet.</p>}
    </section>
  </>;
  return admin ? <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">{content}</section>
    : <motion.div
        initial={reducedMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0 }}
        transition={{ duration: reducedMotion ? 0 : 0.16 }}
        className="fixed inset-0 z-[120] grid place-items-center bg-slate-950/60 p-3 backdrop-blur-xs"
      >
      <motion.section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={reducedMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reducedMotion ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
        className="max-h-[90dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100"
      >
        {content}
      </motion.section>
    </motion.div>;
}
