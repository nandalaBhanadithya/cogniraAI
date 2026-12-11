import { useState } from 'react';
import { BookOpen, ChevronDown, FileText, Lock, Play } from 'lucide-react';

const isReference = (row) => row.type === 'pdf' || /^PDF/i.test(row.code || row.id || '');
const percent = (value) => Math.max(0, Math.min(100, Number(value) || 0));

function TopicList({ rows, onLaunchModule, onOpenNotes }) {
  return (
    <ul className="divide-y divide-slate-200 dark:divide-slate-800">
      {rows.map((row) => {
        const reading = row.isReadingOnly || isReference(row);
        const quiz = row.lessonAction === 'quiz';
        const Icon = reading ? BookOpen : quiz ? FileText : Play;
        const progress = percent(row.passivePct);
        const score = row.activePct != null && Number.isFinite(Number(row.activePct)) ? Number(row.activePct) : null;
        const details = [
          reading ? 'Reading' : quiz ? 'Quiz' : 'Video',
          !quiz && progress > 0 ? progress + '% complete' : null,
          score === null ? null : score > 60 ? score + '% Mastered' : score + '% · Needs practice',
        ].filter(Boolean);
        return (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-40">
              <p className="break-words text-sm font-semibold">{row.title}</p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                {details.join(' · ')}
              </p>
            </div>
            {row.isLocked ? (
              <span role="img" aria-label={row.title + ' locked' + (row.lockReason ? '. ' + row.lockReason : '')} tabIndex={row.lockReason ? 0 : undefined} title={row.lockReason}
                className="rounded-lg bg-slate-100 p-2 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </span>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {row.notesCount > 0 && onOpenNotes && <button type="button" onClick={() => onOpenNotes(row)}
                  className="rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                  Notes ({row.notesCount})
                </button>}
                <button type="button" onClick={() => onLaunchModule?.(row)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />{row.launchLabel || (reading ? 'Open PDF' : quiz ? 'Start Quiz' : 'Launch Lecture')}
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function ModuleMatrix({ modules, courseGroups, initialCourseId = '', view, isLoading, onLaunchModule, onOpenNotes }) {
  const [expandedId, setExpandedId] = useState(initialCourseId);
  const [showLocked, setShowLocked] = useState(false);
  const groups = courseGroups || (modules?.length ? [{ id: 'topics', rows: modules.filter(Boolean) }] : []);

  if (view) {
    const rows = groups.flatMap((course) => course.rows);
    const resources = view === 'Resources';
    const selectedRows = resources ? rows.flatMap((row) => {
      if (isReference(row) || row.lessonAction === 'reading') return [row];
      if (!row.hasDocument) return [];
      return [{ ...row, isReadingOnly: true, lessonAction: 'reading',
        launchLabel: row.documentLabel, lastPage: row.documentLastPage }];
    }) : rows.filter((row) => !isReference(row));
    const byModule = new Map();
    for (const row of selectedRows) {
      const name = resources ? 'Course materials' : row.subtitle || 'Course lessons';
      if (!byModule.has(name)) byModule.set(name, []);
      byModule.get(name).push(row);
    }
    return (
      <section aria-label={view} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        {!selectedRows.length && <p className="text-sm text-slate-600 dark:text-slate-300">{resources ? 'No resources published for this course yet.' : 'No matching lessons.'}</p>}
        {[...byModule].map(([name, moduleRows]) => (
          <details key={name} open={resources || moduleRows.some((row) => !row.isLocked)}
            className="rounded-xl border border-slate-200 px-4 dark:border-slate-800">
            <summary className="cursor-pointer py-3 text-sm font-bold">{name} <span className="ml-2 text-xs font-normal text-slate-500">({moduleRows.length})</span></summary>
            <TopicList rows={moduleRows} onLaunchModule={onLaunchModule} onOpenNotes={onOpenNotes} />
          </details>
        ))}
      </section>
    );
  }

  return (
    <section aria-labelledby="course-progress-heading"
      className="space-y-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <h3 id="course-progress-heading" className="text-base font-bold">Course Progress</h3>
      {isLoading ? <p role="status" data-testid="module-matrix-skeleton" className="py-3 text-sm text-slate-500">Loading course progress…</p>
        : groups.length === 0 ? <p className="py-3 text-sm text-slate-500">Your courses will appear here once you enroll.</p>
        : groups.map((course) => {
          const completion = percent(course.completionPct);
          const lessons = course.rows.filter((row) => !isReference(row));
          const references = course.rows.filter(isReference);
          const locked = lessons.filter((row) => row.isLocked);
          const available = lessons.filter((row) => !row.isLocked);
          const nextLesson = available.find((row) => row.preferred) ||
            available.find((row) => Number(row.passivePct) < 100) || available[0];
          const expanded = !course.title || expandedId === course.id;
          return (
            <section key={course.id} className="rounded-xl border border-slate-200 dark:border-slate-700">
              {course.title && <button type="button" aria-expanded={expanded} aria-controls={'course-topics-' + course.id}
                onClick={() => { setExpandedId(expanded ? '' : course.id); setShowLocked(false); }}
                className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-slate-800 sm:px-4">
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-bold">{course.title}</span>
                  <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-300">
                    {completion === 100 ? 'Course complete' : nextLesson ? 'Next up: ' + nextLesson.title : locked.length ? 'Lessons locked' : references.length ? 'Reference materials available' : 'No lessons available'}
                  </span>
                </span>
                <span className="w-24 shrink-0 sm:w-32">
                  <span className="block text-right text-xs font-semibold tabular-nums">{completion}% complete</span>
                  <progress max="100" value={completion} aria-label={course.title + ' completion'} className="h-1.5 w-full accent-indigo-600" />
                </span>
                <ChevronDown aria-hidden="true" className={'h-4 w-4 shrink-0 text-slate-500 ' + (expanded ? 'rotate-180' : '')} />
              </button>}
              <div id={'course-topics-' + course.id} hidden={!expanded} className="border-t border-slate-200 px-3 dark:border-slate-700 sm:px-4">
                {expanded && <>{available.length > 0 && <TopicList rows={available} onLaunchModule={onLaunchModule} onOpenNotes={onOpenNotes} />}
                {locked.length > 0 && <>
                  <button type="button" aria-expanded={showLocked} aria-controls={'locked-topics-' + course.id}
                    className="py-3 text-xs font-semibold text-slate-600 hover:underline dark:text-slate-300"
                    onClick={() => setShowLocked(!showLocked)}>
                    {showLocked ? 'Hide' : 'Show'} {locked.length} locked {locked.length === 1 ? 'lesson' : 'lessons'}
                  </button>
                  <div id={'locked-topics-' + course.id} hidden={!showLocked}>
                    {showLocked && <TopicList rows={locked} />}
                  </div>
                </>}
                {references.length > 0 && <details className="border-t border-slate-200 py-2 dark:border-slate-800">
                  <summary className="cursor-pointer py-1 text-xs font-semibold">Reference materials ({references.length})</summary>
                  <TopicList rows={references} onLaunchModule={onLaunchModule} onOpenNotes={onOpenNotes} />
                </details>}
                {course.rows.length === 0 && <p className="py-3 text-sm text-slate-500">No matching lessons or references.</p>}</>}
              </div>
            </section>
          );
        })}
    </section>
  );
}
