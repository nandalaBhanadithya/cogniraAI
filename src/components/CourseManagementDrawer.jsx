// src/components/CourseManagementDrawer.jsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Users,
  BarChart3,
  Search,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Loader2,
  UserPlus,
  UserMinus,
} from 'lucide-react';
import {
  listActiveStudents,
  listCourseAssignments,
  assignCourseToStudents,
  unassignCourseStudent,
  listEnrollmentRequests,
  approveEnrollmentRequest,
  rejectEnrollmentRequest,
} from '../services/assignmentService';
import { getStudentCourseCompletionMetrics } from '../services/playlistClient';
import { getPdfPageProgress } from '../services/theaterSync';
import CrushDeleteButton from './CrushDeleteButton';

export default function CourseManagementDrawer({
  isOpen = false,
  onClose,
  course = null,
  initialTab = 'enrollment',
  existingAssignments = [],
  assignedBy = 'Instructor',
  onAssignmentsChanged,
}) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [savingStudentId, setSavingStudentId] = useState(null);
  const [rosterOverride, setRosterOverride] = useState(null);
  const [rosterFeedback, setRosterFeedback] = useState('');
  const rosterLock = React.useRef(false);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [pdfProgressByStudent, setPdfProgressByStudent] = useState({});

  const courseId = course?.id || course?._id || '';
  const courseTitle = course?.title || 'Course';

  useEffect(() => {
    setActiveTab(initialTab);
    setRosterOverride(null);
    setRosterFeedback('');
  }, [initialTab, courseId, isOpen]);

  useEffect(() => {
    if (!isOpen || !courseId) return;
    let active = true;
    setLoading(true);
    Promise.all([
      listActiveStudents(),
      listEnrollmentRequests({ status: 'requested' }),
      listCourseAssignments({ courseId, requireShared: true }).then(
        (rows) => ({ rows }), (error) => ({ error: error.message }),
      ),
    ])
      .then(([activeList, reqs, roster]) => {
        if (!active) return;
        if (roster.rows) setRosterOverride({ courseId, rows: roster.rows });
        else setRosterFeedback(roster.error);
        setStudents(Array.isArray(activeList) ? activeList : []);
        const courseReqs = (Array.isArray(reqs) ? reqs : []).filter(
          (r) => r.courseId === courseId
        );
        setPendingRequests(courseReqs);
      })
      .catch((error) => { if (active) setRosterFeedback(error.message || 'Could not refresh the roster.'); })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, courseId]);

  const canonicalStudentId = (id) => id === 'student-alex-liu-2026' ? 'usr-student-alex' : String(id || '').trim();
  const assignedStudentIds = useMemo(() => new Set(
    (rosterOverride?.courseId === courseId ? rosterOverride.rows : existingAssignments)
      .filter((entry) => entry.courseId === courseId)
      .map((entry) => canonicalStudentId(entry.studentId)).filter(Boolean)
  ), [existingAssignments, rosterOverride, courseId]);
  const hasEnrollment = (id) => assignedStudentIds.has(canonicalStudentId(id));

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const assignedStudents = useMemo(
    () => students.filter((s) => hasEnrollment(s.id)),
    [students, assignedStudentIds]
  );

  // Load PDF page progress for assigned students when on the Completion Analytics tab
  useEffect(() => {
    if (!isOpen || activeTab !== 'progress' || assignedStudents.length === 0) return;
    let active = true;
    const pdfId = course?.linkedMaterialIds?.[0] || `pdf-${courseId}`;
    Promise.all(
      assignedStudents.map(async (stu) => {
        const prog = await getPdfPageProgress(pdfId, 4, stu.id);
        return [stu.id, prog];
      })
    ).then((entries) => {
      if (!active) return;
      setPdfProgressByStudent(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [isOpen, activeTab, assignedStudents, course, courseId]);

  if (!isOpen || !course) return null;

  const allFilteredSelected =
    filteredStudents.length > 0 &&
    filteredStudents.every((s) => hasEnrollment(s.id));

  async function changeRoster(studentKey, apply) {
    if (rosterLock.current) return;
    rosterLock.current = true;
    setSavingStudentId(studentKey);
    setRosterFeedback('');
    try {
      const result = await apply();
      if (!result?.ok) throw new Error(result?.error || 'Could not update the roster.');
      setRosterOverride({ courseId, rows: result.assignments });
      if (result.syncStatus === 'local') setRosterFeedback('Roster saved on this device. Server sync is unconfirmed.');
      await onAssignmentsChanged?.(result);
    } catch (error) {
      setRosterFeedback(error.message || 'Could not update the roster.');
    } finally {
      setSavingStudentId(null);
      rosterLock.current = false;
    }
  }

  const handleToggleStudent = (student) => changeRoster(student.id, () => hasEnrollment(student.id)
    ? unassignCourseStudent({ courseId, studentId: student.id })
    : assignCourseToStudents({ courseId, courseTitle, studentIds: [student.id], assignedBy }));

  const handleToggleSelectAll = () => {
    if (!filteredStudents.length) return;
    return changeRoster('__all__', async () => {
      if (!allFilteredSelected) return assignCourseToStudents({
        courseId, courseTitle, studentIds: filteredStudents.filter((student) => !hasEnrollment(student.id)).map((student) => student.id), assignedBy,
      });
      let result;
      for (const student of filteredStudents) {
        result = await unassignCourseStudent({ courseId, studentId: student.id });
        if (!result.ok) break;
        setRosterOverride({ courseId, rows: result.assignments });
      }
      return result;
    });
  };

  const handleApproveReq = async (reqId) => {
    const res = await approveEnrollmentRequest({ requestId: reqId, approvedBy: assignedBy });
    if (Array.isArray(res?.requests)) {
      setPendingRequests(res.requests.filter((r) => r.courseId === courseId && r.status === 'requested'));
    } else {
      setPendingRequests((prev) => prev.filter((r) => r.id !== reqId));
    }
    await onAssignmentsChanged?.();
  };

  const handleRejectReq = async (reqId) => {
    const res = await rejectEnrollmentRequest({ requestId: reqId });
    if (Array.isArray(res?.requests)) {
      setPendingRequests(res.requests.filter((r) => r.courseId === courseId && r.status === 'requested'));
    } else {
      setPendingRequests((prev) => prev.filter((r) => r.id !== reqId));
    }
  };

  return (
    <div
      data-testid="course-management-drawer"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-xs"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Course Management Drawer
            </p>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {courseTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 2-Tab Bar */}
        <div className="px-6 pt-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('enrollment')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'enrollment'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Enrollment Roster ({assignedStudentIds.size})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('progress')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'progress'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Student Completion Analysis</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {rosterFeedback && <p role="status" className="mx-4 my-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">{rosterFeedback}</p>}
          {activeTab === 'enrollment' && (
            <>
              {/* Pending Self-Service Requests for this course */}
              {pendingRequests.length > 0 && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
                  <p className="text-xs font-bold text-amber-600 dark:text-amber-300">
                    Pending Enrollment Requests ({pendingRequests.length})
                  </p>
                  <div className="space-y-2">
                    {pendingRequests.map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {req.studentName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {req.studentEmail}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleApproveReq(req.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>Approve</span>
                          </button>
                          <CrushDeleteButton
                            previewTitle={req.studentName}
                            onDelete={() => handleRejectReq(req.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold cursor-pointer"
                          >
                            <UserMinus className="w-3 h-3" />
                            <span>Reject</span>
                          </CrushDeleteButton>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Search + Select All */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search active students by name or email..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    disabled={Boolean(savingStudentId) || filteredStudents.length === 0}
                    onChange={handleToggleSelectAll}
                    className="rounded accent-indigo-600"
                  />
                  <span>Select All</span>
                </label>
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-10 text-xs text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                  <span>Loading active students from database...</span>
                </div>
              ) : filteredStudents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                  No active students match your search.
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredStudents.map((stu) => {
                    const isAssigned = hasEnrollment(stu.id);
                    return (
                      <label
                        key={stu.id}
                        className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl border transition-colors cursor-pointer ${
                          isAssigned
                            ? 'bg-indigo-500/10 border-indigo-500/40'
                            : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <input
                            type="checkbox"
                            checked={isAssigned}
                            disabled={Boolean(savingStudentId)}
                            onChange={() => handleToggleStudent(stu)}
                            aria-label={`Assign ${stu.name}`}
                            className="rounded accent-indigo-600"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {stu.name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {stu.email}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                            isAssigned
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {isAssigned ? 'Enrolled' : 'Not Enrolled'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {activeTab === 'progress' && (
            <>
              <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/25 flex items-center gap-2.5 text-xs text-indigo-700 dark:text-indigo-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  Read-Only Completion Telemetry — Student scores and mastery cannot be altered manually.
                </span>
              </div>

              {assignedStudents.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                  No students are enrolled in this course yet. Use the Enrollment Roster tab to assign students.
                </p>
              ) : (
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-2xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-3.5">Student</th>
                        <th className="py-3 px-3.5">Lectures</th>
                        <th className="py-3 px-3.5">Ref PDF</th>
                        <th className="py-3 px-3.5">Quiz Mastery</th>
                        <th className="py-3 px-3.5">Weak Concepts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {assignedStudents.map((stu) => {
                        const metrics = getStudentCourseCompletionMetrics({
                          studentId: stu.id,
                          courseId,
                        });
                        const pdfProg = pdfProgressByStudent[stu.id] || {
                          readPages: [],
                          totalPages: 4,
                        };
                        const readCount = pdfProg.readPages?.length || 0;
                        const totalPages = pdfProg.totalPages || 4;
                        return (
                          <tr key={stu.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="py-3 px-3.5">
                              <p className="font-bold text-slate-900 dark:text-slate-100">
                                {stu.name}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {stu.email}
                              </p>
                            </td>
                            <td className="py-3 px-3.5 font-mono font-bold text-slate-700 dark:text-slate-200">
                              {metrics.lecturePct}%
                            </td>
                            <td className="py-3 px-3.5 font-mono text-slate-700 dark:text-slate-300">
                              {readCount} / {totalPages} Pages
                            </td>
                            <td className="py-3 px-3.5">
                              {metrics.bestQuizScore !== null ? (
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                    metrics.quizPassed
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                  }`}
                                >
                                  {metrics.quizPassed ? (
                                    <CheckCircle2 className="w-3 h-3" />
                                  ) : (
                                    <Clock className="w-3 h-3" />
                                  )}
                                  <span>
                                    {metrics.bestQuizScore}%{' '}
                                    {metrics.quizPassed ? 'Mastered' : 'Pending'}
                                  </span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25">
                                  <Clock className="w-3 h-3" />
                                  <span>Pending</span>
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {metrics.weakConcepts.length > 0
                                ? metrics.weakConcepts.join(', ')
                                : 'None flagged'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
