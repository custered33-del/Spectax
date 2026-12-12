import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import Avatar from './Avatar.jsx';
import Thumb from './Thumb.jsx';
import { ConnuxIcon, GridIcon, Logo, PlatformDot, ScrollIcon } from './icons.jsx';
import { useNowPlaying } from '../lib/nowPlaying.js';
import { platformLabel } from '../lib/platforms.js';
import { compact } from '../lib/format.js';

/**
 * The big-screen layout (TVs, the Windows app, computers, iPads sideways):
 * a menu on the left, the video in the middle, what's playing on the right.
 */

const FriendsIcon = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
    <circle cx="9" cy="8.5" r="3.4" />
    <path d="M2.8 19.5c.8-3 3.2-4.9 6.2-4.9s5.4 1.9 6.2 4.9" />
    <path d="M15.5 5.4a3.4 3.4 0 0 1 0 6.3M17.6 14.9c1.8.7 3 2.3 3.6 4.6" />
  </svg>
);

/** The blurred picture of what's playing, behind everything, with the Spectax colours. */
export function Backdrop() {
  const now = useNowPlaying();
  const { tv } = useUI();
  const src = now?.video?.thumbnail_url;
  // TVs: a still, flat wash of the same colours (a blurred, moving picture is too heavy for them)
  if (tv) {
    return (
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(60% 70% at 0% 0%, rgb(37 244 238 / 0.10), transparent 70%), radial-gradient(60% 70% at 100% 100%, rgb(145 70 255 / 0.12), transparent 70%), #0a0a0a' }}
        aria-hidden
      />
    );
  }
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {src && <img key={src} src={src} alt="" className="absolute inset-0 size-full scale-125 object-cover opacity-30 blur-3xl animate-fade-in" />}
      <div className="absolute -top-1/3 -left-1/4 size-[70%] rounded-full bg-[radial-gradient(circle,#25F4EE_0%,transparent_60%)] opacity-[0.12] blur-[100px] animate-aurora" />
      <div className="absolute -right-1/4 -bottom-1/3 size-[70%] rounded-full bg-[radial-gradient(circle,#9146FF_0%,transparent_60%)] opacity-[0.14] blur-[100px] animate-aurora [animation-delay:-9s]" />
      <div className="absolute inset-0 bg-ink/55" />
    </div>
  );
}

export function SideRail() {
  const auth = useAuth();
  const { tv } = useUI();
  const item = ({ isActive }) =>
    `flex items-center gap-4 rounded-2xl px-4 py-3 text-[15px] font-semibold transition-colors outline-none ${
      isActive ? 'bg-white text-black' : 'text-white/70 hover:bg-white/10 hover:text-white focus:bg-white/15 focus:text-white'
    }`;
  return (
    <nav aria-label="Spectax" data-rail className="relative z-10 flex w-[clamp(200px,19vw,260px)] shrink-0 flex-col gap-1.5 px-4 py-7">
      <div className="mb-7 flex items-center gap-3 px-3">
        <Logo size={36} />
        <span className="text-xl font-black tracking-tight">Spectax</span>
      </div>
      <NavLink to="/" end className={item}>
        <ScrollIcon /> For You
      </NavLink>
      <NavLink to="/explore" className={item}>
        <GridIcon /> Explore
      </NavLink>
      <NavLink to="/friends" className={item}>
        <FriendsIcon /> Friends
      </NavLink>
      <NavLink to="/connux" className={item}>
        <ConnuxIcon /> Connux
      </NavLink>
      <NavLink to="/profile" className={item}>
        <Avatar profile={auth.profile} size={24} /> Profile
      </NavLink>
      <p className="mt-auto px-3 text-[11px] leading-relaxed text-faint">
        {tv ? 'Use the arrows on your remote to move, OK to choose.' : 'Ad-free. Always.'}
      </p>
    </nav>
  );
}

const HINTS = {
  tv: [
    ['▲ ▼', 'Next or previous video'],
    ['OK', 'Pause, play, sound'],
    ['◀', 'Menu'],
    ['▶', 'Plus, Save, Iss'],
  ],
  wide: [
    ['↑ ↓', 'Next or previous video'],
    ['Space', 'Pause or play'],
    ['M', 'Sound on or off'],
  ],
};

/** What's playing and what's next, plus the keys to use. */
export function NowPanel() {
  const now = useNowPlaying();
  const { layout } = useUI();
  const v = now?.video;
  return (
    <aside className="relative z-10 flex w-[clamp(240px,26vw,380px)] shrink-0 flex-col gap-6 overflow-hidden px-7 py-8" aria-label="Now playing">
      {v ? (
        <div key={v.id} className="space-y-3 animate-rise">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-dim">
            <PlatformDot platform={v.platform} /> {platformLabel(v.platform, v.format)}
          </p>
          <h2 className="line-clamp-4 text-[clamp(18px,2vw,26px)] leading-tight font-bold tracking-tight">{v.title}</h2>
          <p className="flex items-center gap-2 text-sm text-white/80">
            <Avatar profile={{ username: v.creator }} size={26} />
            <span className="truncate font-semibold">{v.creator}</span>
          </p>
          {v.views > 0 && <p className="text-xs text-dim">{compact(v.views)} views</p>}
        </div>
      ) : (
        <div className="h-32 animate-pulse rounded-2xl bg-white/5" />
      )}

      {now?.upNext?.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-dim">Up next</p>
          {now.upNext.map((n) => (
            <div key={n.id} className="flex items-center gap-3">
              <div className="relative aspect-[9/16] w-10 shrink-0 overflow-hidden rounded-lg bg-surface">
                <Thumb video={n} className="absolute inset-0 size-full" />
              </div>
              <div className="min-w-0">
                <p className="line-clamp-2 text-[13px] leading-snug font-medium text-white/85">{n.title}</p>
                <p className="truncate text-[11px] text-dim">{n.creator}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <dl className="mt-auto space-y-2">
        {(HINTS[layout] || HINTS.wide).map(([key, what]) => (
          <div key={key} className="flex items-center gap-3 text-xs text-white/60">
            <dt className="min-w-12 rounded-lg bg-white/10 px-2 py-1 text-center text-[11px] font-bold text-white/85">{key}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </aside>
  );
}
