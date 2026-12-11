// src/components/__tests__/IngestionTranscriptAndTheaterNotepad.test.jsx
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

import {
  stripBoilerplateText,
  validateDocumentTopicOnce,
  validateCourseworkFile,
} from '../../services/aiClient';
import { segmentsToVtt, srtToVtt } from '../../services/transcriptionService';
import { parseVttToCues } from '../../utils/vttParser';
import {
  createPlaylist,
  createMainModule,
  addPlaylistItem,
  updateLectureItem,
  assignPlaylistToStudents,
  generateLectureMcqBank,
} from '../../services/playlistClient';
import PlaylistTheater from '../PlaylistTheater';

describe('Multi-Page PDF Guardrails, WebVTT Transcription, Interactive Transcript & Fullscreen Notepad', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('strips GoalKicker disclaimers & TOC dot-leaders before educational validation and accepts .docx', () => {
    const rawDisclaimerText = `
      GoalKicker.com - HTML5 Notes for Professionals
      Free Programming Books Disclaimer
      This is an unofficial free book created for educational purposes.
      Copyright 2024 GoalKicker.com
      Chapter 1: Getting Started with HTML5 ....................... 1
      Chapter 2: Semantic Elements ............................... 14
      HTML5 introduces semantic elements like <article>, <section>, and <nav> for structured web documents.
    `.repeat(5);

    const stripped = stripBoilerplateText(rawDisclaimerText);
    expect(stripped).not.toContain('GoalKicker.com');
    expect(stripped).not.toContain('Free Programming Books Disclaimer');
    expect(stripped).toContain('HTML5 introduces semantic elements');

    const check = validateDocumentTopicOnce({
      title: 'HTML5NotesForProfessionals.pdf',
      extractedText: rawDisclaimerText,
    });
    expect(check.valid).toBe(true);

    const docxFile = new File(['dummy'], 'Lecture_Notes.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    expect(validateCourseworkFile(docxFile).valid).toBe(true);
  });

  it('formats WebVTT & converts SRT, parses cues, mounts <track>, seeks on click, and highlights active cue on timeupdate', async () => {
    const built = segmentsToVtt([
      { start: 0, end: 15, text: 'Welcome to distributed consensus' },
      { start: 258, end: 275, text: 'Raft elects a single leader per term' },
    ]);
    expect(built.subtitlesVtt).toContain('WEBVTT');
    expect(built.subtitlesVtt).toContain('00:04:18.000 --> 00:04:35.000');

    const srt = `1\n00:01:02,500 --> 00:01:08,200\n<b>Heartbeat</b> RPCs prevent split votes.\n`;
    const converted = srtToVtt(srt);
    expect(converted.subtitlesVtt).toContain('00:01:02.500 --> 00:01:08.200');
    const cues = parseVttToCues(converted.subtitlesVtt);
    expect(cues[0].displayTime).toBe('01:02');
    expect(cues[0].text).toBe('Heartbeat RPCs prevent split votes.');

    // Create lecture with direct MP4 + subtitlesVtt + 0 PDFs -> generate MCQs from transcript
    const { playlist } = await createPlaylist({
      title: 'Distributed Systems',
      description: 'Consensus & Replication',
      userRole: 'teacher',
    });
    const { module: mod } = await createMainModule({
      playlistId: playlist.id,
      title: 'Consensus',
      number: '1',
      userRole: 'teacher',
    });
    const { item } = await addPlaylistItem({
      playlistId: playlist.id,
      moduleId: mod.id,
      code: '1.1',
      title: 'Raft Consensus',
      videoUrl: 'https://cdn.example.com/raft.mp4',
      userRole: 'teacher',
    });
    await updateLectureItem({
      itemId: item.id,
      transcriptText: built.transcriptText,
      subtitlesVtt: built.subtitlesVtt,
      transcriptSegments: built.transcriptSegments,
      transcriptionStatus: 'ready',
      userRole: 'teacher',
    });
    await assignPlaylistToStudents({
      playlistId: playlist.id,
      studentIds: ['usr-student-alex'],
      userRole: 'teacher',
    });

    const mcqRes = await generateLectureMcqBank({ itemId: item.id, userRole: 'teacher' });
    expect(mcqRes.ok).toBe(true);
    expect(mcqRes.count).toBeGreaterThanOrEqual(18);

    // Mock URL.createObjectURL in jsdom
    const origCreateObjectUrl = URL.createObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-vtt-url');

    render(
      <PlaylistTheater
        playlistId={playlist.id}
        studentId="usr-student-alex"
        onBackToDashboard={vi.fn()}
      />
    );

    // Native <track> mounted on <video>
    const trackEl = document.querySelector('track[kind="subtitles"]');
    expect(trackEl).toBeInTheDocument();
    expect(trackEl).toHaveAttribute('src', 'blob:mock-vtt-url');

    // Switch to Transcript tab
    fireEvent.click(screen.getByRole('button', { name: 'Transcript' }));
    const cue2Btn = screen.getByText('Raft elects a single leader per term');
    fireEvent.click(cue2Btn);

    const videoEl = document.querySelector('video');
    expect(videoEl.currentTime).toBe(0);
    expect(screen.getByText(/Playback seeking is locked for students/i)).toBeInTheDocument();

    // Simulate timeupdate at 260s -> cue-2 becomes active
    fireEvent.timeUpdate(videoEl, { target: { currentTime: 260 } });
    expect(screen.getByTestId('transcript-cue-cue-2')).toHaveAttribute('data-active', 'true');

    // Collapse sidebar in Theater Full-Width mode -> persistent Notes pill + FloatingNotepad stay mounted
    fireEvent.click(screen.getByRole('button', { name: 'Focus Mode' }));
    expect(screen.getByTestId('persistent-notes-pill')).toBeInTheDocument();
    expect(screen.getByTestId('floating-notepad-panel')).toBeInTheDocument();

    URL.createObjectURL = origCreateObjectUrl;
  });
});
