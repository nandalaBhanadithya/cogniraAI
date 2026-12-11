import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Clock, Compass, PlayCircle, Search, Send } from 'lucide-react';
import { hydratePlaylistsFromCloud, listTeacherPlaylists } from '../../services/playlistClient';
import {
  listCourseAssignments,
  listEnrollmentRequests,
  requestCourseEnrollment,
} from '../../services/assignmentService';

export default function CoursesAvailableView({
  studentId = '',
  studentName = 'Student',
  studentEmail = '',
  onLaunchCourse,
  onBrowse,
  summary = false,
}) {
  const [catalog, setCatalog] = useState(() => listTeacherPlaylists());
  const [enrolledIds, setEnrolledIds] = useState(new Set());
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'available' | 'requested' | 'enrolled'
  const [submittingCourseId, setSubmittingCourseId] = useState('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  const refreshCatalog = useCallback(async () => {
    const localCat = listTeacherPlaylists();
    setCatalog(localCat);
    try {
      const [hydrated, asgs, reqs] = await Promise.all([
        hydratePlaylistsFromCloud().catch(() => localCat),
        listCourseAssignments({ studentId }).catch(() => []),
        listEnrollmentRequests({ studentId }).catch(() => []),
      ]);
      if (hydrated?.playlists) setCatalog(hydrated);
      const nextEnrolled = new Set(
        (Array.isArray(asgs) ? asgs : [])
          .map((a) => String(a.courseId || a.playlist_id || a.playlistId || ''))
          .filter(Boolean)
      );
      setEnrolledIds(nextEnrolled);
      setRequests(Array.isArray(reqs) ? reqs : []);
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    void refreshCatalog();
    const onUpdate = () => void refreshCatalog();
    window.addEventListener('focus', onUpdate);
    return () => window.removeEventListener('focus', onUpdate);
  }, [refreshCatalog]);

  const courses = useMemo(() => {
    const playlists = Array.isArray(catalog?.playlists) ? catalog.playlists : [];
    const modules = Array.isArray(catalog?.modules) ? catalog.modules : [];
    const items = Array.isArray(catalog?.items) ? catalog.items : [];

    return playlists.map((course) => {
      const cid = String(course.id || course._id || '');
      const modCount =
        modules.filter((m) => String(m.playlistId || m.playlist_id || '') === cid).length ||
        (Array.isArray(course.modules) ? course.modules.length : 0);
      const itemCount =
        items.filter((it) => String(it.playlist_id || it.playlistId || '') === cid).length || 0;
      const req = requests.find((r) => String(r.courseId || '') === cid);
      const isEnrolled = enrolledIds.has(cid);
      const status = isEnrolled ? 'enrolled' : req?.status === 'requested' ? 'requested' : 'available';
      return {
        ...course,
        cid,
        title: course.title || course.name || 'Untitled Course',
        instructor: course.teacherName || course.instructor || course.createdByName || 'Instructor',
        modCount,
        itemCount,
        status,
      };
    });
  }, [catalog, enrolledIds, requests]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (q && !`${c.title} ${c.instructor} ${c.description || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [courses, statusFilter, search]);

  const handleRequest = async (course) => {
    if (!course?.cid || submittingCourseId) return;
    setSubmittingCourseId(course.cid);
    setNotice('');
    try {
      const res = await requestCourseEnrollment({
        studentId,
        studentName,
        studentEmail,
        courses: [course],
      });
      if (!res?.ok) {
        setNotice(res?.error || 'Could not submit enrollment request.');
      } else {
        setRequests(Array.isArray(res.requests) ? res.requests : []);
        setNotice(`Enrollment requested for "${course.title}". Sent to ${course.instructor} and Admin.`);
      }
    } finally {
      setSubmittingCourseId('');
    }
  };

  if (summary) {
    const pending = requests.filter((request) => request.status === 'requested' && !enrolledIds.has(String(request.courseId)));
    return (
      <section aria-label="Enrollment status" className="rounded-2xl border border-indigo-200 bg-indigo-50 p-5 dark:border-indigo-900 dark:bg-indigo-950/50">
        <h2 className="text-lg font-bold">{pending.length ? 'Enrollment requests' : 'Find your first course'}</h2>
        {pending.length > 0 ? <ul className="my-3 space-y-2">
          {pending.map((request) => (
            <li key={request.id || request.courseId} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{courses.find((course) => course.cid === String(request.courseId))?.title || request.courseTitle || 'Course request'}</span>
              <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-indigo-800 dark:bg-slate-900 dark:text-indigo-200">Awaiting Approval</span>
            </li>
          ))}
        </ul> : <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Browse the catalog and request enrollment in a course.</p>}
        <button type="button" onClick={onBrowse} className="mt-3 rounded-lg bg-indigo-700 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-800">Browse courses <span className="sr-only">in the catalog</span></button>
      </section>
    );
  }

  return (
    <section
      aria-label="Browse Courses"
      data-testid="courses-available-view"
      className="max-w-7xl mx-auto space-y-5"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Compass className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-slate-100">
                Browse Courses
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Browse courses across all instructors and request enrollment. Either the course teacher or Admin can approve.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `All (${courses.length})` },
              { id: 'available', label: `Available (${courses.filter((c) => c.status === 'available').length})` },
              { id: 'requested', label: `Pending (${courses.filter((c) => c.status === 'requested').length})` },
              { id: 'enrolled', label: `Enrolled (${courses.filter((c) => c.status === 'enrolled').length})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                aria-pressed={statusFilter === pill.id}
                onClick={() => setStatusFilter(pill.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  statusFilter === pill.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search available courses"
            placeholder="Search courses by title, instructor, or topic..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>

        {notice && (
          <p role="status" className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-500/10 border border-indigo-500/20 rounded-xl px-3.5 py-2">
            {notice}
          </p>
        )}

        {loading && courses.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4" aria-busy="true">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-44 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/60 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
            <BookOpen className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
              No matching courses found
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((course) => (
              <article
                key={course.cid}
                data-testid={`available-course-card-${course.cid}`}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 flex flex-col justify-between gap-4 transition-all duration-150 hover:border-indigo-300 dark:hover:border-indigo-700 hover:shadow-sm"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 line-clamp-2">
                      {course.title}
                    </h3>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        course.status === 'enrolled'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : course.status === 'requested'
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                      }`}
                    >
                      {course.status === 'enrolled'
                        ? 'Enrolled'
                        : course.status === 'requested'
                        ? 'Awaiting Approval'
                        : 'Available'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Instructor: <strong className="text-slate-700 dark:text-slate-200">{course.instructor}</strong> • {course.modCount} modules • {course.itemCount} lessons
                  </p>
                  {course.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {course.description}
                    </p>
                  )}
                </div>

                {course.status === 'enrolled' ? (
                  <button
                    type="button"
                    onClick={() => onLaunchCourse?.(course.cid)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <PlayCircle className="w-3.5 h-3.5" />
                    <span>Open Course</span>
                  </button>
                ) : course.status === 'requested' ? (
                  <button
                    type="button"
                    disabled
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-bold cursor-default"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Awaiting Approval</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submittingCourseId === course.cid}
                    onClick={() => handleRequest(course)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {submittingCourseId === course.cid ? 'Requesting...' : 'Request Enrollment'}
                    </span>
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
