import { useEffect, useRef, useState } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import { useXPosts } from '../lib/xfeed.js';
import { compact, timeAgo } from '../lib/format.js';
import { PlayIcon } from './icons.jsx';

const h2 = 'px-4 text-[13px] font-semibold tracking-tight';

const XMark = ({ size = 13 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.48 21H2.4l7.17-8.2L2 3h6.33l4.36 5.77L17.75 3Zm-1.08 16.17h1.7L7.4 4.74H5.57l11.1 14.43Z" />
  </svg>
);
const Heart = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" strokeLinejoin="round" />
  </svg>
);
const Repost = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9V7a2 2 0 0 1 2-2h11l-3-3M20 15v2a2 2 0 0 1-2 2H7l3 3" />
  </svg>
);

const Reply = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 5h16v11H9l-5 4V5Z" />
  </svg>
);

const hide = (e) => (e.currentTarget.style.visibility = 'hidden'); // a picture X won't give: no broken icon
const small = (url) => `${url}?name=small`;
const ratio = (m) => (m.w > 0 && m.h > 0 ? Math.min(1.6, Math.max(0.6, m.w / m.h)) : 16 / 9);

/** Only one X video plays at a time (they live in little frames, see Video). */
const playing = new Set();
function onlyThis(v) {
  for (const other of playing) if (other !== v) other.pause();
}

const esc = (u) => String(u).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/**
 * X's video server turns away requests that say they come from another site, so
 * the video plays in a tiny same-site frame whose page sends no "came from".
 */
const frameDoc = (m) =>
  `<!doctype html><meta name="referrer" content="no-referrer"><style>html,body{margin:0;height:100%;background:#000;overflow:hidden}video{display:block;width:100%;height:100%;object-fit:contain}</style>` +
  `<video src="${esc(m.mp4)}" poster="${esc(m.poster)}" controls playsinline preload="auto"${m.type === 'gif' ? ' loop muted' : ''}></video>`;

