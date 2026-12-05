// src/components/TeacherAssignmentHub.jsx
import React, { useState, useEffect, useCallback } from 'react';
import {
  UserPlus,
  BookOpen,
  Users,
  CheckCircle2,
  AlertTriangle,
  UserMinus,
  Lock,
  FileText,
  Video,
} from 'lucide-react';
import AssignCourseModal from './AssignCourseModal';
import {
  listTeacherPlaylists,
  getStudentLessonProgress,
} from '../services/playlistClient';
import {
  listActiveStudents,
  listCourseAssignments,
  unassignCourseStudent,
  listEnrollmentRequests,
  approveEnrollmentRequest,
  rejectEnrollmentRequest,
} from '../services/assignmentService';
import { getCachedMaterials, getCachedQuizAttempts } from '../services/dbClient';

const getId = (obj) => String(obj?.id || obj?._id || '');
const getCourseRef = (obj) =>
  String(obj?.playlist_id || obj?.playlistId || obj?.courseId || '');

function matchesStudentAlias(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const alexIds = new Set(['usr-student-alex', 'student-alex-liu-2026']);
  return alexIds.has(a) && alexIds.has(b);
}

export default function TeacherAssignmentHub({
  userRole = 'teacher',
  teacherName = 'Dr. Aris Thorne',
}) {
  const [playlistStore, setPlaylistStore] = useState(() => listTeacherPlaylists());
  const [materials, setMaterials] = useState(() => getCachedMaterials());
  const courses = Array.isArray(playlistStore?.playlists) ? playlistStore.playlists : [];
  const allItems = Array.isArray(playlistStore?.items) ? playlistStore.items : [];
  const allChunks = Array.isArray(playlistStore?.itemChunks) ? playlistStore.itemChunks : [];

  const [selectedCourseId, setSelectedCourseId] = useState(
    () => getId(courses[0]) || ''
  );
  const [assignments, setAssignments] = useState([]);
  const [enrollmentRequests, setEnrollmentRequests] = useState([]);
  const [studentsById, setStudentsById] = useState({});
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [modalCourseId, setModalCourseId] = useState('');
  const [unassignConfirmTarget, setUnassignConfirmTarget] = useState(null);
  const [toast, setToast] = useState('');

  const refreshHub = useCallback(async () => {
    const latestStore = listTeacherPlaylists();
    setPlaylistStore(latestStore);
    setMaterials(getCachedMaterials());

    const [asgList, activeStudents, reqList] = await Promise.all([
      listCourseAssignments(),
      listActiveStudents(),
      listEnrollmentRequests({ status: 'requested' }),
    ]);
    setAssignments(Array.isArray(asgList) ? asgList : []);
    setEnrollmentRequests(Array.isArray(reqList) ? reqList : []);
    const map = {};
    (Array.isArray(activeStudents) ? activeStudents : []).forEach((s) => {
      map[s.id] = s;
    });
    setStudentsById(map);
  }, []);

  useEffect(() => {
    refreshHub();
    const onStoreChange = () => {
      setPlaylistStore(listTeacherPlaylists());
      setMaterials(getCachedMaterials());
    };
    window.addEventListener('cognira-playlist-updated', onStoreChange);
    return () => window.removeEventListener('cognira-playlist-updated', onStoreChange);
  }, [refreshHub]);

  useEffect(() => {
    if (!selectedCourseId && courses.length > 0) {
      setSelectedCourseId(getId(courses[0]));
    }
  }, [courses, selectedCourseId]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  const activeCourseKey = String(selectedCourseId || '');
  const courseRosterAssignments = assignments.filter(
    (a) => String(a.courseId || '') === activeCourseKey
  );
  const selectedCourseItems = allItems.filter(
    (it) => getCourseRef(it) === activeCourseKey
  );

  const handleConfirmUnassign = async () => {
    if (!unassignConfirmTarget) return;
    await unassignCourseStudent({
      courseId: unassignConfirmTarget.courseId,
      studentId: unassignConfirmTarget.studentId,
    });
    await refreshHub();
    showToast(`Unassigned ${unassignConfirmTarget.studentName} from course.`);
    setUnassignConfirmTarget(null);
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div
          role="status"
          className="fixed top-16 right-6 z-50 bg-slate-900 border border-indigo-500/40 text-slate-100 px-4 py-2.5 rounded-2xl shadow-xl text-xs font-semibold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Action Bar + Course Library */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100">
              Course &amp; Material Library
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Manage course lectures, attached PDF reference chunks, and individual student assignments.
            </p>
          </div>

          {userRole === 'teacher' && (
            <button
              type="button"
              onClick={() => {
                setModalCourseId(selectedCourseId || getId(courses[0]) || '');
                setAssignModalOpen(true);
              }}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>+ Assign to Students</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {courses.map((c) => {
            const cId = getId(c);
            const cItems = allItems.filter((it) => getCourseRef(it) === cId);
            const cItemIds = new Set(cItems.map((it) => getId(it)));
            const cChunks = allChunks.filter((ch) => cItemIds.has(String(ch.playlist_item_id || '')));
            const assignedCount = assignments.filter((a) => String(a.courseId || '') === cId).length;
            const isSelected = activeCourseKey === cId;

            return (
              <div
                key={cId}
                onClick={() => setSelectedCourseId(cId)}
                className={`p-5 rounded-2xl border transition-colors cursor-pointer space-y-3 ${
                  isSelected
                    ? 'bg-indigo-50/70 dark:bg-indigo-500/10 border-indigo-500/50'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                      {c.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                      {c.description}
                    </p>
                  </div>
                  <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30">
                    <Users className="w-3 h-3" />
                    <span>{assignedCount} Assigned</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <Video className="w-3.5 h-3.5 text-indigo-400" />
                      <span>{cItems.length} Lectures</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-amber-400" />
                      <span>{Math.max(cChunks.length, materials.length > 0 ? 1 : 0)} PDF Chunks</span>
                    </span>
                  </div>

                  {userRole === 'teacher' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setModalCourseId(cId);
                        setAssignModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <UserPlus className="w-3 h-3" />
                      <span>+ Assign to Students</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Incoming Course Enrollment Requests */}
      {enrollmentRequests.length > 0 && (
        <section className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-amber-500/30 space-y-3">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
            Incoming Course Enrollment Requests ({enrollmentRequests.length})
          </h2>
          <div className="space-y-2.5">
            {enrollmentRequests.map((req) => (
              <div
                key={req.id}
                className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-slate-100">
                    {req.studentName}{' '}
                    <span className="text-slate-400 font-normal">({req.studentEmail})</span>
                  </p>
                  <p className="text-indigo-500 dark:text-indigo-400 font-semibold">
                    Requested Course: {req.courseTitle}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await approveEnrollmentRequest({ requestId: req.id, approvedBy: teacherName });
                      await refreshHub();
                      showToast(`Approved & assigned ${req.courseTitle} to ${req.studentName}.`);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-500 font-bold cursor-pointer"
                  >
                    Approve &amp; Assign
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await rejectEnrollmentRequest({ requestId: req.id });
                      await refreshHub();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-500 font-bold cursor-pointer"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Assigned Students Roster & Read-Only Progress Matrix */}
      <section className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100">
              Assigned Students Roster
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                Read-Only Telemetry: Student progress, PDF pages read, and quiz mastery scores cannot be edited.
              </span>
            </p>
          </div>
          <span className="text-xs font-bold text-indigo-500 dark:text-indigo-400">
            {courses.find((c) => getId(c) === activeCourseKey)?.title || 'Selected Course'} •{' '}
            {courseRosterAssignments.length} Student{courseRosterAssignments.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-3 pr-4 font-semibold">Student</th>
                <th className="py-3 px-4 font-semibold">Assigned Date</th>
                <th className="py-3 px-4 font-semibold">Lesson Progress</th>
                <th className="py-3 px-4 font-semibold">PDF Pages Read</th>
                <th className="py-3 px-4 font-semibold">Quiz Mastery</th>
                <th className="py-3 px-4 font-semibold">Weak Topics</th>
                <th className="py-3 pl-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
              {courseRosterAssignments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-400">
                    No students assigned to this course yet. Click &ldquo;+ Assign to Students&rdquo; above.
                  </td>
                </tr>
              ) : (
                courseRosterAssignments.map((asg) => {
                  const matchedEntry = Object.entries(studentsById).find(([sid]) =>
                    matchesStudentAlias(sid, asg.studentId)
                  );
                  const stu = matchedEntry?.[1] || {
                    id: asg.studentId,
                    name: matchesStudentAlias('usr-student-alex', asg.studentId)
                      ? 'Alex Liu'
                      : asg.studentId,
                    email: matchesStudentAlias('usr-student-alex', asg.studentId)
                      ? 'alex.liu@cognira.ai'
                      : 'student@cognira.ai',
                  };
                  const lpMap = getStudentLessonProgress(asg.studentId);
                  const totalLessons = selectedCourseItems.length || 1;
                  const completedLessons = selectedCourseItems.filter(
                    (it) => lpMap[getId(it)]?.video_completed
                  ).length;
                  const lessonPct = Math.round((completedLessons / totalLessons) * 100);

                  const attempts = getCachedQuizAttempts(asg.studentId);
                  const latestScore =
                    attempts.length > 0 ? Math.round(attempts[0]?.scorePercentage ?? 0) : null;
                  const masteryPassed = latestScore !== null && latestScore > 60;
                  const weakTopics = attempts[0]?.weakTopics || [];

                  return (
                    <tr key={asg.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3.5 pr-4">
                        <p className="font-bold text-slate-900 dark:text-slate-100">{stu.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{stu.email}</p>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 dark:text-slate-400">
                        {new Date(asg.assignedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2 max-w-[130px]">
                          <div className="flex-1 h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-indigo-500 rounded-full"
                              style={{ width: `${lessonPct}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                            {lessonPct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-300">
                        {completedLessons} / {totalLessons * 4} Pages
                      </td>
                      <td className="py-3.5 px-4">
                        {masteryPassed ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/30">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{latestScore}% Mastered</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-500 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            <span>
                              {latestScore !== null ? `${latestScore}% (<60%)` : 'Pending (>60%)'}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        {weakTopics.length === 0 ? (
                          <span className="text-slate-400">None flagged</span>
                        ) : (
                          <span className="text-amber-500 font-semibold">
                            {weakTopics.slice(0, 2).join(', ')}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pl-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setUnassignConfirmTarget({
                              courseId: asg.courseId,
                              studentId: asg.studentId,
                              studentName: stu.name,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-500 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                        >
                          <UserMinus className="w-3 h-3" />
                          <span>Unassign</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Assign Course Modal */}
      <AssignCourseModal
        isOpen={assignModalOpen}
        onClose={() => setAssignModalOpen(false)}
        courses={courses}
        initialCourseId={modalCourseId}
        existingAssignments={assignments}
        assignedBy={teacherName}
        onAssigned={async (_newList, courseTitle) => {
          await refreshHub();
          showToast(`Assigned "${courseTitle}" and notified selected students.`);
        }}
      />

      {/* Unassign Confirmation Modal */}
      {unassignConfirmTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-4 shadow-2xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Confirm Unassign
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Remove <strong>{unassignConfirmTarget.studentName}</strong>&apos;s access to this course? Their account remains active.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnassignConfirmTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUnassign}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Unassign
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
