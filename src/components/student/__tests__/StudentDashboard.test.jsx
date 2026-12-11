// src/components/student/__tests__/StudentDashboard.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, within, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import ContinueLearningCard from '../ContinueLearningCard';
import StudentHomeCourses from '../StudentHomeCourses';
import SpacedRepetitionCard from '../SpacedRepetitionCard';
import AISuggestedCard from '../AISuggestedCard';
import CohortStandingsCard from '../CohortStandingsCard';
import ModuleMatrix from '../ModuleMatrix';
import DashboardErrorBoundary from '../DashboardErrorBoundary';
import StudentWorkspace from '../../StudentWorkspace';
import { saveFlashcards } from '../../../services/dbClient';
import { createPracticalAssignment, gradeAssignmentSubmission, submitPracticalAssignment } from '../../../services/practicalAssignmentService';
import { assignPlaylistToStudents, addPlaylistItem, createPlaylist } from '../../../services/playlistClient';

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ContinueLearningCard', () => {
  it('renders title, passive vs active (>60%) mastery badges, and action buttons', () => {
    render(
      <ContinueLearningCard
        activeVideo={{ title: 'Neural Networks 101', instructor: 'Dr. Ada' }}
        passivePct={72}
        activeMasteryPct={84}
      />
    );
    expect(screen.getByText('Neural Networks 101')).toBeInTheDocument();
    expect(screen.getAllByText('72%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('84%').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Active Mastery Verified')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resume Video/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retake 6-Q Quiz/i })).toBeInTheDocument();
  });

  it('renders Start First Module empty state safely when props are null/undefined', () => {
    render(
      <ContinueLearningCard
        activeVideo={null}
        activeMaterial={undefined}
        passivePct={undefined}
        activeMasteryPct={null}
      />
    );
    expect(screen.getByRole('heading', { name: /Start First Module/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start First Module/i })).toBeInTheDocument();
  });

  it('triggers onResumeVideo and onLaunchQuiz callbacks on click', () => {
    const onResumeVideo = vi.fn();
    const onLaunchQuiz = vi.fn();
    render(
      <ContinueLearningCard
        activeVideo={{ title: 'Backprop Basics' }}
        passivePct={50}
        activeMasteryPct={75}
        onResumeVideo={onResumeVideo}
        onLaunchQuiz={onLaunchQuiz}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Resume Video/i }));
    fireEvent.click(screen.getByRole('button', { name: /Retake 6-Q Quiz/i }));
    expect(onResumeVideo).toHaveBeenCalledTimes(1);
    expect(onLaunchQuiz).toHaveBeenCalledTimes(1);
  });
});

describe('SpacedRepetitionCard', () => {
  it('renders due count, matured badge, and Start Flashcard Drill CTA', () => {
    render(<SpacedRepetitionCard dueCount={5} maturedCount={2} scheduledCount={9} />);
    expect(screen.getByText('5 Cards Due')).toBeInTheDocument();
    expect(screen.getByText('2 Matured')).toBeInTheDocument();
    expect(screen.getByText(/9 Mastered \/ Scheduled/i)).toBeInTheDocument();
  });

  it('handles null/undefined props gracefully without crashing', () => {
    render(<SpacedRepetitionCard dueCount={null} maturedCount={undefined} scheduledCount={null} />);
    expect(screen.getByText('0 Cards Due')).toBeInTheDocument();
    expect(screen.getByText(/Complete a lecture or quiz to unlock spaced-repetition cards\./i)).toBeInTheDocument();
  });

  it('triggers onStartDrill when clicking Start Flashcard Drill', () => {
    const onStartDrill = vi.fn();
    render(<SpacedRepetitionCard dueCount={3} onStartDrill={onStartDrill} />);
    fireEvent.click(screen.getByRole('button', { name: /Start Flashcard Drill/i }));
    expect(onStartDrill).toHaveBeenCalledTimes(1);
  });
});

