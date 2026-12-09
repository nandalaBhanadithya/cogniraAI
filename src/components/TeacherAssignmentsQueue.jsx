import { ClipboardCheck, Clock, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  assignmentDueAt, deletePracticalAssignment, fetchPracticalAssignmentDetail,
  fetchPracticalAssignmentPage, gradeAssignmentSubmission, isPracticalAssignmentSynced,
  listPracticalAssignments, PRACTICAL_ASSIGNMENTS_CHANGED, PRACTICAL_ASSIGNMENT_PAGE_SIZE,
} from '../services/practicalAssignmentService';

const button = 'rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800';
const input = 'rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-sm dark:border-slate-700';
const primary = 'rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white hover:bg-indigo-500 disabled:opacity-50';
const filters = [['review', 'Needs Review'], ['graded', 'Graded'], ['late', 'Late'], ['all', 'All']];
const metrics = [['published', 'Published'], ['review', 'Needs Review'], ['graded', 'Graded'], ['overdue', 'Overdue']];
const timeLabel = (value) => value == null || !Number.isFinite(new Date(value).getTime()) ? '—' : new Date(value).toLocaleString();
const pageSize = PRACTICAL_ASSIGNMENT_PAGE_SIZE;

function GradingDrawer({ record, assignment, onClose, onSave, saving }) {
  const [scores, setScores] = useState(record.scoresByCriterion || {});
  const [remarks, setRemarks] = useState(record.feedback || '');
  const [directScore, setDirectScore] = useState(record.scorePct ?? '');
  const close = useRef(null);
  const rubric = assignment?.rubric || [];
  const total = rubric.reduce((sum, row) => sum + Number(row.maxPoints), 0);
  const earned = rubric.reduce((sum, row) => sum + Math.max(0, Math.min(Number(row.maxPoints), Number(scores[row.id]) || 0)), 0);
  const percent = total ? Math.round(100 * earned / total) : Number(directScore) || 0;
  const due = assignmentDueAt(assignment);
  const file = record.fileDataOrUrl;
  const github = record.submissionMode === 'github_url' && /^https?:\/\/(?:www\.)?github\.com\//i.test(record.content || '');

  useEffect(() => { close.current?.focus(); }, []);

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-slate-950/50" onKeyDown={(event) => {
      if (event.key === 'Escape' && !saving) onClose();
    }}>
      <aside role="dialog" aria-modal="true" aria-labelledby="grade-submission-title"
        className="flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-700">
          <div>
            <h2 id="grade-submission-title" className="text-lg font-bold">{record.studentName || record.studentId}</h2>
            <p className="text-sm text-slate-500">{record.studentEmail || record.studentId}</p>
            <p className="font-semibold">{assignment?.title || 'Assignment'}</p>
          </div>
          <button ref={close} type="button" className={button} disabled={saving} onClick={onClose}>Close</button>
        </header>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(event) => {
          event.preventDefault();
          onSave({ scoresByCriterion: scores, score: rubric.length ? null : Number(directScore), feedback: remarks }, event.nativeEvent.submitter?.value === 'next');
        }}>
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="font-semibold">Submitted</dt><dd>{timeLabel(record.submittedAt)}</dd></div>
              <div><dt className="font-semibold">Due</dt><dd>{timeLabel(due)}</dd></div>
            </dl>
            {github ? <a className="break-all text-indigo-600 underline dark:text-indigo-300" href={record.content} target="_blank" rel="noreferrer">{record.content}</a>
              : record.content && <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-100 p-3 text-sm dark:bg-slate-950">{record.content}</pre>}
            {!github && file && /^(https?:\/\/|data:)/i.test(file) && (
              <a className="block break-all text-indigo-600 underline dark:text-indigo-300" href={file}
                download={record.fileName || 'submission'} target={file.startsWith('data:') ? undefined : '_blank'} rel="noreferrer">
                Download {record.fileName || 'submission'}
              </a>
            )}
            <fieldset className="space-y-3">
              <legend className="font-bold">Rubric</legend>
              {rubric.map((row) => (
                <label key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <span className="text-sm font-medium">{row.criterion}
                    {row.description && <span className="block text-xs font-normal text-slate-500">{row.description}</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-1 text-sm">
                    <input type="number" min="0" max={row.maxPoints} step="any" className={input + ' w-20'}
                      aria-label={row.criterion} value={scores[row.id] ?? ''} placeholder="0"
                      onChange={(event) => setScores({ ...scores, [row.id]: event.target.value })} /> / {row.maxPoints}
                  </span>
                </label>
              ))}
              {!rubric.length && <label className="block">Score %
                <input className={input + ' ml-2 w-24'} type="number" required min="0" max="100" value={directScore} onChange={(event) => setDirectScore(event.target.value)} />
              </label>}
              <p className="text-sm font-bold" aria-live="polite">Total {total ? earned + '/' + total + ' · ' : ''}{percent}%</p>
            </fieldset>
            <label className="block text-sm font-semibold">Remarks
              <textarea className={input + ' mt-1 w-full'} rows="3" value={remarks} onChange={(event) => setRemarks(event.target.value)} />
            </label>
          </div>
          <footer className="flex flex-wrap justify-end gap-2 border-t border-slate-200 p-4 dark:border-slate-700">
            <button type="submit" className={button} disabled={saving}><ClipboardCheck className="mr-1 inline h-4 w-4" aria-hidden="true" />Save Grade</button>
            <button type="submit" value="next" className={primary} disabled={saving}>Save &amp; Next Unreviewed</button>
          </footer>
        </form>
      </aside>
    </div>
  );
}

