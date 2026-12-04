// src/components/CourseSocraticTutor.jsx
import React, { useState } from 'react';
import { Sparkles, Lock, Send, Clock, BookOpen } from 'lucide-react';

function tokenize(text = '') {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function cleanExcerpt(text = '', maxLen = 110) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxLen) return normalized.replace(/[,:;.\s]+$/, '');
  const slice = normalized.slice(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace > 32 ? slice.slice(0, lastSpace) : slice;
  return trimmed.replace(/[,:;.\s]+$/, '');
}

function retrieveGroundedCitations({ query, transcriptCues = [], pdfChunks = [] }) {
  const qTokens = new Set(tokenize(query));
  const scored = [];

  for (const cue of transcriptCues) {
    const tokens = tokenize(cue.text);
    const hits = tokens.filter((t) => qTokens.has(t)).length;
    if (hits > 0 || scored.length === 0) {
      scored.push({
        type: 'video',
        score: hits + 0.1,
        seconds: Number(cue.startSeconds || 0),
        displayTime: cue.displayTime || '00:00',
        excerpt: cue.text,
      });
    }
  }

  for (const ch of pdfChunks) {
    const text = ch.text || ch.preview || '';
    const tokens = tokenize(text);
    const hits = tokens.filter((t) => qTokens.has(t)).length;
    const pageMatch = String(ch.pageRef || '').match(/(\d+)/);
    const pageNumber = Number(ch.startPage || pageMatch?.[1] || 1);
    if (hits > 0 || scored.length < 2) {
      scored.push({
        type: 'pdf',
        score: hits + 0.05,
        pdfId: ch.document_id || ch.pdfId || 'pdf-ref',
        pageNumber,
        excerpt: cleanExcerpt(text, 130),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2);
}

export default function CourseSocraticTutor({
  courseTitle = 'Course',
  lectureTitle = 'Lecture',
  transcriptCues = [],
  pdfChunks = [],
  isQuizActive = false,
  onJumpToTime,
  onOpenPdfPage,
}) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);

  if (isQuizActive) {
    return (
      <div
        data-testid="socratic-tutor-locked"
        className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/30 rounded-3xl p-5 text-center space-y-2"
      >
        <Lock className="w-6 h-6 text-amber-500 mx-auto" />
        <p className="text-xs font-bold text-amber-700 dark:text-amber-300">
          AI Tutor is disabled during active quizzes
        </p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Complete or exit your assessment to resume Socratic study hints.
        </p>
      </div>
    );
  }

  const handleAsk = (e) => {
    e.preventDefault();
    const q = question.trim();
    if (!q || isQuizActive) return;

    const citations = retrieveGroundedCitations({
      query: q,
      transcriptCues,
      pdfChunks,
    });

    const leadCitation = citations[0];
    const snippet = cleanExcerpt(leadCitation?.excerpt || '', 105);
    const hintText = leadCitation && snippet
      ? `Consider this idea from "${lectureTitle}": “${snippet}.” How does this mechanism connect to your question, and what happens to the edge cases?`
      : `Let’s break “${q}” down step by step for ${courseTitle}: start by identifying the inputs and expected state change in ${lectureTitle}. Which core rule governs that transition?`;

    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'student', text: q },
      {
        id: `a-${Date.now() + 1}`,
        role: 'tutor',
        text: hintText,
        citations,
      },
    ]);
    setQuestion('');
  };

  return (
    <div
      data-testid="course-socratic-tutor"
      className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-3xl p-4 space-y-3"
    >
      <div className="flex items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400">
        <Sparkles className="w-4 h-4" />
        <span>AI Socratic Tutor (Course-Grounded)</span>
      </div>

      <div className="space-y-2.5 max-h-64 overflow-y-auto">
        {messages.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Ask a concept question. I&apos;ll guide you step-by-step with citations to exact video timestamps and PDF pages.
          </p>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`p-3 rounded-2xl text-xs space-y-2 ${
                m.role === 'student'
                  ? 'bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 ml-4'
                  : 'bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 mr-2'
              }`}
            >
              <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{m.text}</p>
              {Array.isArray(m.citations) && m.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {m.citations.map((cit, idx) =>
                    cit.type === 'video' ? (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onJumpToTime?.(cit.seconds)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600/15 hover:bg-indigo-600/25 text-indigo-700 dark:text-indigo-300 font-mono text-[10px] font-bold cursor-pointer"
                      >
                        <Clock className="w-3 h-3" />
                        <span>Jump to {cit.displayTime}</span>
                      </button>
                    ) : (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => onOpenPdfPage?.(cit.pdfId, cit.pageNumber)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 font-mono text-[10px] font-bold cursor-pointer"
                      >
                        <BookOpen className="w-3 h-3" />
                        <span>Open PDF Page {cit.pageNumber}</span>
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleAsk} className="flex gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask for a step-by-step hint..."
          className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
        />
        <button
          type="submit"
          aria-label="Ask AI Tutor"
          className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Ask</span>
        </button>
      </form>
    </div>
  );
}
