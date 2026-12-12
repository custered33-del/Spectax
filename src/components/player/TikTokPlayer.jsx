import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';

/**
 * TikTok via the official Embed Player (tiktok.com/player/v1/{id}).
 * Control goes over postMessage ({ 'x-tiktok-player': true, type, value });
 * the player reports onPlayerReady / onStateChange / onCurrentTime / onMute /
 * onError back.
 *
 * What this takes care of:
 *  - Sound: a fresh TikTok frame may start muted when the browser blocks sound
 *    in it. It reports that (onMute) so the app can show it truthfully, and the
 *    parent can call unMute() straight from a tap, so one tap is enough.
 *  - Blocked start: if it won't start with sound, it starts without (always
 *    allowed) and says so, so the next tap turns the sound on.
 *  - Phones that stop a video whose sound is turned up without a tap (iPhones;
 *    TikTok then reports a "playback error"): it goes back to silent and keeps
 *    playing, and from then on the sound is only turned up from a tap.
 *  - Pausing: if the player doesn't start again after a pause, it is reloaded
 *    once and continues from where it was.
 *  - fresh(): a reload back to TikTok's own start screen (its play button in
 *    the middle) instead of the "More videos" screen it shows when stopped.
 *  - Truth about playing: once the player has shown it reports its clock, a
 *    clock that stops moving counts as "not playing" even if TikTok never said
 *    so, so the app's cover goes over whatever TikTok shows then.
 *  - Head start: the feed mounts the NEXT TikTok early, without autoplay and
 *    with no commands sent (a pause before it ever played can leave TikTok's
 *    player stuck), so TikTok's files are cached by the time you swipe to it.
 *    Such a player never reports ready, so it's loaded again (with autoplay)
 *    the moment it's on screen.
 */
const ORIGIN = 'https://www.tiktok.com';
const STALL_MS = 20000;
// TikTok's player errors that mean "not without a tap" (3001 playback, 3002 autoplay), not a broken video
const BLOCKED = new Set([3001, 3002]);
// This browser stops a TikTok whose sound we turn up without a tap (seen once this visit):
// don't do it by ourselves again, only from a tap ("Tap for sound")
let soundBlocked = false;
// How soon after turning the sound up a stop counts as the browser's doing
const SOUND_STOP_MS = 1500;
// "Playing", but its clock hasn't moved at all for this long: stuck loading
const FROZEN_START_MS = 10000;

const FEED_PARAMS = {
  autoplay: 1, loop: 1, controls: 0, progress_bar: 0, play_button: 1, volume_control: 0,
  fullscreen_button: 0, timestamp: 0, music_info: 0, description: 0, rel: 0,
  native_context_menu: 0, closed_caption: 0,
};
const FULL_PARAMS = {
  autoplay: 1, loop: 1, controls: 1, progress_bar: 1, play_button: 1, volume_control: 1,
  fullscreen_button: 1, timestamp: 1, music_info: 1, description: 1, rel: 0,
};

