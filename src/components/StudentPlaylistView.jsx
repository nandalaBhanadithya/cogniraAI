// src/components/StudentPlaylistView.jsx
import React, { useState, useEffect } from 'react';
import { BookOpen, Play, ArrowRight, Award, Video } from 'lucide-react';
import {
  listAssignedPlaylistsForStudent,
  listTeacherPlaylists,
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
}) {
  const authenticatedStudentId = studentId || DEFAULT_STUDENT_ID;
  const [data, setData] = useState(() => listAssignedPlaylistsForStudent(authenticatedStudentId));
  const [progressMap] = useState(() => getStudentLessonProgress(authenticatedStudentId));

  useEffect(() => {
    let active = true;
    listCourseAssignments({ studentId: authenticatedStudentId })
      .then((asgs) => {
        if (!active || !Array.isArray(asgs)) return;
        const fullStore = listTeacherPlaylists();
        const assignedIds = new Set(asgs.map((a) => a.courseId));
        const syncedPlaylists = (fullStore?.playlists || []).filter((p) =>
          assignedIds.has(p.id || p._id)
        );
        if (asgs.length > 0 || syncedPlaylists.length > 0) {
          setData((prev) => ({
            ...prev,
            playlists: syncedPlaylists,
            items: (fullStore?.items || []).filter((it) =>
              assignedIds.has(it.playlist_id || it.playlistId)
            ),
          }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authenticatedStudentId]);

  const playlists = Array.isArray(data?.playlists) ? data.playlists : [];
  const allItems = Array.isArray(data?.items) ? data.items : [];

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
