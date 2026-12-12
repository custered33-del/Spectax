import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSpectax } from '../context/SpectaxContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import FeedStage from '../components/player/FeedStage.jsx';
import TikTokPlayer from '../components/player/TikTokPlayer.jsx';
import Thumb from '../components/Thumb.jsx';
import TopSwitcher from '../components/TopSwitcher.jsx';
import RepostedTag from '../components/RepostedTag.jsx';
import Avatar from '../components/Avatar.jsx';
import { ActionStack } from '../components/ActionButtons.jsx';
import { SoundOffIcon, SoundOnIcon, PlusIcon, Logo, PlayIcon, ExpandIcon, ShrinkIcon } from '../components/icons.jsx';
import { useWatchTimer } from '../hooks/useWatchTimer.js';
import { creatorKey, platformLabel } from '../lib/platforms.js';
import { channelPath } from '../lib/liveApi.js';
import { compact } from '../lib/format.js';
import { setNowPlaying } from '../lib/nowPlaying.js';
import { onFeedJump, takeFeedJump } from '../lib/feedJump.js';
import { hasVerticalSource } from '../lib/sources.js';

const BATCH = 12;
const RENDER_WINDOW = 3; // slides further than this from the active one render as empty shells
const TV_RENDER_WINDOW = 1; // TVs: just the slides either side (less to draw)
const SETTLE_MS = 110;
const SLIDE_CLASS = 'relative h-full w-full snap-start snap-always overflow-hidden';
const TV_KEY_GAP_MS = 260; // a held ▲/▼ on a remote moves one video at a time, not a blur of them

/**
 * Scroll View — full-screen vertical snap feed of real YouTube Shorts + TikToks,
 * ranked by the For You algorithm and re-ranked live as you Plus / Save / Iss.
 *
 * YouTube Shorts all play through ONE persistent player (FeedStage) that sits
 * behind the slides and follows the active one; see FeedStage for why that is
 * what makes sound work on phones.
 *
 * Stays mounted while you visit other tabs (hidden + paused), so you come back
 * to the exact Short you left.
 */