const TikTokPlayer = forwardRef(function TikTokPlayer(
  { video, active, muted, variant, onPlayState, onMuteChange, onError, onStall, onProgress, onReady, onNeedsTap },
  ref,
) {
  const frameRef = useRef(null);
  const boxRef = useRef(null);
  const [ready, setReady] = useState(false);
  // Edge to edge: TikTok fits its 9:16 picture inside the frame, so the frame is
  // sized to cover the screen and the picture fills it (no black bars)
  const [fill, setFill] = useState({ inset: 0, width: '100%', height: '100%' });
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const fit = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      if (!w || !h) return;
      const fw = Math.max(w, (h * 9) / 16);
      const fh = Math.max(h, (w * 16) / 9);
      setFill({ left: (w - fw) / 2, top: (h - fh) / 2, width: fw, height: fh });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [reloads, setReloads] = useState(0);
  // Mounted ahead of time (the next one in the feed): load, but don't start
  const [startedActive] = useState(active);
  const everActive = useRef(active);
  const latest = useRef({});
  latest.current = { active, muted, onPlayState, onMuteChange, onError, onStall, onProgress, onReady, onNeedsTap };
  // quiet: we muted it ourselves because it wouldn't start with sound (triedQuiet: done once)
  // waitForTap: back on TikTok's start screen, waiting for a tap on its play button
  // ticks / lastTick: how often its clock moved, and when last (to tell a stopped player from a playing one)
  // alive: the frame has said anything at all · ready: TikTok's player said it's ready
  // buffering: its last word was "loading" · quietAt: when the silent start was sent
  // soundAt / pausedAt: when we last turned its sound up / paused it · soundStops: how often the browser stopped it for that
  // startedAt: when it said "playing" before its clock ever moved · frozenReloads: reloads for that
  const state = useRef({ playing: false, time: 0, seekOnReady: 0, quiet: false, autoReloads: 0, waitForTap: false, ticks: 0, lastTick: 0, alive: false, ready: false, triedQuiet: false, buffering: false, quietAt: 0, soundAt: 0, pausedAt: 0, soundStops: 0, startedAt: 0, frozenReloads: 0 });
  const stallTimer = useRef(null);
  const tapTimer = useRef(null);
  const resumeTimer = useRef(null);
  const startTimer = useRef(null);

  const reload = () => {
    state.current.seekOnReady = state.current.time;
    state.current.autoReloads += 1;
    setReloads((n) => n + 1);
  };

  const send = (type, value) => {
    frameRef.current?.contentWindow?.postMessage({ 'x-tiktok-player': true, type, value }, ORIGIN);
  };
  const soundUp = () => {
    state.current.soundAt = Date.now();
    send('unMute');
  };
  const pauseIt = () => {
    state.current.pausedAt = Date.now();
    send('pause');
  };
  // Stopped (or refused) right after we turned the sound up, and not by us: the browser's doing
  const stoppedForSound = () => {
    const st = state.current;
    return Date.now() - st.soundAt < SOUND_STOP_MS && Date.now() - st.pausedAt > SOUND_STOP_MS && st.soundStops < 3;
  };
  // …so back to silent, and playing again
  const backToQuiet = () => {
    const st = state.current;
    soundBlocked = true;
    st.soundStops += 1;
    st.soundAt = 0;
    st.quiet = true;
    st.triedQuiet = true;
    st.quietAt = Date.now();
    send('mute');
    send('play');
    latest.current.onMuteChange?.(true);
  };

  // Even the silent start was refused: ask for a tap. Not while it's still loading that
  // start, and not straight away: TikTok reports one refusal for each start it tried (its own
  // autoplay and ours), so a second one can be about the start before the silent one.
  const askForTap = (delay) => {
    clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => {
      tapTimer.current = null;
      const st = state.current;
      const L = latest.current;
      if (st.playing || !L.active) return;
      if (st.buffering) {
        askForTap(1500);
        return;
      }
      // A tap on its own play button counts as permission, sound included (safe now: it's not playing)
      st.quiet = false;
      if (!L.muted) send('unMute');
      L.onNeedsTap?.();
    }, delay);
  };

  useImperativeHandle(ref, () => ({
    play: () => send('play'),
    pause: pauseIt,
    // Still loading (TikTok said so): not a refusal, just slow
    busy: () => state.current.buffering,
    mute: () => send('mute'),
    // Re-sent a moment later too: TikTok sometimes drops one sent while it's starting
    unMute: () => {
      state.current.quiet = false;
      soundUp();
      setTimeout(soundUp, 250);
    },
    // Back to TikTok's own start screen, with sound, for a tap on its play button.
    // Not while it's still loading: that would throw the half-loaded player away.
    fresh: () => {
      if (state.current.playing || !state.current.ready || state.current.buffering) return;
      state.current.quiet = false;
      state.current.waitForTap = true;
      reload();
    },
  }));

  useEffect(() => {
    setReady(false);
    state.current.ticks = 0;
    state.current.playing = false;
    state.current.alive = false;
    state.current.ready = false;
    state.current.buffering = false;
    latest.current.onReady?.(false);
    const report = (playing) => {
      if (state.current.playing === playing) return;
      state.current.playing = playing;
      latest.current.onPlayState?.(playing);
    };
    // A clock that stopped means it stopped, whatever it said last
    state.current.startedAt = 0;
    const watch = setInterval(() => {
      const st = state.current;
      if (st.playing && st.ticks >= 2 && Date.now() - st.lastTick > 1500) report(false);
      // Says it's playing, but its clock never started (stuck loading, seen on TikTok): load it again, once
      if (st.playing && st.ticks < 2 && st.startedAt && latest.current.active && Date.now() - st.startedAt > FROZEN_START_MS && st.frozenReloads < 1) {
        st.frozenReloads += 1;
        st.startedAt = 0;
        reload();
      }
    }, 500);
    const onMessage = (e) => {
      if (e.origin !== ORIGIN || e.source !== frameRef.current?.contentWindow) return;
      // Anything from the frame (its "[tea-sdk]ready" comes first) means TikTok is there
      state.current.alive = true;
      clearTimeout(stallTimer.current);
      let data = e.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data?.['x-tiktok-player']) return;
      const L = latest.current;
      switch (data.type) {
        case 'onPlayerReady':
          state.current.ready = true;
          setReady(true);
          L.onReady?.(true);
          break;
        case 'onStateChange':
          state.current.buffering = data.value === 3;
          if (data.value === 1 && !L.active && !everActive.current) {
            // Loading ahead and it started anyway: keep it quiet and still until it's on screen
            send('mute');
            pauseIt();
            break;
          }
          // The browser stopped it because we turned its sound up without a tap
          if (data.value === 2 && L.active && stoppedForSound()) {
            backToQuiet();
            break;
          }
          if (data.value === 1) {
            state.current.autoReloads = 0;
            state.current.lastTick = Date.now();
            if (state.current.ticks < 2 && !state.current.startedAt) state.current.startedAt = Date.now();
            clearTimeout(resumeTimer.current);
            clearTimeout(startTimer.current);
            clearTimeout(tapTimer.current);
            tapTimer.current = null;
            state.current.playing = false; // so report() always tells the parent
            report(true);
            // Started without sound although sound is on? Ask again now that it's playing
            // (not where that stops it: there only a tap turns the sound up).
            if (!L.muted && !state.current.quiet && !soundBlocked) soundUp();
          }
          if (data.value === 2 || data.value === 0) {
            report(false);
            // Ended (shouldn't, it loops): go round again rather than show TikTok's end screen
            if (data.value === 0 && L.active) {
              send('seekTo', 0);
              send('play');
            }
          }
          break;
        case 'onCurrentTime': {
          const t = data.value?.currentTime;
          if (typeof t !== 'number') break;
          if (t !== state.current.time) {
            state.current.ticks += 1;
            state.current.lastTick = Date.now();
            // Moving again after a stop: it's playing
            if (state.current.ticks >= 2 && !state.current.playing && L.active) {
              state.current.autoReloads = 0;
              clearTimeout(resumeTimer.current);
              clearTimeout(startTimer.current);
              report(true);
            }
          }
          state.current.time = t;
          L.onProgress?.({ time: t, duration: Number(data.value?.duration) || 0 });
          break;
        }
        case 'onMute':
          L.onMuteChange?.(Boolean(data.value));
          break;
        case 'onPlayerError': {
          // "Autoplay error" / "playback error" aren't a broken video: the phone wants a tap
          // first (iPhones inside an embedded player, and in Low Power Mode even for silent
          // ones). Try without sound once (usually allowed), else ask for a tap.
          const v = data.value || {};
          if (BLOCKED.has(v.errorCode) || /autoplay|playback/i.test(String(v.errorType || ''))) {
            if (!L.active) break;
            // Refused or cut short because we had just turned the sound up: start it silently
            if (stoppedForSound()) {
              backToQuiet();
              break;
            }
            if (state.current.playing) break;
            if (!state.current.triedQuiet) {
              state.current.triedQuiet = true;
              state.current.quiet = true;
              state.current.quietAt = Date.now();
              send('mute');
              send('play');
              L.onMuteChange?.(true);
            } else if (!tapTimer.current) {
              // Never turn the sound back on here: while the silent start is under way, that
              // makes the browser stop it again (seen on TikTok: playing for 5 ms, then paused)
              askForTap(Math.max(0, state.current.quietAt + 2000 - Date.now()));
            }
            break;
          }
          L.onError?.(v.errorType || v.errorCode || data.value || 'tiktok');
          break;
        }
        default:
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      clearTimeout(stallTimer.current);
      clearTimeout(resumeTimer.current);
      clearTimeout(startTimer.current);
      clearTimeout(tapTimer.current);
      tapTimer.current = null;
      clearInterval(watch);
      window.removeEventListener('message', onMessage);
    };
  }, [video.video_id, reloads]);

  // Loaded ahead without autoplay, TikTok's player never says it's ready, so it can't be
  // started from here. Once it's the one on screen, load it again with autoplay: its files
  // are in the browser's cache by then, so that's quick.
  useEffect(() => {
    if (active && !startedActive && reloads === 0 && !state.current.ready) setReloads(1);
  }, [active, startedActive, reloads]);

  // If the player never says a word while it's the one on screen (blocked / API change),
  // let the parent move on. On a phone's mobile data TikTok's player can take 8–10 s
  // to say anything, so this waits a good while. A player loading ahead has no deadline.
  useEffect(() => {
    if (!active || ready) return undefined;
    stallTimer.current = setTimeout(() => !state.current.alive && latest.current.onStall?.(), STALL_MS);
    return () => clearTimeout(stallTimer.current);
  }, [active, ready, video.video_id, reloads]);

  useEffect(() => {
    if (!ready) return;
    if (state.current.seekOnReady > 1) {
      send('seekTo', state.current.seekOnReady);
      state.current.seekOnReady = 0;
    }
    if (active) everActive.current = true;
    // Loading ahead (never on screen yet): leave it alone, it hasn't started
    if (!everActive.current) return;
    if (muted || state.current.quiet) send('mute');
    // Where turning the sound up without a tap stops it, leave the sound as TikTok has it
    // (silent): "Tap for sound" turns it up
    else if (!soundBlocked) soundUp();
    if (active) send('play');
    else pauseIt();
    clearTimeout(resumeTimer.current);
    clearTimeout(startTimer.current);
    // First start refused with sound? Start without sound (always allowed); the next tap turns it on.
    if (active && !muted && !state.current.playing && state.current.time === 0 && !state.current.waitForTap) {
      startTimer.current = setTimeout(() => {
        const L = latest.current;
        if (state.current.playing || !L.active || L.muted) return;
        state.current.quiet = true;
        send('mute');
        send('play');
        L.onMuteChange?.(true);
      }, 1500);
    }
    // Resumed after a pause but it doesn't play? Reload it once and carry on from the same moment.
    if (active && !state.current.playing && state.current.time > 0 && state.current.autoReloads < 1) {
      resumeTimer.current = setTimeout(() => {
        if (state.current.playing || !latest.current.active) return;
        reload();
      }, 2500);
    }
  }, [ready, active, muted]);

  const params = new URLSearchParams({
    ...(variant === 'feed' ? FEED_PARAMS : FULL_PARAMS),
    autoplay: startedActive || reloads > 0 ? 1 : 0,
  });
  const frame = (
    <iframe
      key={reloads}
      ref={frameRef}
      title={video.title || 'TikTok video'}
      src={`${ORIGIN}/player/v1/${video.video_id}?${params}`}
      className="absolute border-0"
      style={variant === 'feed' ? fill : { inset: 0, width: '100%', height: '100%' }}
      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
      allowFullScreen
    />
  );
  return variant === 'feed' ? (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden">
      {frame}
    </div>
  ) : (
    frame
  );
});

export default TikTokPlayer;
