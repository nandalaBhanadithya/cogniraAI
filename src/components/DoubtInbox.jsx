import { SupportContext, useSupportSync } from './SupportDesk';
import React, { useEffect, useMemo, useState } from 'react';
import { Search, Volume2, ShieldAlert } from 'lucide-react';
import DoubtThreadCard from './DoubtThreadCard';
import { dedupeDoubts } from '../services/dbClient';
import {
  getCourseDoubtPolicy,
  getStudentDoubtActivity,
  listDoubtThreads,
  listMutedStudentsForCourse,
  markDoubtThreadResolved,
  muteStudentInCourse,
  promoteDoubtToFaq,
  replyToDoubtThread,
  reportDoubtSpamToAdmin,
  requestPermanentDoubtDisable,
  setTeacherTemporaryDoubtPause,
  stripDoubtPii,
  unmuteStudentInCourse,
} from '../services/governanceService';

const FILTER_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Unanswered' },
  { id: 'answered', label: 'In Review' },
  { id: 'resolved', label: 'Resolved' },
];

export default function DoubtInbox({
  playlists = [],
  activeCourseId,
  onSelectCourseId,
  teacherName = 'Instructor',
  teacherId = '',
  onNotify,
  onOpenContext,
}) {
  // Unconditional top-level hooks
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [version, setVersion] = useState(0);
  useSupportSync(true, React.useCallback(() => setVersion((value) => value + 1), []));
  const [faqPromoteDraft, setFaqPromoteDraft] = useState(null);

  const activeCid = activeCourseId || playlists[0]?.id || playlists[0]?._id || 'general';
  const activeCourseObj = useMemo(
    () => playlists.find((p) => (p.id || p._id) === activeCid) || null,
    [playlists, activeCid]
  );

  const policy = useMemo(() => {
    void version;
    return getCourseDoubtPolicy(activeCid);
  }, [activeCid, version]);

  const threads = useMemo(() => {
    void version;
    return dedupeDoubts(listDoubtThreads({ courseId: activeCid }));
  }, [activeCid, version]);

  useEffect(() => {
    const DOUBT_KEYS = new Set([
      'cogniraai_doubt_messages',
      'cogniraai_doubt_threads',
      'cognira_doubts',
      'cognira_course_doubts',
    ]);
    const handleStorage = (e) => {
      if (!e || !e.key || DOUBT_KEYS.has(e.key)) {
        setVersion((v) => v + 1);
      }
    };
    const handleCustom = () => {
      setVersion((v) => v + 1);
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('cognira:doubts-updated', handleCustom);
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('cognira:doubts-updated', handleCustom);
    };
  }, [activeCid]);

  const mutedStudents = useMemo(() => {
    void version;
    return listMutedStudentsForCourse(activeCid);
  }, [activeCid, version]);

  const mutedIdSet = useMemo(
    () => new Set(mutedStudents.map((m) => m.studentId)),
    [mutedStudents]
  );

  const counts = useMemo(() => {
    const c = { all: threads.length, open: 0, answered: 0, resolved: 0 };
    for (const t of threads) {
      const st = t.status || (t.replies?.length > 0 ? 'answered' : 'open');
      if (st === 'resolved') c.resolved += 1;
      else if (st === 'answered') c.answered += 1;
      else c.open += 1;
    }
    return c;
  }, [threads]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      const st = t.status || (t.replies?.length > 0 ? 'answered' : 'open');
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        t.studentName,
        t.studentCode,
        t.lectureTitle,
        t.questionText,
        ...(Array.isArray(t.replies) ? t.replies.map((r) => r.text) : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [threads, statusFilter, searchQuery]);

  const bump = () => setVersion((v) => v + 1);

  const handleReply = (threadId, text) => {
    const res = replyToDoubtThread({
      threadId,
      courseId: activeCid,
      senderName: teacherName,
      text,
    });
    if (res.ok) {
      bump();
      onNotify?.('Reply sent to student thread.');
    }
    return res;
  };

  const handleToggleResolve = (threadId, resolved) => {
    const res = markDoubtThreadResolved({ threadId, resolved });
    if (res.ok) {
      bump();
      onNotify?.(resolved ? 'Doubt marked as resolved.' : 'Doubt thread reopened.');
    }
  };

  const handlePromoteToFaq = (thread) => {
    const replies = Array.isArray(thread.replies) ? thread.replies : [];
    const latestReply = replies[replies.length - 1]?.text || '';
    const piiOpts = {
      studentName: thread.studentName || '',
      studentCode: thread.studentCode || '',
    };
    setFaqPromoteDraft({
      courseId: activeCid,
      lectureId: thread.lectureId || null,
      question: stripDoubtPii(thread.questionText, piiOpts),
      answer: stripDoubtPii(latestReply, piiOpts),
      studentName: thread.studentName || '',
      studentCode: thread.studentCode || '',
    });
  };

  const handleToggleMute = (thread, shouldMute) => {
    if (shouldMute) {
      muteStudentInCourse({
        courseId: activeCid,
        studentId: thread.studentId,
        studentCode: thread.studentCode || '',
        studentName: thread.studentName || 'Student',
        mutedBy: teacherName,
      });
      onNotify?.(`Muted ${thread.studentName || 'student'} in this course.`);
    } else {
      unmuteStudentInCourse({
        courseId: activeCid,
        studentId: thread.studentId,
        unmutedBy: teacherName,
      });
      onNotify?.(`Unmuted ${thread.studentName || 'student'}.`);
    }
    bump();
  };

  const handleReportSpam = (thread) => {
    reportDoubtSpamToAdmin({
      courseId: activeCid,
      courseTitle: activeCourseObj?.title || activeCid,
      studentId: thread.studentId,
      studentCode: thread.studentCode || '',
      studentName: thread.studentName || 'Student',
      teacherId,
      teacherName,
      recentMessages: [thread.questionText],
    });
    onNotify?.(`Reported ${thread.studentName || 'student'} to Admin Audit Log.`);
  };

  return (
    <div className="space-y-4">
      {/* Course Selector & Doubt Chat Policy Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Course:</span>
          <select
            value={activeCid}
            onChange={(e) => onSelectCourseId?.(e.target.value)}
            aria-label="Select course for Doubt Inbox"
            className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-slate-100"
          >
            {playlists.map((pl) => (
              <option key={pl.id || pl._id} value={pl.id || pl._id}>
                {pl.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={async () => {
              await setTeacherTemporaryDoubtPause({
                courseId: activeCid,
                courseTitle: activeCourseObj?.title || activeCid,
                teacherName,
                paused: policy.status === 'enabled',
              });
              bump();
            }}
            className={`px-3 py-1.5 rounded-xl font-bold cursor-pointer border ${
              policy.status === 'enabled'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/15 border-amber-500/30 text-amber-700 dark:text-amber-300'
            }`}
          >
            {policy.status === 'enabled'
              ? 'Doubt Chat: ON (Click to Pause)'
              : policy.status === 'permanently_disabled'
                ? 'Permanently Disabled (Click to Re-enable)'
                : 'Temporarily Paused (Click to Resume)'}
          </button>

          {policy.status !== 'permanently_disabled' &&
            policy.status !== 'pending_permanent_disable' && (
              <button
                type="button"
                onClick={() => {
                  requestPermanentDoubtDisable({
                    courseId: activeCid,
                    courseTitle: activeCourseObj?.title || activeCid,
                    teacherName,
                    reason: 'Course term concluded',
                  });
                  bump();
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-rose-300 font-bold cursor-pointer"
              >
                Request Permanent Disable
              </button>
            )}

          {policy.status === 'pending_permanent_disable' && (
            <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
              Pending Admin Lock Approval
            </span>
          )}
        </div>
      </div>

      {/* Filter Pills + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((f) => {
            const active = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border transition-colors ${
                  active
                    ? 'bg-indigo-600 border-indigo-500 text-white'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {f.label} ({counts[f.id] ?? 0})
              </button>
            );
          })}
        </div>

        <div className="relative min-w-0 basis-full flex-1 sm:basis-56 sm:max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by STU-ID, student name, or keyword..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>
      </div>

      {/* Muted Students Bar */}
      {mutedStudents.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs">
          <span className="inline-flex items-center gap-1 font-bold text-rose-700 dark:text-rose-300">
            <ShieldAlert className="w-3.5 h-3.5" />
            Muted in this course:
          </span>
          {mutedStudents.map((m) => (
            <span
              key={m.studentId}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-500/30 text-slate-800 dark:text-slate-200 font-semibold"
            >
              {m.studentName}
              {m.studentCode && (
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  ({m.studentCode})
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  unmuteStudentInCourse({
                    courseId: activeCid,
                    studentId: m.studentId,
                    unmutedBy: teacherName,
                  });
                  bump();
                  onNotify?.(`Unmuted ${m.studentName}.`);
                }}
                className="inline-flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400 hover:underline font-bold cursor-pointer"
              >
                <Volume2 className="w-3 h-3" />
                Unmute
              </button>
            </span>
          ))}
        </div>
      )}

      {/* PII-Stripped FAQ Promotion Editor */}
      {faqPromoteDraft && (
        <div
          data-testid="promote-faq-editor"
          className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-2.5 text-xs"
        >
          <p className="font-bold text-emerald-800 dark:text-emerald-300">
            Refine PII-Stripped FAQ Before Pinning
          </p>
          <input
            type="text"
            value={faqPromoteDraft.question}
            onChange={(e) =>
              setFaqPromoteDraft((p) => ({ ...p, question: e.target.value }))
            }
            aria-label="FAQ Question"
            placeholder="Question..."
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          />
          <textarea
            rows={2}
            value={faqPromoteDraft.answer}
            onChange={(e) =>
              setFaqPromoteDraft((p) => ({ ...p, answer: e.target.value }))
            }
            aria-label="FAQ Answer"
            placeholder="Verified answer..."
            className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const saved = promoteDoubtToFaq(faqPromoteDraft);
                if (saved) {
                  setFaqPromoteDraft(null);
                  onNotify?.('Promoted doubt to Pinned Lecture FAQ.');
                }
              }}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
            >
              Pin Lecture FAQ
            </button>
            <button
              type="button"
              onClick={() => setFaqPromoteDraft(null)}
              className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Independent Per-Doubt Thread Cards */}
      <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
        {filteredThreads.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            {threads.length === 0
              ? 'No student doubts posted in this course yet.'
              : 'No doubt threads match your current filter or search.'}
          </div>
        ) : (
          filteredThreads.map((thread) => (
            <div key={thread.id} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {thread.kind === 'inconsistency' && <span className="font-semibold">Content inconsistency</span>}
                {thread.pendingSync && <span className="text-amber-700 dark:text-amber-300">Pending sync</span>}
                <SupportContext row={thread} />
                {thread.lectureId && onOpenContext && <button type="button" className="font-semibold text-indigo-600 underline" onClick={() => onOpenContext(thread)}>Edit lesson</button>}
                {thread.status === 'open' && <button type="button" className="font-semibold text-indigo-600 underline"
                  onClick={() => { markDoubtThreadResolved({ threadId: thread.id, status: 'answered' }); bump(); }}>Mark in review</button>}
              </div>
              <DoubtThreadCard
              thread={thread}
              activity={getStudentDoubtActivity({
                courseId: activeCid,
                studentId: thread.studentId,
              })}
              isMuted={mutedIdSet.has(thread.studentId)}
              onReply={handleReply}
              onToggleResolve={handleToggleResolve}
              onPromoteToFaq={handlePromoteToFaq}
              onToggleMute={handleToggleMute}
              onReportSpam={handleReportSpam}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
