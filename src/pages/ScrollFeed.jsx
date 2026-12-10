import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import VideoPlayer from '../components/player/VideoPlayer.jsx';
import Thumb from '../components/Thumb.jsx';
import TopSwitcher from '../components/TopSwitcher.jsx';
import RepostedTag from '../components/RepostedTag.jsx';
import { ActionStack } from '../components/ActionButtons.jsx';
import { SoundOffIcon, SoundOnIcon, PlusIcon, LinkIcon, Logo } from '../components/icons.jsx';
import { useWatchTimer } from '../hooks/useWatchTimer.js';

const BATCH = 12;
// Survives tab switches so returning to Scroll resumes exactly where you were.
const feedCache = { uid: null, queue: [], active: 0, batchNo: 0 };
const RENDER_WINDOW = 3; // slides further than this from the active one render as empty shells

/**
 * Scroll View — full-screen vertical snap feed of TikTok + YouTube Shorts,
 * ranked by the For You algorithm and re-ranked live as you Plus / Save / Iss.
 */
export default function ScrollFeed() {
  const { ready, uid, buildFeed, tasteVersion, videos, toggle, mine } = useSpectax();
  const { muted, toggleMuted, openAddLink } = useUI();
  const cached = feedCache.uid === uid;
  const [queue, setQueue] = useState(() => (cached ? feedCache.queue : []));
  const [active, setActive] = useState(() => (cached ? feedCache.active : 0));
  const [hintSeen, setHintSeen] = useState(!muted);
  const containerRef = useRef(null);
  const batchNo = useRef(cached ? feedCache.batchNo : 0);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    Object.assign(feedCache, { uid, queue, active, batchNo: batchNo.current });
  }, [uid, queue, active]);

  // Restore scroll position once the restored queue is on screen
  const restored = useRef(false);
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (restored.current || !el || !queue.length) return;
    restored.current = true;
    if (activeRef.current) el.scrollTop = activeRef.current * el.clientHeight;
  });

  const makeBatch = useCallback(
    (exclude) => {
      batchNo.current += 1;
      const n = batchNo.current;
      return buildFeed({ format: 'short', limit: BATCH, exclude, seedOffset: n }).map((item) => ({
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
    if (ready && queue.length === 0 && shortCount > 0) setQueue(makeBatchRef.current(new Set()));
  }, [ready, queue.length, shortCount]);

  // Infinite feed: append the next ranked batch near the end (recycling, never back-to-back repeats)
  useEffect(() => {
    if (!queue.length || active < queue.length - 3) return;
    setQueue((q) => {
      const recent = new Set(q.slice(-Math.min(3, shortCount - 1)).map((i) => i.video.id));
      let more = makeBatchRef.current(recent);
      if (!more.length) more = makeBatchRef.current(new Set());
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
        const keep = q.slice(0, activeRef.current + 2);
        return [...keep, ...makeBatchRef.current(new Set(keep.map((i) => i.video.id)))];
      });
    }, 500);
    return () => clearTimeout(t);
  }, [tasteVersion]);

  // Active slide = whichever is snapped into view
  const onScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const i = Math.round(el.scrollTop / el.clientHeight);
    if (i !== activeRef.current) setActive(i);
  };

  const go = useCallback((dir) => {
    const el = containerRef.current;
    el?.scrollBy({ top: dir * el.clientHeight, behavior: 'smooth' });
  }, []);

  // Desktop: ↑/↓ or j/k to move, m to (un)mute
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, [role="dialog"]')) return;
      if (e.key === 'ArrowDown' || e.key === 'j') (e.preventDefault(), go(1));
      if (e.key === 'ArrowUp' || e.key === 'k') (e.preventDefault(), go(-1));
      if (e.key === 'm') toggleMuted();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, toggleMuted]);

  const onToggleMute = () => {
    setHintSeen(true);
    toggleMuted();
  };

  if (ready && shortCount === 0) {
    return (
      <div className="relative grid h-full place-items-center px-10 text-center">
        <TopSwitcher />
        <div className="space-y-4">
          <p className="text-lg font-semibold">Your Scroll is empty</p>
          <p className="text-sm text-dim">Add a TikTok or YouTube Shorts link to start your feed.</p>
          <button
            type="button"
            onClick={() => openAddLink()}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-black"
          >
            <LinkIcon size={18} /> Add a link
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full">
      <TopSwitcher />

      {/* Sound toggle — sits in the switcher row */}
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={muted ? 'Unmute' : 'Mute'}
        className="glass absolute top-[calc(env(safe-area-inset-top)+14px)] right-3 z-30 grid size-9 place-items-center rounded-full hairline"
      >
        {muted ? <SoundOffIcon size={17} /> : <SoundOnIcon size={17} />}
      </button>

      {/* First-run hint (taps fall through to the video, which unmutes) */}
      {ready && queue.length > 0 && muted && !hintSeen && (
        <div className="pointer-events-none absolute inset-x-0 top-[42%] z-20 flex justify-center">
          <span className="glass flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold hairline">
            <SoundOffIcon size={16} /> Tap to unmute
          </span>
        </div>
      )}

      {!ready || !queue.length ? (
        <div className="grid h-full place-items-center">
          <div className="animate-pulse opacity-60">
            <Logo size={44} />
          </div>
        </div>
      ) : (
        <div
          ref={containerRef}
          onScroll={onScroll}
          className="h-full snap-y snap-mandatory overflow-y-scroll overscroll-contain no-scrollbar"
        >
          {queue.map((item, i) => (
            <ScrollSlide
              key={item.key}
              item={item}
              active={i === active}
              near={Math.abs(i - active) <= 1}
              render={Math.abs(i - active) <= RENDER_WINDOW}
              muted={muted}
              onTap={onToggleMute}
              onDoubleTap={() => !mine.plus.has(item.video.id) && toggle(item.video, 'plus')}
              onSkip={() => i === activeRef.current && go(1)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ScrollSlide({ item, active, near, render, muted, onTap, onDoubleTap, onSkip }) {
  const { video, reason, repostedBy } = item;
  const { trackView } = useSpectax();
  const { openInfo } = useUI();
  const [playing, setPlaying] = useState(null);
  const [burst, setBurst] = useState(null);
  const tapTimer = useRef(null);
  const lastTap = useRef(0);

  useWatchTimer({ key: item.key, active, playing, onThreshold: () => trackView(video) });
  useEffect(() => {
    if (!active) setPlaying(null);
  }, [active]);

  // Single tap → mute toggle · double tap → Plus with a burst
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
    tapTimer.current = setTimeout(onTap, 280);
  };

  // Embed refused (removed / embedding disabled) → show fallback briefly, then move on
  const onUnavailable = (reasonCode) => {
    setPlaying(false); // a failed embed never counts as watched
    if (typeof reasonCode === 'number') setTimeout(onSkip, 2500);
  };

  // TikTok embeds only mount when active (they ignore pause before ready); YouTube preloads neighbours.
  const mountPlayer = video.platform === 'tiktok' ? active : near;

  return (
    <section className="relative h-full w-full snap-start snap-always overflow-hidden bg-black" aria-label={video.title}>
      {render && (
        <>
          <Thumb video={video} className="absolute inset-0 size-full scale-110 opacity-50 blur-2xl" />
          {mountPlayer && (
            <VideoPlayer
              video={video}
              active={active}
              muted={muted}
              variant="feed"
              onPlayState={setPlaying}
              onUnavailable={onUnavailable}
            />
          )}

          {/* Tap layer — keeps iframes from swallowing scroll gestures */}
          <div className="absolute inset-0 z-10" onPointerUp={onPointerUp} />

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

          <div className="scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 z-10 h-72" />

          {/* Right-edge action stack */}
          <div className="bottom-nav-offset absolute right-3 z-20 mb-5">
            <ActionStack video={video} />
          </div>

          {/* Title → info drawer (platform badges stay hidden until asked for) */}
          <div className="bottom-nav-offset absolute right-20 left-4 z-20 mb-6 space-y-1.5">
            <RepostedTag users={repostedBy} />
            <button
              type="button"
              onClick={() => openInfo(video, { reason })}
              className="block w-full text-left"
              aria-label={`Details for ${video.title}`}
            >
              <p className="truncate text-[15px] font-semibold drop-shadow">{video.creator || 'Unknown'}</p>
              <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-white/85 drop-shadow">
                {video.title}
                <span className="ml-1 text-white/50">· more</span>
              </p>
            </button>
          </div>
        </>
      )}
    </section>
  );
}
