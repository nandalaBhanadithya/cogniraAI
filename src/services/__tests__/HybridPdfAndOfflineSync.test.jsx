// src/services/__tests__/HybridPdfAndOfflineSync.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

import {
  getOrFetchPdfBinary,
  getPdfBinaryFromVault,
  saveQuizAttempt,
} from '../dbClient';
import { saveLectureNote } from '../theaterSync';
import {
  getOfflineQueue,
  flushOfflineQueue,
  resetOfflineSyncQueueForTests,
  initOfflineSyncListeners,
} from '../offlineSyncQueue';
import PDFReferenceReader from '../../components/student/PDFReferenceReader';
import Navbar from '../../components/Navbar';

const origOnLineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

function setNavigatorOnline(val) {
  Object.defineProperty(Navigator.prototype, 'onLine', {
    configurable: true,
    get: () => val,
  });
}

beforeEach(() => {
  localStorage.clear();
  resetOfflineSyncQueueForTests();
  setNavigatorOnline(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (origOnLineDescriptor) {
    Object.defineProperty(Navigator.prototype, 'onLine', origOnLineDescriptor);
  }
});

describe('Hybrid Cloud-Backed PDF Vault & Reader', () => {
  it('fetches from pdfUrl on cache miss, caches ArrayBuffer in IndexedDB, and renders PDFReferenceReader', async () => {
    const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      arrayBuffer: async () => pdfBytes.buffer,
    });

    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-cloud-pdf');
    URL.revokeObjectURL = vi.fn();

    const pdfId = 'pdf-cloud-miss-1';
    expect(await getPdfBinaryFromVault(pdfId)).toBeNull();

    render(
      <PDFReferenceReader
        pdfId={pdfId}
        title="Cloud Architecture Handbook"
        pdfUrl="https://cdn.cognira.ai/course-pdfs/pdf-cloud-miss-1.pdf"
        totalPages={12}
      />
    );

    const countPdfDownloads = () =>
      fetchSpy.mock.calls.filter(
        ([url]) => url === 'https://cdn.cognira.ai/course-pdfs/pdf-cloud-miss-1.pdf'
      ).length;

    await waitFor(() => {
      expect(screen.getByTestId('pdf-binary-viewer')).toBeInTheDocument();
    });
    expect(countPdfDownloads()).toBe(1);

    // Subsequent read hits local IndexedDB without another PDF fetch
    const cached = await getOrFetchPdfBinary(
      pdfId,
      'https://cdn.cognira.ai/course-pdfs/pdf-cloud-miss-1.pdf'
    );
    expect(cached.source).toBe('indexeddb');
    expect(cached.record.arrayBuffer).toBeTruthy();
    expect(countPdfDownloads()).toBe(1);

    URL.createObjectURL = origCreateObjectUrl;
    URL.revokeObjectURL = origRevokeObjectUrl;
  });
});

describe('Offline-First Sync Queue & Navbar Sync Pill', () => {
  it('deduplicates and queues offline quiz_attempts and notes, shows Offline pill, and flushes FIFO on online', async () => {
    setNavigatorOnline(false);

    // 1. Offline quiz attempt + 2 note saves for same { userId, courseId, lectureId }
    await saveQuizAttempt({
      studentId: 'stu-off-1',
      quizId: 'quiz-off-1',
      scorePct: 85,
      answersTelemetry: {},
    });

    await saveLectureNote({
      userId: 'stu-off-1',
      courseId: 'c-off-1',
      lectureId: 'lec-off-1',
      title: 'Draft 1',
      content: 'First note text',
    });

    await saveLectureNote({
      userId: 'stu-off-1',
      courseId: 'c-off-1',
      lectureId: 'lec-off-1',
      title: 'Draft 2',
      content: 'Updated note text',
    });

    const queue = getOfflineQueue();
    // Deduplicated: 1 quiz_attempt + 1 lecture_note = 2 items
    expect(queue).toHaveLength(2);
    expect(queue[0].type).toBe('quiz_attempt');
    expect(queue[1].type).toBe('lecture_note');
    expect(queue[1].payload.content).toBe('Updated note text');

    render(<Navbar currentRole="student" user={{ sub: 'stu-off-1', name: 'Alex', role: 'student' }} />);
    expect(screen.queryByText(/Offline • Queued/i)).not.toBeInTheDocument();
    expect(screen.getByTestId('navbar-offline-icon')).toBeInTheDocument();

    // 2. Come back online and fire window 'online' event
    setNavigatorOnline(true);
    const replayedTypes = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, opts) => {
      const body = JSON.parse(opts.body);
      replayedTypes.push(body.action);
      return { ok: true, json: async () => ({ ok: true }) };
    });

    const cleanupListeners = initOfflineSyncListeners();
    window.dispatchEvent(new Event('online'));

    await waitFor(() => {
      expect(getOfflineQueue()).toHaveLength(0);
    });
    expect(replayedTypes).toEqual(['save_attempt', 'save_lecture_note']);
    expect(screen.queryByTestId('navbar-offline-icon')).not.toBeInTheDocument();

    cleanupListeners();
    // Explicit flush check on empty queue is a no-op
    const emptyFlush = await flushOfflineQueue({ backoffBaseMs: 0 });
    expect(emptyFlush.remaining).toBe(0);
  });
});
