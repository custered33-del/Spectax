import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadYouTubeApi } from './loaders.js';

/**
 * One persistent YouTube player for the whole Scroll feed.
 *
 * Every Short is loaded into the SAME player with loadVideoById. Browsers (iOS
 * Safari above all) only allow sound after a tap *inside* the player's iframe;
 * because the player is never recreated, that permission sticks: one tap, and
 * every following Short plays with sound.
 *
 * When the browser blocks playback (sound wanted but no tap yet, Low Power Mode,
 * …) the stage reports needsGesture. The feed then lets the next tap fall through
 * to this iframe, so the browser counts it as the permission tap.
 *
 * The player is cover-fitted to the screen and slightly over-sized, so YouTube's
 * title bar and watermark sit outside the visible area.
 */
const PAD = 110; // px of iframe hidden above and below the video
const CHECK_MS = 1600;

const FeedStage = forwardRef(function FeedStage({ videoId, loadKey, play, muted, interactive, onStatus, progressRef }, ref) {
  const boxRef = useRef(null);
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const ready = useRef(false);
  const loadedKey = useRef(null);
  const ourPauseAt = useRef(0);
  const checkTimer = useRef(null);
  const status = useRef({ key: null, state: -1, started: false, error: null, needsGesture: false });
  const want = useRef({});
  want.current = { videoId, loadKey, play, muted, onStatus };
  const [box, setBox] = useState({ w: 0, h: 0 });

  const call = (fn, ...args) => {
    try {
      return playerRef.current?.[fn]?.(...args);
    } catch {
      return undefined; // player torn down mid-call
    }
  };

  const emit = (patch) => {
    const next = { ...status.current, ...patch };
    const changed = Object.keys(patch).some((k) => status.current[k] !== next[k]);
    status.current = next;
    if (changed) want.current.onStatus?.(next);
  };

  const pause = () => {
    ourPauseAt.current = Date.now();
    call('pauseVideo');
  };

  // Browser refused: park the player paused + unmuted so the next tap (inside the iframe) plays with sound.
  const requireGesture = () => {
    pause();
    if (!want.current.muted) call('unMute');
    emit({ needsGesture: true });
  };

  const armCheck = () => {
    clearTimeout(checkTimer.current);
    checkTimer.current = setTimeout(() => {
      const w = want.current;
      if (!ready.current || !w.play || !w.videoId || status.current.error || document.hidden) return;
      const s = call('getPlayerState');
      const moving = s === 1 || s === 3; // playing / buffering
      if (!moving || (!w.muted && call('isMuted'))) requireGesture();
    }, CHECK_MS);
  };

  const sync = () => {
    if (!ready.current) return;
    const { videoId: id, loadKey: key, play: p, muted: m } = want.current;
    m ? call('mute') : call('unMute');
    if (!id) {
      clearTimeout(checkTimer.current);
      if (call('getPlayerState') === 1) pause();
      return;
    }
    if (key !== loadedKey.current) {
      loadedKey.current = key;
      emit({ key, state: -1, started: false, error: null });
      p ? call('loadVideoById', id) : call('cueVideoById', id);
    } else if (p) {
      const s = call('getPlayerState');
      if (s !== 1 && s !== 3 && (!status.current.needsGesture || m)) call('playVideo');
    } else {
      pause();
    }
    if (p) armCheck();
    else clearTimeout(checkTimer.current);
  };

  // Create the player once
  useEffect(() => {
    let cancelled = false;
    const mount = document.createElement('div');
    hostRef.current.appendChild(mount);
    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return;
        playerRef.current = new YT.Player(mount, {
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            mute: want.current.muted ? 1 : 0,
            controls: 0,
            playsinline: 1,
            rel: 0,
            iv_load_policy: 3,
            fs: 0,
            disablekb: 1,
            cc_load_policy: 0,
            origin: window.location.origin,
            enablejsapi: 1,
          },
          events: {
            onReady: () => {
              ready.current = true;
              sync();
            },
            onStateChange: (e) => {
              const s = e.data;
              if (s === 0) {
                call('seekTo', 0, true); // loop
                call('playVideo');
                return;
              }
              if (s === 1) {
                emit({ state: 1, started: true, needsGesture: false });
                if (!want.current.muted) armCheck(); // confirm sound really came on
                return;
              }
              emit({ state: s });
              const w = want.current;
              // Paused by someone other than us while it should play with sound → browser said no
              if (s === 2 && w.play && !w.muted && Date.now() - ourPauseAt.current > 900 && !document.hidden) {
                requireGesture();
              }
            },
            onError: (e) => emit({ error: e.data }), // 2, 5, 100, 101, 150
          },
        });
      })
      .catch(() => emit({ error: 'load' }));

    return () => {
      cancelled = true;
      ready.current = false;
      clearTimeout(checkTimer.current);
      try {
        playerRef.current?.destroy();
      } catch {
        /* noop */
      }
      playerRef.current = null;
      loadedKey.current = null;
      if (hostRef.current) hostRef.current.innerHTML = '';
    };
  }, []);

  useEffect(sync, [videoId, loadKey, play, muted]);

  // Progress bar (written straight to the DOM — no re-renders)
  useEffect(() => {
    const t = setInterval(() => {
      const el = progressRef?.current;
      if (!el || !ready.current) return;
      const d = call('getDuration') || 0;
      const c = call('getCurrentTime') || 0;
      const f = d > 0 && status.current.key === want.current.loadKey ? Math.min(1, c / d) : 0;
      el.style.transform = `scaleX(${f})`;
    }, 200);
    return () => clearInterval(t);
  }, [progressRef]);

  // Cover-fit sizing
  useLayoutEffect(() => {
    const el = boxRef.current;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const vw = Math.max(box.w, (box.h * 9) / 16);
  const vh = (vw * 16) / 9;
  const frame = {
    width: vw,
    height: vh + PAD * 2,
    left: (box.w - vw) / 2,
    top: (box.h - vh) / 2 - PAD,
  };

  return (
    <div
      ref={(el) => {
        boxRef.current = el;
        if (typeof ref === 'function') ref(el);
        else if (ref) ref.current = el;
      }}
      className={`absolute inset-0 overflow-hidden bg-black will-change-transform ${interactive ? '' : 'pointer-events-none'}`}
    >
      <div ref={hostRef} style={frame} className="absolute [&>div]:size-full [&>iframe]:size-full" />
    </div>
  );
});

export default FeedStage;
