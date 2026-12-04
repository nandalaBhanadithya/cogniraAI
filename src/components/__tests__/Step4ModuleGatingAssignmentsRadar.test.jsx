// src/components/__tests__/Step4ModuleGatingAssignmentsRadar.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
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
