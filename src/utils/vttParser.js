// src/utils/vttParser.js

/**
 * Parse WebVTT/SRT timestamp (HH:MM:SS.mmm or MM:SS.mmm) into seconds.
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
 * Format seconds into MM:SS display timestamp (e.g. "04:18").
 */
export function formatDisplayTime(totalSeconds = 0) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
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
 * Zero-dependency WebVTT cue parser.
 * Returns [{ id, startSeconds, endSeconds, displayTime, text }].
 * Falls back to transcriptSegments if subtitlesVtt is empty.
 */
export function parseVttToCues(subtitlesVtt = '', transcriptSegments = []) {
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

  return cues;
}
