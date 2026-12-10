import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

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
 *  - Pausing: if the player doesn't start again after a pause, it is reloaded
 *    once and continues from where it was.
 *  - fresh(): a reload back to TikTok's own start screen (its play button in
 *    the middle) instead of the "More videos" screen it shows when stopped.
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

const TikTokPlayer = forwardRef(function TikTokPlayer(
  { video, active, muted, variant, onPlayState, onMuteChange, onError, onStall },
  ref,
) {
  const frameRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [reloads, setReloads] = useState(0);
  const latest = useRef({});
  latest.current = { active, muted, onPlayState, onMuteChange, onError, onStall };
  // quiet: we muted it ourselves because it wouldn't start with sound
  // waitForTap: back on TikTok's start screen, waiting for a tap on its play button
  const state = useRef({ playing: false, time: 0, seekOnReady: 0, quiet: false, autoReloads: 0, waitForTap: false });
  const stallTimer = useRef(null);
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

  useImperativeHandle(ref, () => ({
    play: () => send('play'),
    pause: () => send('pause'),
    mute: () => send('mute'),
    // Re-sent a moment later too: TikTok sometimes drops one sent while it's starting
    unMute: () => {
      state.current.quiet = false;
      send('unMute');
      setTimeout(() => send('unMute'), 250);
    },
    // Back to TikTok's own start screen, with sound, for a tap on its play button
    fresh: () => {
      if (state.current.playing) return;
      state.current.quiet = false;
      state.current.waitForTap = true;
      reload();
    },
  }));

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
      const L = latest.current;
      switch (data.type) {
        case 'onPlayerReady':
          setReady(true);
          break;
        case 'onStateChange':
          if (data.value === 1) {
            state.current.playing = true;
            state.current.autoReloads = 0;
            clearTimeout(resumeTimer.current);
            clearTimeout(startTimer.current);
            L.onPlayState?.(true);
            // Started without sound although sound is on? Ask again now that it's playing.
            if (!L.muted && !state.current.quiet) send('unMute');
          }
          if (data.value === 2 || data.value === 0) {
            state.current.playing = false;
            L.onPlayState?.(false);
            // Ended (shouldn't, it loops): go round again rather than show TikTok's end screen
            if (data.value === 0 && L.active) {
              send('seekTo', 0);
              send('play');
            }
          }
          break;
        case 'onCurrentTime':
          if (typeof data.value?.currentTime === 'number') state.current.time = data.value.currentTime;
          break;
        case 'onMute':
          L.onMuteChange?.(Boolean(data.value));
          break;
        case 'onPlayerError':
          L.onError?.(data.value ?? 'tiktok');
          break;
        default:
      }
    };
    window.addEventListener('message', onMessage);
    // If the player never says hello (blocked / API change), let the parent offer a fallback.
    stallTimer.current = setTimeout(() => latest.current.onStall?.(), 9000);
    return () => {
      clearTimeout(stallTimer.current);
      clearTimeout(resumeTimer.current);
      clearTimeout(startTimer.current);
      window.removeEventListener('message', onMessage);
    };
  }, [video.video_id, reloads]);

  useEffect(() => {
    if (!ready) return;
    if (state.current.seekOnReady > 1) {
      send('seekTo', state.current.seekOnReady);
      state.current.seekOnReady = 0;
    }
    send(muted || state.current.quiet ? 'mute' : 'unMute');
    send(active ? 'play' : 'pause');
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

  const params = new URLSearchParams(variant === 'feed' ? FEED_PARAMS : FULL_PARAMS);
  return (
    <iframe
      key={reloads}
      ref={frameRef}
      title={video.title || 'TikTok video'}
      src={`${ORIGIN}/player/v1/${video.video_id}?${params}`}
      className="absolute inset-0 size-full border-0"
      allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
      allowFullScreen
    />
  );
});

export default TikTokPlayer;
