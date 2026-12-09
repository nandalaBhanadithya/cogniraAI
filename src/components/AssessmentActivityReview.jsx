import { Activity, Award, ShieldAlert } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { listLearnerActivityLogs, listLessonProgressForReview, listTeacherPlaylists, normalizeCourseModules } from '../services/playlistClient';
import { hydrateLearningReview, LEARNING_REVIEW_CHANGED } from '../services/learningReviewService';
import { getCachedMaterials, getCachedQuizAttempts, getCachedQuizzesWithMaterials } from '../services/dbClient';
import { normalizeStudentId, getStudentAliasIds } from '../services/apiClient';
import { computeCourseProgress, isCertificatePendingSignoff, isCertificateSigned } from '../services/gatingEngine';
import { buildReviewTelemetry } from '../services/reviewTelemetry';
import { listCertificates, signOffCertificate } from '../services/certificateService';

function duration(seconds) {
  const values = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60];
  return values.map((value, index) => value ? `${value}${['h', 'm', 's'][index]}` : '').filter(Boolean).join(' ') || '0s';
}

function requiredLessonTime(lesson) {
  const explicit = Number(lesson.required_time_seconds || lesson.duration_seconds || 0);
  if (explicit > 0) return explicit;
  const length = lesson.duration || lesson.video_metadata?.duration;
  if (!length || !lesson.video_url && !lesson.embedUrl) return 0;
  const parts = String(length).split(':');
  return parts.every((part) => /^\d+$/.test(part)) ? parts.reduce((seconds, part) => seconds * 60 + Number(part), 0) : 0;
}

