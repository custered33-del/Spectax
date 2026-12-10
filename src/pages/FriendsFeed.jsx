import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSpectax } from '../context/SpectaxContext.jsx';
import TopSwitcher from '../components/TopSwitcher.jsx';
import VideoCard from '../components/VideoCard.jsx';
import Avatar from '../components/Avatar.jsx';
import SecoreButton from '../components/SecoreButton.jsx';
import { timeAgo } from '../lib/format.js';

/** Friends filter — everything your Friends (mutual Secores) have Iss'd. */
export default function FriendsFeed() {
  const { ready, api, uid, friends, friendReposts, videosById, secores } = useSpectax();
  const [social, setSocial] = useState({ secoredBy: [] });
  const [suggested, setSuggested] = useState([]);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    api.getSocial(uid).then((s) => alive && setSocial(s)).catch(() => {});
    api
      .suggestUsers(uid, new Set([...secores.users, uid]))
      .then((s) => alive && setSuggested(s))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ready, api, uid, secores.users, friends.length]);

  const items = useMemo(() => {
    const byVideo = new Map();
    for (const r of friendReposts) {
      const video = videosById.get(r.video_id);
      if (!video || !r.user) continue;
      const entry = byVideo.get(r.video_id) || { video, users: [], latest: r.created_at };
      if (!entry.users.some((u) => u.id === r.user.id)) entry.users.push(r.user);
      if (r.created_at > entry.latest) entry.latest = r.created_at;
      byVideo.set(r.video_id, entry);
    }
    return [...byVideo.values()].sort((a, b) => new Date(b.latest) - new Date(a.latest));
  }, [friendReposts, videosById]);

  const secoresYou = social.secoredBy.filter((p) => !secores.users.has(p.id));
  const others = suggested.filter((p) => !secoresYou.some((s) => s.id === p.id));

  return (
    <div className="h-full overflow-y-auto pb-nav no-scrollbar">
      <TopSwitcher floating={false} />

      {/* Friends rail */}
      {friends.length > 0 && (
        <div className="flex gap-4 overflow-x-auto px-4 pt-4 pb-1 no-scrollbar">
          {friends.map((f) => (
            <Link key={f.id} to={`/u/${f.username}`} className="flex w-14 shrink-0 flex-col items-center gap-1.5">
              <Avatar profile={f} size={52} />
              <span className="w-full truncate text-center text-[11px] text-white/80">{f.username}</span>
            </Link>
          ))}
        </div>
      )}

      {secoresYou.length > 0 && (
        <section className="mx-3 mt-4 space-y-3 rounded-3xl bg-surface p-4 hairline">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Secores you</h2>
          {secoresYou.map((p) => (
            <PersonRow key={p.id} profile={p} hint="Secore back to become Friends" />
          ))}
        </section>
      )}

      {items.length > 0 ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-5 p-3">
          {items.map(({ video, users, latest }) => (
            <VideoCard key={video.id} video={video} repostedBy={users} meta={timeAgo(latest)} />
          ))}
        </div>
      ) : (
        ready && (
          <div className="px-8 pt-14 pb-6 text-center">
            <p className="text-base font-semibold">
              {api.mode === 'local' ? 'Friends need an account' : friends.length ? 'Quiet in here' : 'Find your Friends'}
            </p>
            <p className="mx-auto mt-2 max-w-64 text-sm leading-relaxed text-dim">
              {api.mode === 'local'
                ? 'You’re watching as a guest on this device. Friends, Iss feeds and sync switch on with Spectax accounts.'
                : friends.length
                  ? 'When your Friends Iss (=) a video, it shows up here.'
                  : 'Secore someone and when they Secore you back, you’re Friends. Their Iss (=) reposts land here and nudge your For You.'}
            </p>
          </div>
        )
      )}

      {others.length > 0 && (
        <section className="mx-3 mt-2 space-y-3 rounded-3xl bg-surface p-4 hairline">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">People on Spectax</h2>
          {others.map((p) => (
            <PersonRow key={p.id} profile={p} />
          ))}
        </section>
      )}
    </div>
  );
}

export function PersonRow({ profile, hint }) {
  return (
    <div className="flex items-center gap-3">
      <Link to={`/u/${profile.username}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar profile={profile} size={40} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{profile.display_name || profile.username}</p>
          <p className="truncate text-xs text-dim">{hint || `@${profile.username}`}</p>
        </div>
      </Link>
      <SecoreButton profile={profile} size="sm" />
    </div>
  );
}
