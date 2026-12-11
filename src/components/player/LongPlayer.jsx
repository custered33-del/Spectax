import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadYouTubeApi } from './loaders.js';
import Thumb from '../Thumb.jsx';
import { PlayIcon, SoundOffIcon, SoundOnIcon } from '../icons.jsx';

/**
 * Spectax's own player for YouTube videos: YouTube only supplies the picture.
 *
 * The YouTube frame runs without its controls and is sized a little taller than
 * the visible box, so its title bar and logo sit out of sight. On top of it is
 * our own layer: tap to show controls, play / pause, a seek bar, ±10 s by
 * double-tapping either side, sound, speed and full screen. Paused or finished,
 * the video's own poster covers YouTube's "more videos" screens.
 */
const PAD = 64; // px of the YouTube frame hidden above and below the picture
const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const HIDE_MS = 2600;

const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const t = Math.floor(s);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

export default function LongPlayer({ video, aspect = 16 / 9, muted, onMutedChange, onPlayState, onEnded, onError, next, onNext, live = false }) {
  const boxRef = useRef(null);
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const ready = useRef(false);
  const latest = useRef({});
  latest.current = { muted, onPlayState, onEnded, onError };
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [state, setState] = useState(-1); // YouTube: -1 unstarted · 0 ended · 1 playing · 2 paused · 3 buffering
  const [started, setStarted] = useState(false);
  const [blocked, setBlocked] = useState(false); // the browser wants a tap on the player itself
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [scrub, setScrub] = useState(null);
  const [chrome, setChrome] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [full, setFull] = useState(false);
  const [portrait, setPortrait] = useState(() => window.innerHeight > window.innerWidth);
  const [jump, setJump] = useState(null);
  const [countdown, setCountdown] = useState(null);
  const hideTimer = useRef(null);
  const lastTap = useRef({ at: 0, x: 0 });
  const tapTimer = useRef(null);

  const call = (fn, ...args) => {
    try {
      return playerRef.current?.[fn]?.(...args);
    } catch {
      return undefined;
    }
  };

  // ── The YouTube frame ────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    const mount = document.createElement('div');
    hostRef.current.appendChild(mount);
    setStarted(false);
    setBlocked(false);
    setState(-1);
    setTime(0);
    setDuration(0);
    setCountdown(null);

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        playerRef.current = new YT.Player(mount, {
          videoId: video.video_id,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            mute: latest.current.muted ? 1 : 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            playsinline: 1,
            rel: 0,
            iv_load_policy: 3,
            cc_load_policy: 0,
            origin: window.location.origin,
            enablejsapi: 1,
          },
          events: {
            onReady: () => {
              ready.current = true;
              latest.current.muted ? call('mute') : call('unMute');
              call('playVideo');
              setDuration(call('getDuration') || 0);
            },
            onStateChange: (e) => {
              setState(e.data);
              if (e.data === 1) {
                setStarted(true);
                setBlocked(false);
                setDuration(call('getDuration') || 0);
                latest.current.onPlayState?.(true);
              }
              if (e.data === 2) latest.current.onPlayState?.(false);
              if (e.data === 0) {
                latest.current.onPlayState?.(false);
                latest.current.onEnded?.();
              }
            },
            onError: (e) => latest.current.onError?.(e.data),
          },
        });
      })
      .catch(() => latest.current.onError?.('load'));

    // Didn't start by itself → the browser wants a tap on the player (sound rules)
    const t = setTimeout(() => {
      if (!cancelled && call('getPlayerState') !== 1) setBlocked(true);
    }, 2500);

    return () => {
      cancelled = true;
      clearTimeout(t);
      ready.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        /* noop */
      }
      playerRef.current = null;
      if (hostRef.current) hostRef.current.innerHTML = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video.video_id]);

  useEffect(() => {
    if (!ready.current) return;
    muted ? call('mute') : call('unMute');
  }, [muted]);

  // Time / buffer, while playing
  useEffect(() => {
    if (state !== 1 && state !== 3) return undefined;
    const t = setInterval(() => {
      setTime(call('getCurrentTime') || 0);
      setLoaded(call('getVideoLoadedFraction') || 0);
    }, 250);
    return () => clearInterval(t);
  }, [state]);

  // ── Size: fit the picture, hide YouTube's bars in the padding ─────
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => {
      setBox({ w: el.clientWidth, h: el.clientHeight });
      setPortrait(window.innerHeight > window.innerWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [full]);

  const vw = Math.min(box.w, box.h * aspect) || box.w;
  const vh = vw / aspect;
  const frame = { width: vw, height: vh + PAD * 2, left: (box.w - vw) / 2, top: (box.h - vh) / 2 - PAD };

  // ── Controls ─────────────────────────────────────────────
  const playing = state === 1 || state === 3;
  const ended = state === 0;

  const poke = useCallback(() => {
    setChrome(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setChrome(false), HIDE_MS);
  }, []);
  useEffect(() => {
    if (!playing) {
      setChrome(true);
      clearTimeout(hideTimer.current);
    } else poke();
    return () => clearTimeout(hideTimer.current);
  }, [playing, poke]);

  const togglePlay = () => {
    if (ended) {
      call('seekTo', 0, true);
      call('playVideo');
    } else if (playing) call('pauseVideo');
    else call('playVideo');
    poke();
  };

  const seekBy = (d) => {
    if (live) return; // a live stream plays at the live edge
    const to = Math.max(0, Math.min((call('getCurrentTime') || 0) + d, duration || Infinity));
    call('seekTo', to, true);
    setTime(to);
    setJump({ d, id: Date.now() });
  };

  // One tap = show / hide controls · double tap on a side = ±10 s
  const onLayerUp = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const now = Date.now();
    if (now - lastTap.current.at < 280 && Math.abs(x - lastTap.current.x) < 0.25 && (x < 0.4 || x > 0.6)) {
      clearTimeout(tapTimer.current);
      lastTap.current.at = 0;
      seekBy(x < 0.5 ? -10 : 10);
      poke();
      return;
    }
    lastTap.current = { at: now, x };
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      if (!started) return togglePlay();
      if (chrome && playing) {
        clearTimeout(hideTimer.current);
        setChrome(false);
      } else poke();
    }, 200);
  };

  // Keyboard and TV remote: OK / space play or pause, ◀ ▶ jump 10 s, ▲ ▼ bring the controls back.
  // Runs before the TV focus ring (capture), so ◀ ▶ seek unless a button is chosen.
  const keys = useRef({});
  keys.current = { togglePlay, seekBy, poke, playing };
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('[role="dialog"]')) return;
      const k = e.key;
      const el = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
      const onPlayer = !el || el.matches?.('input[type="range"]');
      const stop = () => (e.preventDefault(), e.stopPropagation());
      const h = keys.current;
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && onPlayer) (stop(), h.seekBy(k === 'ArrowLeft' ? -10 : 10), h.poke());
      else if (k === 'MediaRewind' || k === 'MediaFastForward') (stop(), h.seekBy(k === 'MediaRewind' ? -10 : 10), h.poke());
      else if ((k === ' ' || k === 'Enter') && !el) (stop(), h.togglePlay());
      else if (k === 'MediaPlayPause' || (k === 'MediaPlay' && !h.playing) || (k === 'MediaPause' && h.playing)) (stop(), h.togglePlay());
      else if (k === 'ArrowUp' || k === 'ArrowDown') h.poke();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const cycleSpeed = () => {
    const s = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    call('setPlaybackRate', s);
    setSpeed(s);
    poke();
  };

  const toggleFull = async () => {
    poke();
    const el = boxRef.current?.parentElement;
    if (!full) {
      setFull(true);
      try {
        if (el?.requestFullscreen && !document.fullscreenElement) await el.requestFullscreen({ navigationUI: 'hide' });
        await window.screen?.orientation?.lock?.('landscape');
      } catch {
        /* iPhone etc.: our own full screen (turned sideways) is used instead */
      }
    } else {
      setFull(false);
      try {
        window.screen?.orientation?.unlock?.();
        if (document.fullscreenElement) await document.exitFullscreen();
      } catch {
        /* noop */
      }
    }
  };
  // Turn the phone sideways while it plays → full screen; back upright → out again
  const autoFull = useRef(false);
  useEffect(() => {
    if (!portrait && started && !full && window.innerWidth < 1100) {
      autoFull.current = true;
      setFull(true);
    } else if (portrait && full && autoFull.current) {
      autoFull.current = false;
      setFull(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portrait, started]);
  useEffect(() => {
    const onFs = () => !document.fullscreenElement && setFull(false);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Finished → the next video after a short countdown
  useEffect(() => {
    if (!ended || !next || !onNext) return undefined;
    setCountdown(5);
    const t = setInterval(() => setCountdown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [ended, next, onNext]);
  useEffect(() => {
    if (countdown === 0 && ended && onNext) onNext();
  }, [countdown, ended, onNext]);

  const shown = scrub ?? time;
  const pct = duration ? (shown / duration) * 100 : 0;
  const sideways = full && portrait && !document.fullscreenElement;
  const wrapStyle = full
    ? sideways
      ? { position: 'fixed', top: '50%', left: '50%', width: '100dvh', height: '100dvw', transform: 'translate(-50%, -50%) rotate(90deg)', zIndex: 70 }
      : { position: 'fixed', inset: 0, zIndex: 70 }
    : undefined;

  return (
    <div className={full ? 'bg-black' : 'absolute inset-0 bg-black'} style={wrapStyle}>
      <div ref={boxRef} className="absolute inset-0 overflow-hidden bg-black select-none">
        <div ref={hostRef} className="absolute [&>iframe]:size-full [&>div]:size-full" style={frame} />

        {/* Poster: before it starts, when paused and when it ends (hides YouTube's own screens) */}
        {(!started || state === 2 || ended) && (
          <div className="pointer-events-none absolute inset-0 z-[5]">
            <Thumb video={video} hiRes className="absolute inset-0 size-full" />
            <div className="absolute inset-0 bg-black/35" />
          </div>
        )}

        {/* Our touch layer. Steps aside only when the browser needs the tap on the player itself. */}
        <div className={`absolute inset-0 z-10 ${blocked && !started ? 'pointer-events-none' : ''}`} onPointerUp={onLayerUp} />

        {jump && (
          <span
            key={jump.id}
            className={`pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 rounded-full bg-black/50 px-3 py-1.5 text-xs font-semibold backdrop-blur animate-pop ${jump.d < 0 ? 'left-[12%]' : 'right-[12%]'}`}
            onAnimationEnd={() => setJump(null)}
          >
            {jump.d < 0 ? '« 10s' : '10s »'}
          </span>
        )}

        {/* Centre button */}
        {(chrome || !started) && !(ended && countdown != null) && (
          <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
            {blocked && !started ? (
              <span className="flex flex-col items-center gap-2">
                <span className="grid size-16 place-items-center rounded-full bg-white/90 text-black shadow-2xl">
                  <PlayIcon size={28} />
                </span>
                <span className="rounded-full bg-black/60 px-3 py-1 text-[11px] font-semibold backdrop-blur">Tap to play</span>
              </span>
            ) : !started && !blocked ? (
              <span className="size-9 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
            ) : (
              <button
                type="button"
                onPointerUp={(e) => e.stopPropagation()}
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : ended ? 'Replay' : 'Play'}
                className="pointer-events-auto grid size-16 place-items-center rounded-full bg-black/45 text-white backdrop-blur"
              >
                {playing ? (
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                    <rect x="6" y="5" width="4" height="14" rx="1" />
                    <rect x="14" y="5" width="4" height="14" rx="1" />
                  </svg>
                ) : ended ? (
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                ) : (
                  <PlayIcon size={28} />
                )}
              </button>
            )}
          </div>
        )}

        {/* Up next */}
        {ended && next && countdown != null && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-black/55 p-6 text-center">
            <div className="space-y-3">
              <p className="text-[11px] uppercase tracking-[0.14em] text-dim">Up next in {countdown}</p>
              <p className="line-clamp-2 max-w-72 text-sm font-semibold">{next.title}</p>
              <div className="flex justify-center gap-2">
                <button type="button" onClick={() => setCountdown(null)} className="rounded-full px-4 py-2 text-xs font-semibold hairline">
                  Cancel
                </button>
                <button type="button" onClick={onNext} className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black">
                  Play now
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom bar */}
        {started && (
          <div
            className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 to-transparent px-3 pt-8 pb-2 transition-opacity duration-200 ${chrome ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            onPointerUp={(e) => e.stopPropagation()}
          >
            {live ? (
              <div className="flex h-5 items-center">
                <span className="rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold tracking-[0.12em]">LIVE</span>
              </div>
            ) : (
              <div className="relative h-5">
                <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/20">
                  <div className="absolute inset-y-0 left-0 rounded-full bg-white/30" style={{ width: `${loaded * 100}%` }} />
                  <div className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${pct}%` }} />
                </div>
                <div className="pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow" style={{ left: `${pct}%` }} />
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.1}
                  value={shown}
                  aria-label="Seek"
                  onPointerDown={() => clearTimeout(hideTimer.current)}
                  onChange={(e) => setScrub(Number(e.target.value))}
                  onPointerUp={(e) => {
                    call('seekTo', Number(e.currentTarget.value), true);
                    setTime(Number(e.currentTarget.value));
                    setScrub(null);
                    poke();
                  }}
                  onKeyUp={(e) => {
                    call('seekTo', Number(e.currentTarget.value), true);
                    setScrub(null);
                  }}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
              </div>
            )}
            <div className="flex items-center gap-1 text-[11px] font-medium tabular-nums">
              {!live && (
                <span className="text-white/90">
                  {fmt(shown)} <span className="text-white/45">/ {fmt(duration)}</span>
                </span>
              )}
              <span className="flex-1" />
              <button type="button" onClick={() => (onMutedChange?.(!muted), poke())} aria-label={muted ? 'Sound on' : 'Mute'} className="grid size-9 place-items-center">
                {muted ? <SoundOffIcon size={18} /> : <SoundOnIcon size={18} />}
              </button>
              {!live && (
                <button type="button" onClick={cycleSpeed} aria-label="Playback speed" className="h-9 min-w-10 rounded-full px-2 text-[12px] font-semibold">
                  {speed}×
                </button>
              )}
              <button type="button" onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'} className="grid size-9 place-items-center">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  {full ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
                </svg>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
