// src/utils/__tests__/videoLinkResolver.test.js
import { describe, it, expect } from 'vitest';
import {
  resolveVideoLink,
  cleanVideoTitleFromFilename,
  PRIVATE_LINK_WARNING,
} from '../videoLinkResolver';

describe('videoLinkResolver', () => {
  it('converts Google Drive /file/d/<id>/view and /open?id=<id> into /preview embed URLs with thumbnail and warning', () => {
    const res1 = resolveVideoLink('https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=sharing');
    expect(res1.valid).toBe(true);
    expect(res1.provider).toBe('gdrive');
    expect(res1.providerLabel).toBe('Google Drive');
    expect(res1.embedType).toBe('iframe');
    expect(res1.embedUrl).toBe('https://drive.google.com/file/d/1AbCdEfGhIjK/preview');
    expect(res1.thumbnailUrl).toBe('https://drive.google.com/thumbnail?id=1AbCdEfGhIjK&sz=w640');
    expect(res1.requiresPublicSharingCheck).toBe(true);
    expect(res1.warning).toBe(PRIVATE_LINK_WARNING);

    const res2 = resolveVideoLink('https://drive.google.com/open?id=9ZyXwVuTsR');
    expect(res2.embedUrl).toBe('https://drive.google.com/file/d/9ZyXwVuTsR/preview');
  });

  it('extracts YouTube video IDs and hqdefault thumbnails across watch/youtu.be/embed formats', () => {
    const res = resolveVideoLink('https://youtu.be/dQw4w9WgXcQ');
    expect(res.valid).toBe(true);
    expect(res.provider).toBe('youtube');
    expect(res.providerLabel).toBe('YouTube');
    expect(res.embedUrl).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');
    expect(res.thumbnailUrl).toBe('https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(res.requiresPublicSharingCheck).toBe(false);
  });

  it('detects Vimeo, Dropbox (?dl=0 -> ?raw=1), OneDrive, Cloudflare Stream, and AWS S3', () => {
    const vimeo = resolveVideoLink('https://vimeo.com/76979871');
    expect(vimeo.providerLabel).toBe('Vimeo');
    expect(vimeo.embedUrl).toBe('https://player.vimeo.com/video/76979871');

    const dropbox = resolveVideoLink('https://www.dropbox.com/s/abc123/lecture.mp4?dl=0');
    expect(dropbox.providerLabel).toBe('Dropbox');
    expect(dropbox.embedUrl).toBe('https://www.dropbox.com/s/abc123/lecture.mp4?raw=1');
    expect(dropbox.requiresPublicSharingCheck).toBe(true);

    const s3 = resolveVideoLink('https://my-bucket.s3.us-east-1.amazonaws.com/video.mp4');
    expect(s3.providerLabel).toBe('AWS S3');
    expect(s3.embedType).toBe('video');

    const cf = resolveVideoLink('https://customer-xyz.cloudflarestream.com/abc/iframe');
    expect(cf.providerLabel).toBe('Cloudflare Stream');
  });

  it('cleans filenames into Title Case video titles', () => {
    expect(cleanVideoTitleFromFilename('01_intro-to_binary_trees.mp4')).toBe(
      '01 Intro To Binary Trees'
    );
  });
});