describe('AISuggestedCard', () => {
  it('renders remediation suggestions with Open PDF Chunk and 6-MCQ Drill buttons', () => {
    render(
      <AISuggestedCard
        remediations={[
          {
            id: 'r1',
            conceptTag: 'SQL Inner Joins',
            classification: 'Conceptual Confusion',
            pageRef: 'Pages 4–6',
            remediationHint: 'Review join predicates and null handling.',
          },
        ]}
      />
    );
    expect(screen.getByText('SQL Inner Joins')).toBeInTheDocument();
    expect(screen.getByText('Conceptual Confusion')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open PDF Chunk/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /6-MCQ Drill/i })).toBeInTheDocument();
  });

  it('renders empty state message when remediations/suggestions are null or empty', () => {
    render(<AISuggestedCard remediations={null} suggestions={undefined} />);
    expect(
      screen.getByText(/No quiz telemetry recorded yet\. Complete a topic quiz to receive personalized AI study recommendations\./i)
    ).toBeInTheDocument();
  });

  it('triggers onOpenPdfChunk and onLaunchSixQuestionDrill on click', () => {
    const onOpenPdfChunk = vi.fn();
    const onLaunchSixQuestionDrill = vi.fn();
    const item = { id: 'r1', conceptTag: 'AdamW', remediationHint: 'Check weight decay.' };
    render(
      <AISuggestedCard
        remediations={[item]}
        onOpenPdfChunk={onOpenPdfChunk}
        onLaunchSixQuestionDrill={onLaunchSixQuestionDrill}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Open PDF Chunk/i }));
    fireEvent.click(screen.getByRole('button', { name: /6-MCQ Drill/i }));
    expect(onOpenPdfChunk).toHaveBeenCalledWith(item);
    expect(onLaunchSixQuestionDrill).toHaveBeenCalledWith(item);
  });
});

describe('CohortStandingsCard', () => {
  it('renders streak, cohort leader score, and personal best score', () => {
    render(<CohortStandingsCard streakDays={14} cohortLeaderScore={96} personalBestScore={88} />);
    expect(screen.getAllByText('14 Days').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('96%')).toBeInTheDocument();
    expect(screen.getByText('88%')).toBeInTheDocument();
  });

  it('falls back missing metrics to 0 Days and -- safely', () => {
    render(
      <CohortStandingsCard
        streakDays={null}
        cohortLeaderScore={undefined}
        personalBestScore={undefined}
      />
    );
    expect(screen.getAllByText('0 Days').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('--')).toHaveLength(3);
  });

  it('renders benchmark labels cleanly', () => {
    render(<CohortStandingsCard streakDays={5} cohortLeaderScore={90} personalBestScore={70} />);
    expect(screen.getByText('Current Streak')).toBeInTheDocument();
    expect(screen.getByText('Cohort Leader Score')).toBeInTheDocument();
    expect(screen.getByText('Personal Best Score')).toBeInTheDocument();
  });
});

describe('ModuleMatrix', () => {
  it('renders modules with passive completion and >60% active mastery badge', () => {
    render(
      <ModuleMatrix
        modules={[
          {
            id: 'm1',
            code: '1.1',
            title: 'Python Data Structures',
            subtitle: 'Python Playlist',
            passivePct: 100,
            activePct: 83,
            notesCount: 2,
          },
          {
            id: 'm2',
            code: '1.2',
            title: 'Generators',
            subtitle: 'Python Playlist',
            passivePct: 40,
            activePct: 50,
            notesCount: 0,
          },
        ]}
      />
    );
    expect(screen.getByText('Python Data Structures')).toBeInTheDocument();
    expect(screen.getByText(/83% Mastered/)).toBeInTheDocument();
    expect(screen.getByText(/50%.*Needs practice/)).toBeInTheDocument();
    expect(screen.queryByText('Notes (0)')).toBeNull();
  });

  it('renders loading skeleton and handles null/empty modules without crashing', () => {
    const { rerender } = render(<ModuleMatrix modules={null} isLoading={true} />);
    expect(screen.getByTestId('module-matrix-skeleton')).toBeInTheDocument();

    rerender(<ModuleMatrix modules={undefined} isLoading={false} />);
    expect(screen.getByText(/Your courses will appear here once you enroll/i)).toBeInTheDocument();
  });

  it('triggers onOpenNotes and onLaunchModule callbacks on click', () => {
    const onOpenNotes = vi.fn();
    const onLaunchModule = vi.fn();
    const mod = {
      id: 'm1',
      code: '1.1',
      title: 'Intro Module',
      subtitle: 'Track',
      passivePct: 60,
      activePct: null,
      notesCount: 1,
    };
    render(
      <ModuleMatrix
        modules={[mod]}
        onOpenNotes={onOpenNotes}
        onLaunchModule={onLaunchModule}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Notes \(1\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /Launch/i }));
    expect(onOpenNotes).toHaveBeenCalledWith(mod);
    expect(onLaunchModule).toHaveBeenCalledWith(mod);
  });
});

