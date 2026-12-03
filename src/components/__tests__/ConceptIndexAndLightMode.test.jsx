// src/components/__tests__/ConceptIndexAndLightMode.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import TeacherStudio from '../TeacherStudio';
import ContinueLearningCard from '../student/ContinueLearningCard';
import SpacedRepetitionCard from '../student/SpacedRepetitionCard';
import AISuggestedCard from '../student/AISuggestedCard';
import ModuleMatrix from '../student/ModuleMatrix';
import CohortStandingsCard from '../student/CohortStandingsCard';

import * as assignmentService from '../../services/assignmentService';
import * as pdfExtractor from '../../services/pdfExtractor';
import * as mcqGenerator from '../../services/mcqGenerator';
import * as aiClient from '../../services/aiClient';
import * as dbClient from '../../services/dbClient';

beforeEach(() => {
  localStorage.clear();
  assignmentService.resetAssignmentStoreForTests();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Document Concept Index 5-Item Preview Cap & Full Data Preservation', () => {
  it('renders at most 5 concept items with overflow badge while saving all 15+ concepts', async () => {
    vi.spyOn(assignmentService, 'listActiveStudents').mockResolvedValue([]);
    vi.spyOn(assignmentService, 'listCourseAssignments').mockResolvedValue([]);

    const fifteenTopics = Array.from({ length: 15 }, (_, idx) => ({
      sectionTitle: `Chapter ${idx + 1}: Very Long Distributed Systems Topic Title That Should Truncate Cleanly`,
      pageRef: `Page ${idx + 1}`,
      startPage: idx + 1,
      highlightSnippet: `Detailed architectural explanation for chapter ${idx + 1} covering consensus, replication, and fault tolerance across clusters.`,
    }));

    vi.spyOn(pdfExtractor, 'extractTextFromPdf').mockResolvedValue({
      text: 'Distributed systems consensus and replication concepts across 15 chapters.',
      pageCount: 15,
      totalRawChars: 1500,
      pages: fifteenTopics.map((t, idx) => ({
        pageNumber: idx + 1,
        text: t.highlightSnippet,
      })),
      chunks: fifteenTopics.map((t, idx) => ({
        id: `chunk-${idx + 1}`,
        text: t.highlightSnippet,
        startPage: idx + 1,
        endPage: idx + 1,
      })),
    });

    vi.spyOn(aiClient, 'validateDocumentTopicOnce').mockReturnValue({
      valid: true,
      confidence: 0.99,
      reason: 'Academic computer science text',
    });

    vi.spyOn(mcqGenerator, 'generateKnowledgeFromChunks').mockResolvedValue({
      topicIndex: fifteenTopics,
      mcqs: [
        {
          id: 'q-1',
          question: 'What is consensus?',
          options: ['Agreement', 'Crash', 'Timeout', 'Retry'],
          correctAnswer: 'Agreement',
        },
      ],
      flashcards: [
        {
          id: 'fc-1',
          front: 'Consensus',
          back: 'Distributed agreement among nodes.',
          topic: 'Chapter 1',
        },
      ],
    });

    const saveMatSpy = vi.spyOn(dbClient, 'saveCourseMaterial');

    render(<TeacherStudio userRole="teacher" />);

    fireEvent.click(screen.getByRole('button', { name: /\+ Upload PDF \/ Notes/i }));
    const modal = screen.getByTestId('upload-pdf-modal');
    expect(modal).toBeInTheDocument();

    const fileInput = modal.querySelector('input[type="file"]');
    expect(fileInput).toBeTruthy();

    const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const pdfFile = new File([pdfBytes], 'DistributedSystems15.pdf', { type: 'application/pdf' });
    pdfFile.arrayBuffer = async () => pdfBytes.buffer;

    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await waitFor(
      () => {
        expect(screen.getByText('Document Concept Index')).toBeInTheDocument();
        expect(screen.getByText(/Unique MCQs Stored/i)).toBeInTheDocument();
      },
      { timeout: 10000 }
    );

    const renderedItems = screen.getAllByTestId('concept-index-item');
    expect(renderedItems).toHaveLength(5);
    expect(screen.getByText('Showing 5 of 15 indexed chapters')).toBeInTheDocument();

    // Full 15-item array must still be persisted intact
    expect(saveMatSpy).toHaveBeenCalled();
    const lastPayload = saveMatSpy.mock.calls[saveMatSpy.mock.calls.length - 1][0];
    expect(lastPayload.topicIndex).toHaveLength(15);
  });
});

describe('Student Dashboard Light Mode Parity & Streak Pluralization', () => {
  it('renders white light-mode surface classes alongside dark: variants on Student Dashboard cards', () => {
    const { container: c1 } = render(
      <ContinueLearningCard
        activeVideo={{ title: 'React Hooks', instructor: 'Prof. Ada' }}
        activePassivePct={45}
        activeMasteryPct={80}
      />
    );
    expect(c1.firstChild.className).toContain('bg-white');
    expect(c1.firstChild.className).toContain('dark:bg-slate-900');

    const { container: c2 } = render(
      <SpacedRepetitionCard dueCount={3} maturedCount={1} scheduledCount={5} />
    );
    expect(c2.firstChild.className).toContain('bg-white');
    expect(c2.firstChild.className).toContain('dark:bg-slate-900');

    const { container: c3 } = render(
      <AISuggestedCard
        remediations={[
          { id: 'r1', conceptTag: 'Closures', remediationHint: 'Review lexical scope.' },
        ]}
      />
    );
    expect(c3.firstChild.className).toContain('bg-white');
    expect(c3.firstChild.className).toContain('dark:bg-slate-900');

    const { container: c4 } = render(
      <ModuleMatrix
        modules={[
          { id: 'm1', title: 'Intro to JS', passivePct: 50, activePct: 75 },
        ]}
      />
    );
    expect(c4.firstChild.className).toContain('bg-white');
    expect(c4.firstChild.className).toContain('dark:bg-slate-900');

    const { container: c5 } = render(
      <CohortStandingsCard
        streakDays={1}
        longestStreak={2}
        consistency30dPct={40}
        cohortLeaderScore={95}
        cohortAverageScore={75}
        personalBestScore={88}
      />
    );
    expect(c5.firstChild.className).toContain('bg-white');
    expect(c5.firstChild.className).toContain('dark:bg-slate-900');
    expect(screen.getByText('1 Day')).toBeInTheDocument();
    expect(screen.getByText('2 Days')).toBeInTheDocument();
  });
});
