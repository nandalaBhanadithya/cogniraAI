import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  MoreVertical,
  Pencil,
  Trash2,
  Users,
  MessageSquare,
  ClipboardCheck,
} from 'lucide-react';
import CrushDeleteButton from './CrushDeleteButton';

const COVER_GRADIENTS = [
  'from-indigo-600 via-indigo-700 to-slate-900',
  'from-violet-600 via-purple-700 to-slate-900',
  'from-emerald-600 via-teal-700 to-slate-900',
  'from-slate-700 via-slate-800 to-slate-950',
];

function pickDeterministicGradient(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COVER_GRADIENTS[hash % COVER_GRADIENTS.length];
}

function deriveCourseCode(course) {
  if (course?.courseCode && String(course.courseCode).trim()) {
    return String(course.courseCode).trim().toUpperCase();
  }
  const title = String(course?.title || '').trim();
  if (!title) return 'COURSE';
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 6).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

export default function InstructorCourseCard({
  course,
  moduleCount = 0,
  lectureCount = 0,
  enrolledCount = 0,
  openDoubtsCount = 0,
  pendingAssignmentsCount = 0,
  onManageCourse,
  onEditCourse,
  onManageStudents,
  onOpenAnalytics,
  onDeleteCourse,
}) {
  // Unconditional top-level hooks
  const [menuOpen, setMenuOpen] = useState(false);
  const [imgError, setImgError] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    setImgError(false);
  }, [course?.coverImageUrl]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  if (!course) return null;

  const cid = course.id || course._id;
  const code = deriveCourseCode(course);
  const gradient = pickDeterministicGradient(String(cid || course.title || ''));
  const hasValidCover = Boolean(course.coverImageUrl && String(course.coverImageUrl).trim() && !imgError);
  const desc = String(course.description || '').trim();

  return (
    <article
      data-testid={`instructor-course-card-${cid}`}
      className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm hover:shadow-lg transition-all flex flex-col justify-between"
    >
      {/* 1. Cover Image Banner */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => onManageCourse?.(course)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onManageCourse?.(course);
          }
        }}
        aria-label={`Open ${course.title} content manager`}
        className={`h-36 relative cursor-pointer overflow-hidden bg-gradient-to-br ${gradient}`}
      >
        {hasValidCover ? (
          <>
            <img
              src={course.coverImageUrl}
              alt={`${course.title} cover`}
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-slate-950/35" />
          </>
        ) : (
          <div className="absolute inset-0 pointer-events-none opacity-25">
            <div className="absolute -right-8 -top-8 w-36 h-36 rounded-full border-4 border-white/40" />
            <div className="absolute right-8 bottom-3 w-16 h-16 rounded-2xl rotate-12 border-2 border-white/30" />
            <BookOpen className="w-10 h-10 text-white/35 absolute right-5 bottom-4" />
          </div>
        )}

        {/* Top-left Course Code Pill */}
        <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/65 backdrop-blur-xs text-white text-[11px] font-extrabold tracking-wider border border-white/15">
          {code}
        </span>

        {/* Top-right Module Count Pill */}
        <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-slate-950/65 backdrop-blur-xs text-slate-100 text-[11px] font-bold border border-white/15">
          {moduleCount} {moduleCount === 1 ? 'Module' : 'Modules'}
        </span>
      </div>

      {/* 2. Card Content */}
      <div className="p-5 space-y-2.5 flex-1">
        <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
          {course.title}
        </h3>

        <p
          title={desc || 'No course description provided yet.'}
          className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1"
        >
          {desc || 'Structured modules, lectures, PDFs, and assessments.'}
        </p>

        {/* Meta Info Row */}
        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <span>
            {lectureCount} {lectureCount === 1 ? 'Lecture' : 'Lectures'} • {enrolledCount}{' '}
            {enrolledCount === 1 ? 'Student' : 'Students'}
          </span>
        </div>

        {(openDoubtsCount > 0 || pendingAssignmentsCount > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {openDoubtsCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[11px] font-bold">
                <MessageSquare className="w-3 h-3" />
                {openDoubtsCount} {openDoubtsCount === 1 ? 'Open Doubt' : 'Open Doubts'}
              </span>
            )}
            {pendingAssignmentsCount > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 text-[11px] font-bold">
                <ClipboardCheck className="w-3 h-3" />
                {pendingAssignmentsCount}{' '}
                {pendingAssignmentsCount === 1 ? 'Pending Assignment' : 'Pending Assignments'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* 3. Primary Action Footer */}
      <div className="px-5 pb-5 pt-1 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onManageCourse?.(course)}
          className="flex-1 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm shadow-indigo-500/20 transition-colors cursor-pointer"
        >
          Manage Course
        </button>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={`Course actions for ${course.title}`}
            aria-expanded={menuOpen}
            className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 bottom-12 w-52 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 z-30 space-y-0.5"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onEditCourse?.(course);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
              >
                <Pencil className="w-3.5 h-3.5 text-indigo-500" />
                Edit Course &amp; Cover
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onManageStudents?.(course);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
              >
                <Users className="w-3.5 h-3.5 text-indigo-500" />
                Manage Students
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAnalytics?.(course);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
              >
                <BarChart3 className="w-3.5 h-3.5 text-emerald-500" />
                Completion Analytics
              </button>

              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

              <CrushDeleteButton
                previewTitle={`Course: ${course.title}`}
                role="menuitem"
                onDelete={() => {
                  setMenuOpen(false);
                  onDeleteCourse?.(course);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer text-left"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete Course
              </CrushDeleteButton>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
