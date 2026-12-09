// src/services/quizTelemetryService.js
// Unified quiz submission & downstream telemetry pipeline:
// Persists attempt -> updates lesson progress -> generates deduplicated flashcards ->
// updates weak-topic remediations -> records daily streak activity -> notifies all consumers.

import { evaluateQuizTelemetry } from './quizEngine';
import {
  DEFAULT_STUDENT_ID,
  saveQuizAttempt,
  saveFlashcards,
  getCachedFlashcards,
  recordWeakQuestions,
} from './dbClient';
import { submitLessonQuiz } from './playlistClient';
import { recordActivityEvent } from './streakEngine';
import { sanitizeStudyText } from '../utils/sanitizeStudyText';

export async function recordQuizAttempt({
  userId = DEFAULT_STUDENT_ID,
  courseId = 'general',
  lectureId = 'default-lecture',
  materialId = null,
  topicTitle = 'Topic Assessment',
  questions = [],
  answers = {},
  telemetry = {},
  review = {},
  isPreviewMode = false,
}) {
  const cleanTopic = sanitizeStudyText(topicTitle) || 'Topic Assessment';
  const normalizedQuestions = (Array.isArray(questions) ? questions : []).map((q) => ({
    ...q,
    correct_index: q.correct_index ?? q.correctIndex ?? 0,
    correctIndex: q.correctIndex ?? q.correct_index ?? 0,
    conceptTag: sanitizeStudyText(q.conceptTag || q.metadata?.concept_tag || cleanTopic),
    explanation: sanitizeStudyText(q.explanation || ''),
    remediationHint: sanitizeStudyText(q.remediationHint || q.explanation || ''),
  }));

  const evaluation = evaluateQuizTelemetry({
    questions: normalizedQuestions,
    answers,
    telemetry,
  });
  const scorePct = evaluation.scorePct;
  const passed = scorePct > 60;

  if (isPreviewMode) {
    return {
      isPreviewMode: true,
      score_percentage: scorePct,
      scorePct,
      passed,
      active_learning_completed: passed,
      correct_count: evaluation.correctCount,
      total_questions: evaluation.totalQuestions,
      behavioralCounts: evaluation.behavioralCounts,
      missedDiagnoses: evaluation.missedDiagnoses,
      itemResults: evaluation.itemResults,
    };
  }

  const weakTopics = Array.from(
    new Set(
      evaluation.missedDiagnoses
        .map((m) => sanitizeStudyText(m.conceptTag || cleanTopic))
        .filter(Boolean)
    )
  );

  const aiDiagnosis = {
    quizTitle: cleanTopic,
    summary: passed
      ? `Mastered ${cleanTopic} with ${scorePct}% (${evaluation.correctCount}/${evaluation.totalQuestions}).`
      : `Scored ${scorePct}% on ${cleanTopic}. Focused review recommended for ${weakTopics.join(', ') || 'missed concepts'}.`,
    behavioralCounts: evaluation.behavioralCounts,
    missedDiagnoses: evaluation.missedDiagnoses.map((m) => ({
      ...m,
      conceptTag: sanitizeStudyText(m.conceptTag),
      diagnosis: sanitizeStudyText(m.diagnosis),
      remediationHint: sanitizeStudyText(m.remediationHint),
    })),
  };

  // 1. Persist attempt record
  const savedAttemptRes = await saveQuizAttempt({
    studentId: userId,
    quizId: lectureId,
    materialId: materialId || lectureId,
    playlistId: courseId,
    answersTelemetry: telemetry,
    scorePct,
    aiDiagnosis,
    weakTopics,
    review: { ...review, title: cleanTopic },
  });

  // 2. Update Course Theater lesson progress
  await submitLessonQuiz({
    itemId: lectureId,
    studentId: userId,
    answers,
    mcqs: normalizedQuestions,
  });

  // 3. Record weak questions
  if (evaluation.weakQuestionIds.length > 0) {
    await recordWeakQuestions(userId, evaluation.weakQuestionIds).catch(() => {});
  }

  // 4. Auto-generate clean, deduplicated flashcards for missed concepts
  let flashcardsCreated = 0;
  if (evaluation.missedDiagnoses.length > 0) {
    const existingCards = getCachedFlashcards(userId) || [];
    const existingConceptKeys = new Set(
      existingCards
        .filter((c) => !courseId || !c.playlistId || c.playlistId === courseId)
        .map((c) => sanitizeStudyText(c.concept_tag || '').toLowerCase())
    );

    const newCards = [];
    for (const m of evaluation.missedDiagnoses) {
      const cleanConcept = sanitizeStudyText(m.conceptTag || cleanTopic);
      const key = cleanConcept.toLowerCase();
      if (!cleanConcept || existingConceptKeys.has(key)) continue;
      existingConceptKeys.add(key);

      const matchedQ = normalizedQuestions.find((q) => q.id === m.questionId);
      const correctOpt =
        matchedQ?.options?.[matchedQ?.correctIndex ?? 0] || m.remediationHint;

      newCards.push({
        id: `fc-${lectureId}-${Date.now()}-${newCards.length}`,
        studentId: userId,
        playlistId: courseId,
        materialId: materialId || lectureId,
        concept_tag: cleanConcept,
        front_prompt:
          sanitizeStudyText(matchedQ?.question) ||
          `Explain the key invariant behind ${cleanConcept}.`,
        back_explanation:
          sanitizeStudyText(correctOpt || m.remediationHint || m.diagnosis) ||
          `Review ${cleanConcept} fundamentals.`,
        srsStage: 0,
        nextReviewAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      });
    }

    if (newCards.length > 0) {
      await saveFlashcards(newCards).catch(() => {});
      flashcardsCreated = newCards.length;
    }
  }

  // 5. Record today's activity timestamp for streakEngine
  recordActivityEvent(userId);

  // 6. Notify all downstream consumers (QuizAnalytics, CourseProgress, Flashcards, AISuggested, Streak)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('cognira-quiz-telemetry-updated', {
        detail: {
          studentId: userId,
          courseId,
          lectureId,
          scorePct,
          passed,
          flashcardsCreated,
          attempt: savedAttemptRes?.data || null,
        },
      })
    );
  }

  return {
    isPreviewMode: false,
    attemptId: savedAttemptRes?.data?.id || null,
    score_percentage: scorePct,
    scorePct,
    passed,
    active_learning_completed: passed,
    correct_count: evaluation.correctCount,
    total_questions: evaluation.totalQuestions,
    behavioralCounts: evaluation.behavioralCounts,
    missedDiagnoses: aiDiagnosis.missedDiagnoses,
    flashcardsCreated,
  };
}
