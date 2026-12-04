// src/utils/videoLinkResolver.js
// Smart Video Link Analyzer: Provider detection, Drive/Dropbox embed conversion, and YouTube metadata

export const PRIVATE_LINK_WARNING =
  "Verify link sharing is set to 'Anyone with the link can view' so enrolled students can play this video.";

export function cleanVideoTitleFromFilename(filename = '') {
  const base = String(filename || '')
    .replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return '';
  return base.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatFileSize(bytes = 0) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024 * 1024) return `${(b / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

export function formatDurationSeconds(totalSeconds = 0) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (!s) return '00:00';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function resolveVideoLink(rawUrl = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      provider: 'none',
      providerLabel: 'None',
      embedType: 'none',
      playbackUrl: '',
      embedUrl: '',
      thumbnailUrl: '',
      videoId: '',
      requiresPublicSharingCheck: false,
      warning: '',
    };
  }

  let parsedUrl = null;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    if (!/^blob:|^data:/i.test(trimmed)) {
      return {
        valid: false,
        provider: 'none',
        providerLabel: 'Invalid URL',
        embedType: 'none',
        playbackUrl: '',
        embedUrl: '',
        thumbnailUrl: '',
        videoId: '',
        requiresPublicSharingCheck: false,
        warning: '',
      };
    }
  }

  if (parsedUrl && !['http:', 'https:', 'blob:', 'data:'].includes(parsedUrl.protocol)) {
    return {
      valid: false,
      provider: 'none',
      providerLabel: 'Unsupported Protocol',
      embedType: 'none',
      playbackUrl: '',
      embedUrl: '',
      thumbnailUrl: '',
      videoId: '',
      requiresPublicSharingCheck: false,
      warning: '',
    };
  }

  // 1. Google Drive (/file/d/<ID>/view or /open?id=<ID> or /uc?id=<ID>)
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  const driveParamMatch = trimmed.match(
    /drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/i
  );
  const driveId = driveFileMatch?.[1] || driveParamMatch?.[1] || '';
  if (driveId) {
    const embedUrl = `https://drive.google.com/file/d/${driveId}/preview`;
    return {
      valid: true,
      provider: 'gdrive',
      providerLabel: 'Google Drive',
      embedType: 'iframe',
      playbackUrl: embedUrl,
      embedUrl,
      thumbnailUrl: `https://drive.google.com/thumbnail?id=${driveId}&sz=w640`,
      videoId: driveId,
      requiresPublicSharingCheck: true,
      warning: PRIVATE_LINK_WARNING,
    };
  }

  // 2. YouTube (watch?v=, youtu.be/, embed/, shorts/)
  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/i
  );
  if (ytMatch?.[1]) {
    const ytId = ytMatch[1];
    const embedUrl = `https://www.youtube.com/embed/${ytId}`;
    return {
      valid: true,
      provider: 'youtube',
      providerLabel: 'YouTube',
      embedType: 'iframe',
      playbackUrl: embedUrl,
      embedUrl,
      thumbnailUrl: `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`,
      videoId: ytId,
      requiresPublicSharingCheck: false,
      warning: '',
    };
  }

  // 3. Vimeo
  const vimeoMatch = trimmed.match(/(?:player\.)?vimeo\.com\/(?:video\/)?(\d+)/i);
  if (vimeoMatch?.[1]) {
    const vimeoId = vimeoMatch[1];
    const embedUrl = `https://player.vimeo.com/video/${vimeoId}`;
    return {
      valid: true,
      provider: 'vimeo',
      providerLabel: 'Vimeo',
      embedType: 'iframe',
      playbackUrl: embedUrl,
      embedUrl,
      thumbnailUrl: '',
      videoId: vimeoId,
      requiresPublicSharingCheck: false,
      warning: '',
    };
  }

  // 4. Dropbox (?dl=0 -> ?raw=1)
  if (/dropbox\.com/i.test(trimmed)) {
    let playbackUrl = trimmed;
    if (/[?&]dl=0\b/i.test(playbackUrl)) {
      playbackUrl = playbackUrl.replace(/([?&])dl=0\b/i, '$1raw=1');
    } else if (!/[?&]raw=1\b/i.test(playbackUrl)) {
      playbackUrl += (playbackUrl.includes('?') ? '&' : '?') + 'raw=1';
    }
    return {
      valid: true,
      provider: 'dropbox',
      providerLabel: 'Dropbox',
      embedType: 'video',
      playbackUrl,
      embedUrl: playbackUrl,
      thumbnailUrl: '',
      videoId: '',
      requiresPublicSharingCheck: true,
      warning: PRIVATE_LINK_WARNING,
    };
  }

  // 5. OneDrive / SharePoint
  if (/onedrive\.live\.com|1drv\.ms|sharepoint\.com/i.test(trimmed)) {
    const embedUrl = trimmed.replace('/redir?', '/embed?');
    return {
      valid: true,
      provider: 'onedrive',
      providerLabel: 'OneDrive',
      embedType: 'iframe',
      playbackUrl: embedUrl,
      embedUrl,
      thumbnailUrl: '',
      videoId: '',
      requiresPublicSharingCheck: true,
      warning: PRIVATE_LINK_WARNING,
    };
  }

  // 6. Cloudflare Stream
  if (/cloudflarestream\.com|videodelivery\.net/i.test(trimmed)) {
    return {
      valid: true,
      provider: 'cloudflare',
      providerLabel: 'Cloudflare Stream',
      embedType: 'iframe',
      playbackUrl: trimmed,
      embedUrl: trimmed,
      thumbnailUrl: '',
      videoId: '',
      requiresPublicSharingCheck: false,
      warning: '',
    };
  }

  // 7. AWS S3
  if (/amazonaws\.com/i.test(trimmed)) {
    return {
      valid: true,
      provider: 's3',
      providerLabel: 'AWS S3',
      embedType: 'video',
      playbackUrl: trimmed,
      embedUrl: trimmed,
      thumbnailUrl: '',
      videoId: '',
      requiresPublicSharingCheck: false,
      warning: '',
    };
  }

  // 8. Direct Video (MP4/WebM/Blob/etc.)
  return {
    valid: true,
    provider: 'direct',
    providerLabel: 'Direct Video (MP4/WebM)',
    embedType: 'video',
    playbackUrl: trimmed,
    embedUrl: trimmed,
    thumbnailUrl: '',
    videoId: '',
    requiresPublicSharingCheck: false,
    warning: '',
  };
}

export async function fetchLinkMetadata(rawUrl, resolved = null) {
  const info = resolved || resolveVideoLink(rawUrl);
  if (!info.valid) return { title: '', thumbnailUrl: '', reachable: false };

  let title = '';
  let thumbnailUrl = info.thumbnailUrl || '';

  if (info.provider === 'youtube' && info.videoId && typeof fetch === 'function') {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${info.videoId}`
      )}&format=json`;
      const res = await fetch(oembedUrl);
      if (res.ok) {
        const data = await res.json();
        if (data?.title) title = String(data.title).trim();
        if (data?.thumbnail_url) thumbnailUrl = String(data.thumbnail_url);
      }
    } catch {
      // Graceful fallback — YouTube thumbnail still works
    }
  }

  // Non-blocking reachability check (handles cross-origin no-cors gracefully)
  if (typeof fetch === 'function' && /^https?:\/\//i.test(info.playbackUrl)) {
    try {
      await fetch(info.playbackUrl, { method: 'HEAD', mode: 'no-cors' });
    } catch {
      // Do not fail on CORS-opaque or offline environments
    }
  }

  return { title, thumbnailUrl, reachable: true };
}
