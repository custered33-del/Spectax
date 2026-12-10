import { useEffect, useRef } from 'react';
import { loadYouTubeApi } from './loaders.js';

/**
 * YouTube via the official IFrame Player API.
 * feed  → chromeless, looping, controlled by Spectax (tap = mute toggle)
 * full  → native controls
 */
export default function YouTubePlayer({ video, active, muted, variant, onPlayState, onError, onEnded }) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const latest = useRef({});
  latest.current = { active, muted, onPlayState, onError, onEnded };

  const apply = () => {
    const p = playerRef.current;
    if (!readyRef.current || !p) return;
    try {
      latest.current.muted ? p.mute() : p.unMute();
      latest.current.active ? p.playVideo() : p.pauseVideo();
    } catch {
      /* player torn down mid-call */
    }
  };

  useEffect(() => {
    let cancelled = false;
    const mount = document.createElement('div');
    hostRef.current.appendChild(mount);
    const feed = variant === 'feed';

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        playerRef.current = new YT.Player(mount, {
          videoId: video.video_id,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: latest.current.active ? 1 : 0,
            mute: feed || latest.current.muted ? 1 : 0,
            controls: feed ? 0 : 1,
            playsinline: 1,
            rel: 0,
            iv_load_policy: 3,
            fs: feed ? 0 : 1,
            disablekb: feed ? 1 : 0,
            loop: feed ? 1 : 0,
            ...(feed ? { playlist: video.video_id } : {}),
            origin: window.location.origin,
            enablejsapi: 1,
          },
          events: {
            onReady: () => {
              readyRef.current = true;
              apply();
            },
            onStateChange: (e) => {
              if (e.data === 1) latest.current.onPlayState?.(true);
              if (e.data === 2) latest.current.onPlayState?.(false);
              if (e.data === 0) latest.current.onEnded?.();
            },
            onError: (e) => latest.current.onError?.(e.data), // 2, 5, 100, 101, 150
          },
        });
      })
      .catch(() => latest.current.onError?.('load'));

    return () => {
      cancelled = true;
      readyRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        /* noop */
      }
      playerRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = '';
    };
  }, [video.video_id, variant]);

  useEffect(apply, [active, muted]);

  return <div ref={hostRef} className="absolute inset-0 [&>iframe]:size-full [&>div]:size-full" />;
}
