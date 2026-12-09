import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, ChevronLeft, ChevronRight, Play } from 'lucide-react';

export default function StudentHomeCourses({ courses, onResume, onAssignments, onCertificate }) {
  const [slide, setSlide] = useState({ id: '', direction: 0 });
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const reducedMotion = useReducedMotion();
  const index = Math.max(0, courses.findIndex((entry) => entry.id === slide.id));
  const course = courses[index];
  const multipleCourses = courses.length > 1;
  const nextCourseId = multipleCourses ? courses[(index + 1) % courses.length].id : null;
  const autoSlide = multipleCourses && !hovered && !focused && !reducedMotion;

  useEffect(() => {
    if (!autoSlide) return undefined;
    const timer = window.setTimeout(() => setSlide({ id: nextCourseId, direction: 1 }), 6000);
    return () => window.clearTimeout(timer);
  }, [autoSlide, nextCourseId]);

  if (!course) return null;

  const { target, assignmentTarget, assignmentCounts, referenceTarget } = course;
  const assignmentNext = assignmentTarget && (target.actionType === 'assignment' || target.status !== 'in_progress');
  const readingNext = !assignmentNext && target.status === 'empty' && referenceTarget;
  const canResume = target.status === 'in_progress' && ['video', 'reading', 'quiz'].includes(target.actionType);
  const lessonTitle = assignmentNext ? assignmentTarget.title : readingNext ? referenceTarget.title
    : canResume ? target.lesson?.title : target.allCompleted ? 'Course completed'
    : target.status === 'empty' ? 'No lessons published yet' : 'No lesson ready to resume';
  const action = assignmentNext ? 'Open assignment' : readingNext ? 'Resume reading'
    : canResume ? target.ctaLabel : target.allCompleted ? 'Review course' : 'Open course';
  const assignments = Object.entries(assignmentCounts).filter(([, count]) => count > 0);

  function move(direction) {
    const next = (index + direction + courses.length) % courses.length;
    setSlide({ id: courses[next].id, direction });
  }

  const control = 'self-center rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:hover:bg-slate-800';

  return (
    <section aria-labelledby="continue-learning-heading"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }} className="flex h-full flex-col gap-4 overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="continue-learning-heading" className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Continue Learning</h2>
        {multipleCourses && <span aria-live={autoSlide ? 'off' : 'polite'}
          className="text-xs tabular-nums text-slate-500 dark:text-slate-400">{index + 1} of {courses.length}</span>}
      </div>
      <div className={multipleCourses ? 'grid flex-1 grid-cols-[auto_minmax(0,1fr)_auto] gap-2 sm:gap-3' : 'flex flex-1'}>
        {multipleCourses && (
          <button type="button" aria-label="Previous course" className={control} onClick={() => move(-1)}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      <motion.article key={course.id} aria-label={course.title} className="flex flex-1 flex-col gap-4"
        initial={reducedMotion || !slide.direction ? false : { x: slide.direction * 24, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }} transition={{ duration: reducedMotion ? 0 : 0.18 }}>
        <div>
          <h3 className="break-words text-lg font-extrabold tracking-tight sm:text-xl">{course.title}</h3>
          <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-600 dark:text-slate-300">
            <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />{lessonTitle}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3">
          <div className="min-w-0 rounded-2xl bg-slate-50 p-3 dark:bg-slate-950/70">
            <dt className="text-xs text-slate-600 dark:text-slate-300">Completion</dt>
            <dd className="my-1 font-bold tabular-nums">{course.completionPct}%</dd>
            <progress aria-label={course.title + ' completion'} className="h-1.5 w-full accent-indigo-600" max="100" value={course.completionPct} />
          </div>
          <div className="min-w-0 rounded-2xl bg-slate-50 p-3 dark:bg-slate-950/70">
            <dt className="text-xs text-slate-600 dark:text-slate-300">Quiz mastery (&gt;60%)</dt>
            <dd className="my-1 font-bold tabular-nums">{course.masteryPct === null ? 'No quizzes' : course.masteryPct + '%'}</dd>
            {course.masteryPct !== null && <progress aria-label={course.title + ' mastery'} className="h-1.5 w-full accent-emerald-600" max="100" value={course.masteryPct} />}
          </div>
        </dl>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" aria-label={action + ' ? ' + course.title} onClick={() => onResume(course)}
            className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-xs font-bold text-white hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
            <Play className="h-4 w-4 shrink-0" aria-hidden="true" />{action}
          </button>
          {assignments.length > 0 && <button type="button" onClick={() => onAssignments(course.id)}
            className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300" aria-label={course.title + ' assignment status'}>
            Assignments ? {assignments.map(([status, count]) => count + ' ' + status).join(' ? ')}
          </button>}
          {target.allCompleted && <button type="button" className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300" onClick={() => onCertificate(course.id)}>View certificate status</button>}
        </div>
      </motion.article>
        {multipleCourses && (
          <button type="button" aria-label="Next course" className={control} onClick={() => move(1)}>
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
