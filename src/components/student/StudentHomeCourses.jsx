import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { BookOpen, ChevronLeft, ChevronRight, Play } from 'lucide-react';

export default function StudentHomeCourses({ courses, onResume, onAssignments, onCertificate }) {
  const [slide, setSlide] = useState({ id: '', direction: 0 });
  const reducedMotion = useReducedMotion();
  const index = Math.max(0, courses.findIndex((entry) => entry.id === slide.id));
  const course = courses[index];
  const multipleCourses = courses.length > 1;

  if (!course) return null;

  const { target, assignmentTarget, assignmentCounts, referenceTarget } = course;
  const assignmentNext = assignmentTarget && (target.actionType === 'assignment' || target.status !== 'in_progress');
  const readingNext = !assignmentNext && target.status === 'empty' && referenceTarget;
  const canResume = target.status === 'in_progress' && ['video', 'reading', 'quiz'].includes(target.actionType);
  const lessonTitle = assignmentNext ? assignmentTarget.title : readingNext ? referenceTarget.title
    : canResume ? target.lesson?.title : target.allCompleted ? 'Course completed'
    : target.status === 'empty' ? 'No lessons published yet' : 'No lesson ready to resume';
  const resumeSeconds = Math.max(0, Math.floor(target.lastPositionSeconds || 0));
  const resumeTime = target.actionType === 'video' && canResume && resumeSeconds > 0
    ? Math.floor(resumeSeconds / 60) + ':' + String(resumeSeconds % 60).padStart(2, '0') : null;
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
      className="flex flex-col gap-4 overflow-hidden rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-white p-5 shadow-sm dark:border-indigo-900 dark:from-indigo-950/60 dark:via-slate-900 dark:to-slate-900 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="continue-learning-heading" className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Continue Learning</h2>
        {multipleCourses && <span aria-live="polite"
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
            <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />{lessonTitle}{resumeTime && <span className="shrink-0 tabular-nums"> / {resumeTime}</span>}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-3">
          <div className="min-w-0 rounded-2xl bg-slate-50 p-3 dark:bg-slate-950/70">
            <dt className="text-xs text-slate-600 dark:text-slate-300">Completion</dt>
            <dd className="my-1 font-bold tabular-nums">{course.completionPct}%</dd>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <motion.div
                role="progressbar"
                aria-label={course.title + ' completion'}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={course.completionPct}
                initial={reducedMotion ? false : { scaleX: 0 }}
                animate={{ scaleX: Math.max(0, Math.min(1, (course.completionPct || 0) / 100)) }}
                transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
                style={{ transformOrigin: 'left' }}
                className="h-full w-full rounded-full bg-indigo-600 dark:bg-indigo-500"
              />
            </div>
          </div>
          <div className="min-w-0 rounded-2xl bg-slate-50 p-3 dark:bg-slate-950/70">
            <dt className="text-xs text-slate-600 dark:text-slate-300">Quiz mastery (&gt;60%)</dt>
            <dd className="my-1 font-bold tabular-nums">{course.masteryPct === null ? 'No quizzes' : course.masteryPct + '%'}</dd>
            {course.masteryPct !== null && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <motion.div
                  role="progressbar"
                  aria-label={course.title + ' mastery'}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={course.masteryPct}
                  initial={reducedMotion ? false : { scaleX: 0 }}
                  animate={{ scaleX: Math.max(0, Math.min(1, (course.masteryPct || 0) / 100)) }}
                  transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.22, 1, 0.36, 1] }}
                  style={{ transformOrigin: 'left' }}
                  className="h-full w-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                />
              </div>
            )}
          </div>
        </dl>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="button" aria-label={action + ' / ' + course.title} onClick={() => onResume(course)}
            className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-xs font-bold text-white shadow-sm transition-all duration-150 hover:bg-indigo-500 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 cursor-pointer">
            <Play className="h-4 w-4 shrink-0" aria-hidden="true" />{action}
          </button>
          {assignments.length > 0 && <button type="button" onClick={() => onAssignments(course.id)}
            className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300" aria-label={course.title + ' assignment status'}>
            Assignments: {assignments.map(([status, count]) => count + ' ' + status).join(', ')}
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
