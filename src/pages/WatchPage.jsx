import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSpectax } from '../context/SpectaxContext.jsx';
import VideoPlayer from '../components/player/VideoPlayer.jsx';
import LongPlayer from '../components/player/LongPlayer.jsx';
import TikTokLivePlayer from '../components/player/TikTokLivePlayer.jsx';
import { useUI } from '../context/UIContext.jsx';
import { compact, timeAgo } from '../lib/format.js';
import { ActionBar } from '../components/ActionButtons.jsx';
import SecoreButton from '../components/SecoreButton.jsx';
import Avatar from '../components/Avatar.jsx';
import RepostedTag from '../components/RepostedTag.jsx';
import Thumb from '../components/Thumb.jsx';
import { BackIcon, PlatformDot } from '../components/icons.jsx';
import { useWatchTimer } from '../hooks/useWatchTimer.js';
import { creatorKey, platformLabel, twitchLabel } from '../lib/platforms.js';
import { channelPath, live, liveEnabled } from '../lib/liveApi.js';
import { requestFeedJump } from '../lib/feedJump.js';
import { findLive, isLiveId, lookUpLive } from '../lib/lives.js';

/**
 * Distraction-free in-app player for long videos and Twitch. A Short or a
 * TikTok (a shared link, say) opens in the swipe feed instead, in its real shape.
 */
export default function WatchPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { ready, videosById, fetchVideo, trackView, buildFeed, friendRepostMap, affinity, importVideos, hiddenCreators } = useSpectax();
  const { muted, setMuted } = useUI();
  const [missing, setMissing] = useState(false);
  const [playing, setPlaying] = useState(null);
  const [related, setRelated] = useState([]);
  // A live isn't in the catalog: it comes from who's live now (looked up again after a reload)
  const liveId = isLiveId(id);
  const [liveVideo, setLiveVideo] = useState(() => (liveId ? findLive(id) : null));
  const video = liveId ? liveVideo : videosById.get(id);
  const isShort = video?.format === 'short';
  const isLive = video?.format === 'live';

  useEffect(() => {
    if (isShort && requestFeedJump([video])) navigate('/', { replace: true });
  }, [isShort, video, navigate]);

  // What YouTube shows next to this video: pulled in live and added to your feed
  useEffect(() => {
    setRelated([]);
    if (!liveEnabled || !video || video.platform !== 'youtube' || isShort) return undefined;
    const ctrl = new AbortController();
    live
      .related(video.video_id, { signal: ctrl.signal })
      .then((r) => importVideos(r.videos))
      .then(({ all }) => !ctrl.signal.aborted && setRelated(all))
      .catch(() => {});
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video?.id, importVideos]);

  useEffect(() => {
    setMissing(false);
    setPlaying(null);
    if (liveId) {
      let on = true;
      setLiveVideo(findLive(id));
      lookUpLive(id).then((v) => on && (v ? setLiveVideo(v) : setMissing(true)));
      return () => {
        on = false;
      };
    }
    if (ready && !videosById.has(id)) fetchVideo(id).then((v) => !v && setMissing(true)).catch(() => setMissing(true));
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ready]);

  useEffect(() => {
    document.querySelector('[data-watch-scroll]')?.scrollTo({ top: 0 });
  }, [id]);

  // Lives aren't in your history (they end): no views counted, no Plus / Save
  useWatchTimer({ key: id, active: Boolean(video) && !isLive, playing, onThreshold: () => video && trackView(video) });

  const ranked = useMemo(
    () =>
      video
        ? buildFeed({ format: video.format === 'long' || video.format === 'live' ? 'long' : 'all', limit: 12, exclude: new Set([video.id]) })
        : [],
    // Rank once per video so the list doesn't reshuffle while you watch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [video?.id, ready],
  );
  // Related to this video first (same format), then your For You picks
  const upNext = useMemo(() => {
    if (!video) return [];
    const seen = new Set([video.id]);
    const out = [];
    const rel = related.filter((v) => (v.format === video.format || (isLive && v.format === 'long')) && !hiddenCreators.has(creatorKey(v.creator)));
    for (const item of [...rel.slice(0, 10).map((v) => ({ video: v })), ...ranked]) {
      if (seen.has(item.video.id)) continue;
      seen.add(item.video.id);
      out.push(item);
    }
    return out.slice(0, 20);
  }, [video, related, ranked, hiddenCreators, isLive]);

  const next = upNext[0]?.video;
  const playNext = useCallback(() => next && navigate(`/watch/${next.id}`, { replace: true }), [next, navigate]);
  const channel = video ? channelPath(video) : null;

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/explore'));

  if (missing) {
    return (
      <div className="grid h-full place-items-center px-10 text-center">
        <div className="space-y-3">
          <p className="text-sm font-medium">{liveId ? 'This live has ended.' : 'This video isn’t on Spectax.'}</p>
          <Link to="/explore" className="text-xs text-dim underline">
            Back to Explore
          </Link>
        </div>
      </div>
    );
  }

  if (isShort) return null; // on its way to the swipe feed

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
        <div className={`relative overflow-hidden bg-black ${isShort ? 'aspect-[9/16] h-[70dvh] max-w-full @3xl:h-[82dvh]' : 'aspect-video w-full @3xl:mx-auto @3xl:w-[min(100%,calc(80dvh*16/9))]'}`}>
          {video?.platform === 'tiktok' && isLive ? (
            <TikTokLivePlayer key={video.id} video={video} muted={muted} onMutedChange={setMuted} onPlayState={setPlaying} />
          ) : video?.platform === 'youtube' ? (
            <LongPlayer
              key={video.id}
              video={video}
              aspect={isShort ? 9 / 16 : 16 / 9}
              muted={muted}
              onMutedChange={setMuted}
              onPlayState={setPlaying}
              next={isLive ? null : next}
              onNext={isLive ? null : playNext}
              live={isLive}
            />
          ) : video ? (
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
            {isLive ? (
              <p className="flex items-center gap-1.5 text-xs text-dim">
                <span className="size-1.5 rounded-full bg-red-500" aria-hidden /> Live now{video.viewers > 0 && ` · ${compact(video.viewers)} watching`}
              </p>
            ) : (
              video.views > 0 && (
                <p className="text-xs text-dim">
                  {compact(video.views)} views · {timeAgo(video.created_at)} ago
                </p>
              )
            )}
            <RepostedTag users={friendRepostMap.get(video.id)} />
          </div>

          <div className="flex items-center gap-3">
            {channel ? (
              <Link to={channel} className="flex min-w-0 flex-1 items-center gap-3" aria-label={`${video.creator}’s channel`}>
                <Avatar profile={{ username: video.creator, display_name: video.creator }} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{video.creator}</span>
                  <span className="block text-xs text-dim">See all their videos</span>
                </span>
              </Link>
            ) : (
              <>
                <Avatar profile={{ username: video.creator, display_name: video.creator }} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{video.creator || 'Unknown creator'}</p>
                  <p className="text-xs text-dim">{platformLabel(video.platform, video.format)}</p>
                </div>
              </>
            )}
            {video.creator && <SecoreButton creator={video.creator} />}
          </div>

          {!isLive && <ActionBar video={video} />}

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
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Up next</h2>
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