function Video({ m, label }) {
  const [on, setOn] = useState(false);
  const box = useRef(null);
  const video = useRef(null);
  useEffect(() => {
    if (on) box.current?.focus({ preventScroll: true });
    return () => {
      if (video.current) playing.delete(video.current);
    };
  }, [on]);
  const hook = (e) => {
    const v = e.currentTarget.contentDocument?.querySelector('video');
    if (!v) return;
    video.current = v;
    playing.add(v);
    v.addEventListener('play', () => onlyThis(v));
    v.play().catch(() => {}); // no sound allowed yet: its own play button is there
  };
  // TV remote / keyboard: OK or Space on the frame plays and pauses
  const keys = (e) => {
    const v = video.current;
    if (!v || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  const boxClass = 'relative block w-full overflow-hidden rounded-xl bg-black';
  if (on) {
    return (
      <div ref={box} tabIndex={0} onKeyDown={keys} className={boxClass} style={{ aspectRatio: ratio(m) }} aria-label={`Video: ${label}`}>
        <iframe
          data-xvideo
          title={`Video: ${label}`}
          srcDoc={frameDoc(m)}
          referrerPolicy="no-referrer"
          allow="autoplay; fullscreen; picture-in-picture"
          allowFullScreen
          tabIndex={-1}
          onLoad={hook}
          className="absolute inset-0 size-full border-0"
        />
      </div>
    );
  }
  return (
    <button type="button" onClick={() => setOn(true)} className={boxClass} style={{ aspectRatio: ratio(m) }} aria-label={`Play video: ${label}`}>
      <img src={small(m.poster)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hide} className="absolute inset-0 size-full object-cover" />
      <span className="absolute inset-0 grid place-items-center">
        <span className="grid size-12 place-items-center rounded-full bg-black/60 text-white">
          <PlayIcon size={22} />
        </span>
      </span>
      {m.seconds > 0 && (
        <span className="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold">
          {Math.floor(m.seconds / 60)}:{String(m.seconds % 60).padStart(2, '0')}
        </span>
      )}
    </button>
  );
}

function Media({ media, label }) {
  if (!media.length) return null;
  const video = media.find((m) => m.mp4);
  if (video) return <Video m={video} label={label} />;
  if (media.length === 1) {
    return (
      <div className="overflow-hidden rounded-xl bg-surface" style={{ aspectRatio: ratio(media[0]) }}>
        <img src={small(media[0].url)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={hide} className="size-full object-cover" />
      </div>
    );
  }
  return (
    <div className="grid aspect-[16/10] grid-cols-2 gap-0.5 overflow-hidden rounded-xl">
      {media.slice(0, 4).map((m, i) => (
        <img
          key={m.url}
          src={small(m.url)}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer" onError={hide}
          className={`size-full min-h-0 object-cover bg-surface ${media.length === 3 && i === 0 ? 'row-span-2' : ''}`}
        />
      ))}
    </div>
  );
}

/** One X post: who, when, the words, its photos or video, likes and reposts. */
export function XPostCard({ post, clamp = true }) {
  const [open, setOpen] = useState(!clamp);
  const hasVideo = post.media.some((m) => m.mp4);
  const label = `${post.name} on X`;
  return (
    <article
      className="flex min-w-0 flex-col gap-2.5 rounded-2xl bg-surface p-3 hairline"
      aria-label={label}
      tabIndex={hasVideo ? undefined : 0}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && setOpen((o) => !o)}
    >
      {post.reposted_by && (
        <p className="flex items-center gap-1.5 text-[11px] text-dim">
          <Repost /> @{post.reposted_by} reposted
        </p>
      )}
      <header className="flex items-center gap-2.5">
        {post.avatar ? (
          <img src={post.avatar} alt="" loading="lazy" referrerPolicy="no-referrer" onError={hide} className="size-9 shrink-0 rounded-full bg-black" />
        ) : (
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-black text-sm font-semibold">{post.name[0]}</span>
        )}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[13px] font-semibold">{post.name}</p>
          <p className="truncate text-[11px] text-dim">
            @{post.handle}
            {post.created_at && ` · ${timeAgo(post.created_at)}`}
          </p>
        </div>
        <span className="text-white/60">
          <XMark />
        </span>
      </header>
      {post.text && (
        <p
          onClick={() => setOpen((o) => !o)}
          className={`whitespace-pre-line text-[13px] leading-snug break-words ${open ? '' : post.media.length ? 'line-clamp-3' : 'line-clamp-6'}`}
        >
          {post.text}
        </p>
      )}
      <Media media={post.media} label={label} />
      <footer className="flex items-center gap-4 text-[11px] text-dim">
        <span className="flex items-center gap-1" aria-label={`${post.likes} likes`}>
          <Heart /> {compact(post.likes)}
        </span>
        {post.reposts > 0 && (
          <span className="flex items-center gap-1" aria-label={`${post.reposts} reposts`}>
            <Repost /> {compact(post.reposts)}
          </span>
        )}
        {post.replies > 0 && (
          <span className="flex items-center gap-1" aria-label={`${post.replies} replies`}>
            <Reply /> {compact(post.replies)}
          </span>
        )}
      </footer>
    </article>
  );
}

/** Explore → For You: a sideways row of random X posts (videos first). */
export function XShelf() {
  const { sources } = useSpectax();
  const { posts } = useXPosts(sources.x);
  if (!sources.x || !posts.length) return null;
  const withVideo = posts.filter((p) => p.media.some((m) => m.mp4));
  const list = [...withVideo.slice(0, 8), ...posts.filter((p) => !withVideo.includes(p))].slice(0, 14);
  return (
    <section className="pt-4" aria-label="From X">
      <h2 className={`${h2} flex items-center gap-1.5 pb-2.5`}>
        <XMark size={12} /> From X
      </h2>
      <div className="flex items-start gap-3 overflow-x-auto px-3 no-scrollbar">
        {list.map((p) => (
          <div key={p.id} className="w-[78%] shrink-0 @2xl:w-[42%] @4xl:w-[30%] @6xl:w-[23%]">
            <XPostCard post={p} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Explore → X: every post, in a random order (Videos / Everything). */
export default function XTab() {
  const { sources } = useSpectax();
  const { posts, loading } = useXPosts(sources.x);
  const [onlyVideos, setOnlyVideos] = useState(false);
  const list = onlyVideos ? posts.filter((p) => p.media.some((m) => m.mp4)) : posts;

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-3 p-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-56 animate-pulse rounded-2xl bg-surface" />
        ))}
      </div>
    );
  }
  if (!posts.length) {
    return (
      <div className="px-10 py-20 text-center">
        <p className="text-sm font-medium">No X posts right now</p>
        <p className="mt-1 text-xs text-dim">X only lets us read a little at a time. Have a look again later.</p>
      </div>
    );
  }
  const pill = (on) => `rounded-full px-3 py-1 text-[11px] font-semibold ${on ? 'bg-white/90 text-black' : 'bg-surface text-white/70 hairline'}`;
  return (
    <>
      <div className="flex gap-2 px-3 pt-3">
        <button type="button" className={pill(!onlyVideos)} onClick={() => setOnlyVideos(false)} aria-pressed={!onlyVideos}>
          Everything
        </button>
        <button type="button" className={pill(onlyVideos)} onClick={() => setOnlyVideos(true)} aria-pressed={onlyVideos}>
          Videos
        </button>
      </div>
      <div className="columns-1 gap-3 p-3 @2xl:columns-2 @5xl:columns-3">
        {list.slice(0, 150).map((p) => (
          <div key={p.id} className="mb-3 break-inside-avoid">
            <XPostCard post={p} clamp={false} />
          </div>
        ))}
      </div>
    </>
  );
}
