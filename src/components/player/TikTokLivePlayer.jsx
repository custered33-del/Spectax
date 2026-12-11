import { useEffect, useRef, useState } from 'react';
import Thumb from '../Thumb.jsx';
import { PlayIcon, SoundOffIcon, SoundOnIcon } from '../icons.jsx';

const START_MS = 20000; // nothing on screen by then: say so instead of spinning forever

/**
 * A TikTok LIVE, played straight from TikTok's stream (no TikTok page or buttons).
 * The FLV stream through mpegts.js first, then the HLS one (the phone's own player,
 * or hls.js) if that won't come.
 */
export default function TikTokLivePlayer({ video, muted, onMutedChange, onPlayState }) {
  const ref = useRef(null);
  const [state, setState] = useState('loading'); // loading · playing · paused · blocked · failed
  const latest = useRef(onPlayState);
  latest.current = onPlayState;

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let cancelled = false;
    let engine = null;
    const { hls, flv } = video.stream || {};
    setState('loading');

    const stop = () => {
      try {
        engine?.destroy();
      } catch {
        /* noop */
      }
      engine = null;
    };
    // "blocked" only when the browser wants a tap for sound, not when a switch cut a start short
    const play = () => el.play().catch((e) => !cancelled && e?.name === 'NotAllowedError' && setState('blocked'));

    // TikTok's FLV stream is the one that answers most reliably (its HLS often times
    // out), so FLV goes first wherever mpegts.js can play it (MediaSource, or
    // ManagedMediaSource on iPhones with iOS 17.1+); HLS is the second try.
    const attempts = [];
    let watch = null;
    const next = () => {
      stop();
      clearTimeout(watch);
      if (cancelled) return undefined;
      const go = attempts.shift();
      if (!go) return setState('failed');
      setState('loading');
      // one that neither plays nor fails (a silent stall): the next kind after a while
      watch = setTimeout(() => !cancelled && el.readyState < 2 && attempts.length && next(), 9000);
      return go();
    };

    const tryFlv = async () => {
      try {
        const { default: mpegts } = await import('mpegts.js');
        if (cancelled) return undefined;
        if (!mpegts.isSupported()) return next();
        mpegts.LoggingControl.enableAll = false; // its errors are ours to show, not the console's
        const p = mpegts.createPlayer({ type: 'flv', isLive: true, url: flv }, { enableStashBuffer: false, liveBufferLatencyChasing: true });
        engine = p;
        p.on(mpegts.Events.ERROR, () => engine === p && next());
        p.attachMediaElement(el);
        p.load();
        return play();
      } catch {
        return next();
      }
    };

    const tryHls = async () => {
      if (el.canPlayType('application/vnd.apple.mpegurl')) {
        const token = { destroy: () => (el.removeAttribute('src'), el.load()) };
        engine = token;
        el.src = hls;
        el.addEventListener('error', () => engine === token && next(), { once: true });
        return play();
      }
      try {
        const { default: Hls } = await import('hls.js/light');
        if (cancelled) return undefined;
        if (!Hls.isSupported()) return next();
        const h = new Hls({ lowLatencyMode: true, maxBufferLength: 12, manifestLoadingMaxRetry: 2 });
        engine = h;
        h.on(Hls.Events.ERROR, (_, d) => d.fatal && engine === h && next());
        h.loadSource(hls);
        h.attachMedia(el);
        return play();
      } catch {
        return next();
      }
    };

    if (flv) attempts.push(tryFlv);
    if (hls) attempts.push(tryHls);
    next();
    const t = setTimeout(() => !cancelled && el.readyState < 2 && setState((s) => (s === 'loading' ? 'failed' : s)), START_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
      clearTimeout(watch);
      stop();
      el.removeAttribute('src');
      el.load();
    };
  }, [video.id, video.stream]);

  useEffect(() => {
    if (ref.current) ref.current.muted = Boolean(muted);
  }, [muted]);

  const onPlaying = () => {
    setState('playing');
    latest.current?.(true);
  };
  const onPause = () => {
    setState((s) => (s === 'failed' ? s : 'paused'));
    latest.current?.(false);
  };
  const toggle = () => {
    const el = ref.current;
    if (!el || state === 'failed') return;
    if (el.paused) el.play().catch(() => setState('blocked'));
    else el.pause();
  };

  return (
    <div className="absolute inset-0 bg-black">
      <video
        ref={ref}
        className="absolute inset-0 size-full object-contain"
        playsInline
        autoPlay
        muted={Boolean(muted)}
        onPlaying={onPlaying}
        onPause={onPause}
        onClick={toggle}
      />
      {state !== 'playing' && (
        <div className="pointer-events-none absolute inset-0">
          <Thumb video={video} className="absolute inset-0 size-full opacity-40" />
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        {state === 'loading' && <span className="size-9 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />}
        {(state === 'blocked' || state === 'paused') && (
          <button
            type="button"
            onClick={toggle}
            aria-label="Play"
            className="pointer-events-auto grid size-16 place-items-center rounded-full bg-white/90 text-black shadow-2xl"
          >
            <PlayIcon size={28} />
          </button>
        )}
        {state === 'failed' && (
          <div className="mx-6 rounded-2xl bg-black/75 p-4 text-center">
            <p className="text-sm font-semibold">This LIVE won’t play here</p>
            <p className="mt-1 text-xs text-dim">TikTok didn’t send the stream. It may have just ended.</p>
          </div>
        )}
      </div>
      <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.12em]">LIVE</span>
      {state === 'playing' && (
        <button
          type="button"
          onClick={() => onMutedChange?.(!muted)}
          aria-label={muted ? 'Sound on' : 'Mute'}
          className="absolute right-3 bottom-3 grid size-10 place-items-center rounded-full bg-black/55"
        >
          {muted ? <SoundOffIcon size={18} /> : <SoundOnIcon size={18} />}
        </button>
      )}
    </div>
  );
}
