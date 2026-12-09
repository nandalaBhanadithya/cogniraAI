import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CourseStructureTree from '../CourseStructureTree';
import FullViewQuizArena from '../student/FullViewQuizArena';
import { listLearnerActivityLogs } from '../../services/playlistClient';
import { getQuizAttemptsUsed, incrementQuizAttempt } from '../../services/quizSampler';

const userId = 'quiz-limit-learner';
const courseId = 'quiz-limit-course';
const lectureId = 'quiz-limit-lesson';
const quizKey = `${courseId}::${lectureId}`;
const questions = [{
  id: 'question',
  question: 'Which data structure uses first in, first out?',
  options: ['Queue', 'Stack'],
  correctIndex: 0,
  conceptTag: 'Queues',
}];

function renderQuiz({ isPreviewMode = false, quizQuestions = questions } = {}) {
  function Quiz() {
    const [open, setOpen] = React.useState(true);
    return open && (
      <FullViewQuizArena
        userId={userId} courseId={courseId} lectureId={lectureId} questions={quizQuestions}
        isPreviewMode={isPreviewMode} onBack={() => setOpen(false)}
      />
    );
  }
  return render(<React.StrictMode><Quiz /></React.StrictMode>);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

describe('quiz attempt limit', () => {
  it('warns on exit, lets the learner continue, and counts abandoned attempts toward the cap', () => {
    vi.useFakeTimers();
    for (let count = 1; count <= 4; count += 1) {
      const quiz = renderQuiz();
      expect(screen.getByText(`Attempt ${count} of 4`)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: /Queue/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Exit quiz', exact: true }));
      const warning = screen.getByRole('alertdialog', { name: 'Limited quiz attempts' });
      expect(warning.textContent).toMatch(count === 4 ? /final attempt/ : new RegExp(`${4 - count} attempts? left`));
      if (count === 1) {
        fireEvent.click(within(warning).getByRole('button', { name: 'Continue Quiz' }));
        expect(screen.queryByRole('alertdialog')).toBeNull();
        expect(getQuizAttemptsUsed(userId, quizKey)).toBe(1);
        fireEvent.keyDown(window, { key: 'Escape' });
      }
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Exit Quiz' }));
      expect(screen.queryByTestId('theater-fullview-quiz')).toBeNull();
      expect(getQuizAttemptsUsed(userId, quizKey)).toBe(count);
      quiz.unmount();
      if (count < 4) {
        const cooldown = renderQuiz();
        expect(screen.getByText('Quiz cooldown')).toBeTruthy();
        cooldown.unmount();
        vi.setSystemTime(Date.now() + 3_600_000);
      }
    }
    const locked = renderQuiz();
    expect(screen.getByTestId('quiz-attempt-limit-reached')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Queue/ })).toBeNull();
    locked.unmount();
    vi.setSystemTime(Date.now() + 4 * 24 * 3_600_000);
    renderQuiz();
    expect(screen.getByText('Attempt 1 of 4')).toBeTruthy();
  });

  it('lets a learner submit the fourth attempt and awards successful completion tags', async () => {
    const clock = vi.spyOn(Date, 'now');
    const start = Date.now();
    for (let count = 0; count < 3; count += 1) {
      clock.mockReturnValue(start - (3 - count) * 3_600_000);
      incrementQuizAttempt(userId, quizKey);
    }
    clock.mockRestore();
    renderQuiz();
    fireEvent.click(screen.getByRole('button', { name: /Queue/ }));
    fireEvent.click(screen.getByRole('button', { name: /Finish & View Report/i }));
    const tags = await screen.findByRole('list', { name: 'Completion tags' });
    expect(tags.textContent).toContain('Quiz Passed');
    expect(tags.textContent).toContain('Perfect Score');
    expect(tags.textContent).toContain('Queues');
    expect(getQuizAttemptsUsed(userId, quizKey)).toBe(4);
    expect(screen.getByRole('button', { name: /Max 4\/4 Attempts Reached/ }).disabled).toBe(true);
  });

  it('leaves teacher previews out of the attempt limit', () => {
    renderQuiz({ isPreviewMode: true });
    fireEvent.click(screen.getByRole('button', { name: 'Exit quiz', exact: true }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(getQuizAttemptsUsed(userId, quizKey)).toBe(0);
  });
});

describe('timed fullscreen quizzes', () => {
  it('gives long questions extra time and submits when the last question expires', async () => {
    vi.useFakeTimers();
    const longPrompt = Array(151).fill('word').join(' ');
    renderQuiz({ quizQuestions: [questions[0], { ...questions[0], id: 'long', question: longPrompt }] });
    expect(screen.getByTestId('quiz-question-timer').textContent).toContain('00:40');
    await act(async () => { await vi.advanceTimersByTimeAsync(40_000); });
    expect(screen.getByTestId('quiz-question-counter').textContent).toContain('Question 2 of 2');
    expect(screen.getByTestId('quiz-question-timer').textContent).toContain('00:50');
    await act(async () => { await vi.advanceTimersByTimeAsync(50_000); });
    expect(screen.getByTestId('quiz-result-report')).toBeTruthy();
    expect(getQuizAttemptsUsed(userId, quizKey)).toBe(1);
  });

  it('starts in native fullscreen and hides questions when fullscreen is exited', async () => {
    const originalRequest = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'requestFullscreen');
    const originalFullscreen = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
    let activeFullscreen = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => activeFullscreen });
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: async function () {
        activeFullscreen = this;
        document.dispatchEvent(new Event('fullscreenchange'));
      },
    });
    try {
      renderQuiz();
      expect(screen.queryByTestId('quiz-question-counter')).toBeNull();
      expect(getQuizAttemptsUsed(userId, quizKey)).toBe(0);
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Start Quiz in Fullscreen' })));
      expect(activeFullscreen).toBe(screen.getByTestId('theater-fullview-quiz'));
      expect(screen.getByTestId('quiz-question-counter')).toBeTruthy();
      act(() => {
        activeFullscreen = null;
        document.dispatchEvent(new Event('fullscreenchange'));
      });
      expect(screen.queryByTestId('quiz-question-counter')).toBeNull();
      expect(screen.getByRole('button', { name: 'Return to Fullscreen' })).toBeTruthy();
      expect(screen.getByTestId('quiz-question-timer')).toBeTruthy();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Return to Fullscreen' })));
      expect(screen.getByTestId('quiz-question-counter')).toBeTruthy();
      expect(getQuizAttemptsUsed(userId, quizKey)).toBe(1);
    } finally {
      cleanup();
      if (originalRequest) Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', originalRequest);
      else delete HTMLElement.prototype.requestFullscreen;
      if (originalFullscreen) Object.defineProperty(document, 'fullscreenElement', originalFullscreen);
      else delete document.fullscreenElement;
    }
  });

  it('opens the quiz builder directly from an empty sub-lecture action menu', () => {
    const lesson = { id: 'lesson', title: 'Lists', cached_mcqs: [] };
    const openBuilder = vi.fn();
    render(<CourseStructureTree
      course={{ id: 'course', title: 'Python' }}
      modules={[{ id: 'module', number: '1', title: 'Types', lectures: [lesson] }]}
      courseItems={[lesson]} isTeacher onOpenLessonMcqs={openBuilder}
    />);
    fireEvent.click(screen.getByRole('button', { name: 'Lesson actions for Lists' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Create Quiz' }));
    expect(openBuilder).toHaveBeenCalledWith(lesson);
  });
});

it('flags the fifth active quiz departure and preserves the flag on abandonment', () => {
  renderQuiz();
  for (let count = 0; count < 5; count += 1) {
    fireEvent(window, new Event('blur'));
    fireEvent(window, new Event('blur'));
    fireEvent(window, new Event('focus'));
  }
  const departures = listLearnerActivityLogs({ studentId: userId, courseId, eventType: 'quiz_departure' }).reverse();
  expect(departures.map((event) => event.metadata.switches)).toEqual([1, 2, 3, 4, 5]);
  expect(departures.map((event) => event.metadata.flagged)).toEqual([false, false, false, false, true]);
  fireEvent.click(screen.getByRole('button', { name: 'Exit quiz', exact: true }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Exit Quiz' }));
  expect(listLearnerActivityLogs({ studentId: userId, courseId, eventType: 'quiz_abandoned' })[0].metadata.flagged).toBe(true);
});
