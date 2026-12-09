import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { assignmentDueAt } from '../../services/practicalAssignmentService';

const views = [
  ['due', 'Due Next'],
  ['feedback', 'Instructor Feedback'],
  ['plan', 'Weekly Study Plan'],
];
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const actionClass = 'inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300 dark:hover:bg-slate-800';

function ActionRow({ title, detail, action, onClick, children }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-3">
      <div className="min-w-0 flex-1 basis-44">
        <p className="break-words text-sm font-semibold">{title}</p>
        <p className="mt-0.5 break-words text-xs text-slate-600 dark:text-slate-300">{detail}</p>
        {children}
      </div>
      <button type="button" className={actionClass} onClick={onClick} aria-label={action + ' ' + title}>
        {action}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

export default function StudentLearningAgenda({
  courses, assignments, submissions, dueReviewCount, now, onAssignment, onResume, onReview,
}) {
  const [view, setView] = useState('');
  const byCourseId = new Map(courses.flatMap((course) => {
    const source = course.gateContext?.course;
    return [...new Set([course.id, source?.id, source?._id].filter(Boolean).map(String))]
      .map((id) => [id, course]);
  }));
  const rows = assignments.flatMap((assignment) => {
    const course = byCourseId.get(String(assignment.courseId));
    return course ? [{
      assignment, course, submission: submissions.get(assignment.id), dueAt: assignmentDueAt(assignment),
    }] : [];
  });
  const deadlines = rows.filter(({ dueAt, submission }) => dueAt !== null && dueAt >= now && !submission)
    .sort((a, b) => a.dueAt - b.dueAt).slice(0, 3);
  const feedback = rows.filter(({ submission }) => submission?.status === 'graded')
    .sort((a, b) => (Date.parse(b.submission.gradedAt) || 0) - (Date.parse(a.submission.gradedAt) || 0)).slice(0, 3);
  const plan = courses.filter(({ target, referenceTarget }) =>
    (target.status === 'in_progress' && target.lesson && ['video', 'reading', 'quiz'].includes(target.actionType)) ||
    (target.status === 'empty' && referenceTarget),
  ).slice(0, dueReviewCount > 0 ? 2 : 3);
  const active = view || (deadlines.length ? 'due' : feedback.length ? 'feedback' : 'plan');

  return (
    <section aria-label="Learning agenda" className="rounded-3xl border border-slate-200 bg-white px-5 py-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:px-6">
      <div role="group" aria-label="Learning agenda views" className="flex flex-wrap gap-1 border-b border-slate-200 pb-2 dark:border-slate-800">
        {views.map(([id, label]) => (
          <button type="button" key={id} aria-pressed={active === id} onClick={() => setView(id)}
            className="rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-500 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:aria-pressed:bg-indigo-500/15 dark:aria-pressed:text-indigo-200">
            {label}
          </button>
        ))}
      </div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {active === 'due' && deadlines.map(({ assignment, course, dueAt }) => (
          <ActionRow key={assignment.id} title={assignment.title} action="Open submission"
            detail={<>{course.title} · Due <time dateTime={new Date(dueAt).toISOString()}>{dateFormat.format(dueAt)}</time></>}
            onClick={() => onAssignment(course.id, assignment.id)} />
        ))}
        {active === 'feedback' && feedback.map(({ assignment, course, submission }) => {
          const score = submission.scorePct ?? submission.score;
          return <ActionRow key={assignment.id} title={assignment.title} action="View graded work"
            detail={course.title + (score != null ? ' · ' + score + '%' : ' · Graded')}
            onClick={() => onAssignment(course.id, assignment.id)}>
            {submission.feedback?.trim() && <details className="mt-2 text-xs">
              <summary className="cursor-pointer font-semibold text-indigo-700 dark:text-indigo-300">Read feedback</summary>
              <p className="mt-1 whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200">{submission.feedback}</p>
            </details>}
          </ActionRow>;
        })}
        {active === 'plan' && dueReviewCount > 0 && (
          <ActionRow title="Due flashcards" detail={dueReviewCount + (dueReviewCount === 1 ? ' card ready to review' : ' cards ready to review')}
            action="Review" onClick={onReview} />
        )}
        {active === 'plan' && plan.map((course) => (
          <ActionRow key={course.id} title={course.target.lesson?.title || course.referenceTarget.title}
            detail={course.title} action={course.target.status === 'empty' ? 'Resume reading' : course.target.ctaLabel}
            onClick={() => onResume(course)} />
        ))}
      </ul>
      {((active === 'due' && !deadlines.length) || (active === 'feedback' && !feedback.length) ||
        (active === 'plan' && !plan.length && !dueReviewCount)) && (
        <p className="py-3 text-sm text-slate-600 dark:text-slate-300">
          {active === 'due' ? 'No upcoming submissions with a deadline.' : active === 'feedback' ? 'No graded assignments yet.' : 'No lessons or flashcard reviews ready right now.'}
        </p>
      )}
    </section>
  );
}
