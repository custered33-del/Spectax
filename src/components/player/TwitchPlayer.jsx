import { useEffect, useId, useRef } from 'react';
import { loadTwitchApi } from './loaders.js';
import { parseTwitchId } from '../../lib/platforms.js';

/**
 * Twitch streams + VODs via the interactive Embed Player (Twitch.Player);
 * clips via the official clips iframe. Twitch requires `parent` = this host.
 */
export default function TwitchPlayer({ video, active, muted, onPlayState, onError, onEnded }) {
  const { kind, value } = parseTwitchId(video.video_id);
  const id = `twitch-${useId().replace(/:/g, '')}`;
  const playerRef = useRef(null);
  const readyRef = useRef(false);
  const latest = useRef({});
  latest.current = { active, muted, onPlayState, onError, onEnded };
  const parent = window.location.hostname;

  const apply = () => {
    const p = playerRef.current;
    if (!readyRef.current || !p) return;
    try {
      p.setMuted(latest.current.muted);
      latest.current.active ? p.play() : p.pause();
    } catch {
      /* noop */
    }
  };

  useEffect(() => {
    if (kind === 'clip') return undefined;
    let cancelled = false;
    loadTwitchApi()
      .then((Twitch) => {
        if (cancelled || !document.getElementById(id)) return;
        const p = new Twitch.Player(id, {
          width: '100%',
          height: '100%',
          parent: [parent],
          autoplay: latest.current.active,
          muted: latest.current.muted,
          ...(kind === 'video' ? { video: value } : { channel: value }),
        });
        playerRef.current = p;
        p.addEventListener(Twitch.Player.READY, () => {
          readyRef.current = true;
          apply();
        });
        p.addEventListener(Twitch.Player.PLAYING, () => latest.current.onPlayState?.(true));
        p.addEventListener(Twitch.Player.PAUSE, () => latest.current.onPlayState?.(false));
        p.addEventListener(Twitch.Player.ENDED, () => latest.current.onEnded?.());
      })
      .catch(() => latest.current.onError?.('load'));
    return () => {
      cancelled = true;
      readyRef.current = false;
      playerRef.current = null;
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    };
  }, [kind, value, id, parent]);

  useEffect(apply, [active, muted]);

  if (kind === 'clip') {
    const src = `https://clips.twitch.tv/embed?clip=${encodeURIComponent(value)}&parent=${parent}&autoplay=${active}&muted=${muted}`;
    return (
      <iframe
        title={video.title || 'Twitch clip'}
        src={src}
        className="absolute inset-0 size-full"
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
      />
    );
  }
  return <div id={id} className="absolute inset-0 [&>iframe]:size-full" />;
}
