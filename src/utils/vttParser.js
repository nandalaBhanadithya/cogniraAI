// src/utils/vttParser.js

/**
 * Parse WebVTT/SRT timestamp (HH:MM:SS.mmm, MM:SS.mmm, single-digit H:MM:SS.mmm / M:SS.mmm,
 * or comma-separated SRT 00:02:15,400) into seconds.
 */
export function parseVttTimestamp(raw = '00:00:00.000') {
  const cleaned = String(raw || '')
    .trim()
    .replace(',', '.');
  const parts = cleaned.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

/**
 * Format seconds into MM:SS (or HH:MM:SS if >= 3600s).
 */
export function formatDisplayTime(totalSeconds = 0) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function stripVttTags(text = '') {
  return String(text || '')
    .replace(/<v[^>]*>/gi, '')
    .replace(/<\/?(?:v|b|i|u|c|ruby|rt|lang)[^>]*>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fallback for legacy un-timestamped transcriptText: splits into sentence cues
 * and assigns proportional timestamps across durationSeconds.
 */
export function synthesizeTimedCuesFromText(transcriptText = '', durationSeconds = 600) {
  const clean = stripVttTags(transcriptText);
  if (!clean) return [];
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const parts = sentences.length > 0 ? sentences : [clean];
  const totalDur = Math.max(parts.length * 10, Number(durationSeconds) || 600);
  const step = totalDur / parts.length;

  return parts.map((text, idx) => {
    const startSeconds = Math.round(idx * step * 10) / 10;
    const endSeconds = Math.round((idx + 1) * step * 10) / 10;
    return {
      id: `cue-${idx + 1}`,
      startSeconds,
      endSeconds,
      displayTime: formatDisplayTime(startSeconds),
      text,
    };
  });
}

/**
 * Hardened WebVTT & SRT cue parser.
 * Supports HH:MM:SS.mmm, MM:SS.mmm, single-digit hours/minutes, and comma-separated SRT timestamps.
 * Returns [{ id, startSeconds, endSeconds, displayTime, text }].
 */
export function parseVttToCues(
  subtitlesVtt = '',
  transcriptSegments = [],
  fallbackTranscriptText = '',
  durationSeconds = 600
) {
  const raw = String(subtitlesVtt || '').replace(/\r\n/g, '\n').trim();
  const cues = [];

  if (raw) {
    const blocks = raw.split(/\n{2,}/);
    for (const block of blocks) {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) continue;
      if (/^WEBVTT/i.test(lines[0]) || /^NOTE/i.test(lines[0])) continue;

      const arrowIdx = lines.findIndex((l) => l.includes('-->'));
      if (arrowIdx === -1) continue;

      const timeLine = lines[arrowIdx];
      const [startRaw, endAndSettingsRaw] = timeLine.split('-->').map((s) => s.trim());
      if (!startRaw || !endAndSettingsRaw) continue;

      // Strip WebVTT cue settings like align:start position:0%
      const endRaw = endAndSettingsRaw.split(/\s+/)[0];
      const startSeconds = parseVttTimestamp(startRaw);
      const endSeconds = Math.max(startSeconds, parseVttTimestamp(endRaw));
      const text = stripVttTags(lines.slice(arrowIdx + 1).join(' '));
      if (!text) continue;

      cues.push({
        id: `cue-${cues.length + 1}`,
        startSeconds,
        endSeconds,
        displayTime: formatDisplayTime(startSeconds),
        text,
      });
    }
  }

  if (cues.length === 0 && Array.isArray(transcriptSegments) && transcriptSegments.length > 0) {
    transcriptSegments.forEach((seg, idx) => {
      const startSeconds = Math.max(0, Number(seg.start ?? seg.startSeconds ?? idx * 15) || 0);
      const endSeconds = Math.max(
        startSeconds + 1,
        Number(seg.end ?? seg.endSeconds ?? startSeconds + 12) || startSeconds + 12
      );
      const text = stripVttTags(seg.text || '');
      if (text) {
        cues.push({
          id: `cue-${idx + 1}`,
          startSeconds,
          endSeconds,
          displayTime: formatDisplayTime(startSeconds),
          text,
        });
      }
    });
  }

  if (cues.length === 0 && fallbackTranscriptText) {
    return synthesizeTimedCuesFromText(fallbackTranscriptText, durationSeconds);
  }

  return cues;
}