export default function ScrollFeed({ visible = true }) {
  const { ready, buildFeed, tasteVersion, videos, toggle, mine, sources, setSource, allowed } = useSpectax();
  const { muted, setMuted, toggleMuted, full, setFull, toast, tv } = useUI();
  const renderWindow = tv ? TV_RENDER_WINDOW : RENDER_WINDOW;
  const [everVisible, setEverVisible] = useState(visible);
  const [queue, setQueue] = useState([]);
  const [active, setActive] = useState(0);
  const [settled, setSettled] = useState(0);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [stage, setStage] = useState({ key: null, state: -1, started: false, error: null, needsGesture: false });
  // The TikTok on screen: a handle to its player, and whether TikTok itself says it's muted
  const ttHandle = useRef(null);
  const [ttMuted, setTtMuted] = useState(false);
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const progressRef = useRef(null);
  const settleTimer = useRef(null);
  const batchNo = useRef(0);
  const activeRef = useRef(active);
  activeRef.current = active;
  const settledRef = useRef(settled);
  settledRef.current = settled;
  const allowedRef = useRef(allowed);
  allowedRef.current = allowed;
  const [jumpTo, setJumpTo] = useState(null);
  const queueRef = useRef(queue);
  queueRef.current = queue;

  useEffect(() => {
    if (visible) setEverVisible(true);
  }, [visible]);

  const makeBatch = useCallback(
    (exclude, recent = []) => {
      batchNo.current += 1;
      const n = batchNo.current;
      return buildFeed({ format: 'short', limit: BATCH, exclude, seedOffset: n, recent }).map((item) => ({
        ...item,
        key: `${item.video.id}:${n}`,
      }));
    },
    [buildFeed],
  );
  const makeBatchRef = useRef(makeBatch);
  makeBatchRef.current = makeBatch;

  const shortCount = videos.filter((v) => v.format === 'short').length;

  // Initial queue
  useEffect(() => {
    if (ready && everVisible && queue.length === 0 && shortCount > 0) setQueue(makeBatchRef.current(new Set()));
  }, [ready, everVisible, queue.length, shortCount]);

  // Infinite feed: append the next ranked batch near the end. Nothing repeats until
  // you've been through everything; then it recycles (never back-to-back).
  useEffect(() => {
    if (!queue.length || active < queue.length - 3) return;
    setQueue((q) => {
      const recent = q.slice(-8).map((i) => i.video);
      let more = makeBatchRef.current(new Set(q.map((i) => i.video.id)), recent);
      if (more.length < 5) {
        const lastFew = new Set(q.slice(-Math.min(6, shortCount - 1)).map((i) => i.video.id));
        more = [...more, ...makeBatchRef.current(lastFew, recent)];
      }
      return more.length ? [...q, ...more] : q;
    });
  }, [active, queue.length, shortCount]);

  // Live re-rank: after Plus / Save / Iss / Secore, everything beyond the next slide is re-ranked
  const lastTaste = useRef(tasteVersion);
  useEffect(() => {
    if (tasteVersion === lastTaste.current) return undefined;
    lastTaste.current = tasteVersion;
    const t = setTimeout(() => {
      setQueue((q) => {
        if (!q.length) return q;
        const now = Math.max(activeRef.current, settledRef.current);
        const ok = (i) => allowedRef.current(i.video);
        // What you're on stays; the next slide stays unless "Choose" just turned it off;
        // Shorts you picked from a list stay in order; the unseen rest is re-ranked
        const keep = [...q.slice(0, now + 1), ...q.slice(now + 1, now + 2).filter(ok)];
        const picked = q.slice(now + 2).filter((i) => i.pinned && ok(i));
        const recent = [...keep, ...picked].slice(-8).map((i) => i.video);
        const ranked = makeBatchRef.current(new Set([...keep, ...picked].map((i) => i.video.id)), recent);
        return [...keep, ...picked, ...ranked];
      });
    }, 500);
    return () => clearTimeout(t);
  }, [tasteVersion]);

  // A Short / TikTok tapped somewhere else (Explore, search, a channel, Saved):
  // it plays next, straight away, then the ones beside it, then your For You feed
  useEffect(() => {
    const apply = () => {
      const j = takeFeedJump();
      if (!j) return;
      batchNo.current += 1;
      const n = batchNo.current;
      const items = j.videos.map((video) => ({ video, reason: 'picked', repostedBy: [], key: `${video.id}:p${n}`, pinned: true }));
      const ids = new Set(items.map((i) => i.video.id));
      const at = queueRef.current.length ? activeRef.current + 1 : 0;
      setQueue((q) => [...q.slice(0, at), ...items, ...q.slice(at).filter((i) => !ids.has(i.video.id))]);
      setJumpTo(at);
    };
    apply();
    return onFeedJump(apply);
  }, []);
  useLayoutEffect(() => {
    if (jumpTo == null) return;
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = jumpTo * el.clientHeight;
    activeRef.current = jumpTo;
    settledRef.current = jumpTo;
    setActive(jumpTo);
    setSettled(jumpTo);
    setPaused(false);
    setTtMuted(false);
    setJumpTo(null);
  }, [jumpTo, queue]);

  // The stage follows the slide it belongs to while you drag
  const placeStage = useCallback(() => {
    const el = containerRef.current;
    const st = stageRef.current;
    if (!el || !st) return;
    st.style.transform = `translate3d(0, ${settledRef.current * el.clientHeight - el.scrollTop}px, 0)`;
  }, []);
  useLayoutEffect(placeStage, [settled, placeStage, queue.length]);

  const settle = useCallback(() => {
    clearTimeout(settleTimer.current);
    setSettled(activeRef.current);
  }, []);

  const onScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const i = Math.round(el.scrollTop / el.clientHeight);
    if (i !== activeRef.current) {
      activeRef.current = i;
      setActive(i);
      setPaused(false);
      setTtMuted(false);
    }
    placeStage();
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(settle, SETTLE_MS);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !('onscrollend' in window)) return undefined;
    el.addEventListener('scrollend', settle);
    return () => el.removeEventListener('scrollend', settle);
  });

  // TVs jump straight to the next video: a smooth slide over a playing video is the
  // laggiest thing a TV can be asked to draw
  const lastKeyMove = useRef(0);
  const go = useCallback(
    (dir) => {
      const el = containerRef.current;
      if (!el) return;
      if (!tv) return el.scrollBy({ top: dir * el.clientHeight, behavior: 'smooth' });
      const now = performance.now();
      if (now - lastKeyMove.current < TV_KEY_GAP_MS) return;
      lastKeyMove.current = now;
      const max = Math.max(0, queueRef.current.length - 1);
      const to = Math.min(max, Math.max(0, activeRef.current + dir));
      el.scrollTo({ top: to * el.clientHeight, behavior: 'instant' });
    },
    [tv],
  );

  // Keyboard / TV remote: ↑/↓ or j/k to move, m to (un)mute, space / OK to pause (or turn sound on)
  const onTapRef = useRef(null);
  useEffect(() => {
    if (!visible) return undefined;
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, [role="dialog"]')) return;
      if (e.key === 'ArrowDown' || e.key === 'j') (e.preventDefault(), go(1));
      if (e.key === 'ArrowUp' || e.key === 'k') (e.preventDefault(), go(-1));
      if (e.key === 'm') toggleMuted();
      const ok =
        e.key === ' ' ||
        e.key === 'Enter' ||
        e.key === 'MediaPlayPause' ||
        (e.key === 'MediaPlay' && pausedRef.current) ||
        (e.key === 'MediaPause' && !pausedRef.current);
      if (ok && !e.target.closest?.('button, a')) (e.preventDefault(), onTapRef.current?.());
      if (e.key === 'MediaTrackNext' || e.key === 'ChannelDown') go(1);
      if (e.key === 'MediaTrackPrevious' || e.key === 'ChannelUp') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, go, toggleMuted]);

  // ── What the persistent player should be doing ─────────
  const settledItem = queue[settled];
  const stageVideo = settledItem?.video.platform === 'youtube' ? settledItem.video : null;
  const onStage = (item, i) => i === settled && i === active && stage.key === item.key;
  const stagePlay = visible && Boolean(stageVideo) && settled === active && !paused;
  const needsGesture = stagePlay && stage.needsGesture && stage.key === settledItem?.key;

  // Can't be embedded (removed, private, embedding off) → skip to the next Short
  useEffect(() => {
    if (!visible || typeof stage.error !== 'number' || stage.key !== queue[activeRef.current]?.key) return undefined;
    const t = setTimeout(() => go(1), 1800);
    return () => clearTimeout(t);
  }, [stage.error, stage.key, visible, queue, go]);

  // Sound on, straight from the tap: for a TikTok the call goes to its player right away,
  // so one tap is enough even when TikTok started it muted on its own.
  const soundOn = () => {
    setMuted(false);
    setTtMuted(false);
    ttHandle.current?.unMute();
    ttHandle.current?.play();
  };

  const onTap = () => {
    if (muted || ttMuted) return soundOn();
    if (paused) ttHandle.current?.play();
    else ttHandle.current?.pause();
    setPaused((p) => !p);
  };
  onTapRef.current = onTap;

  // What's on screen, for the big-screen side panel
  const nowItem = queue[active];
  useEffect(() => {
    if (!visible || !nowItem) return;
    setNowPlaying({ video: nowItem.video, upNext: queue.slice(active + 1, active + 4).map((i) => i.video) });
  }, [visible, nowItem, queue, active]);

  const onSoundButton = () => {
    if (muted || ttMuted) return soundOn();
    ttHandle.current?.mute();
    setMuted(true);
  };
  const silent = muted || ttMuted;
  // Full screen: only the video while it plays; pausing brings the buttons back
  const bare = full && !paused;
  const toggleFull = () => {
    setFull(!full);
    if (!full) toast('Full screen. Tap to pause and see the buttons.', { ms: 3200 });
  };

  const picksAhead = queue.slice(active).some((i) => i.pinned);
  if (ready && !hasVerticalSource(sources) && !picksAhead) {
    return (
      <div className={`absolute inset-0 grid place-items-center px-10 text-center ${visible ? '' : 'invisible'}`}>
        <TopSwitcher />
        <div className="space-y-4">
          <p className="text-lg font-semibold">TikTok and Shorts are off</p>
          <p className="text-sm text-dim">You turned them off in Choose. Turn one back on to swipe here, or watch videos in Explore.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => setSource('tiktok', true)} className="h-11 rounded-full bg-white px-5 text-sm font-semibold text-black">
              Turn on TikTok
            </button>
            <button type="button" onClick={() => setSource('shorts', true)} className="h-11 rounded-full px-5 text-sm font-semibold hairline">
              Turn on Shorts
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (ready && shortCount === 0 && !picksAhead) {
    return (
      <div className={`absolute inset-0 grid place-items-center px-10 text-center ${visible ? '' : 'invisible'}`}>
        <TopSwitcher />
        <div className="space-y-4">
          <p className="text-lg font-semibold">No new Shorts right now</p>
          <p className="text-sm text-dim">You’ve seen everything in this batch. Fresh videos are pulled in every few hours.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black"
          >
            Refresh
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`absolute inset-0 overflow-hidden bg-black ${visible ? '' : 'invisible'}`} aria-hidden={!visible}>
      {everVisible && (
        <FeedStage
          ref={stageRef}
          videoId={stageVideo?.video_id ?? null}
          loadKey={stageVideo ? settledItem.key : null}
          play={stagePlay}
          muted={muted}
          interactive={needsGesture}
          onStatus={setStage}
          progressRef={progressRef}
        />
      )}

      {!ready || !queue.length ? (
        <div className="absolute inset-0 grid place-items-center">
          <div className="animate-pulse opacity-60">
            <Logo size={44} />
          </div>
        </div>
      ) : (
        <div
          ref={containerRef}
          onScroll={onScroll}
          className={`relative z-10 h-full snap-y snap-mandatory overflow-y-scroll overscroll-contain no-scrollbar ${
            needsGesture ? 'pointer-events-none' : ''
          }`}
        >
          {queue.map((item, i) =>
            // Far from the screen: just an empty page of the right height (a long session
            // has hundreds of these; they shouldn't cost anything when the video changes)
            Math.abs(i - active) > renderWindow + 2 ? (
              <section key={item.key} className={SLIDE_CLASS} aria-label={item.video.title} />
            ) : (
              <ScrollSlide
                key={item.key}
                item={item}
                active={i === active}
                warm={visible && !tv && i === active + 1}
                settledHere={i === settled && i === active}
                render={Math.abs(i - active) <= renderWindow}
                visible={visible}
                revealed={onStage(item, i) && stage.started && stage.error == null}
                stagePlaying={onStage(item, i) && stage.state === 1}
                stageError={onStage(item, i) ? stage.error : null}
                needsGesture={i === settled && needsGesture}
                muted={muted}
                paused={paused && i === active}
                bare={bare}
                full={full}
                ttRef={i === active ? ttHandle : null}
                onTtMute={i === active ? setTtMuted : null}
                onSkip={() => i === activeRef.current && go(1)}
                onTap={onTap}
                onDoubleTap={() => !mine.plus.has(item.video.id) && toggle(item.video, 'plus')}
              />
            ),
          )}
        </div>
      )}

      {!full && <TopSwitcher />}

      {!bare && (
        <>
          {/* Full screen + sound — sit in the switcher row */}
          <button
            type="button"
            onClick={toggleFull}
            aria-label={full ? 'Exit full screen' : 'Full screen'}
            className="glass absolute top-[calc(env(safe-area-inset-top)+14px)] left-3 z-30 grid size-9 place-items-center rounded-full hairline"
          >
            {full ? <ShrinkIcon size={17} /> : <ExpandIcon size={17} />}
          </button>
          <button
            type="button"
            onClick={onSoundButton}
            aria-label={silent ? 'Turn sound on' : 'Mute'}
            className="glass absolute top-[calc(env(safe-area-inset-top)+14px)] right-3 z-30 grid size-9 place-items-center rounded-full hairline"
          >
            {silent ? <SoundOffIcon size={17} /> : <SoundOnIcon size={17} />}
          </button>
        </>
      )}

      {silent && ready && queue.length > 0 && (
        <button
          type="button"
          onClick={soundOn}
          className="glass absolute top-[calc(env(safe-area-inset-top)+62px)] left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold hairline animate-fade-in"
        >
          <SoundOffIcon size={15} /> Tap for sound
        </button>
      )}

      {/* Progress of the current Short */}
      <div className={`${full ? 'bottom-0' : 'bottom-nav-offset'} pointer-events-none absolute inset-x-0 z-20 h-[2px] bg-white/10`}>
        <div ref={progressRef} className="h-full origin-left scale-x-0 bg-white/85" />
      </div>
    </div>
  );
}

