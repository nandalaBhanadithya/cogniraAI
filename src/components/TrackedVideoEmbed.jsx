import React, { useEffect, useRef, useState } from 'react';

const scripts = new Map();
const sdk = {
  youtube: 'https://www.youtube.com/iframe_api',
  vimeo: 'https://player.vimeo.com/api/player.js',
  cloudflare: 'https://embed.cloudflarestream.com/embed/sdk.latest.js',
};

function loadPlayerSdk(provider) {
  const player = () => ({
    youtube: window.YT?.Player,
    vimeo: window.Vimeo?.Player,
    cloudflare: window.Stream,
  })[provider];
  if (player()) return Promise.resolve(player());
  if (!scripts.has(provider)) {
    const pending = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = sdk[provider];
      script.async = true;
      const finish = (error) => {
        clearInterval(poll);
        clearTimeout(timeout);
        if (error) {
          script.remove();
          reject(error);
        } else resolve(player());
      };
      const poll = setInterval(() => { if (player()) finish(); }, 50);
      const timeout = setTimeout(() => finish(new Error('Video player timed out')), 15000);
      script.onerror = () => finish(new Error('Video player failed to load'));
      document.head.append(script);
    }).catch((error) => {
      scripts.delete(provider);
      throw error;
    });
    scripts.set(provider, pending);
  }
  return scripts.get(provider);
}

export default function TrackedVideoEmbed({ embed, resumePosition, onSample, title, dragging, watchPercentage, trackingMessage, lockForwardSeek = false }) {
  const frame = useRef(null);
  const callbacks = useRef(null);
  callbacks.current = { resumePosition, onSample };
  const [trackingFailed, setTrackingFailed] = useState(false);
  const { embedUrl, provider } = embed;
  const supported = Object.hasOwn(sdk, provider);
  const url = new URL(embedUrl);
  if (provider === 'youtube') {
    url.searchParams.set('enablejsapi', '1');
    url.searchParams.set('origin', window.location.origin);
  }

  useEffect(() => {
    if (!supported) return undefined;
    let stopped = false;
    let player;
    let timer;
    let ready = false;
    let busy = false;
    let initialized = false;
    let previous;
    let maxAllowedTime = 0;
    const enforceSeek = provider === 'youtube' && lockForwardSeek;
    const frameElement = frame.current;
    loadPlayerSdk(provider).then((Player) => {
      if (stopped) return;
      if (provider === 'youtube') {
        player = new Player(frameElement, { events: {
          onReady: () => { ready = true; },
          onError: () => { if (!stopped) setTrackingFailed(true); },
        } });
      } else if (provider === 'vimeo') {
        player = new Player(frameElement);
        return player.ready().then(() => { ready = true; });
      } else {
        player = Player(frameElement);
        ready = true;
      }
    }).catch(() => { if (!stopped) setTrackingFailed(true); });

    const pauseWhenHidden = () => {
      if (!document.hidden || !ready) return;
      previous = undefined;
      if (provider === 'youtube') player.pauseVideo();
      else if (provider === 'vimeo') player.pause().catch(() => {});
      else player.pause();
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    timer = setInterval(async () => {
      if (!ready || busy || document.hidden) {
        if (document.hidden) previous = undefined;
        return;
      }
      busy = true;
      try {
        const duration = provider === 'cloudflare' ? player.duration : await player.getDuration();
        if (stopped || !Number.isFinite(duration) || duration <= 0) return;
        const position = provider === 'cloudflare' ? player.currentTime : await player.getCurrentTime();
        if (stopped || !Number.isFinite(position)) return;
        if (!initialized) {
          initialized = true;
          const saved = callbacks.current.resumePosition();
          if (saved > 0 && saved < duration) {
            if (provider === 'youtube') {
              maxAllowedTime = saved;
              player.seekTo(saved, true);
            }
            else if (provider === 'vimeo') await player.setCurrentTime(saved);
            else player.currentTime = saved;
            return;
          }
        }
        if (enforceSeek && position > maxAllowedTime + 1.5) {
          player.seekTo(maxAllowedTime, true);
          previous = undefined;
          return;
        }
        if (enforceSeek) maxAllowedTime = Math.max(maxAllowedTime, position);
        if (position === previous || (previous === undefined && position === 0)) return;
        const delta = position - previous;
        callbacks.current.onSample(position, duration, delta > 0 && delta <= 4 ? previous : null);
        previous = position;
      } catch {
        if (!stopped) setTrackingFailed(true);
      } finally {
        busy = false;
      }
    }, enforceSeek ? 500 : 1000);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', pauseWhenHidden);
      if (provider === 'youtube') player?.destroy?.();
      else if (provider === 'vimeo') player?.destroy?.().catch(() => {});
    };
  }, [embedUrl, provider, supported, lockForwardSeek]);

  return (
    <>
      <div className="relative w-full aspect-video overflow-hidden rounded-xl bg-black">
        <iframe
          ref={frame}
          src={url.href}
          title={title}
          data-testid={provider === 'gdrive' ? 'gdrive-cropped-iframe' : 'embed-video-iframe'}
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="autoplay; fullscreen"
          allowFullScreen
          className={`${provider === 'gdrive' ? 'w-full h-[calc(100%+52px)] -mt-[52px]' : 'w-full h-full'} border-0 ${dragging ? 'pointer-events-none' : ''}`}
        />
      </div>
      {supported && !trackingFailed && watchPercentage != null && (
        <p className="px-3 py-2 text-xs text-slate-300">Watched: {watchPercentage}%</p>
      )}
      {(!supported || trackingFailed) && (
        <p className="px-3 py-2 text-xs text-slate-300">
          {trackingMessage || 'Playback tracking and resume are unavailable for this embed. Use a supported video link to track learning progress.'}
        </p>
      )}
    </>
  );
}
