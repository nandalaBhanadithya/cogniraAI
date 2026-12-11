import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AdminCertificateSettings from '../AdminCertificateSettings';
import TrackedVideoEmbed from '../TrackedVideoEmbed';
import { getCertificateTemplateConfig } from '../../services/certificateService';
import { recordLessonVideoPlayback } from '../../services/playlistClient';

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('LMS playback and certificate editing', () => {
  it('restores an embedded position and records playback without crediting a seek jump', async () => {
    vi.useFakeTimers();
    let position = 0;
    const seekTo = vi.fn((seconds) => { position = seconds; });
    class Player {
      constructor(_, { events }) { events.onReady(); }
      getDuration() { return 100; }
      getCurrentTime() { return position; }
      seekTo = seekTo;
      destroy() {}
    }
    vi.stubGlobal('YT', { Player });
    const onSample = vi.fn();
    render(<TrackedVideoEmbed
      embed={{ provider: 'youtube', embedUrl: 'https://www.youtube.com/embed/abcdefghijk' }}
      resumePosition={() => 20}
      onSample={onSample}
      title="Lesson video"
    />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(seekTo).toHaveBeenCalledWith(20, true);
    position = 21;
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    position = 22;
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(onSample).toHaveBeenLastCalledWith(22, 100, 21);
    position = 84;
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(onSample).toHaveBeenLastCalledWith(84, 100, null);
  });

  it('snaps restricted YouTube playback back without saving the rejected jump', async () => {
    vi.useFakeTimers();
    let position = 0;
    const seekTo = vi.fn((seconds) => { position = seconds; });
    class Player {
      constructor(_, { events }) { events.onReady(); }
      getDuration() { return 100; }
      getCurrentTime() { return position; }
      seekTo = seekTo;
      destroy() {}
    }
    vi.stubGlobal('YT', { Player });
    const onSample = vi.fn();
    render(<TrackedVideoEmbed
      embed={{ provider: 'youtube', embedUrl: 'https://www.youtube.com/embed/abcdefghijk' }}
      resumePosition={() => 20}
      onSample={onSample}
      title="Restricted lesson"
      lockForwardSeek
    />);
    const sample = () => act(async () => { await vi.advanceTimersByTimeAsync(500); });
    await sample();
    position = 21;
    await sample();
    position = 12;
    await sample();
    expect(onSample).toHaveBeenLastCalledWith(12, 100, null);
    position = 84;
    await sample();
    expect(seekTo).toHaveBeenLastCalledWith(21, true);
    expect(onSample.mock.calls.some(([time]) => time === 84)).toBe(false);
  });

  it('retains earned coverage when the latest playback position moves backward', async () => {
    const lesson = { studentId: 'test-learner', itemId: 'test-lesson', duration: 100 };
    const watched = await recordLessonVideoPlayback({ ...lesson, currentTime: 32, watchedFrom: 29 });
    const rewound = await recordLessonVideoPlayback({ ...lesson, currentTime: 10, watchedFrom: null });
    expect(watched.progress.watched_buckets).toEqual([5, 6]);
    expect(rewound.progress.watched_buckets).toEqual([5, 6]);
    expect(rewound.progress.last_position_seconds).toBe(10);
  });

  it('previews wording edits, discards canceled changes, and persists saved wording', () => {
    render(<AdminCertificateSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Template' }));
    fireEvent.change(screen.getByLabelText('Certificate title'), { target: { value: 'Course Credential' } });
    expect(screen.getByRole('heading', { name: 'Course Credential' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(getCertificateTemplateConfig().copy.title).toBe('Certificate of Completion');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Template' }));
    fireEvent.change(screen.getByLabelText('Certificate title'), { target: { value: 'Course Credential' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Template' }));
    expect(getCertificateTemplateConfig().copy.title).toBe('Course Credential');
  });

  it('inserts dynamic tokens and switches the shared renderer between sample values and tokens', () => {
    render(<AdminCertificateSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Template' }));
    const title = screen.getByLabelText('Certificate title');
    fireEvent.change(title, { target: { value: 'Completed ' } });
    fireEvent.focus(title);
    title.setSelectionRange(title.value.length, title.value.length);
    fireEvent.click(screen.getByRole('button', { name: '{{course_title}}' }));
    expect(title.value).toBe('Completed {{course_title}}');
    expect(screen.getByRole('heading', { name: 'Completed Data Structures & Algorithms' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Preview'), { target: { value: 'tokens' } });
    expect(screen.getByRole('heading', { name: 'Completed {{course_title}}' })).toBeTruthy();
  });
});
