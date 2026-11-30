// src/components/AdminOps.jsx
import React, { useState } from 'react';
import {
  Users,
  TrendingUp,
  Award,
  Calendar,
  Send,
  Search,
  Copy,
  Sparkles,
  CheckCircle2,
  Clock,
  Star,
  ArrowUpRight,
  Mail,
  Smartphone,
  Check,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  executeAiAction,
  MAX_ACADEMIC_CHARS,
  validateAcademicText,
} from '../services/aiClient';

export default function AdminOps({
  adminKpis,
  adminSeminars,
  onTriggerSeminarReminders,
  historicalRecords,
  onCloneHistoricalSeminar,
  onAiStateUpdate,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('All');
  const [toastMessage, setToastMessage] = useState(null);
  const [guardrailAlert, setGuardrailAlert] = useState(null);
  const [aiSearchSummary, setAiSearchSummary] = useState(null);
  const [isSearchingAi, setIsSearchingAi] = useState(false);

  const tagsList = ['All', 'RAG', 'AI Workshop', 'Fine-Tuning', 'Agents', 'Red Teaming'];

  const handleAiSearch = async () => {
    if (!searchQuery.trim()) return;
    setIsSearchingAi(true);
    setGuardrailAlert(null);
    const result = await executeAiAction('admin_search', { query: searchQuery });
    setIsSearchingAi(false);

    if (result?.quota && onAiStateUpdate) {
      onAiStateUpdate({
        tier: result.tier,
        tierLabel: result.tierLabel,
        quota: result.quota,
      });
    }

    if (result?.blocked) {
      setGuardrailAlert(result.reason);
      return;
    }

    setAiSearchSummary(result.executiveSummary);
  };

  const filteredRecords = historicalRecords.filter((rec) => {
    const query = searchQuery.toLowerCase().trim();
    const matchesQuery =
      !query ||
      rec.title.toLowerCase().includes(query) ||
      rec.curriculumSummary.toLowerCase().includes(query) ||
      rec.speakers.toLowerCase().includes(query) ||
      rec.tags.some((t) => t.toLowerCase().includes(query));

    const matchesTag =
      selectedTag === 'All' ||
      rec.tags.some((t) => t.toLowerCase() === selectedTag.toLowerCase());

    return matchesQuery && matchesTag;
  });

  const handleTriggerReminders = (seminarId) => {
    onTriggerSeminarReminders(seminarId);
    setToastMessage('AI Reminders Dispatched to 340 Enrolled Students');
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleClone = (record) => {
    onCloneHistoricalSeminar(record);
    setToastMessage(`Cloned "${record.title}" and ${record.inviteCount} student invites.`);
    setTimeout(() => setToastMessage(null), 4000);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 bg-slate-900 dark:bg-slate-800 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center space-x-3 border border-slate-700">
          <Check className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Calm Header */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800">
        <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 mb-1">
          Operations Overview
        </p>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
          Admin & Management Ops
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
          Cohort outcomes, seminar reminders, and past workshop archives.
        </p>
      </div>

      {/* Executive KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Active Learners</span>
            <Users className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {adminKpis.activeLearners}
            </span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {adminKpis.activeLearnersGrowth}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Completion Rate</span>
            <Award className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {adminKpis.completionRate}
            </span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {adminKpis.completionRateGrowth}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Avg. Score Lift</span>
            <ArrowUpRight className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-extrabold text-indigo-600 dark:text-indigo-400">
              {adminKpis.avgScoreLift}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">after review</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Upcoming Seminars</span>
            <Calendar className="w-4 h-4 text-purple-500" />
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">
              {adminKpis.upcomingSeminars}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">scheduled</span>
          </div>
        </div>
      </div>

      {/* Scheduled Seminars */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
          Scheduled Seminars
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {adminSeminars.map((sem) => (
            <div
              key={sem.id}
              className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                    {sem.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {sem.datetime} • {sem.speaker}
                  </p>
                </div>
                <span
                  className={`shrink-0 text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                    sem.remindersDispatched
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {sem.remindersDispatched ? 'Dispatched' : 'Scheduled'}
                </span>
              </div>

              {sem.remindersDispatched ? (
                <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-emerald-200 dark:border-emerald-800 space-y-2">
                  <div className="flex items-center space-x-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>AI Reminders Dispatched to {sem.enrolledCount} Enrolled Students</span>
                  </div>
                  <div className="flex items-center space-x-4 text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="flex items-center space-x-1">
                      <Mail className="w-3.5 h-3.5" />
                      <span>Email: {sem.dispatchedDetails?.email || 340}</span>
                    </span>
                    <span className="flex items-center space-x-1">
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Push: {sem.dispatchedDetails?.whatsapp || 318}</span>
                    </span>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleTriggerReminders(sem.id)}
                  className="w-full inline-flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Trigger AI Seminar Reminders ({sem.enrolledCount})</span>
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Similar Past Records */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
            Past Seminar Records
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {filteredRecords.length} records
          </span>
        </div>

        {guardrailAlert && (
          <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-between text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center space-x-2 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{guardrailAlert}</span>
            </div>
            <button
              type="button"
              onClick={() => setGuardrailAlert(null)}
              className="font-bold ml-3 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex items-center space-x-2">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAiSearch();
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.length > MAX_ACADEMIC_CHARS) {
                    setGuardrailAlert('Search query is limited to 3,000 characters.');
                    setSearchQuery(val.slice(0, MAX_ACADEMIC_CHARS));
                  } else {
                    const check = validateAcademicText(val);
                    if (val && !check.valid && check.guardrailTriggered) {
                      setGuardrailAlert(check.reason);
                    } else {
                      setGuardrailAlert(null);
                    }
                    setSearchQuery(val);
                  }
                }}
                placeholder="Search past workshops (e.g. 'RAG', 'AI Workshop', 'Fine-Tuning')..."
                className="w-full pl-11 pr-16 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setAiSearchSummary(null);
                    setGuardrailAlert(null);
                  }}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 font-semibold cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleAiSearch}
              disabled={isSearchingAi || !searchQuery.trim()}
              className="shrink-0 inline-flex items-center space-x-1.5 px-4 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
            >
              {isSearchingAi ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>Search</span>
            </button>
          </div>

          {aiSearchSummary && (
            <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-slate-700 dark:text-slate-200">
              {aiSearchSummary}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {tagsList.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  setSelectedTag(tag);
                  setSearchQuery(tag === 'All' ? '' : tag);
                }}
                className={`px-3 py-1 rounded-xl text-xs font-semibold cursor-pointer ${
                  selectedTag === tag
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 pt-2">
          {filteredRecords.map((item) => (
            <div
              key={item.id}
              className="p-5 rounded-2xl bg-slate-50/60 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 flex-1">
                <div className="flex items-center space-x-3 text-xs text-slate-500 dark:text-slate-400">
                  <span>{item.date}</span>
                  <span>•</span>
                  <span>{item.attendance}</span>
                  <span>•</span>
                  <span className="flex items-center text-amber-600 dark:text-amber-400 font-semibold">
                    <Star className="w-3.5 h-3.5 mr-1 fill-amber-500 text-amber-500" />
                    {item.rating}
                  </span>
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  {item.title}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {item.curriculumSummary}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleClone(item)}
                className="shrink-0 inline-flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-indigo-600 dark:hover:bg-indigo-700 text-white font-semibold text-xs cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Clone Curriculum & Invite List ({item.inviteCount})</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
