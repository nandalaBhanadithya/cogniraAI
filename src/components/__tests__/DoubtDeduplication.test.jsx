import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import DoubtInbox from '../DoubtInbox';
import PlaylistTheater from '../PlaylistTheater';
import { dedupeDoubts, cleanStoredDoubtKeys } from '../../services/dbClient';
import {
  listDoubtThreads,
  resetGovernanceStoreForTests,
} from '../../services/governanceService';
import {
  enqueueOfflineMutation,
  flushOfflineQueue,
  getOfflineQueue,
  resetOfflineSyncQueueForTests,
} from '../../services/offlineSyncQueue';
import * as playlistClient from '../../services/playlistClient';

describe('Doubt Deduplication & Compounding Loop Prevention', () => {
  const playlists = [{ id: 'pl_python_001', title: 'Intro to Python' }];

  beforeEach(() => {
    localStorage.clear();
    playlistClient.resetPlaylistStoreForTests?.();
    resetGovernanceStoreForTests();
    resetOfflineSyncQueueForTests();
  });

  afterEach(() => {
    cleanup();
  });

  it('collapses 88 compounded duplicate doubts down to 2 unique threads via dedupeDoubts and on DoubtInbox mount', () => {
    const base1 = {
      id: 'thread-orig-1',
      courseId: 'pl_python_001',
      lectureId: 'lec-1',
      lectureTitle: 'Variables',
      studentId: 'student-alex-liu-2026',
      studentCode: 'STU-2026-1042',
      studentName: 'Alex Liu',
      questionText: 'Why are Python lists mutable?',
      status: 'open',
      replies: [],
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:00:00.000Z',
    };
    const base2 = {
      id: 'thread-orig-2',
      courseId: 'pl_python_001',
      lectureId: 'lec-2',
      lectureTitle: 'Loops',
      studentId: 'student-maya-2026',
      studentCode: 'STU-2026-2099',
      studentName: 'Maya Chen',
      questionText: 'When should I use enumerate vs range?',
      status: 'answered',
      replies: [
        {
          id: 'rep-orig-1',
          senderRole: 'teacher',
          senderName: 'Dr. Aris Thorne',
          text: 'Use enumerate whenever you need both index and value.',
          createdAt: '2026-12-01T10:05:00.000Z',
        },
      ],
      createdAt: '2026-12-01T10:02:00.000Z',
      updatedAt: '2026-12-01T10:05:00.000Z',
    };

    // Build 88 compounded clones (44 clones of each original doubt with distinct clone IDs)
    const compounded88 = [];
    for (let i = 0; i < 44; i += 1) {
      compounded88.push({
        ...base1,
        id: i === 0 ? base1.id : `thread-clone-1-${i}`,
        createdAt: new Date(Date.parse(base1.createdAt) + i * 1000).toISOString(),
      });
      compounded88.push({
        ...base2,
        id: i === 0 ? base2.id : `thread-clone-2-${i}`,
        createdAt: new Date(Date.parse(base2.createdAt) + i * 1000).toISOString(),
      });
    }
    expect(compounded88).toHaveLength(88);

    // Direct dedupeDoubts check
    const directCleaned = dedupeDoubts(compounded88);
    expect(directCleaned).toHaveLength(2);
    expect(directCleaned.find((d) => d.studentCode === 'STU-2026-2099').replies).toHaveLength(1);

    // Seed localStorage with 88 clones across both governance and legacy keys
    localStorage.setItem('cogniraai_doubt_threads', JSON.stringify(compounded88));
    localStorage.setItem('cognira_doubts', JSON.stringify(compounded88));
    localStorage.setItem('cognira_course_doubts', JSON.stringify(compounded88));

    render(<DoubtInbox playlists={playlists} activeCourseId="pl_python_001" />);

    expect(screen.getByRole('button', { name: /All \(2\)/i })).toBeInTheDocument();
    expect(listDoubtThreads({ courseId: 'pl_python_001' })).toHaveLength(2);

    // Cleaned lists persisted back to storage
    const persistedThreads = JSON.parse(localStorage.getItem('cogniraai_doubt_threads'));
    const persistedLegacy = JSON.parse(localStorage.getItem('cognira_doubts'));
    expect(persistedThreads).toHaveLength(2);
    expect(persistedLegacy).toHaveLength(2);

    cleanStoredDoubtKeys();
    expect(JSON.parse(localStorage.getItem('cognira_course_doubts'))).toHaveLength(2);
  });

  it('keeps exact count at 3 doubts across submission, tab switches, storage events, and 10+ rerenders', async () => {
    const seeded = [
      {
        id: 'thread-seed-1',
        courseId: 'pl_python_001',
        studentId: 'student-other-1',
        studentCode: 'STU-2026-3001',
        studentName: 'Sam Patel',
        questionText: 'What is a tuple?',
        status: 'open',
        replies: [],
        createdAt: '2026-12-01T09:00:00.000Z',
        updatedAt: '2026-12-01T09:00:00.000Z',
      },
      {
        id: 'thread-seed-2',
        courseId: 'pl_python_001',
        studentId: 'student-other-2',
        studentCode: 'STU-2026-3002',
        studentName: 'Lina Roy',
        questionText: 'How does dict hashing work?',
        status: 'open',
        replies: [],
        createdAt: '2026-12-01T09:05:00.000Z',
        updatedAt: '2026-12-01T09:05:00.000Z',
      },
    ];
    localStorage.setItem('cogniraai_doubt_threads', JSON.stringify(seeded));

    const theater = render(
      <PlaylistTheater playlistId="pl_python_001" studentId="student-alex-liu-2026" />
    );

    // Open Ask a Doubt tab and submit 1 new doubt
    fireEvent.click(screen.getByRole('button', { name: /Ask a Doubt/i }));
    const input = screen.getByPlaceholderText('Type your question...');
    fireEvent.change(input, { target: { value: 'Why use list comprehensions?' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send$/i }));

    expect(listDoubtThreads({ courseId: 'pl_python_001' })).toHaveLength(3);

    // Switch tabs and rerender PlaylistTheater 12 times + fire storage events
    for (let i = 0; i < 12; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: /Curriculum/i }));
      fireEvent.click(screen.getByRole('button', { name: /Ask a Doubt/i }));
      window.dispatchEvent(new StorageEvent('storage', { key: 'cogniraai_doubt_threads' }));
      window.dispatchEvent(new CustomEvent('cognira:doubts-updated'));
      theater.rerender(
        <PlaylistTheater playlistId="pl_python_001" studentId="student-alex-liu-2026" />
      );
    }

    expect(listDoubtThreads({ courseId: 'pl_python_001' })).toHaveLength(3);

    // Mount DoubtInbox and rerender 12 times + fire storage events
    const inbox = render(<DoubtInbox playlists={playlists} activeCourseId="pl_python_001" />);
    for (let i = 0; i < 12; i += 1) {
      window.dispatchEvent(new StorageEvent('storage', { key: 'cogniraai_doubt_threads' }));
      window.dispatchEvent(new CustomEvent('cognira:doubts-updated'));
      inbox.rerender(<DoubtInbox playlists={playlists} activeCourseId="pl_python_001" />);
    }

    expect(screen.getByRole('button', { name: /All \(3\)/i })).toBeInTheDocument();
    expect(listDoubtThreads({ courseId: 'pl_python_001' })).toHaveLength(3);
  });

  it('deduplicates queued doubt mutations by doubt.id in offlineSyncQueue and removes them on flush', async () => {
    enqueueOfflineMutation({
      type: 'doubt_message',
      payload: { id: 'dbt-fixed-1', text: 'Question A' },
    });
    enqueueOfflineMutation({
      type: 'doubt_message',
      payload: { id: 'dbt-fixed-1', text: 'Question A' },
    });

    expect(getOfflineQueue()).toHaveLength(1);

    let executedCount = 0;
    const res = await flushOfflineQueue({
      executor: async () => {
        executedCount += 1;
        return { ok: true };
      },
      backoffBaseMs: 0,
    });

    expect(res.flushed).toBe(1);
    expect(res.remaining).toBe(0);
    expect(executedCount).toBe(1);
    expect(getOfflineQueue()).toHaveLength(0);
  });
});