export default function AssessmentActivityReview({ students = [], courses = [], initialStudent = '', initialCourse = '', scoped = false, certificate = null, cohort = false, enrollments = [] }) {
  const [studentId, setStudentId] = useState(initialStudent);
  const [courseId, setCourseId] = useState(initialCourse);
  const [flag, setFlag] = useState('all');
  const [version, refresh] = useState(0);
  const [pending, setPending] = useState(true);
  const [remote, setRemote] = useState(null);
  const filterKey = JSON.stringify([studentId, courseId]);
  const remoteData = remote?.key === filterKey ? remote.data : null;
  useEffect(() => {
    const update = () => refresh((value) => value + 1);
    window.addEventListener(LEARNING_REVIEW_CHANGED, update);
    window.addEventListener('storage', update);
    window.addEventListener('cognira-quiz-telemetry-updated', update);
    window.addEventListener('cognira-playlist-updated', update);
    window.addEventListener('cognira-certificates-updated', update);
    let active = true;
    setPending(true);
    hydrateLearningReview({ studentId, courseId }).catch(() => null).then((data) => {
      if (active) { setRemote({ key: filterKey, data }); setPending(false); }
    });
    return () => {
      active = false;
      window.removeEventListener(LEARNING_REVIEW_CHANGED, update);
      window.removeEventListener('storage', update);
      window.removeEventListener('cognira-quiz-telemetry-updated', update);
      window.removeEventListener('cognira-playlist-updated', update);
      window.removeEventListener('cognira-certificates-updated', update);
    };
  }, [studentId, courseId, filterKey]);

  const store = useMemo(() => {
    const local = listTeacherPlaylists();
    return {
      ...local,
      playlists: [...local.playlists, ...courses, ...(remoteData?.course ? [remoteData.course] : [])],
      items: [...new Map([...(remoteData?.lessons || []), ...local.items].map((item) => [String(item.id || item._id), item])).values()],
      modules: [...new Map([...(remoteData?.modules || []), ...local.modules].map((module) => [String(module.id || module._id), module])).values()],
      progress: listLessonProgressForReview(),
    };
  }, [version, filterKey, remoteData, courses]);
  const data = useMemo(() => buildReviewTelemetry({
    studentId, courseId,
    entries: [...listLearnerActivityLogs(), ...(remoteData?.entries || [])],
    attempts: [...getCachedQuizAttempts(null), ...(remoteData?.attempts || [])],
    progress: [...(remoteData?.progress || []), ...store.progress],
    lessons: store.items, quizzes: getCachedQuizzesWithMaterials(), courses: store.playlists,
  }), [studentId, courseId, store, remoteData, version]);

  const flagged = new Set(data.attempts.filter((attempt) => attempt.switches > 4).map((attempt) => attempt.key));
  const matchesFlag = (key) => flag === 'all' || flagged.has(key) === (flag === 'flagged');
  const visibleAttempts = data.attempts.filter((attempt) => matchesFlag(attempt.key));
  const visibleEntries = data.entries.filter((event) => flag === 'all' || event.attemptKey && matchesFlag(event.attemptKey));
  const courseName = (id) => courses.find((course) => String(course.id || course._id) === id)?.title
    || (id === courseId ? remoteData?.course?.title || certificate?.courseTitle || certificate?.course_name : '') || 'Course';
  const name = (id) => students.find((student) => getStudentAliasIds(id).has(student.id))?.name
    || (getStudentAliasIds(id).has(studentId) ? remoteData?.learner?.name || certificate?.studentName || certificate?.student_name : '') || 'Learner';
  const lessonName = (id) => store.items?.find((item) => String(item.id || item._id) === id)?.title;
  const timeLabel = (required, actual) => `${required ? duration(required) : 'No minimum set'} / ${actual === null ? 'No time recorded' : `${duration(actual)} tracked`}`;
  const course = courses.find((entry) => String(entry.id || entry._id) === courseId) || remoteData?.course;
  const modules = courseId ? normalizeCourseModules(data.courseId || courseId, store) : [];
  const reviewStudent = students.find((entry) => getStudentAliasIds(studentId).has(entry.id)) || remoteData?.learner;
  const selectedCertificate = listCertificates().find((entry) => [courseId, data.courseId].includes(entry.courseId) &&
    getStudentAliasIds(studentId).has(entry.studentId)) || certificate;
  const pdfProgressById = {};
  for (const row of remoteData?.pdfProgress || []) {
    const previous = pdfProgressById[row.pdf_id];
    pdfProgressById[row.pdf_id] = {
      totalPages: Math.max(Number(row.totalPages) || 1, previous?.totalPages || 1),
      readPages: [...new Set([...(previous?.readPages || []), ...(row.readPages || [])])],
    };
  }
  const completion = (data.hasProgress || Object.values(pdfProgressById).some((row) => row.readPages.length)) && modules.some((module) => module.lectures?.length)
    ? computeCourseProgress(course, modules, data.progressMap, {
        studentId, itemChunks: store.itemChunks || [], materials: getCachedMaterials(),
        pdfProgressById,
      }).progressPct
    : null;
  const cohortOverview = cohort && !studentId;
  const cohortRows = [];
  if (cohortOverview) {
    const learners = new Map();
    const add = (id) => {
      if (!id) return null;
      const normalized = normalizeStudentId(id);
      if (!learners.has(normalized)) learners.set(normalized, { id: normalized, attempts: 0, flags: 0, lastActive: '' });
      return learners.get(normalized);
    };
    const courseIds = new Set([courseId, course?.id, course?._id].filter(Boolean).map(String));
    for (const enrollment of enrollments) {
      if (!courseId || courseIds.has(String(enrollment.courseId || enrollment.course_id || enrollment.playlist_id))) {
        add(enrollment.studentId || enrollment.student_id || enrollment.userId);
      }
    }
    for (const [id] of data.learnerTime) {
      const learner = add(id);
      if (learner) learner.lastActive = data.learnerProgressAt.get(id) || '';
    }
    for (const event of data.entries) {
      const learner = add(event.studentId);
      if (learner && event.at > learner.lastActive) learner.lastActive = event.at;
    }
    for (const attempt of data.attempts) {
      const learner = add(attempt.studentId);
      if (!learner) continue;
      learner.attempts += 1;
      if (attempt.switches > 4) learner.flags += 1;
      if (attempt.at > learner.lastActive) learner.lastActive = attempt.at;
    }
    cohortRows.push(...[...learners.values()].filter((learner) => flag === 'all' ||
      (flag === 'flagged' ? learner.flags > 0 : learner.attempts > 0 && learner.flags === 0))
      .sort((a, b) => b.flags - a.flags || a.lastActive.localeCompare(b.lastActive) || a.id.localeCompare(b.id)));
  }
  const evidenceSource = pending ? 'Checking for synced activity' : remoteData?.ok ? 'Synced and local activity' : 'Local activity only';
  const certificateState = isCertificateSigned(selectedCertificate)
    ? `Issued: ${selectedCertificate.certificate_number || selectedCertificate.verificationId}`
    : isCertificatePendingSignoff(selectedCertificate) ? 'Pending Sign-Off' : 'Ineligible';
  return (
    <section aria-label="Assessment and activity review" data-testid={cohort ? 'teacher-cohort-radar' : 'teacher-activity-log-view'} className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {!scoped && <>
          <label>Student <select aria-label="Filter activity by student" value={studentId} onChange={(e) => setStudentId(e.target.value)} className="rounded-lg border p-2 dark:bg-slate-900">
            <option value="">All Students</option>
            {students.map((student) => <option key={student.id} value={student.id}>{student.name}</option>)}
          </select></label>
          <label>Course <select aria-label="Filter activity by course" value={courseId} onChange={(e) => setCourseId(e.target.value)} className="rounded-lg border p-2 dark:bg-slate-900">
            <option value="">All Courses</option>
            {courses.map((course) => <option key={course.id || course._id} value={course.id || course._id}>{course.title}</option>)}
          </select></label>
        </>}
        <label>Integrity <select aria-label="Filter by flag status" value={flag} onChange={(e) => setFlag(e.target.value)} className="rounded-lg border p-2 dark:bg-slate-900">
          <option value="all">All attempts</option><option value="flagged">Flagged for review</option><option value="clear">No switch flag</option>
        </select></label>
      </div>
      {cohortOverview ? (
        <div className="space-y-3">
          <h3 className="text-sm font-bold">Cohort Radar</h3>
          {!data.hasActivity && <p role="status" className="text-sm text-slate-500">
            {pending ? 'Loading cohort activity?' : 'No recorded activity for this cohort yet.'}
          </p>}
          {!cohortRows.length ? (
            data.hasActivity && <p className="text-sm text-slate-500">No students match these filters.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 dark:bg-slate-800">
                  <tr>{['Student', 'Quiz attempts', 'Flagged', 'Tracked time', 'Last activity'].map((label) =>
                    <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                  {cohortRows.map((row) => <tr key={row.id}>
                    <th scope="row" className="px-3 py-2"><button type="button" className="text-left font-semibold text-indigo-600 hover:underline dark:text-indigo-300"
                      onClick={() => setStudentId(row.id)}>{name(row.id) === 'Learner' ? row.id : name(row.id)}</button></th>
                    <td className="px-3 py-2">{row.attempts}</td>
                    <td className="px-3 py-2">{row.flags}</td>
                    <td className="px-3 py-2">{data.learnerTime?.get(row.id) ? duration(data.learnerTime.get(row.id)) : '?'}</td>
                    <td className="px-3 py-2">{row.lastActive ? new Date(row.lastActive).toLocaleString() : 'Not recorded'}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : <>
      {cohort && <button type="button" className="text-xs font-bold text-indigo-600 dark:text-indigo-300" onClick={() => setStudentId('')}>Back to cohort</button>}
      {scoped && <div className="flex flex-wrap gap-2 text-xs">
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 dark:bg-slate-800">
          <Activity className="h-3.5 w-3.5" aria-hidden="true" />{evidenceSource}
        </span>
        {data.attempts.length > 0 && <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${data.flagged ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200' : 'bg-slate-100 dark:bg-slate-800'}`}>
          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />{data.flagged} flagged (&gt;4 switches)
        </span>}
      </div>}
      {studentId && courseId && (
        <section aria-label="Learner and certificate status" className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <h3 className="text-sm font-bold">{name(studentId)} / {courseName(courseId)}</h3>
          <p className="text-xs">Student ID {reviewStudent?.id || studentId}{reviewStudent?.email || certificate?.studentEmail
            ? ` / ${reviewStudent?.email || certificate.studentEmail}` : ''}</p>
          <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div><dt>Course completion</dt><dd className="font-bold">{completion === null ? 'Not recorded' : `${completion}%`}</dd></div>
            <div><dt>Best quiz score</dt><dd className="font-bold">{data.bestScore === null ? 'Not recorded' : `${data.bestScore}% / ${data.bestScore > 60 ? 'Passed' : 'Below pass mark'}`}</dd></div>
            <div><dt>Integrity</dt><dd className="font-bold">{data.flagged ? `Flagged / ${data.flagged} with more than 4 switches` : data.attempts.length ? 'No switch flags' : 'No recorded attempts'}</dd></div>
            <div><dt>Certificate</dt><dd className="font-bold">{certificateState}</dd></div>
          </dl>
        </section>
      )}
      {!data.hasActivity && <p role="status" className="rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">No recorded activity yet</p>}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ['Attempts / retakes', data.attempts.length ? `${data.attempts.length} / ${data.retakes}` : 'Not recorded'],
          ['Flagged attempts', data.attempts.length ? data.flagged : 'Not recorded'],
          ['Active days', data.days],
          ['Average time per active day', duration(data.days ? data.totalSeconds / data.days : 0)],
        ].map(([label, value]) => <div key={label} className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
          <dt className="text-xs text-slate-600 dark:text-slate-300">{label}</dt><dd className="mt-1 font-bold">{data.hasActivity ? value : 'Not recorded'}</dd>
        </div>)}
      </dl>
      <div className="space-y-2">
        <h3 className="text-sm font-bold">Assessment summary</h3>
        {visibleAttempts.length === 0 && <p className="text-xs text-slate-500">{data.attempts.length ? 'No matching assessment attempts.' : 'No recorded attempts yet.'}</p>}
        {[...visibleAttempts].reverse().map((attempt) => (
          <div key={attempt.key} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
            <p className="font-bold">{attempt.title} · {name(attempt.studentId)} · Attempt {attempt.number || '—'} · {attempt.state}
              {attempt.score !== null && ` · ${attempt.score}%`}</p>
            <p>{attempt.switches} switches · {attempt.focus} focus losses · {attempt.rushed} rushed answers
              {attempt.assessment.firstPass !== null && ` · First pass on attempt ${attempt.assessment.firstPass}`}</p>
            {attempt.switches > 4 && <p className="font-bold text-amber-700 dark:text-amber-300">Flagged for review</p>}
          </div>
        ))}
      </div>
      {courseId && (() => {
        const required = (course) => Number(course?.required_time_seconds || 0);
        const moduleRequired = (module) => required(module) || (module.lectures || []).reduce((sum, lesson) => sum + requiredLessonTime(lesson), 0);
        const courseRequired = required(courses.find((course) => String(course.id || course._id) === courseId))
          || modules.reduce((sum, module) => sum + moduleRequired(module), 0);
        return <details open className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-700">
          <summary className="cursor-pointer font-bold">Required / actual time</summary>
          <p className="py-2">{courseName(courseId)} · {timeLabel(courseRequired, data.hasActivity ? data.totalSeconds : null)}</p>
          {modules.map((module) => {
            const lessons = module.lectures || [];
            const lessonIds = new Set(lessons.map((lesson) => String(lesson.id || lesson._id)));
            const trackedTimes = lessons.map((lesson) => data.lessonTime.get(JSON.stringify([data.courseId, String(lesson.id || lesson._id)])))
              .filter((value) => value !== undefined);
            const moduleEvents = data.entries.filter((event) => (event.module_id || event.moduleId) === module.id && !lessonIds.has(event.lessonId));
            const moduleTime = trackedTimes.length || moduleEvents.length
              ? trackedTimes.reduce((sum, value) => sum + value, 0) + moduleEvents.reduce((sum, event) => sum + event.duration_seconds, 0)
              : null;
            return <details key={module.id} className="ml-2 border-t border-slate-200 py-2 dark:border-slate-700">
              <summary className="cursor-pointer">{module.title} · {timeLabel(moduleRequired(module), moduleTime)}</summary>
              {lessons.map((lesson) => {
                const id = lesson.id || lesson._id;
                return <p key={id} className="ml-3 mt-2">{lesson.title} · {timeLabel(requiredLessonTime(lesson), data.lessonTime.get(JSON.stringify([data.courseId, String(id)])) ?? null)}</p>;
              })}
            </details>;
          })}
        </details>;
      })()}
      <div className="space-y-2">
        <h3 className="text-sm font-bold">Course activity timeline</h3>
        {visibleEntries.length === 0 && <p className="text-xs text-slate-500">{data.entries.length ? 'No activity matches these filters.' : 'No activity log entries yet.'}</p>}
        <ol className="max-h-72 space-y-1 overflow-auto">
          {[...visibleEntries].reverse().map((event) => (
            <li key={event.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700">
              <span>{name(event.studentId)} · {courseName(event.courseId)} · {lessonName(event.lessonId) || event.metadata?.title || 'Course activity'} · {event.event_type.replaceAll('_', ' ')}</span>
              <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString()} · {duration(event.duration_seconds)}</time>
            </li>
          ))}
        </ol>
      </div>
      </>}
    </section>
  );
}

export function CertificateSignoffReview({ certificate, students, courses, onSigned }) {
  const [opened, setOpened] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <details className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700"
      onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary className="cursor-pointer font-bold">Review {certificate.studentName || certificate.student_name} · {certificate.courseTitle || certificate.course_name}</summary>
      {opened && <div className="mt-3 space-y-4">
        <AssessmentActivityReview students={students} courses={courses} certificate={certificate} scoped
          initialStudent={certificate.studentId || certificate.user_id}
          initialCourse={certificate.courseId || certificate.course_id} />
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          I reviewed the assessment summary and activity log.
        </label>
        {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
        <button type="button" disabled={!confirmed || busy} onClick={async () => {
          setBusy(true);
          const result = await signOffCertificate(certificate);
          setBusy(false);
          if (result.ok) onSigned?.(result.certificate);
          else setError(result.error);
        }} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          <Award className="h-4 w-4" aria-hidden="true" />Sign &amp; Release
        </button>
      </div>}
    </details>
  );
}
