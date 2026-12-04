// src/components/student/CourseEnrollmentCard.jsx
import React, { useState, useEffect } from 'react';
import { BookOpen, CheckCircle2, Clock, Send, Video, FileText } from 'lucide-react';
import { listTeacherPlaylists } from '../../services/playlistClient';
import {
  listEnrollmentRequests,
  requestCourseEnrollment,
} from '../../services/assignmentService';

export default function CourseEnrollmentCard({
  studentId,
  studentName = 'Student',
  studentEmail = '',
}) {
  const [catalog] = useState(() => listTeacherPlaylists());
  const courses = Array.isArray(catalog?.playlists) ? catalog.playlists : [];
  const allItems = Array.isArray(catalog?.items) ? catalog.items : [];
  const allChunks = Array.isArray(catalog?.itemChunks) ? catalog.itemChunks : [];

  const [selectedCourseIds, setSelectedCourseIds] = useState([]);
  const [existingRequests, setExistingRequests] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!studentId) return;
    let active = true;
    listEnrollmentRequests({ studentId })
      .then((reqs) => {
        if (active && Array.isArray(reqs)) setExistingRequests(reqs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [studentId]);

  const requestedCourseIdSet = new Set(
    existingRequests.filter((r) => r.status === 'requested').map((r) => r.courseId)
  );

  const toggleCourse = (cId) => {
    if (requestedCourseIdSet.has(cId)) return;
    setSelectedCourseIds((prev) =>
      prev.includes(cId) ? prev.filter((id) => id !== cId) : [...prev, cId]
    );
  };

  const handleRequestEnrollment = async () => {
    if (selectedCourseIds.length === 0) return;
    setIsSubmitting(true);
    try {
      const selectedCourses = courses.filter((c) => selectedCourseIds.includes(c.id || c._id));
      const res = await requestCourseEnrollment({
        studentId,
        studentName,
        studentEmail,
        courses: selectedCourses.map((c) => ({ id: c.id || c._id, title: c.title })),
      });
      if (res?.ok) {
        const persisted = Array.isArray(res.requests)
          ? res.requests
          : await listEnrollmentRequests({ studentId });
        setExistingRequests(persisted);
        setSelectedCourseIds([]);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-500 dark:text-indigo-400">
            No Assigned Courses Yet
          </span>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            Request Course Enrollment
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select one or more available courses below to request access. Your instructor or admin will approve your enrollment.
          </p>
        </div>
      </div>

      {courses.length === 0 ? (
        <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-400">
          No courses published in the catalog yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {courses.map((c) => {
            const cId = c.id || c._id;
            const cItems = allItems.filter((it) => (it.playlist_id || it.playlistId) === cId);
            const cItemIds = new Set(cItems.map((it) => it.id || it._id));
            const cChunks = allChunks.filter((ch) => cItemIds.has(ch.playlist_item_id));
            const isPending = requestedCourseIdSet.has(cId);
            const isChecked = isPending || selectedCourseIds.includes(cId);

            return (
              <label
                key={cId}
                className={`p-4 rounded-2xl border transition-colors flex flex-col justify-between gap-3 ${
                  isPending
                    ? 'bg-amber-500/5 border-amber-500/30 cursor-default'
                    : isChecked
                    ? 'bg-indigo-500/10 border-indigo-500 cursor-pointer'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 cursor-pointer'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={isPending}
                      onChange={() => toggleCourse(cId)}
                      className="mt-1 rounded border-slate-400 text-indigo-500 focus:ring-indigo-500"
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {c.title}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {c.description}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <Video className="w-3 h-3 text-indigo-400" />
                      <span>{cItems.length} Lectures</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileText className="w-3 h-3 text-amber-400" />
                      <span>{cChunks.length} PDFs</span>
                    </span>
                  </div>

                  {isPending && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-500 border border-amber-500/30">
                      <Clock className="w-3 h-3" />
                      <span>Pending Approval</span>
                    </span>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      )}

      {existingRequests.some((r) => r.status === 'requested') && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-500 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Enrollment Requested — Pending Teacher/Admin Approval</span>
        </div>
      )}

      <div className="flex items-center justify-end">
        <button
          type="button"
          disabled={isSubmitting || selectedCourseIds.length === 0}
          onClick={handleRequestEnrollment}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>
            Request Enrollment ({selectedCourseIds.length})
          </span>
        </button>
      </div>
    </div>
  );
}
