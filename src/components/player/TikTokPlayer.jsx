import { useEffect, useRef, useState } from 'react';

/**
 * TikTok via the official Embed Player (tiktok.com/player/v1/{id}).
 * Control goes over postMessage ({ 'x-tiktok-player': true, type, value });
 * the player reports onPlayerReady / onStateChange / onPlayerError back.
 */
const ORIGIN = 'https://www.tiktok.com';

const FEED_PARAMS = {
  autoplay: 1, loop: 1, controls: 0, progress_bar: 0, play_button: 1, volume_control: 0,
  fullscreen_button: 0, timestamp: 0, music_info: 0, description: 0, rel: 0,
  native_context_menu: 0, closed_caption: 0,
};
const FULL_PARAMS = {
  autoplay: 1, loop: 1, controls: 1, progress_bar: 1, play_button: 1, volume_control: 1,
  fullscreen_button: 1, timestamp: 1, music_info: 1, description: 1, rel: 0,
};

export default function TikTokPlayer({ video, active, muted, variant, onPlayState, onError, onStall }) {
  const frameRef = useRef(null);
  const [ready, setReady] = useState(false);
  const latest = useRef({});
  latest.current = { active, muted, onPlayState, onError, onStall };

  const send = (type, value) => {
    frameRef.current?.contentWindow?.postMessage({ 'x-tiktok-player': true, type, value }, ORIGIN);
  };

  const stallTimer = useRef(null);

  useEffect(() => {
    setReady(false);
    const onMessage = (e) => {
      if (e.origin !== ORIGIN || e.source !== frameRef.current?.contentWindow) return;
      let data = e.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data?.['x-tiktok-player']) return;
      clearTimeout(stallTimer.current); // the player is alive
      if (data.type === 'onPlayerReady') setReady(true);
      if (data.type === 'onStateChange') {
        if (data.value === 1) latest.current.onPlayState?.(true);
        if (data.value === 2) latest.current.onPlayState?.(false);
      }
      if (data.type === 'onPlayerError') latest.current.onError?.(data.value ?? 'tiktok');
    };
    window.addEventListener('message', onMessage);
    // If the player never says hello (blocked / API change), let the parent offer a fallback.
    stallTimer.current = setTimeout(() => latest.current.onStall?.(), 9000);
    return () => {
      clearTimeout(stallTimer.current);
      window.removeEventListener('message', onMessage);
    };
  }, [video.video_id]);

  useEffect(() => {
    if (!ready) return;
    send(muted ? 'mute' : 'unMute');
    send(active ? 'play' : 'pause');
  }, [ready, active, muted]);

  const params = new URLSearchParams(variant === 'feed' ? FEED_PARAMS : FULL_PARAMS);
  return (
    <iframe
      ref={frameRef}
      title={video.title || 'TikTok video'}
      src={`${ORIGIN}/player/v1/${video.video_id}?${params}`}
      className="absolute inset-0 size-full border-0"
      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
      allowFullScreen
    />
  );
}