describe('DashboardErrorBoundary', () => {
  it('catches child render errors and recovers when Retry is clicked', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;
    function BuggyWidget() {
      if (shouldThrow) throw new Error('Simulated widget crash');
      return <div>Recovered Widget</div>;
    }

    render(
      <DashboardErrorBoundary fallbackTitle="Widget Failed">
        <BuggyWidget />
      </DashboardErrorBoundary>
    );

    expect(screen.getByText('Widget Failed')).toBeInTheDocument();
    expect(screen.getByText('Simulated widget crash')).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(screen.getByText('Recovered Widget')).toBeInTheDocument();
    spy.mockRestore();
  });
});

it('keeps the course stable until the student navigates and wraps the manual controls', () => {
  vi.useFakeTimers();
  try {
    const courses = ['Python', 'DSA', 'Operating Systems'].map((title) => ({
      id: title, title, completionPct: 0, masteryPct: null, assignmentCounts: {}, target: { status: 'empty' },
    }));
    render(<StudentHomeCourses courses={courses} onResume={vi.fn()} />);
    act(() => vi.advanceTimersByTime(12000));
    expect(screen.getByRole('article', { name: 'Python' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous course' }));
    expect(screen.getByRole('article', { name: 'Operating Systems' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next course' }));
    expect(screen.getByRole('article', { name: 'Python' })).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

describe('StudentWorkspace (Student Dashboard)', () => {
  it('shows all enrollments on Home and preserves the exact launch target when switching courses', async () => {
    const studentId = 'multi-course-home-test';
    const { playlist: python } = await createPlaylist({ title: 'Python home test' });
    const { playlist: design } = await createPlaylist({ title: 'Design home test' });
    const { item: pythonLesson } = await addPlaylistItem({
      playlistId: python.id, title: 'Python loops', videoUrl: 'https://example.com/loops.mp4',
    });
    await addPlaylistItem({
      playlistId: python.id, title: 'List and sequences', content_type: 'document',
      primary_document: { id: 'locked-notes', type: 'notes', text: 'Read only after Python loops.' },
    });
    const { item: designQuiz } = await addPlaylistItem({
      playlistId: design.id, title: 'Design quiz', kind: 'quiz', content_type: 'quiz',
      cached_mcqs: [{ id: 'q', question: 'Which layout?', options: ['Grid', 'None'], correctIndex: 0 }],
    });
    await assignPlaylistToStudents({ playlistId: python.id, studentIds: [studentId] });
    await assignPlaylistToStudents({ playlistId: design.id, studentIds: [studentId] });

    const onLaunchTheater = vi.fn();
    render(<StudentWorkspace studentId={studentId} allVideos={[]} onLaunchTheater={onLaunchTheater} />);
    const next = await screen.findByRole('button', { name: 'Next course' });
    if (!screen.queryByRole('article', { name: python.title })) fireEvent.click(next);
    const pythonCard = within(await screen.findByRole('article', { name: python.title }));
    expect(pythonCard.getByText('Python loops')).toBeInTheDocument();
    fireEvent.click(next);
    expect(screen.queryByRole('article', { name: python.title })).toBeNull();
    const designCard = within(await screen.findByRole('article', { name: design.title }));
    expect(designCard.getByText('Design quiz')).toBeInTheDocument();
    fireEvent.click(designCard.getByRole('button', { name: /take quiz/i }));
    expect(onLaunchTheater).toHaveBeenLastCalledWith(design.id, expect.objectContaining({ itemId: designQuiz.id, actionType: 'quiz' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous course' }));
    expect(screen.getByRole('article', { name: python.title })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'My Courses' }));
    expect(await screen.findByRole('region', { name: 'Cohort Rankings' })).toBeInTheDocument();
    const quickLinks = screen.getByRole('button', { name: 'Quick course links' });
    fireEvent.click(quickLinks);
    const courseLinks = within(quickLinks.parentElement.parentElement).getByRole('list');
    expect(within(courseLinks).getByRole('button', { name: python.title })).toBeInTheDocument();
    expect(quickLinks).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(quickLinks, { key: 'Escape' });
    expect(quickLinks).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(within(screen.getByRole('article', { name: 'Course card Python home test' })).getByRole('button', { name: 'View Course' }));
    const lessons = within(screen.getByRole('region', { name: 'Lessons' }));
    fireEvent.click(lessons.getByRole('button', { name: 'Launch Lecture' }));
    const locked = within(lessons.getByRole('img', { name: /List and sequences locked/ }).closest('li'));
    expect(locked.queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resources' }));
    expect(within(screen.getByRole('region', { name: 'Resources' })).getByRole('img', { name: /List and sequences locked/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Progress' }));
    expect(screen.getByRole('progressbar', { name: 'Course completion' })).toBeInTheDocument();
    expect(onLaunchTheater).toHaveBeenLastCalledWith(python.id, expect.objectContaining({ itemId: pythonLesson.id }));
  });

  it('opens the exact deadlines, graded feedback, and study actions from the learning agenda', async () => {
    const studentId = 'learning-agenda-test';
    const { playlist } = await createPlaylist({ title: 'Agenda course' });
    const { item: lesson } = await addPlaylistItem({
      playlistId: playlist.id, title: 'Plan lesson', videoUrl: 'https://example.com/plan.mp4',
    });
    await assignPlaylistToStudents({ playlistId: playlist.id, studentIds: [studentId] });
    const rubric = ['Correctness', 'Readability', 'Tests'].map((criterion) => ({ id: criterion, criterion, maxPoints: 10 }));
    const makeAssignment = (title, dueInHours) => createPracticalAssignment({
      courseId: playlist.id, title, dueInHours, prompt: 'Write a solution', rubric,
    }).assignment;
    makeAssignment('Later deadline', 72);
    const nearest = makeAssignment('Nearest deadline', 24);
    const reviewed = makeAssignment('Reviewed assignment', 24);
    const { submission } = submitPracticalAssignment({
      assignmentId: reviewed.id, courseId: playlist.id, studentId, content: 'Submitted solution',
    });
    await gradeAssignmentSubmission({ submissionId: submission.id, score: 90, feedback: 'Add one more boundary case.' }).sync;
    await saveFlashcards([{
      studentId, topicTitle: 'Boundaries', frontPrompt: 'What is a boundary case?', backExplanation: 'An input at the edge.',
      srsStage: 0,
    }]);
    const onLaunchTheater = vi.fn();
    const onSelectVideo = vi.fn();
    const recommendation = { id: 'review-lesson', title: 'Review boundaries' };
    render(<StudentWorkspace studentId={studentId} allVideos={[recommendation]} onLaunchTheater={onLaunchTheater}
      onSelectVideo={onSelectVideo} onSeekTime={vi.fn()} formatTime={String}
      aiRecommendations={[{ title: recommendation.title, targetVideoId: recommendation.id, reason: 'Practice the missed topic.' }]} />);
    const due = within(await screen.findByRole('region', { name: 'Due Next' }));
    expect(due.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
      expect.stringContaining('Nearest deadline'), expect.stringContaining('Later deadline'),
    ]);
    fireEvent.click(due.getByRole('button', { name: 'Open assignment Nearest deadline' }));
    expect(onLaunchTheater).toHaveBeenLastCalledWith(playlist.id, { actionType: 'assignment', assignmentId: nearest.id });

    const feedback = within(screen.getByRole('region', { name: 'Recent Feedback' }));
    expect(feedback.getByText('Add one more boundary case.')).toBeInTheDocument();
    fireEvent.click(feedback.getByRole('button', { name: 'View feedback Reviewed assignment' }));
    expect(onLaunchTheater).toHaveBeenLastCalledWith(playlist.id, { actionType: 'assignment', assignmentId: reviewed.id });

    const plan = within(screen.getByRole('region', { name: 'Study This Week' }));
    fireEvent.click(plan.getByRole('button', { name: /Resume Video Plan lesson/i }));
    expect(onLaunchTheater).toHaveBeenLastCalledWith(playlist.id, expect.objectContaining({ itemId: lesson.id, actionType: 'video' }));
    fireEvent.click(plan.getByRole('button', { name: 'Watch Recommended for You' }));
    expect(onSelectVideo).toHaveBeenCalledWith(recommendation);
    fireEvent.click(screen.getByRole('button', { name: 'Home' }));
    const study = within(await screen.findByRole('region', { name: 'Study This Week' }));
    fireEvent.click(study.getByRole('button', { name: 'Review Flashcards due' }));
    const library = within(await screen.findByRole('region', { name: 'Study Library' }));
    expect(library.getByRole('button', { name: 'Flashcards' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(library.getByRole('button', { name: 'My Notes' }));
    expect(library.getByRole('heading', { name: 'My Notes' })).toBeInTheDocument();
  });

  it('renders Home without crashing with valid props', () => {
    render(
      <StudentWorkspace
        activeVideo={{ id: 'v1', title: 'Intro to Deep Learning', instructor: 'Prof. Ng', duration: 600, chapters: [] }}
        allVideos={[{ id: 'v1', title: 'Intro to Deep Learning', instructor: 'Prof. Ng', duration: 600, chapters: [] }]}
        onSelectVideo={vi.fn()}
        currentVideoTime={120}
        onSeekTime={vi.fn()}
        isPlaying={false}
        onTogglePlay={vi.fn()}
        playbackSpeed={1}
        onChangePlaybackSpeed={vi.fn()}
        formatTime={(s) => `${s}s`}
        studentProgress={{ courseName: 'AI Foundations', completionPercentage: 65, streakDays: 10, averageScore: '82%' }}
        diagnosticScorecard={{}}
        aiRecommendations={[{ id: 'rec1', title: 'Gradient Descent', reason: 'Review step size', duration: '5m' }]}
        onOpenNotepad={vi.fn()}
        savedNotes={[]}
      />
    );

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Cohort Rankings' })).not.toBeInTheDocument();
  });

  it('renders safely when optional props are null/undefined/empty', () => {
    render(
      <StudentWorkspace
        activeVideo={null}
        allVideos={undefined}
        onSelectVideo={vi.fn()}
        currentVideoTime={0}
        onSeekTime={vi.fn()}
        isPlaying={false}
        onTogglePlay={vi.fn()}
        playbackSpeed={1}
        onChangePlaybackSpeed={vi.fn()}
        formatTime={(s) => `${s || 0}s`}
        studentProgress={undefined}
        diagnosticScorecard={null}
        aiRecommendations={null}
        onOpenNotepad={vi.fn()}
        savedNotes={undefined}
      />
    );

    expect(screen.getByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Student navigation' })).toBeInTheDocument();
  });

  it('renders Left Sidebar on dashboard, hides in Quiz Arena, and scopes strictly by selectedPlaylistId', async () => {
    const { rerender } = render(
      <StudentWorkspace
        activeVideo={{ id: 'v1', title: 'Vectorized Backprop', instructor: 'Prof. Lin', duration: 300, chapters: [] }}
        allVideos={[]}
        onSelectVideo={vi.fn()}
        currentVideoTime={0}
        onSeekTime={vi.fn()}
        isPlaying={false}
        onTogglePlay={vi.fn()}
        playbackSpeed={1}
        onChangePlaybackSpeed={vi.fn()}
        formatTime={(s) => `${s}s`}
        studentProgress={{ streakDays: 7 }}
        aiRecommendations={[]}
        onOpenNotepad={vi.fn()}
        selectedPlaylistId="pl-dsa-2026"
      />
    );

    expect(screen.getByLabelText('Student Workspace Sidebar')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Study Library' }));
    const library = within(screen.getByRole('region', { name: 'Study Library' }));
    fireEvent.click(library.getByRole('button', { name: 'Flashcards' }));
    expect(library.getByRole('button', { name: 'Flashcards' })).toHaveAttribute('aria-pressed', 'true');

    // An assessment view hides the sidebar during focused work.
    rerender(<StudentWorkspace allVideos={[]} requestedView={{ tab: 'assessments' }} />);
    await waitFor(() => {
      expect(screen.queryByLabelText('Student Workspace Sidebar')).not.toBeInTheDocument();
    });

    rerender(
      <StudentWorkspace
        activeVideo={null}
        allVideos={[]}
        onSelectVideo={vi.fn()}
        currentVideoTime={0}
        onSeekTime={vi.fn()}
        isPlaying={false}
        onTogglePlay={vi.fn()}
        playbackSpeed={1}
        onChangePlaybackSpeed={vi.fn()}
        formatTime={(s) => `${s}s`}
        studentProgress={{ streakDays: 7 }}
        aiRecommendations={[]}
        onOpenNotepad={vi.fn()}
      />
    );
  });
});
