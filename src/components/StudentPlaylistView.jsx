// src/components/StudentPlaylistView.jsx
import React, { useState, useEffect } from 'react';
import { BookOpen, Play, ArrowRight, Award, Video } from 'lucide-react';
import {
  listAssignedPlaylistsForStudent,
  hydratePlaylistsFromCloud,
  getStudentLessonProgress,
} from '../services/playlistClient';
import { listCourseAssignments } from '../services/assignmentService';
import { DEFAULT_STUDENT_ID } from '../services/dbClient';

const COVER_GRADIENTS = [
  'from-indigo-600/80 via-indigo-900/90 to-slate-950',
  'from-emerald-600/75 via-teal-900/90 to-slate-950',
  'from-violet-600/80 via-purple-900/90 to-slate-950',
  'from-amber-600/75 via-orange-900/90 to-slate-950',
  'from-cyan-600/75 via-sky-900/90 to-slate-950',
];

export default function StudentPlaylistView({
  studentId = DEFAULT_STUDENT_ID,
  onLaunchCourse,
  assignmentBadges = {},
  onOpenAssignments,
  onOpenCourse,
  onBrowse,
  courses,
}) {
  const authenticatedStudentId = studentId || DEFAULT_STUDENT_ID;
  const [data, setData] = useState(() => listAssignedPlaylistsForStudent(authenticatedStudentId));
  const [progressMap] = useState(() => getStudentLessonProgress(authenticatedStudentId));

  const hasCourseSummaries = Array.isArray(courses);
  useEffect(() => {
    if (hasCourseSummaries) return undefined;
    let active = true;
    const refresh = async () => {
      await hydratePlaylistsFromCloud(authenticatedStudentId, { force: true }).catch(() => null);
      await listCourseAssignments({ studentId: authenticatedStudentId }).catch(() => []);
      if (active) setData(listAssignedPlaylistsForStudent(authenticatedStudentId));
    };
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, [authenticatedStudentId, hasCourseSummaries]);

  const playlists = Array.isArray(data?.playlists) ? data.playlists : [];
  const allItems = Array.isArray(data?.items) ? data.items : [];

  if (courses) return (
    <section aria-labelledby="my-courses-heading" className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="my-courses-heading" className="text-2xl font-extrabold tracking-tight">My Courses</h1>
        <button type="button" onClick={onBrowse} className="rounded-lg px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950">Browse Courses</button>
      </header>
      {courses.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
          Your enrolled courses will appear here.
        </p>
      ) : (
        <div data-testid="my-courses-grid" className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {courses.map((course, index) => {
            const nextLesson = course.target.lesson?.title || course.referenceTarget?.title;
            const pending = assignmentBadges[course.id] || 0;
            return (
              <article key={course.id} aria-label={'Course card ' + course.title}
                className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
                <div className={'flex min-h-28 items-end bg-gradient-to-br px-5 py-5 text-white ' + COVER_GRADIENTS[index % COVER_GRADIENTS.length]}>
                  <h2 className="break-words text-lg font-extrabold tracking-tight">{course.title}</h2>
                </div>
                <div className="flex flex-1 flex-col gap-4 p-5">
                  <p className="break-words text-sm text-slate-600 dark:text-slate-300">
                    {nextLesson || (course.target.allCompleted ? 'Course complete' : 'No lesson ready')}
                  </p>
                  <div className="space-y-3">
                    <CourseMetric label="Completion" courseTitle={course.title} value={course.completionPct} />
                    {course.masteryPct != null && <CourseMetric label="Quiz mastery" courseTitle={course.title} value={course.masteryPct} mastery />}
                  </div>
                  {pending > 0 && onOpenAssignments && <button type="button" onClick={() => onOpenAssignments(course.id)}
                    className="self-start rounded-full bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200">
                    {pending} pending {pending === 1 ? 'assignment' : 'assignments'}
                  </button>}
                  <button type="button" onClick={() => onOpenCourse(course.id)}
                    className="mt-auto inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
                    View Course <ArrowRight className="size-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      {/* Header — Strictly Session-Scoped (No Student Switcher) */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
            Courses Enrolled
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Select any course card to launch the distraction-free Course Theater.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25 self-start sm:self-auto">
          <BookOpen className="w-3.5 h-3.5" />
          <span>{playlists.length} Enrolled</span>
        </span>
      </div>

      {playlists.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-10 border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-2">
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            No courses assigned to your account yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Once an instructor assigns a course to your account, it will appear here.
          </p>
        </div>
      ) : (
        <div
          data-testid="my-courses-grid"
          className="max-h-[calc(100vh-140px)] overflow-y-auto pr-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {playlists.map((pl, idx) => {
            const plId = pl.id || pl._id;
            const plItems = allItems.filter(
              (it) => (it.playlist_id || it.playlistId) === plId
            );
            const lessonCount = plItems.length;
            const watchedCount = plItems.filter(
              (it) => progressMap[it.id || it._id]?.video_completed
            ).length;
            const masteredCount = plItems.filter(
              (it) => progressMap[it.id || it._id]?.active_learning_completed
            ).length;

            const watchedPct =
              lessonCount > 0 ? Math.round((watchedCount / lessonCount) * 100) : 0;
            const masteryPct =
              lessonCount > 0 ? Math.round((masteredCount / lessonCount) * 100) : 0;
            const hasStarted = watchedCount > 0 || masteredCount > 0;
            const gradientClass = COVER_GRADIENTS[idx % COVER_GRADIENTS.length];
            const courseCode = pl.code || String(pl.title || 'CRS').slice(0, 6).toUpperCase();

            return (
              <div
                key={plId}
                onClick={() => onLaunchCourse?.(plId)}
                role="article"
                aria-label={`Course card ${pl.title}`}
                className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500/60 rounded-3xl overflow-hidden flex flex-col justify-between transition-all shadow-xs hover:shadow-xl cursor-pointer"
              >
                {/* Cover Header */}
                <div
                  className={`h-28 p-5 bg-gradient-to-br ${gradientClass} flex flex-col justify-between relative`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-white/15 text-white backdrop-blur-xs border border-white/20">
                      {courseCode}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-950/60 text-slate-200 border border-white/10">
                      {lessonCount} {lessonCount === 1 ? 'Lesson' : 'Lessons'}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-white tracking-tight truncate">
                    {pl.title}
                  </h3>
                </div>

                {/* Card Body */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {pl.description ||
                      'Structured video lectures, reference materials, and active mastery quizzes.'}
                  </p>

                  {Object.hasOwn(assignmentBadges, plId) && onOpenAssignments && (
                    <button type="button"
                      aria-label={`Assignments for ${pl.title} (${assignmentBadges[plId]} pending)`}
                      onClick={(event) => { event.stopPropagation(); onOpenAssignments(plId); }}
                      className="self-start rounded-full bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-200">
                      {assignmentBadges[plId] ? `${assignmentBadges[plId]} pending ? Assignments` : 'Assignments'}
                    </button>
                  )}

                  {/* Dual Progress Bars */}
                  <div className="space-y-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Video className="w-3 h-3 text-indigo-400" />
                          <span>Lessons Watched</span>
                        </span>
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {watchedPct}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-500 rounded-full transition-all"
                          style={{ width: `${watchedPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Award className="w-3 h-3 text-emerald-400" />
                          <span>Quiz Mastery &gt;60%</span>
                        </span>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {masteryPct}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-400 rounded-full transition-all"
                          style={{ width: `${masteryPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLaunchCourse?.(plId);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>{hasStarted ? 'Resume Course' : 'Start Course'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}


function CourseMetric({ label, courseTitle, value, mastery = false }) {
  const percent = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-2 text-xs font-semibold">
        <span className="text-slate-600 dark:text-slate-300">{label}</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div role="progressbar" aria-label={courseTitle + ' ' + label.toLowerCase()} aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={'h-full rounded-full ' + (mastery ? 'bg-emerald-500' : 'bg-indigo-500')} style={{ width: percent + '%' }} />
      </div>
    </div>
  );
}
