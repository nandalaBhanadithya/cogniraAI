// src/components/__tests__/Step4ModuleGatingAssignmentsRadar.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import * as playlistClient from '../../services/playlistClient';
import {
  resetPracticalAssignmentsForTests,
  createPracticalAssignment,
  submitPracticalAssignment,
  gradeAssignmentSubmission,
  computeStudentCombinedRating,
} from '../../services/practicalAssignmentService';
import {
  aggregateCohortWeakSpots,
  detectInactiveStudents,
  sendInactivityNudge,
} from '../../services/cohortInsightsService';
import { resetGovernanceStoreForTests } from '../../services/governanceService';
import TeacherStudio from '../TeacherStudio';
import PlaylistTheater from '../PlaylistTheater';

let nudgeFetchCalls = [];

beforeEach(() => {
  localStorage.clear();
  nudgeFetchCalls = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, opts) => {
    nudgeFetchCalls.push({ url, body: opts?.body ? JSON.parse(opts.body) : null });
    return new Response(JSON.stringify({ ok: true, messageId: 'nudge-msg-1' }), { status: 200 });
  });
  resetGovernanceStoreForTests();
  resetPracticalAssignmentsForTests();
});

afterEach(() => {
  cleanup();
});

describe('Step 4: Module Prerequisite/Drip Gating, Practical Assignments & Cohort Radar', () => {
  it('opens the queue and shows real learner telemetry in Cohort Radar', async () => {
    const student = 'radar-test-learner';
    playlistClient.recordLearnerActivity({ studentId: student, courseId: 'course', lessonId: 'lesson', eventType: 'quiz_submitted',
      durationSeconds: 40, metadata: { attemptId: 'radar-test-attempt', switches: 5, score: 60 } });
    render(<TeacherStudio userRole="teacher" />);
    fireEvent.click(screen.getByRole('button', { name: 'Assignments Queue' }));
    expect(screen.getByTestId('teacher-assignments-queue')).toBeInTheDocument();
    await screen.findByText(/No published assignments|No courses yet/);
    fireEvent.click(screen.getByRole('button', { name: 'Cohort Radar' }));
    const radar = within(await screen.findByTestId('teacher-cohort-radar'));
    expect(radar.getByRole('button', { name: student })).toBeInTheDocument();
    expect(radar.getByText('40s')).toBeInTheDocument();
    fireEvent.click(radar.getByRole('button', { name: student }));
    expect(radar.getByText(/5 switches/)).toBeInTheDocument();
  });

  it('blocks a direct reader launch through a locked parent module', async () => {
    const { playlist } = await playlistClient.createPlaylist({ title: 'Gated Notes' });
    const { module } = await playlistClient.createMainModule({ playlistId: playlist.id, title: 'Later unit' });
    await playlistClient.updateModuleUnlockRule({
      moduleId: module.id, unlockRule: { type: 'date', unlockAt: '2099-01-01T00:00:00Z' }, userRole: 'teacher',
    });
    const { item } = await playlistClient.addPlaylistItem({
      playlistId: playlist.id, moduleId: module.id, title: 'Locked notes', lock_mode: 'unlocked',
      content_type: 'document', primary_document: { id: 'gated-notes', type: 'notes', text: 'Restricted notes.' },
    });
    await playlistClient.assignPlaylistToStudents({ playlistId: playlist.id, studentIds: ['gated-notes-learner'] });
    render(<PlaylistTheater playlistId={playlist.id} studentId="gated-notes-learner"
      initialItemId={item.id} initialActionType="reading" />);
    expect((await screen.findAllByText(/Drip-locked until/)).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('theater-fullview-pdf')).not.toBeInTheDocument();
  });

  it('opens the requested unlocked lecture instead of the first course item', async () => {
    const { playlist } = await playlistClient.createPlaylist({ title: 'Launch Targets', userRole: 'teacher' });
    const { module } = await playlistClient.createMainModule({ playlistId: playlist.id, title: 'Unit', userRole: 'teacher' });
    await playlistClient.addPlaylistItem({ playlistId: playlist.id, moduleId: module.id, title: 'First lesson' });
    const { item } = await playlistClient.addPlaylistItem({
      playlistId: playlist.id, moduleId: module.id, title: 'Requested lesson', lock_mode: 'unlocked',
      videoUrl: 'https://example.com/lesson.mp4',
    });
    await playlistClient.assignPlaylistToStudents({ playlistId: playlist.id, studentIds: ['target-learner'] });
    render(<PlaylistTheater playlistId={playlist.id} studentId="target-learner" initialItemId={item.id} initialActionType="video" />);
    const heading = await screen.findByRole('heading', { name: /Requested lesson/ });
    expect(heading).toBeInTheDocument();
  });

  it('blocks student entry until >60% prior module mastery or drip date passes, while allowing Teacher preview', async () => {
    const { playlist } = await playlistClient.createPlaylist({
      title: 'Systems Engineering',
      description: 'Gating test',
      userRole: 'teacher',
    });
    const { module: mod1 } = await playlistClient.createMainModule({
      playlistId: playlist.id,
      title: 'Module 1 Basics',
      number: '1',
      userRole: 'teacher',
    });
    const { item: lec1 } = await playlistClient.addPlaylistItem({
      playlistId: playlist.id,
      moduleId: mod1.id,
      title: 'Lec 1.1',
      userRole: 'teacher',
    });
    const { module: mod2 } = await playlistClient.createMainModule({
      playlistId: playlist.id,
      title: 'Module 2 Advanced',
      number: '2',
      userRole: 'teacher',
    });
    await playlistClient.addPlaylistItem({
      playlistId: playlist.id,
      moduleId: mod2.id,
      title: 'Lec 2.1',
      userRole: 'teacher',
    });

    await playlistClient.updateModuleUnlockRule({
      moduleId: mod2.id,
      unlockRule: { type: 'mastery', minScorePercent: 60 },
      userRole: 'teacher',
    });

    const lockedCheck = playlistClient.evaluateModuleUnlock({
      module: { ...mod2, unlockRule: { type: 'mastery', minScorePercent: 60 } },
      prevModule: mod1,
      prevModuleItems: [lec1],
      progressMap: { [lec1.id]: { best_quiz_score: 50 } },
      isPreviewMode: false,
    });
    expect(lockedCheck.unlocked).toBe(false);
    expect(lockedCheck.reason).toMatch(/>60% mastery/i);

    const unlockedCheck = playlistClient.evaluateModuleUnlock({
      module: { ...mod2, unlockRule: { type: 'mastery', minScorePercent: 60 } },
      prevModule: mod1,
      prevModuleItems: [lec1],
      progressMap: { [lec1.id]: { best_quiz_score: 80 } },
      isPreviewMode: false,
    });
    expect(unlockedCheck.unlocked).toBe(true);

    // Teacher preview mode bypasses lock
    const previewCheck = playlistClient.evaluateModuleUnlock({
      module: { ...mod2, unlockRule: { type: 'mastery', minScorePercent: 60 } },
      prevModule: mod1,
      prevModuleItems: [lec1],
      progressMap: {},
      isPreviewMode: true,
    });
    expect(previewCheck.unlocked).toBe(true);

    // Drip date rule
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect(
      playlistClient.evaluateModuleUnlock({
        module: { id: 'm-drip', unlockRule: { type: 'date', unlockAt: future } },
      }).unlocked
    ).toBe(false);
    expect(
      playlistClient.evaluateModuleUnlock({
        module: { id: 'm-drip', unlockRule: { type: 'date', unlockAt: past } },
      }).unlocked
    ).toBe(true);

    // UI check in PlaylistTheater: Module 2 displays locked banner for student
    await playlistClient.assignPlaylistToStudents({
      playlistId: playlist.id,
      studentIds: ['stu-gate-1'],
    });
    render(<PlaylistTheater playlistId={playlist.id} studentId="stu-gate-1" />);
    expect(screen.getByTestId(`module-locked-banner-${mod2.id}`)).toBeInTheDocument();
  });

  it('creates 3-criterion assignment, accepts submission, grades rubric accurately, and updates student rating', async () => {
    const { playlist } = await playlistClient.createPlaylist({
      title: 'Backend Lab',
      description: 'Assignments',
      userRole: 'teacher',
    });
    const { module: mod1 } = await playlistClient.createMainModule({
      playlistId: playlist.id,
      title: 'Lab Module',
      number: '1',
      userRole: 'teacher',
    });

    const created = createPracticalAssignment({
      courseId: playlist.id,
      moduleId: mod1.id,
      title: 'Build Cache Layer',
      prompt: 'Implement LRU eviction in O(1).',
      submissionMode: 'github_url',
      rubric: [
        { id: 'c1', criterion: 'Correctness', description: 'O(1) get/put', maxPoints: 40 },
        { id: 'c2', criterion: 'Code Quality', description: 'Clean helpers', maxPoints: 30 },
        { id: 'c3', criterion: 'Tests', description: 'Unit test coverage', maxPoints: 30 },
      ],
    });
    expect(created.ok).toBe(true);

    const subRes = submitPracticalAssignment({
      assignmentId: created.assignment.id,
      courseId: playlist.id,
      studentId: 'stu-asgn-1',
      studentName: 'Alex Liu',
      submissionMode: 'github_url',
      content: 'https://github.com/alex/lru-cache',
    });
    expect(subRes.ok).toBe(true);

    const graded = gradeAssignmentSubmission({
      submissionId: subRes.submission.id,
      scoresByCriterion: { c1: 38, c2: 27, c3: 25 },
      feedback: 'Solid O(1) doubly-linked list + map implementation.',
    });
    expect(graded.ok).toBe(true);
    expect(graded.submission.totalEarned).toBe(90);
    expect(graded.submission.totalMax).toBe(100);
    expect(graded.submission.scorePct).toBe(90);

    const rating = computeStudentCombinedRating('stu-asgn-1', playlist.id);
    expect(rating).toMatchObject({ avgPct: 90, ratingOutOfTen: 9.0, sampleCount: 1 });
  });

  it('ranks Cohort Weak-Spots by Conceptual Confusion / Rushed Guess and flags >=5-day inactive students with nudge', async () => {
    const attempts = [
      {
        studentId: 's1',
        createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        ai_diagnosis_json: {
          missedDiagnoses: [
            { conceptTag: 'Recursion Base Case', classification: 'Conceptual Confusion' },
            { conceptTag: 'Async Promises', classification: 'Rushed Guess' },
          ],
        },
      },
      {
        studentId: 's2',
        createdAt: new Date(Date.now() - 7 * 86_400_000).toISOString(),
        ai_diagnosis_json: {
          missedDiagnoses: [
            { conceptTag: 'Recursion Base Case', classification: 'Conceptual Confusion' },
          ],
        },
      },
    ];

    const weakSpots = aggregateCohortWeakSpots({ attempts });
    expect(weakSpots[0].concept).toBe('Recursion Base Case');
    expect(weakSpots[0].conceptualConfusion).toBe(2);

    const inactive = detectInactiveStudents({
      students: [
        { id: 's1', name: 'Active Alice', email: 'alice@cognira.ai' },
        { id: 's2', name: 'Dormant Bob', email: 'bob@cognira.ai', lastActiveAt: new Date(Date.now() - 7 * 86_400_000).toISOString() },
      ],
      attempts,
    });
    expect(inactive).toHaveLength(1);
    expect(inactive[0].name).toBe('Dormant Bob');
    expect(inactive[0].daysInactive).toBeGreaterThanOrEqual(7);

    await sendInactivityNudge({
      studentId: 's2',
      studentName: 'Dormant Bob',
      studentEmail: 'bob@cognira.ai',
      courseTitle: 'Algorithms',
    });
    const emailCall = nudgeFetchCalls.find((c) => String(c.url).includes('send-email'));
    expect(emailCall).toBeTruthy();
    expect(emailCall.body.to).toBe('bob@cognira.ai');
    expect(emailCall.body.category).toBe('nudge');
  });
});
