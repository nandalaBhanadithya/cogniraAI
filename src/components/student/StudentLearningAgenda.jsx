import { ArrowRight, CalendarClock, BookOpen, MessageSquare } from 'lucide-react';
import { assignmentDueAt } from '../../services/practicalAssignmentService';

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
  courses, assignments, submissions, dueReviewCount, now, onAssignment, onResume, onReview, onAllAssignments, recommendation,
}) {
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
    .sort((a, b) => (Date.parse(b.submission.gradedAt) || 0) - (Date.parse(a.submission.gradedAt) || 0)).slice(0, 1);
  const plan = courses.filter(({ target, referenceTarget }) =>
    (target.status === 'in_progress' && target.lesson && ['video', 'reading', 'quiz'].includes(target.actionType)) ||
    (target.status === 'empty' && referenceTarget),
  ).slice(0, 1);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <AgendaPanel title="Due Next" icon={CalendarClock}
        action={<button type="button" className={actionClass} onClick={onAllAssignments}>All assignments <ArrowRight className="size-3.5" /></button>}>
        {deadlines.length ? deadlines.map(({ assignment, course, dueAt }) => (
          <ActionRow key={assignment.id} title={assignment.title} action="Open assignment"
            detail={<>{course.title} / Due <time dateTime={new Date(dueAt).toISOString()}>{dateFormat.format(dueAt)}</time></>}
            onClick={() => onAssignment(course.id, assignment.id)} />
        )) : <Empty>No upcoming assignment deadlines.</Empty>}
      </AgendaPanel>
      <AgendaPanel title="Study This Week" icon={BookOpen}>
        {plan.map((course) => (
          <ActionRow key={course.id} title={course.target.lesson?.title || course.referenceTarget.title}
            detail={'Next up / ' + course.title} action={course.target.status === 'empty' ? 'Resume reading' : course.target.ctaLabel}
            onClick={() => onResume(course)} />
        ))}
        {dueReviewCount > 0 && <ActionRow title="Flashcards due" detail={dueReviewCount + (dueReviewCount === 1 ? ' card ready to review' : ' cards ready to review')}
          action="Review" onClick={onReview} />}
        {recommendation && <ActionRow title="Recommended for You"
          detail={<>{recommendation.isAi && <span className="mr-1 font-semibold">AI suggestion:</span>}{recommendation.title}. {recommendation.reason}</>}
          action={recommendation.action} onClick={recommendation.onOpen} />}
        {!plan.length && !dueReviewCount && !recommendation && <Empty>No lessons or reviews ready right now.</Empty>}
      </AgendaPanel>
      {feedback.length > 0 && <div className="lg:col-span-2">
        <AgendaPanel title="Recent Feedback" icon={MessageSquare}>
          {feedback.map(({ assignment, course, submission }) => {
            const score = submission.scorePct ?? submission.score;
            return <ActionRow key={assignment.id} title={assignment.title} action="View feedback"
              detail={course.title + (score != null ? ' / ' + score + '%' : ' / Graded')}
              onClick={() => onAssignment(course.id, assignment.id)}>
              {submission.feedback?.trim() && <p className="mt-2 line-clamp-2 break-words text-sm text-slate-700 dark:text-slate-200">{submission.feedback}</p>}
            </ActionRow>;
          })}
        </AgendaPanel>
      </div>}
    </div>
  );
}

function AgendaPanel({ title, icon: Icon, action, children }) {
  return (
    <section aria-label={title} className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <h2 className="flex items-center gap-2 text-sm font-bold"><Icon className="size-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />{title}</h2>
        {action}
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">{children}</ul>
    </section>
  );
}

function Empty({ children }) {
  return <li className="py-3 text-sm text-slate-600 dark:text-slate-300">{children}</li>;
}
