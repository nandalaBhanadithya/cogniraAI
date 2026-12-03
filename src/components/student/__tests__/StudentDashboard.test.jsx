// src/components/student/__tests__/StudentDashboard.test.jsx
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import ContinueLearningCard from '../ContinueLearningCard';
import SpacedRepetitionCard from '../SpacedRepetitionCard';
import AISuggestedCard from '../AISuggestedCard';
import CohortStandingsCard from '../CohortStandingsCard';
import ModuleMatrix from '../ModuleMatrix';
import DashboardErrorBoundary from '../DashboardErrorBoundary';
import StudentWorkspace from '../../StudentWorkspace';

afterEach(() => {
  cleanup();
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
    expect(screen.getByText('83% Mastered')).toBeInTheDocument();
    expect(screen.getByText('50% (<60%)')).toBeInTheDocument();
    expect(screen.getByText('Notes (2)')).toBeInTheDocument();
  });

  it('renders loading skeleton and handles null/empty modules without crashing', () => {
    const { rerender } = render(<ModuleMatrix modules={null} isLoading={true} />);
    expect(screen.getByTestId('module-matrix-skeleton')).toBeInTheDocument();

    rerender(<ModuleMatrix modules={undefined} isLoading={false} />);
    expect(screen.getByText(/No video lectures assigned yet/i)).toBeInTheDocument();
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

describe('StudentWorkspace (Student Dashboard)', () => {
  it('renders the Bento Grid overview without crashing with valid props', () => {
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

    expect(screen.getAllByText('Intro to Python and Data Structures').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('0 Days').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Course Progress')).toBeInTheDocument();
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

    expect(screen.getByText(/Continue Learning/i)).toBeInTheDocument();
    expect(screen.getAllByText('0 Days').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Course Progress/i)).toBeInTheDocument();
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

    // Left Sidebar visible on Overview & strictly scoped to DSA
    expect(screen.getByLabelText('Student Workspace Sidebar')).toBeInTheDocument();
    expect(screen.getAllByText('Graph Traversal: BFS & DFS').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Intro to Python and Data Structures')).not.toBeInTheDocument();

    // Navigate to Flashcards via Left Sidebar
    fireEvent.click(screen.getByRole('button', { name: /Start Flashcard Drill/i }));
    expect(screen.getByText(/Due Flashcards/i)).toBeInTheDocument();

    // Switching back to Overview & launching Quiz hides Left Sidebar (Zero-Distraction Rule)
    fireEvent.click(screen.getByRole('button', { name: /Overview/i }));
    fireEvent.click(screen.getByRole('button', { name: /Take 6-Q Quiz|Retake 6-Q Quiz/i }));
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
