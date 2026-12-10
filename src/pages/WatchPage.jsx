import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSpectax } from '../context/SpectaxContext.jsx';
import VideoPlayer from '../components/player/VideoPlayer.jsx';
import { compact, timeAgo } from '../lib/format.js';
import { ActionBar } from '../components/ActionButtons.jsx';
import SecoreButton from '../components/SecoreButton.jsx';
import Avatar from '../components/Avatar.jsx';
import RepostedTag from '../components/RepostedTag.jsx';
import Thumb from '../components/Thumb.jsx';
import { BackIcon, PlatformDot } from '../components/icons.jsx';
import { useWatchTimer } from '../hooks/useWatchTimer.js';
import { platformLabel, twitchLabel } from '../lib/platforms.js';

/** Distraction-free in-app player for any video (long-form first, shorts in 9:16). */
export default function WatchPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { ready, videosById, fetchVideo, trackView, buildFeed, friendRepostMap, affinity } = useSpectax();
  const [missing, setMissing] = useState(false);
  const [playing, setPlaying] = useState(null);
  const video = videosById.get(id);

  useEffect(() => {
    setMissing(false);
    setPlaying(null);
    if (ready && !videosById.has(id)) fetchVideo(id).then((v) => !v && setMissing(true)).catch(() => setMissing(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready]);

  useEffect(() => {
    document.querySelector('[data-watch-scroll]')?.scrollTo({ top: 0 });
  }, [id]);

  useWatchTimer({ key: id, active: Boolean(video), playing, onThreshold: () => video && trackView(video) });

  const upNext = useMemo(
    () =>
      video
        ? buildFeed({ format: video.format === 'long' ? 'long' : 'all', limit: 12, exclude: new Set([video.id]) })
        : [],
    // Rank once per video so the list doesn't reshuffle while you watch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [video?.id, ready],
  );

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/explore'));

  if (missing) {
    return (
      <div className="grid h-full place-items-center px-10 text-center">
        <div className="space-y-3">
          <p className="text-sm font-medium">This video isn’t on Spectax.</p>
          <Link to="/explore" className="text-xs text-dim underline">
            Back to Explore
          </Link>
        </div>
      </div>
    );
  }

  const isShort = video?.format === 'short';

  return (
    <div data-watch-scroll className="h-full overflow-y-auto pb-safe no-scrollbar">
      <header className="sticky top-0 z-30 flex items-center gap-2 bg-ink/85 px-2 pt-safe backdrop-blur-xl">
        <button type="button" onClick={back} aria-label="Back" className="grid size-11 place-items-center rounded-full">
          <BackIcon />
        </button>
        {video && (
          <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-dim">
            <PlatformDot platform={video.platform} />
            {platformLabel(video.platform, video.format)}
            {video.platform === 'twitch' && ` · ${twitchLabel(video.video_id)}`}
          </span>
        )}
      </header>

      <div className={isShort ? 'flex justify-center bg-black' : 'bg-black'}>
        <div className={`relative overflow-hidden bg-black ${isShort ? 'aspect-[9/16] h-[70dvh] max-w-full' : 'aspect-video w-full'}`}>
          {video ? (
            <VideoPlayer video={video} active muted={false} variant="full" onPlayState={setPlaying} />
          ) : (
            <div className="absolute inset-0 animate-pulse bg-surface" />
          )}
        </div>
      </div>

      {video && (
        <div className="space-y-5 px-4 pt-4 pb-10">
          <div className="space-y-2">
            <h1 className="text-[17px] font-semibold leading-snug">{video.title || 'Untitled'}</h1>
            {video.views > 0 && (
              <p className="text-xs text-dim">
                {compact(video.views)} views · {timeAgo(video.created_at)} ago
              </p>
            )}
            <RepostedTag users={friendRepostMap.get(video.id)} />
          </div>

          <div className="flex items-center gap-3">
            <Avatar profile={{ username: video.creator, display_name: video.creator }} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{video.creator || 'Unknown creator'}</p>
              <p className="text-xs text-dim">{platformLabel(video.platform, video.format)}</p>
            </div>
            {video.creator && <SecoreButton creator={video.creator} />}
          </div>

          <ActionBar video={video} />

          {video.tags?.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {video.tags.map((t) => (
                <span
                  key={t}
                  className={`rounded-full px-3 py-1 text-xs ${affinity.tags[t] ? 'bg-white/90 text-black' : 'bg-surface text-white/75 hairline'}`}
                >
                  #{t}
                </span>
              ))}
            </div>
          )}

          {upNext.length > 0 && (
            <section className="space-y-3 pt-2">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Up next for you</h2>
              <ul className="space-y-3">
                {upNext.map(({ video: v, repostedBy }) => (
                  <li key={v.id}>
                    <Link to={`/watch/${v.id}`} replace className="flex gap-3">
                      <div className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-xl bg-surface hairline">
                        <Thumb video={v} className="absolute inset-0 size-full" />
                      </div>
                      <div className="min-w-0 space-y-1 py-0.5">
                        <p className="line-clamp-2 text-[13px] font-medium leading-snug">{v.title}</p>
                        <p className="flex items-center gap-1.5 truncate text-[11px] text-dim">
                          <PlatformDot platform={v.platform} /> {v.creator}
                        </p>
                        <RepostedTag users={repostedBy} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
