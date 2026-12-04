import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import FullViewQuizArena from '../student/FullViewQuizArena';

describe('FullViewQuizArena & QuizResultReport', () => {
  const sampleQuestions = [
    {
      id: 'q1',
      question: 'What is the time complexity of binary search?',
      options: ['O(n)', 'O(log n)', 'O(n^2)', 'O(1)'],
      correctIndex: 1,
      conceptTag: 'Binary Search',
      explanation: 'Each comparison halves the remaining search interval.',
    },
    {
      id: 'q2',
      question: 'Which data structure does BFS use?',
      options: ['Stack', 'Queue', 'Heap', 'Trie'],
      correctIndex: 1,
      conceptTag: 'Graph Traversal',
      explanation: 'FIFO queue preserves level-order distance from the source.',
    },
    {
      id: 'q3',
      question: 'What is the worst-case height of an unbalanced BST?',
      options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
      correctIndex: 2,
      conceptTag: 'Binary Search Trees',
      explanation: 'Inserting sorted keys produces a skewed chain of height n.',
    },
  ];

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders 1 question per full screen, immediately reveals answer & View Explanation, and transitions to QuizResultReport with 2 footer buttons', async () => {
    const onBack = vi.fn();
    const { rerender } = render(
      <FullViewQuizArena
        userId="stu-quiz-1"
        courseId="course-dsa"
        lectureId="lec-1"
        topicTitle="Time Complexity Quiz"
        questions={sampleQuestions}
        onBack={onBack}
      />
    );

    const arena = screen.getByTestId('theater-fullview-quiz');
    expect(arena.className).toContain('fixed');
    expect(arena.className).toContain('inset-0');
    expect(screen.getByTestId('quiz-question-counter')).toHaveTextContent('Question 1 of 3');

    // Select wrong answer on Q1 -> immediate feedback + View Explanation button
    fireEvent.click(screen.getByRole('button', { name: /A\.\s*O\(n\)/i }));
    expect(screen.getByText('✗ Your Answer')).toBeInTheDocument();
    expect(screen.getByText('✓ Correct Answer')).toBeInTheDocument();

    const explainBtn = screen.getByRole('button', { name: /View Explanation/i });
    fireEvent.click(explainBtn);
    expect(screen.getByTestId('question-explanation-box')).toHaveTextContent(
      'Each comparison halves the remaining search interval.'
    );
    expect(screen.getByTestId('question-explanation-box')).toHaveTextContent('Concept: Binary Search');

    // Rerender mid-quiz (zero Rules of Hooks errors)
    rerender(
      <FullViewQuizArena
        userId="stu-quiz-1"
        courseId="course-dsa"
        lectureId="lec-1"
        topicTitle="Time Complexity Quiz"
        questions={sampleQuestions}
        onBack={onBack}
      />
    );

    // Advance Q1 -> Q2 (answer correctly)
    fireEvent.click(screen.getByRole('button', { name: /Next Question/i }));
    expect(screen.getByTestId('quiz-question-counter')).toHaveTextContent('Question 2 of 3');
    fireEvent.click(screen.getByRole('button', { name: /B\.\s*Queue/i }));
    expect(screen.getByText('✓ Correct Answer')).toBeInTheDocument();

    // Advance Q2 -> Q3 (answer correctly)
    fireEvent.click(screen.getByRole('button', { name: /Next Question/i }));
    expect(screen.getByTestId('quiz-question-counter')).toHaveTextContent('Question 3 of 3');
    fireEvent.click(screen.getByRole('button', { name: /C\.\s*O\(n\)/i }));

    // Finish & View Report
    fireEvent.click(screen.getByRole('button', { name: /Finish & View Report/i }));

    await waitFor(() => {
      expect(screen.getByTestId('quiz-result-report')).toBeInTheDocument();
    });

    // Persisted to localStorage
    const stored = JSON.parse(localStorage.getItem('cognira_quiz_attempts') || '[]');
    expect(stored).toHaveLength(1);
    expect(stored[0].scorePercent).toBe(67);
    expect(stored[0].correctCount).toBe(2);
    expect(stored[0].incorrectCount).toBe(1);

    // Result Report Hierarchy
    expect(screen.getByText('Quiz Result')).toBeInTheDocument();
    expect(screen.getByTestId('quiz-result-percentage')).toHaveTextContent('67%');
    expect(screen.getByText('You scored 2 out of 3')).toBeInTheDocument();
    expect(screen.getByTestId('quiz-result-status-pill')).toHaveTextContent('Passed');
    expect(screen.getByText(/Time:\s*\d+m \d+s/i)).toBeInTheDocument();
    expect(screen.getByText('Correct')).toBeInTheDocument();
    expect(screen.getByText('Incorrect')).toBeInTheDocument();
    expect(screen.getByText('Skipped')).toBeInTheDocument();

    // Filter Incorrect Only -> shows only Q1, click to inspect
    fireEvent.click(screen.getByRole('button', { name: /Incorrect Only \(1\)/i }));
    expect(screen.getByTestId('review-question-1')).toBeInTheDocument();
    expect(screen.queryByTestId('review-question-2')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('review-question-1').querySelector('button'));
    expect(screen.getByText(/Each comparison halves the remaining search interval\./i)).toBeInTheDocument();

    // Rerender on Result Report -> zero hook errors
    rerender(
      <FullViewQuizArena
        userId="stu-quiz-1"
        courseId="course-dsa"
        lectureId="lec-1"
        topicTitle="Time Complexity Quiz"
        questions={sampleQuestions}
        onBack={onBack}
      />
    );

    // Exclusively 2 primary footer buttons: Retake Quiz & Continue Learning ->
    const retakeBtn = screen.getByRole('button', { name: /Retake Quiz/i });
    const continueBtn = screen.getByRole('button', { name: /Continue Learning/i });
    expect(retakeBtn).toBeInTheDocument();
    expect(continueBtn).toBeInTheDocument();

    fireEvent.click(continueBtn);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('displays "Excellent work!" for >=90% and "Keep practicing — you\'re improving!" with struggled topics for <=60%', async () => {
    // 1. High Score (>=90%)
    const highView = render(
      <FullViewQuizArena
        userId="stu-high"
        courseId="course-dsa"
        lectureId="lec-high"
        topicTitle="High Score Quiz"
        questions={[sampleQuestions[0]]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /B\.\s*O\(log n\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Finish & View Report/i }));

    await waitFor(() => {
      expect(screen.getByTestId('adaptive-feedback-banner')).toHaveTextContent('Excellent work!');
    });
    highView.unmount();

    // 2. Low Score (<=60%)
    render(
      <FullViewQuizArena
        userId="stu-low"
        courseId="course-dsa"
        lectureId="lec-low"
        topicTitle="Low Score Quiz"
        questions={[sampleQuestions[0], sampleQuestions[1]]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /A\.\s*O\(n\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Next Question/i }));
    fireEvent.click(screen.getByRole('button', { name: /A\.\s*Stack/i }));
    fireEvent.click(screen.getByRole('button', { name: /Finish & View Report/i }));

    await waitFor(() => {
      const banner = screen.getByTestId('adaptive-feedback-banner');
      expect(banner).toHaveTextContent("Keep practicing — you're improving!");
      expect(banner).toHaveTextContent('Binary Search, Graph Traversal');
      expect(screen.getByTestId('quiz-result-status-pill')).toHaveTextContent('Needs Practice');
    });
  });
});
