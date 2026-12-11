import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  MessageSquareReply,
  Pin,
  AlertTriangle,
  VolumeX,
  Volume2,
  Flag,
  Send,
} from 'lucide-react';

export default function DoubtThreadCard({
  thread,
  activity,
  isMuted = false,
  onReply,
  onToggleResolve,
  onPromoteToFaq,
  onToggleMute,
  onReportSpam,
}) {
  // Unconditional top-level hooks
  const [replyText, setReplyText] = useState('');
  const [replyError, setReplyError] = useState('');
  const [reported, setReported] = useState(false);

  if (!thread) return null;

  const replies = Array.isArray(thread.replies) ? thread.replies : [];
  const status = thread.status || (replies.length > 0 ? 'answered' : 'open');

  const statusMeta =
    status === 'resolved'
      ? {
          label: 'Resolved',
          cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
        }
      : status === 'answered'
        ? {
            label: 'In Review',
            cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
          }
        : {
            label: 'Open',
            cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
          };

  const handleSendReply = (e) => {
    e?.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed) {
      setReplyError('Please enter a reply.');
      return;
    }
    const res = onReply?.(thread.id, trimmed);
    if (res && res.ok === false) {
      setReplyError(res.error || 'Could not send reply.');
      return;
    }
    setReplyText('');
    setReplyError('');
  };

  return (
    <div
      data-testid={`doubt-thread-${thread.id}`}
      className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3"
    >
      {/* Header Row: Student Identity, Lecture, Status & Activity Warnings */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
            {thread.studentName || 'Student'}
          </span>
          {thread.studentCode && (
            <span className="px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
              {thread.studentCode}
            </span>
          )}
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            • {thread.lectureTitle || 'General Course'}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 dark:text-slate-500">
            <Clock className="w-3 h-3" />
            {new Date(thread.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activity?.isHighActivity && (
            <span
              data-testid={`high-activity-${thread.studentId}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
            >
              <AlertTriangle className="w-3 h-3" />
              High Activity • {activity.countLast10Min} posts
            </span>
          )}
          {isMuted && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              <VolumeX className="w-3 h-3" />
              Muted
            </span>
          )}
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusMeta.cls}`}
          >
            {statusMeta.label}
          </span>
        </div>
      </div>

      {/* Student Question */}
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
        {thread.questionText}
      </div>

      {/* Chronological Replies History */}
      {replies.length > 0 && (
        <div className="space-y-2 pl-3 border-l-2 border-indigo-500/40">
          {replies.map((rep) => (
            <div
              key={rep.id}
              className="p-2.5 rounded-xl bg-indigo-500/10 dark:bg-indigo-500/15 border border-indigo-500/25 text-xs"
            >
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <span className="font-bold text-indigo-800 dark:text-indigo-200 inline-flex items-center gap-1">
                  <MessageSquareReply className="w-3.5 h-3.5" />
                  {rep.senderName || 'Instructor'}
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {new Date(rep.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <p className="text-slate-800 dark:text-slate-200">{rep.text}</p>
            </div>
          ))}
        </div>
      )}

      {/* Per-Thread Inline Reply Box */}
      <form onSubmit={handleSendReply} className="flex items-center gap-2">
        <input
          type="text"
          value={replyText}
          onChange={(e) => {
            setReplyText(e.target.value);
            if (replyError) setReplyError('');
          }}
          aria-label={`Reply to ${thread.studentName || 'student'} thread`}
          placeholder="Reply to this doubt..."
          className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
          Reply
        </button>
      </form>
      {replyError && (
        <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{replyError}</p>
      )}

      {/* Thread Actions & Moderation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleResolve?.(thread.id, status !== 'resolved')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
              status === 'resolved'
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-emerald-500/10'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {status === 'resolved' ? 'Resolved (Reopen)' : 'Mark Resolved'}
          </button>

          <button
            type="button"
            onClick={() => onPromoteToFaq?.(thread)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer transition-colors"
          >
            <Pin className="w-3.5 h-3.5" />
            Promote to Lecture FAQ
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleMute?.(thread, !isMuted)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
              isMuted
                ? 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isMuted ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            {isMuted ? 'Unmute Student' : 'Mute Student'}
          </button>

          <button
            type="button"
            onClick={() => {
              onReportSpam?.(thread);
              setReported(true);
            }}
            disabled={reported}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
              reported
                ? 'bg-rose-500/10 border-rose-500/20 text-rose-500 dark:text-rose-400 cursor-default'
                : 'bg-rose-500/10 hover:bg-rose-500/20 border-rose-500/30 text-rose-700 dark:text-rose-300 cursor-pointer'
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            {reported ? 'Reported to Admin' : 'Report Spam to Admin'}
          </button>
        </div>
      </div>
    </div>
  );
}