function ScrollSlide({
  item, active, warm, settledHere, render, visible, revealed, stagePlaying, stageError, needsGesture,
  muted, paused, bare, full, ttRef, onTtMute, onSkip, onTap, onDoubleTap,
}) {
  const { video, reason, repostedBy } = item;
  const { trackView, secores, toggleSecoreCreator } = useSpectax();
  const { openInfo } = useUI();
  const navigate = useNavigate();
  const channel = channelPath(video);
  const openChannel = () => (channel ? navigate(channel) : openInfo(video, { reason }));
  const isTikTok = video.platform === 'tiktok';
  const [ttPlaying, setTtPlaying] = useState(null);
  const [ttFailed, setTtFailed] = useState(false);
  const [ttGesture, setTtGesture] = useState(false);
  const [ttReady, setTtReady] = useState(false);
  const ttFreshDone = useRef(false);
  const [burst, setBurst] = useState(null);
  const tapTimer = useRef(null);
  const lastTap = useRef(0);

  const playing = isTikTok ? ttPlaying : stagePlaying;
  useWatchTimer({ key: item.key, active: active && visible, playing: playing === true, onThreshold: () => trackView(video) });

  useEffect(() => {
    if (!active) {
      setTtPlaying(null);
      setTtGesture(false);
      ttFreshDone.current = false;
    }
  }, [active]);

  // TikTok's player can be refused even a silent start → bring back its own start
  // screen (once) and let a tap in the middle reach its play button. Counted from
  // when its player is ready, not from the swipe, and time it says it's still loading
  // only counts a little: on mobile data that takes a while, and reloading it then
  // would only start the wait over.
  useEffect(() => {
    if (!isTikTok || !active || !visible || paused || ttFailed || ttPlaying || !ttReady) return undefined;
    let idle = 0;
    let total = 0;
    const t = setInterval(() => {
      total += 250;
      if (!ttRef?.current?.busy?.()) idle += 250;
      if (idle < 3500 && total < 10000) return;
      clearInterval(t);
      setTtGesture(true);
      if (!ttFreshDone.current) {
        ttFreshDone.current = true;
        ttRef?.current?.fresh();
      }
    }, 250);
    return () => clearInterval(t);
  }, [isTikTok, active, visible, paused, ttFailed, ttPlaying, ttReady, ttRef]);
  useEffect(() => {
    if (ttPlaying) setTtGesture(false);
  }, [ttPlaying]);
  // Our own cover whenever a TikTok isn't playing: TikTok's paused / stopped
  // screens ("More videos on TikTok") never show, nor the next one loading early
  const ttCover = isTikTok && !ttFailed && (!active || ttPlaying !== true);

  const failed = stageError != null || ttFailed;
  // A TikTok that won't play here: move on by itself, like YouTube ones do
  const skipRef = useRef(onSkip);
  skipRef.current = onSkip;
  useEffect(() => {
    if (!ttFailed || !active || !visible) return undefined;
    const t = setTimeout(() => skipRef.current?.(), 1800);
    return () => clearTimeout(t);
  }, [ttFailed, active, visible]);

  // Single tap → sound on / pause · double tap → Plus with a burst
  const onPointerUp = (e) => {
    const now = Date.now();
    if (now - lastTap.current < 280) {
      clearTimeout(tapTimer.current);
      lastTap.current = 0;
      const r = e.currentTarget.getBoundingClientRect();
      setBurst({ x: e.clientX - r.left, y: e.clientY - r.top, id: now });
      onDoubleTap();
      return;
    }
    lastTap.current = now;
    // While the player itself needs the tap, a tap beside its play button does nothing
    if (!gesture) tapTimer.current = setTimeout(onTap, 280);
  };

  const gesture = needsGesture || ttGesture;
  const secored = secores.creators.has(creatorKey(video.creator));

  return (
    <section className={SLIDE_CLASS} aria-label={video.title}>
      {render && (
        <>
          {/* Poster — fades away once the real video is playing underneath */}
          <div
            className="absolute inset-0 bg-ink transition-opacity ease-out"
            style={{ opacity: revealed && !isTikTok ? 0 : 1, transitionDuration: revealed ? '220ms' : '0ms' }}
          >
            <Thumb video={video} hiRes className="absolute inset-0 size-full" />
            {active && settledHere && !revealed && !failed && !isTikTok && !gesture && (
              <div className="absolute inset-0 grid place-items-center">
                <span className="size-9 animate-spin rounded-full border-2 border-white/15 border-t-white/80 [animation-delay:300ms]" />
              </div>
            )}
          </div>

          {isTikTok && (active || warm) && !ttFailed && (
            <TikTokPlayer
              ref={ttRef}
              video={video}
              active={active && visible && !paused}
              muted={muted}
              variant="feed"
              onPlayState={setTtPlaying}
              onMuteChange={onTtMute}
              onError={() => setTtFailed(true)}
              onStall={() => setTtFailed(true)}
              onReady={setTtReady}
              onNeedsTap={() => setTtGesture(true)}
            />
          )}

          {ttCover && (
            <div className="pointer-events-none absolute inset-0 z-[5] bg-ink" data-testid="tt-cover">
              <Thumb video={video} hiRes className="absolute inset-0 size-full" />
              {paused && <div className="absolute inset-0 bg-black/30" />}
              {/* Still loading (TikTok's player can be slow on mobile data): show it's coming */}
              {active && visible && !paused && !gesture && ttPlaying == null && (
                <div className="absolute inset-0 grid place-items-center">
                  <span className="size-9 animate-spin rounded-full border-2 border-white/15 border-t-white/80 [animation-delay:300ms]" />
                </div>
              )}
            </div>
          )}

          {/* Tap layer — keeps iframes from swallowing scroll gestures. When the browser
              needs a tap on the player itself, only the middle (its play button) lets
              taps through, so a stray tap can't hit the player's other buttons. */}
          {gesture ? (
            <>
              <div className="absolute inset-x-0 top-0 z-10 h-[35%]" onPointerUp={onPointerUp} />
              <div className="absolute inset-x-0 bottom-0 z-10 h-[38%]" onPointerUp={onPointerUp} />
              <div className="absolute top-[35%] left-0 z-10 h-[27%] w-[30%]" onPointerUp={onPointerUp} />
              <div className="absolute top-[35%] right-0 z-10 h-[27%] w-[30%]" onPointerUp={onPointerUp} />
            </>
          ) : (
            <div className="absolute inset-0 z-10" onPointerUp={onPointerUp} />
          )}

          {gesture && !failed && (
            <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
              <span className="flex flex-col items-center gap-3 animate-fade-in">
                <span className="grid size-[72px] place-items-center rounded-full bg-white/90 text-black shadow-2xl">
                  <PlayIcon size={30} />
                </span>
                <span className="glass rounded-full px-3.5 py-1.5 text-xs font-semibold hairline">
                  {muted ? 'Tap to play' : 'Tap to play with sound'}
                </span>
              </span>
            </div>
          )}

          {paused && !gesture && (
            <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
              <span className="grid size-[72px] place-items-center rounded-full bg-black/40 text-white backdrop-blur animate-pop">
                <PlayIcon size={30} />
              </span>
            </div>
          )}

          {failed && active && (
            <div className="pointer-events-auto absolute inset-x-8 top-1/2 z-20 -translate-y-1/2 rounded-2xl bg-black/70 p-4 text-center backdrop-blur hairline animate-fade-in">
              <p className="text-sm font-medium">Can’t play this one here</p>
              <p className="mt-1 text-xs text-dim">Skipping to the next…</p>
            </div>
          )}

          {burst && (
            <span
              key={burst.id}
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 animate-burst text-white drop-shadow-2xl"
              style={{ left: burst.x, top: burst.y }}
              onAnimationEnd={() => setBurst(null)}
            >
              <PlusIcon size={88} strokeWidth={2.6} />
            </span>
          )}

          {!bare && (
          <>
          <div className="scrim-top pointer-events-none absolute inset-x-0 top-0 z-10 h-28" />
          <div className="scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 z-10 h-80" />

          {/* Right rail: creator + actions */}
          <div className={`${full ? 'bottom-safe' : 'bottom-nav-offset'} pointer-events-auto absolute right-2.5 z-20 mb-5 flex flex-col items-center gap-5`}>
            <div className="relative mb-1">
              <button type="button" onClick={openChannel} aria-label={`${video.creator}’s channel`} className="block">
                <Avatar profile={{ display_name: video.creator, username: creatorKey(video.creator) }} size={46} className="ring-2 ring-white/90" />
              </button>
              <button
                type="button"
                onClick={() => toggleSecoreCreator(video.creator)}
                aria-label={secored ? `Un-Secore ${video.creator}` : `Secore ${video.creator}`}
                aria-pressed={secored}
                className={`absolute -bottom-2 left-1/2 grid size-5 -translate-x-1/2 place-items-center rounded-full transition-colors ${
                  secored ? 'bg-white/25 text-white backdrop-blur' : 'bg-white text-black'
                }`}
              >
                {secored ? <span className="text-[10px] leading-none font-bold">✓</span> : <PlusIcon size={13} strokeWidth={3} />}
              </button>
            </div>
            <ActionStack video={video} />
          </div>

          {/* Caption: name → their channel · the rest → info drawer */}
          <div className={`${full ? 'bottom-safe' : 'bottom-nav-offset'} pointer-events-auto absolute right-[76px] left-4 z-20 mb-5 space-y-2`}>
            <RepostedTag users={repostedBy} />
            <button
              type="button"
              onClick={openChannel}
              className="flex max-w-full items-center gap-2 text-left text-[15px] font-bold tracking-tight drop-shadow"
              aria-label={`${video.creator}’s channel`}
            >
              <span className="truncate">{video.creator || 'Unknown'}</span>
              {reason === 'secore' && (
                <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-semibold backdrop-blur">Secored</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => openInfo(video, { reason })}
              className="block w-full text-left"
              aria-label={`Details for ${video.title}`}
            >
              <p className="line-clamp-2 text-[13.5px] leading-snug text-white/90 drop-shadow">{video.title}</p>
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-white/55">
                <span>{platformLabel(video.platform, video.format)}</span>
                {video.views > 0 && <span>· {compact(video.views)} views</span>}
                <span className="text-white/40">· more</span>
              </p>
            </button>
          </div>
          </>
          )}
        </>
      )}
    </section>
  );
}
