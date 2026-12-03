// src/utils/__tests__/vttParser.test.js
import { describe, it, expect } from 'vitest';
import { parseVttToCues, formatDisplayTime } from '../vttParser';
import { srtToVtt, ensureTimedTranscript } from '../../services/transcriptionService';

describe('Hardened WebVTT & SRT Timestamp Parser', () => {
  it('parses MM:SS.mmm, HH:MM:SS.mmm, single-digit timestamps, and comma-separated SRT timestamps', () => {
    const vtt = `WEBVTT

02:15.400 --> 02:30.000
Whisper short MM:SS cue.

00:04:18.500 --> 00:04:30.000
Full HH:MM:SS cue.

1:05:09.250 --> 1:05:20.000
Single-digit hour cue.
`;

    const cues = parseVttToCues(vtt);
    expect(cues).toHaveLength(3);
    expect(cues[0].startSeconds).toBeCloseTo(135.4, 2);
    expect(cues[0].displayTime).toBe('02:15');
    expect(cues[1].startSeconds).toBeCloseTo(258.5, 2);
    expect(cues[1].displayTime).toBe('04:18');
    expect(cues[2].startSeconds).toBeCloseTo(3909.25, 2);
    expect(cues[2].displayTime).toBe('01:05:09');
    expect(formatDisplayTime(3661)).toBe('01:01:01');

    const srt = `1
00:02:15,400 --> 00:02:25,000
Comma-based SRT cue.

2
2:15,400 --> 2:20,000
Short single-digit SRT cue.
`;
    const converted = srtToVtt(srt);
    expect(converted.transcriptSegments).toHaveLength(2);
    expect(converted.transcriptSegments[0].start).toBeCloseTo(135.4, 2);
    expect(converted.transcriptSegments[1].start).toBeCloseTo(135.4, 2);
  });

  it('synthesizes proportional timed cues for legacy un-timed transcriptText', () => {
    const res = ensureTimedTranscript({
      transcriptText: 'First sentence about graphs. Second sentence about shortest paths.',
      durationSeconds: 120,
    });
    expect(res.transcriptSegments).toHaveLength(2);
    expect(res.transcriptSegments[0].start).toBe(0);
    expect(res.transcriptSegments[1].start).toBe(60);
    expect(res.subtitlesVtt).toContain('00:01:00.000');
  });
});
