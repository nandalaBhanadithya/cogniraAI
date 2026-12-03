// src/components/student/FlashcardsView.jsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  BookOpen,
  CheckCircle2,
  FastForward,
  BellRing,
  X,
  RotateCw,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import { sanitizeFlashcard } from '../../utils/sanitizeStudyText';

function getStageLabel(srsStage) {
  if (srsStage === 0) return 'New';
  if (srsStage === 1) return '4d Review';
  if (srsStage === 2) return '7d Review';
  return '30d Mastered';
}

export default function FlashcardsView({
  dueFlashcards = [],
  hiddenScheduledCount = 0,
  maturedDueCount = 0,
  onSimulateTimeJump,
  onReviewDecision,
}) {
  const [activeIndex, setActiveIndex] = useState(null);
  const [isFlipped, setIsFlipped] = useState(false);

  const sanitizedCards = useMemo(
    () =>
      (dueFlashcards || []).map((raw) => {
        const clean = sanitizeFlashcard(raw);
        const topicTitle =
          clean.topicTitle || clean.concept_tag || raw.topicTitle || 'Core Concept';
        const summaryPoints = Array.isArray(raw.summaryPoints)
          ? raw.summaryPoints.filter(Boolean)
          : [];
        const front =
          clean.front_prompt && clean.front_prompt.trim()
            ? clean.front_prompt
            : `What are the key concepts and mechanisms behind ${topicTitle}?`;
        const back =
          clean.back_explanation && clean.back_explanation.trim()
            ? clean.back_explanation
            : summaryPoints.length > 0
            ? summaryPoints.join(' ')
            : `Review the core definitions, properties, and edge cases of ${topicTitle}.`;
        return {
          ...raw,
          ...clean,
          topicTitle,
          summaryPoints,
          front_prompt: front,
          back_explanation: back,
        };
      }),
    [dueFlashcards]
  );

  const activeCard =
    activeIndex !== null && sanitizedCards[activeIndex]
      ? sanitizedCards[activeIndex]
      : null;

  useEffect(() => {
    if (activeIndex === null) return;
    if (activeIndex >= sanitizedCards.length) {
      setActiveIndex(sanitizedCards.length > 0 ? sanitizedCards.length - 1 : null);
      setIsFlipped(false);
    }
  }, [activeIndex, sanitizedCards.length]);

  useEffect(() => {
    if (!activeCard) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setActiveIndex(null);
        setIsFlipped(false);
      } else if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'ArrowRight' && sanitizedCards.length > 1) {
        setActiveIndex((prev) => (prev + 1) % sanitizedCards.length);
        setIsFlipped(false);
      } else if (e.key === 'ArrowLeft' && sanitizedCards.length > 1) {
        setActiveIndex((prev) => (prev - 1 + sanitizedCards.length) % sanitizedCards.length);
        setIsFlipped(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeCard, sanitizedCards.length]);

  const handleDecision = (decision) => {
    if (!activeCard) return;
    onReviewDecision?.(activeCard, decision);
    setIsFlipped(false);
    if (sanitizedCards.length <= 1) {
      setActiveIndex(null);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center space-x-2">
          <BookOpen className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="font-bold text-sm text-slate-900 dark:text-slate-100">
            Due Flashcards ({sanitizedCards.length})
          </h2>
        </div>
        {hiddenScheduledCount > 0 && (
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            {hiddenScheduledCount} scheduled (4/7/30d)
          </span>
        )}
      </div>

      {/* Simulate Time Jump Demo Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-[11px]">
        <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center space-x-1">
          <FastForward className="w-3.5 h-3.5 text-indigo-500" />
          <span>Simulate Time Jump:</span>
        </span>
        <div className="flex items-center space-x-1">
          {[4, 7, 30].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onSimulateTimeJump?.(d)}
              className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-indigo-600 dark:text-indigo-400 hover:border-indigo-400 cursor-pointer"
            >
              +{d}d
            </button>
          ))}
        </div>
      </div>

      {/* Revision Due Notification Banner */}
      {maturedDueCount > 0 && (
        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center space-x-2 text-xs text-amber-900 dark:text-amber-200 font-semibold">
          <BellRing className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{maturedDueCount} spaced-repetition card(s) matured for review today!</span>
        </div>
      )}

      {/* 3-Column Rectangular Preview Grid */}
      {sanitizedCards.length === 0 ? (
        <div className="text-center py-10 space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
          <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
            All caught up! {hiddenScheduledCount} card(s) scheduled on the 4-7-30 day cycle.
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Use Simulate Time Jump (+4d / +7d / +30d) above to test matured reviews.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {sanitizedCards.map((card, idx) => {
            const stageLabel = getStageLabel(card.srsStage);
            return (
              <div
                key={card.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setActiveIndex(idx);
                  setIsFlipped(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveIndex(idx);
                    setIsFlipped(false);
                  }
                }}
                className="group relative flex flex-col justify-between min-h-[168px] p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 hover:border-indigo-400 dark:hover:border-indigo-500 hover:shadow-md transition-all cursor-pointer text-left"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/70 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 truncate max-w-[180px]">
                      {card.topicTitle}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                      {stageLabel}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-relaxed line-clamp-3">
                    {card.front_prompt}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 mt-3 border-t border-slate-200/70 dark:border-slate-700/60">
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    {card.summaryPoints?.length > 0
                      ? `${card.summaryPoints.length} key point${card.summaryPoints.length > 1 ? 's' : ''}`
                      : 'Topic Flashcard'}
                  </span>
                  <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 group-hover:translate-x-0.5 transition-transform">
                    <RotateCw className="w-3 h-3" />
                    <span>Open &amp; Flip</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Centered 3D Flip Popup Modal */}
      {activeCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Flashcard: ${activeCard.topicTitle}`}
          onClick={() => {
            setActiveIndex(null);
            setIsFlipped(false);
          }}
        >
          <div
            className="w-full max-w-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Bar */}
            <div className="flex items-center justify-between text-white">
              <div className="flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-indigo-400" />
                <span className="text-xs font-bold tracking-wide uppercase text-indigo-200">
                  {activeCard.topicTitle}
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-slate-200">
                  {activeIndex + 1} / {sanitizedCards.length}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close flashcard modal"
                onClick={() => {
                  setActiveIndex(null);
                  setIsFlipped(false);
                }}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 3D Perspective Card */}
            <div
              className="w-full cursor-pointer select-none"
              style={{ perspective: '1200px' }}
              onClick={() => setIsFlipped((prev) => !prev)}
            >
              <div
                className="relative w-full min-h-[300px] transition-transform duration-500"
                style={{
                  transformStyle: 'preserve-3d',
                  transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                }}
              >
                {/* Front Face */}
                <div
                  className="absolute inset-0 flex flex-col justify-between p-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl"
                  style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      Prompt · {getStageLabel(activeCard.srsStage)}
                    </span>
                    <span className="text-[11px] text-slate-400">Space or click to flip</span>
                  </div>
                  <div className="my-auto py-4">
                    <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-relaxed">
                      {activeCard.front_prompt}
                    </p>
                  </div>
                  <div className="flex items-center justify-end text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    <RotateCw className="w-3.5 h-3.5 mr-1.5" />
                    <span>Reveal Explanation</span>
                  </div>
                </div>

                {/* Back Face */}
                <div
                  className="absolute inset-0 flex flex-col justify-between p-7 rounded-3xl bg-indigo-50/95 dark:bg-slate-900 border-2 border-indigo-300 dark:border-indigo-700 shadow-2xl overflow-y-auto"
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transform: 'rotateY(180deg)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Explanation &amp; Key Points
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Click to flip back
                    </span>
                  </div>
                  <div className="my-auto py-3 space-y-3">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                      {activeCard.back_explanation}
                    </p>
                    {activeCard.summaryPoints?.length > 1 && (
                      <ul className="space-y-1.5 pt-2 border-t border-indigo-200/70 dark:border-slate-700">
                        {activeCard.summaryPoints.slice(0, 4).map((pt, i) => (
                          <li
                            key={i}
                            className="text-xs text-slate-700 dark:text-slate-300 flex items-start space-x-2"
                          >
                            <span className="text-indigo-500 font-bold">•</span>
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex items-center justify-end text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Rate your recall below
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer Controls */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  aria-label="Previous flashcard"
                  disabled={sanitizedCards.length <= 1}
                  onClick={() => {
                    setActiveIndex(
                      (prev) => (prev - 1 + sanitizedCards.length) % sanitizedCards.length
                    );
                    setIsFlipped(false);
                  }}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next flashcard"
                  disabled={sanitizedCards.length <= 1}
                  onClick={() => {
                    setActiveIndex((prev) => (prev + 1) % sanitizedCards.length);
                    setIsFlipped(false);
                  }}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => handleDecision('need_review')}
                  className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer"
                >
                  Need Review
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision('got_it')}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-lg shadow-emerald-600/25 cursor-pointer"
                >
                  Got It
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
