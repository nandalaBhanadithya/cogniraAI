// src/components/student/__tests__/StudySanitizerAnalyticsAndReader.test.jsx
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import {
  sanitizeStudyText,
  sanitizeFlashcard,
  sanitizeMcq,
} from '../../../utils/sanitizeStudyText';
import QuizAnalytics from '../QuizAnalytics';
import PDFReferenceReader from '../PDFReferenceReader';

afterEach(() => {
  cleanup();
});

describe('sanitizeStudyText, Flashcard & MCQ Sanitizer', () => {
  it('strips [Page 3], (Page 3), raw PDF filenames, and TOC dot leaders', () => {
    expect(sanitizeStudyText('Deadlock Avoidance (Page 3)')).toBe('Deadlock Avoidance');
    expect(
      sanitizeStudyText(
        '[Page 3] In "AlgorithmsNotesForProfessionals", Which architectural choice prevents correctness or latency degradation under high-skew production workloads? (......... Section 12.2: A* Pathfinding...)'
      )
    ).toBe(
      'Which architectural choice prevents correctness or latency degradation under high-skew production workloads?'
    );

    const cleanCard = sanitizeFlashcard({
      concept_tag: 'Deadlock Avoidance (Page 3)',
      front_prompt:
        '[Page 3] In "AlgorithmsNotesForProfessionals", explain lock ordering (......... Section 4.1: Locks...)',
      back_explanation: 'Review in Page 3 of CSSNotesForProfessionals.',
    });
    expect(cleanCard.concept_tag).toBe('Deadlock Avoidance');
    expect(cleanCard.front_prompt).not.toMatch(/Page 3|AlgorithmsNotesForProfessionals|\.\.\./i);
    expect(cleanCard.back_explanation).not.toMatch(/Page 3|CSSNotesForProfessionals/i);

    const cleanMcq = sanitizeMcq({
      question: '[Page 3] What is Consistent Hashing?',
      options: ['Option A (Page 3)', 'Option B'],
      explanation: 'From AlgorithmsNotesForProfessionals.',
    });
    expect(cleanMcq.question).toBe('What is Consistent Hashing?');
    expect(cleanMcq.options[0]).toBe('Option A');
    expect(cleanMcq.explanation).not.toMatch(/AlgorithmsNotesForProfessionals/i);
  });
});

describe('QuizAnalytics Visual Charts & Focus Regions', () => {
  it('renders legitimate empty state when 0 attempts exist', () => {
    render(<QuizAnalytics attempts={[]} />);
    expect(screen.getByTestId('quiz-analytics-empty')).toBeInTheDocument();
    expect(
      screen.getByText(/No quiz attempts recorded for this course yet/i)
    ).toBeInTheDocument();
  });

  it('renders Progression Graph, Mastery Donut Chart, and sanitized Focus Region cards when attempts exist', () => {
    const attempts = [
      {
        id: 'att-1',
        scorePercentage: 50,
        createdAt: '2026-12-01T10:00:00Z',
        ai_diagnosis_json: {
          quizTitle: 'Concurrency Quiz',
          behavioralCounts: { solidMastery: 3, conceptualConfusion: 2, rushedGuess: 1 },
          missedDiagnoses: [
            {
              conceptTag: 'Deadlock Avoidance (Page 3)',
              classification: 'Conceptual Confusion',
              remediationHint:
                'Enforce global lock ordering in Page 3 of AlgorithmsNotesForProfessionals.',
            },
          ],
        },
      },
      {
        id: 'att-2',
        scorePercentage: 83,
        createdAt: '2026-12-02T10:00:00Z',
        ai_diagnosis_json: {
          quizTitle: 'Hashing Quiz',
          behavioralCounts: { solidMastery: 5, conceptualConfusion: 1, rushedGuess: 0 },
          missedDiagnoses: [],
        },
      },
    ];

    const onPracticeDrill = vi.fn();
    const onReviewFlashcards = vi.fn();

    render(
      <QuizAnalytics
        attempts={attempts}
        onPracticeDrill={onPracticeDrill}
        onReviewFlashcards={onReviewFlashcards}
      />
    );

    expect(screen.getByTestId('quiz-analytics-dashboard')).toBeInTheDocument();
    expect(screen.getByTestId('performance-progression-chart')).toBeInTheDocument();
    expect(screen.getByTestId('mastery-donut-chart')).toBeInTheDocument();
    expect(screen.getByText('+33% vs. previous attempt')).toBeInTheDocument();
    expect(screen.getByText('1 / 2 Topics Mastered')).toBeInTheDocument();

    // Focus Region card is clean (no Page 3 or filename)
    const focusCard = screen.getByTestId('focus-region-card-0');
    expect(focusCard).toHaveTextContent('Deadlock Avoidance');
    expect(focusCard.textContent).not.toMatch(/Page 3|AlgorithmsNotesForProfessionals/i);

    fireEvent.click(screen.getByRole('button', { name: /Practice 6-Q Drill/i }));
    expect(onPracticeDrill).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Review Flashcards/i }));
    expect(onReviewFlashcards).toHaveBeenCalledTimes(1);
  });
});

describe('PDFReferenceReader Full-Screen Workspace, Concept Index & Shared Notepad', () => {
  it('renders full-screen curated summary, jumps pages on Concept Index click, and opens shared FloatingNotepad', async () => {
    const onBack = vi.fn();
    render(
      <PDFReferenceReader
        pdfId="pdf-dsa-1"
        assetType="notes"
        title="Algorithms & Data Structures"
        totalPages={14}
        conceptIndex={[
          {
            sectionTitle: 'Asymptotic Complexity',
            pageRef: 'Pages 1–6',
            startPage: 1,
            highlightSnippet: 'Big-O upper bounds characterize worst-case growth.',
            keyConcepts: ['Big-O', 'Theta'],
          },
          {
            sectionTitle: 'Graph Traversal & BFS',
            pageRef: 'Pages 7–11',
            startPage: 7,
            highlightSnippet: 'BFS explores vertices in FIFO queue order.',
            keyConcepts: ['Queue', 'Shortest Path'],
          },
        ]}
        onBack={onBack}
      />
    );

    const reader = screen.getByTestId('pdf-reference-reader');
    expect(reader).toHaveClass('fixed', 'inset-0');
    expect(screen.getByTestId('pdf-curated-summary')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 14')).toBeInTheDocument();

    // Jump to Page 7 via Concept Index click
    fireEvent.click(screen.getByRole('button', { name: /Graph Traversal & BFS/i }));
    await waitFor(() => {
      expect(screen.getByText('Page 7 of 14')).toBeInTheDocument();
      expect(screen.getByText(/BFS explores vertices in FIFO queue order/i)).toBeInTheDocument();
    });

    // Open shared FloatingNotepad via Annotate / Notes
    fireEvent.click(screen.getByRole('button', { name: /Annotate \/ Notes/i }));
    expect(screen.getByTestId('floating-notepad-panel')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Back$/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders authentic PDF binary viewer when pdfUrl is provided', () => {
    render(
      <PDFReferenceReader
        pdfId="pdf-bin-1"
        title="CSS Layout Guide"
        pdfUrl="https://example.com/sample.pdf"
        totalPages={8}
        conceptIndex={[]}
        onBack={vi.fn()}
      />
    );
    expect(screen.getByTestId('pdf-binary-viewer')).toBeInTheDocument();
    expect(screen.getByTestId('pdf-binary-viewer').querySelector('canvas')).toHaveAttribute('aria-label', 'CSS Layout Guide, page 1');
    expect(screen.getByTestId('pdf-binary-viewer').querySelector('iframe')).toBeNull();
  });
});