export default function TeacherAssignmentsQueue({ courses, onCreate, onEdit, notify, initialCourseId = '' }) {
  const [kind, setKind] = useState('published');
  const [courseId, setCourseId] = useState(initialCourseId);
  const [assignmentId, setAssignmentId] = useState('');
  const [status, setStatus] = useState('review');
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [revision, refresh] = useState(0);
  const [selected, setSelected] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingPage, setLoadingPage] = useState(true);
  const [error, setError] = useState('');
  const reviewTrigger = useRef(null);

  useEffect(() => {
    if (searchDraft.trim() === search) return undefined;
    const timer = setTimeout(() => { setSearch(searchDraft.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [searchDraft, search]);

  useEffect(() => {
    const update = () => refresh((value) => value + 1);
    window.addEventListener(PRACTICAL_ASSIGNMENTS_CHANGED, update);
    window.addEventListener('online', update);
    return () => {
      window.removeEventListener(PRACTICAL_ASSIGNMENTS_CHANGED, update);
      window.removeEventListener('online', update);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingPage(true);
    fetchPracticalAssignmentPage({ kind, courseId, assignmentId, status, search, page }).then((result) => {
      if (!active) return;
      const lastPage = Math.max(1, Math.ceil(result.total / pageSize));
      if (page > lastPage) { setPage(lastPage); return; }
      setData(result);
      setLoadingPage(false);
    }).catch(() => {
      if (active) { setError('Could not load the assignments queue.'); setLoadingPage(false); }
    });
    return () => { active = false; };
  }, [kind, courseId, assignmentId, status, search, page, revision]);

  const courseNames = new Map(courses.map((entry) => [String(entry.id || entry._id), entry.title]));
  const assignmentOptions = listPracticalAssignments(courseId);
  const total = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  function showSubmissions(row) {
    setCourseId(row.courseId || '');
    setAssignmentId(row.id);
    setStatus('review');
    setSearch('');
    setSearchDraft('');
    setPage(1);
    setKind('submissions');
  }

  async function openDetail(type, row, trigger) {
    if (loadingDetail || saving) return;
    setLoadingDetail(true);
    setError('');
    const result = await fetchPracticalAssignmentDetail(type, row.id);
    setLoadingDetail(false);
    if (!result.detail) { setError('Details are unavailable offline or the record has been removed.'); return; }
    if (type === 'assignment') onEdit(result.detail);
    else {
      reviewTrigger.current = trigger;
      setSelected(result);
    }
  }

  function closeDrawer() {
    setSelected(null);
    requestAnimationFrame(() => reviewTrigger.current?.focus());
  }

  async function saveGrade(values, next) {
    if (saving) return;
    setSaving(true);
    const id = selected.detail.id;
    const result = gradeAssignmentSubmission({ submissionId: id, sourceSubmission: selected.detail, ...values });
    if (!result.ok) {
      setError(result.error);
      setSaving(false);
      closeDrawer();
      return;
    }
    const synced = await result.sync;
    notify(synced?.ok ? 'Grade saved.' : 'Grade saved locally. Sync pending.');
    if (next) {
      const query = { kind: 'submissions', courseId, assignmentId, search, status: 'review', page: 1 };
      const batch = await fetchPracticalAssignmentPage(query);
      const nextRow = batch.rows.find((row) => row.id !== id);
      const detail = nextRow && await fetchPracticalAssignmentDetail('submission', nextRow.id);
      setStatus('review');
      setPage(1);
      if (detail?.detail) setSelected(detail);
      else {
        closeDrawer();
        if (synced?.ok && !nextRow) notify('Grade saved. No unreviewed submissions match these filters.');
      }
    } else closeDrawer();
    refresh((value) => value + 1);
    setSaving(false);
  }

  return (
    <section data-testid="teacher-assignments-queue" className="space-y-4">
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {metrics.map(([key, label]) => <div key={key} className="rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700">
          <dt className="text-xs font-semibold text-slate-500">{label}</dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums">{data?.metrics?.[key] ?? '—'}</dd>
        </div>)}
      </dl>
      <div role="group" aria-label="Assignment views" className="flex flex-wrap gap-2">
        {[['published', 'Published Assignments'], ['submissions', 'Student Submissions']].map(([id, label]) => (
          <button type="button" key={id} aria-pressed={kind === id} className={kind === id ? primary : button}
            onClick={() => { setKind(id); setPage(1); }}>{label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-semibold">Course
          <select className={input} value={courseId} onChange={(event) => { setCourseId(event.target.value); setAssignmentId(''); setPage(1); }}>
            <option value="">All courses</option>
            {courses.map((entry) => <option key={entry.id || entry._id} value={entry.id || entry._id}>{entry.title}</option>)}
          </select>
        </label>
        {kind === 'submissions' && <>
          <label className="grid gap-1 text-xs font-semibold">Assignment
            <select className={input} value={assignmentId} onChange={(event) => { setAssignmentId(event.target.value); setPage(1); }}>
              <option value="">All assignments</option>
              {assignmentId && !assignmentOptions.some((entry) => entry.id === assignmentId) && <option value={assignmentId}>{assignmentId}</option>}
              {assignmentOptions.map((entry) => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold">Student
            <input className={input} type="search" value={searchDraft} placeholder="Name, email, or ID" onChange={(event) => setSearchDraft(event.target.value)} />
          </label>
        </>}
      </div>
      {kind === 'submissions' && <div role="group" aria-label="Submission status" className="flex flex-wrap gap-2">
        {filters.map(([id, label]) => <button type="button" key={id} aria-pressed={status === id}
          className={(status === id ? primary : button) + ' rounded-full'}
          onClick={() => { setStatus(id); setPage(1); }}>{label}</button>)}
      </div>}
      {kind === 'published' && onCreate && courses.length > 0 && (
        <button type="button" className={primary} onClick={() => onCreate(courseId || courses[0].id || courses[0]._id)}>
          Add Course Assignment
        </button>
      )}
      {data?.local && <p className="text-xs text-amber-700 dark:text-amber-300">Showing locally available records.</p>}
      {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700" aria-busy={loadingPage || loadingDetail}>
        <table className="w-full min-w-[650px] text-left text-sm">
          <thead className="bg-slate-50 text-xs dark:bg-slate-950">
            <tr>{(kind === 'published' ? ['Assignment', 'Course / scope', 'Due', 'Submissions', 'Status', 'Actions']
              : ['Student', 'Assignment', 'Course', 'Submitted', 'Status']).map((label) =>
              <th scope="col" key={label} className="px-3 py-2.5">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {loadingPage ? <tr><td colSpan={6} className="p-4">Loading records…</td></tr>
              : !data?.rows.length ? <tr><td colSpan={6} className="p-4">{
                kind === 'submissions' ? status === 'review' ? 'No submissions need review for these filters.' : 'No submissions match these filters.'
                  : courses.length ? 'No published assignments for this selection. Use Add Course Assignment to get started.'
                  : 'No courses yet. Create a course from My Courses to publish an assignment.'
              }</td></tr>
              : data.rows.map((row) => kind === 'published' ? (
                <tr key={row.id}>
                  <th scope="row" className="px-3 py-3">{row.title}</th>
                  <td className="px-3 py-3">{courseNames.get(row.courseId) || row.courseId}<br />
                    <span className="text-xs text-slate-500">{row.submoduleId ? 'Sub-lecture' : row.moduleId ? 'Module' : 'Course-wide'}</span>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">{timeLabel(assignmentDueAt(row))}
                    {[24, 72].includes(row.dueInHours) && <span className="ml-1 rounded-full bg-indigo-500/10 px-2 py-0.5 text-xs font-bold"><Clock className="mr-1 inline h-3 w-3" aria-hidden="true" />+{row.dueInHours}h</span>}
                  </td>
                  <td className="px-3 py-3 tabular-nums">{row.submissionCount}</td>
                  <td className="px-3 py-3 text-xs">{(assignmentDueAt(row) ?? Infinity) < Date.now() ? 'Overdue' : 'Published'}
                    {data.local && !isPracticalAssignmentSynced(row) && <span className="block text-amber-700 dark:text-amber-300">Sync pending</span>}
                  </td>
                  <td className="px-3 py-3"><div className="flex flex-wrap gap-1">
                    <button type="button" className={button} disabled={loadingDetail} onClick={() => openDetail('assignment', row)}><Pencil className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />Edit</button>
                    <button type="button" className={button} onClick={() => showSubmissions(row)}>View Submissions</button>
                    <button type="button" className={button + ' text-rose-600 dark:text-rose-400'} onClick={() => setDeleteTarget(row)}>Delete</button>
                  </div></td>
                </tr>
              ) : (
                <tr key={row.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60"
                  onClick={() => openDetail('submission', row)}>
                  <th scope="row" className="px-3 py-3">
                    <button type="button" className="text-left font-semibold text-indigo-600 dark:text-indigo-300" disabled={loadingDetail}
                      onClick={(event) => { event.stopPropagation(); openDetail('submission', row, event.currentTarget); }}>
                      {row.studentName || row.studentId}
                    </button>
                  </th>
                  <td className="px-3 py-3">{row.assignmentTitle}</td>
                  <td className="px-3 py-3">{courseNames.get(row.courseId) || row.courseId}</td>
                  <td className="whitespace-nowrap px-3 py-3">{timeLabel(row.submittedAt)}</td>
                  <td className="px-3 py-3"><span className="rounded-full bg-indigo-500/10 px-2 py-1 text-xs font-semibold">
                    {row.status === 'graded' ? 'Graded · ' + (row.scorePct ?? row.score ?? 0) + '%' : 'Needs Review'}
                  </span>{row.late && <span className="ml-1 rounded-full bg-amber-500/15 px-2 py-1 text-xs font-bold">Late</span>}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      <nav aria-label="Assignment queue pagination" className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <p>{total ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, total)} of {total}</p>
        <div className="flex items-center gap-2">
          <button type="button" className={button} disabled={page <= 1 || loadingPage} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" className={button} disabled={page >= pages || loadingPage} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </nav>
      {selected && <GradingDrawer key={selected.detail.id} record={selected.detail} assignment={selected.assignment}
        saving={saving} onClose={closeDrawer} onSave={saveGrade} />}
      {deleteTarget && <div className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/60 p-4">
        <section role="alertdialog" aria-modal="true" aria-labelledby="delete-assignment-title" className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
          <h2 id="delete-assignment-title" className="text-lg font-bold">Delete {deleteTarget.title}?</h2>
          <p className="text-sm">This removes the assignment from the published catalog and student workspace. Existing submission records are retained.</p>
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus className={button} disabled={saving} onClick={() => setDeleteTarget(null)}>Cancel</button>
            <button type="button" className="rounded-lg bg-rose-700 px-3 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={saving} onClick={async () => {
              setSaving(true);
              const result = await deletePracticalAssignment(deleteTarget);
              setDeleteTarget(null);
              setSaving(false);
              refresh((value) => value + 1);
              notify(result?.ok ? 'Assignment deleted.' : 'Assignment removed locally. Sync pending.');
            }}>Delete Assignment</button>
          </div>
        </section>
      </div>}
    </section>
  );
}
