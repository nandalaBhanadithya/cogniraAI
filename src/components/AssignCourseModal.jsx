// src/components/AssignCourseModal.jsx
import React, { useState, useEffect } from 'react';
import { X, Search, CheckCircle2, UserPlus, Check, Calendar, BookOpen } from 'lucide-react';
import {
  listActiveStudents,
  assignCourseToStudents,
} from '../services/assignmentService';

const getCourseId = (c) => String(c?.id || c?._id || '');

function matchesStudentAlias(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const alexIds = new Set(['usr-student-alex', 'student-alex-liu-2026']);
  return alexIds.has(a) && alexIds.has(b);
}

export default function AssignCourseModal({
  isOpen,
  onClose,
  courses = [],
  initialCourseId = '',
  existingAssignments = [],
  assignedBy = 'Dr. Aris Thorne',
  onAssigned,
}) {
  const [selectedCourseId, setSelectedCourseId] = useState(
    () => String(initialCourseId || getCourseId(courses[0]) || '')
  );
  const [students, setStudents] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [dueDate, setDueDate] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialCourseId) {
      setSelectedCourseId(String(initialCourseId));
    } else if (courses.length > 0 && !selectedCourseId) {
      setSelectedCourseId(getCourseId(courses[0]));
    }
  }, [initialCourseId, courses, selectedCourseId]);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    listActiveStudents()
      .then((list) => {
        if (active) {
          setStudents(
            (Array.isArray(list) ? list : []).filter(
              (u) => u?.role === 'student' && u?.status === 'active'
            )
          );
        }
      })
      .catch(() => {
        if (active) setStudents([]);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const activeCourse =
    courses.find((c) => getCourseId(c) === String(selectedCourseId)) || courses[0] || null;
  const activeCourseId = getCourseId(activeCourse) || String(selectedCourseId || '');
  const activeCourseTitle = activeCourse?.title || 'Course';

  const isStudentAssignedToCourse = (sid) =>
    (existingAssignments || []).some(
      (a) =>
        String(a.courseId || '') === activeCourseId &&
        matchesStudentAlias(String(a.studentId || ''), String(sid || ''))
    );

  const filteredStudents = students.filter((s) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      String(s.name || '').toLowerCase().includes(q) ||
      String(s.email || '').toLowerCase().includes(q)
    );
  });

  const unassignedFilteredIds = filteredStudents
    .filter((s) => !isStudentAssignedToCourse(s.id))
    .map((s) => s.id);

  const allUnassignedSelected =
    unassignedFilteredIds.length > 0 &&
    unassignedFilteredIds.every((id) => selectedStudentIds.includes(id));

  const handleToggleSelectAll = () => {
    if (allUnassignedSelected) {
      setSelectedStudentIds((prev) => prev.filter((id) => !unassignedFilteredIds.includes(id)));
    } else {
      setSelectedStudentIds((prev) => Array.from(new Set([...prev, ...unassignedFilteredIds])));
    }
  };

  const handleToggleStudent = (sid) => {
    if (isStudentAssignedToCourse(sid)) return;
    setSelectedStudentIds((prev) =>
      prev.includes(sid) ? prev.filter((id) => id !== sid) : [...prev, sid]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!activeCourseId || selectedStudentIds.length === 0) {
      setError('Select at least one unassigned active student.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await assignCourseToStudents({
        courseId: activeCourseId,
        courseTitle: activeCourseTitle,
        studentIds: selectedStudentIds,
        assignedBy,
        dueDate,
      });

      if (!res?.ok) {
        setError(res?.error || 'Failed to persist assignment.');
        return;
      }

      setSelectedStudentIds([]);
      await onAssigned?.(res.assignments || [], activeCourseTitle);
      if (res.syncStatus === 'local') {
        setError('Roster saved on this device. Server sync is unconfirmed.');
        return;
      }
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Unable to assign course right now.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Assign Course to Students"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-bold text-sm">
            <UserPlus className="w-4 h-4" />
            <span>Assign Course to Students</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assign modal"
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step 1: Select Content */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Course / Material
            </label>
            <div className="relative">
              <BookOpen className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label="Select Course to Assign"
                value={activeCourseId}
                onChange={(e) => {
                  setSelectedCourseId(e.target.value);
                  setSelectedStudentIds([]);
                }}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100"
              >
                {courses.map((c) => {
                  const cid = getCourseId(c);
                  return (
                    <option key={cid} value={cid}>
                      {c.title}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Optional Due Date
            </label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                aria-label="Assignment Due Date"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        {/* Step 2: Searchable Multi-Select Active Students */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Active Students ({students.length})
            </label>
            <button
              type="button"
              onClick={handleToggleSelectAll}
              disabled={unassignedFilteredIds.length === 0}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-40 cursor-pointer"
            >
              {allUnassignedSelected ? 'Deselect All Active Students' : 'Select All Active Students'}
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search active students by name or email..."
              aria-label="Search active students"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
            {filteredStudents.length === 0 ? (
              <p className="p-4 text-xs text-slate-400 text-center">
                No active students match your search.
              </p>
            ) : (
              filteredStudents.map((stu) => {
                const isAlreadyAssigned = isStudentAssignedToCourse(stu.id);
                const isChecked = isAlreadyAssigned || selectedStudentIds.includes(stu.id);
                return (
                  <label
                    key={stu.id}
                    className={`flex items-center justify-between gap-3 p-3 text-xs ${
                      isAlreadyAssigned
                        ? 'opacity-70 cursor-default'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800/50 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={isAlreadyAssigned}
                        onChange={() => handleToggleStudent(stu.id)}
                        className="rounded border-slate-400 text-indigo-500 focus:ring-indigo-500"
                      />
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {stu.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {stu.email}
                        </p>
                      </div>
                    </div>

                    {isAlreadyAssigned && (
                      <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
                        <Check className="w-3 h-3" />
                        <span>Assigned ✓</span>
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-xs text-rose-500 font-semibold">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting || selectedStudentIds.length === 0}
            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-600 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              Assign ({selectedStudentIds.length}) Student{selectedStudentIds.length === 1 ? '' : 's'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
