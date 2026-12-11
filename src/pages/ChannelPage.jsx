import { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useSpectax } from '../context/SpectaxContext.jsx';
import VideoCard from '../components/VideoCard.jsx';
import { SHORT_GRID } from '../components/VideoSections.jsx';
import ChannelChip from '../components/ChannelChip.jsx';
import SecoreButton from '../components/SecoreButton.jsx';
import Avatar from '../components/Avatar.jsx';
import { BackIcon, PlatformDot } from '../components/icons.jsx';
import { useAddChannels } from '../hooks/useAddChannels.js';
import { live, liveEnabled } from '../lib/liveApi.js';
import { creatorKey, platformLabel } from '../lib/platforms.js';
import { compact } from '../lib/format.js';

const UC = /^UC[\w-]{22}$/;

/**
 * A creator's page: everything of theirs already on Spectax straight away, then
 * a live scrape of their whole channel that adds every video to your feed, plus
 * channels related to them (tap one, or "Add all", to pull theirs in too).
 */
export default function ChannelPage() {
  const { platform, id } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const { videos, importVideos } = useSpectax();
  const [channel, setChannel] = useState(state?.channel || null);
  const [related, setRelated] = useState([]);
  const [status, setStatus] = useState(liveEnabled ? 'loading' : 'off');
  const [added, setAdded] = useState(0);
  const [tab, setTab] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const { add, progress, doneIds } = useAddChannels();

  useEffect(() => {
    setChannel(state?.channel || null);
    setRelated([]);
    setAdded(0);
    setTab(null);
    document.querySelector('[data-channel-scroll]')?.scrollTo({ top: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform, id]);

  useEffect(() => {
    if (!liveEnabled) return undefined;
    const ctrl = new AbortController();
    setStatus('loading');
    live
      .channel(platform, id, { signal: ctrl.signal })
      .then(async (r) => {
        if (ctrl.signal.aborted) return;
        if (r.channel) setChannel((c) => ({ ...c, ...r.channel }));
        setRelated(r.related);
        const { added: n } = await importVideos(r.videos);
        if (ctrl.signal.aborted) return;
        setAdded(n);
        setStatus(r.channel || r.videos.length ? 'done' : 'empty');
      })
      .catch((err) => !ctrl.signal.aborted && setStatus(err.message || 'error'));
    return () => ctrl.abort();
  }, [platform, id, attempt, importVideos]);

  const name = channel?.name || (platform === 'tiktok' ? `@${id}` : UC.test(id) ? '' : id);
  // What creator name this channel's videos carry (TikTok rows use "@username")
  const creatorName = platform === 'tiktok' ? `@${String(channel?.id || id).replace(/^@/, '')}` : name;

  const own = useMemo(() => {
    const ids = new Set([id, channel?.id].filter((x) => UC.test(x || '')));
    const keys = new Set(
      [creatorName, name, channel?.handle, platform === 'tiktok' ? id : null].filter(Boolean).map(creatorKey),
    );
    return videos
      .filter((v) => v.platform === platform && (ids.has(v.channel_id) || keys.has(creatorKey(v.creator))))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [videos, platform, id, channel, name, creatorName]);

  const shorts = own.filter((v) => v.format === 'short');
  const longs = own.filter((v) => v.format === 'long');
  const shown = tab || (shorts.length >= longs.length ? 'short' : 'long');
  const list = shown === 'short' ? shorts : longs;

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/explore'));

  if (platform !== 'youtube' && platform !== 'tiktok') return <Navigate to="/explore" replace />;

  return (
    <div data-channel-scroll className="h-full overflow-y-auto pb-nav no-scrollbar">
      <header className="sticky top-0 z-30 flex items-center gap-2 bg-ink/85 px-2 pt-safe backdrop-blur-xl">
        <button type="button" onClick={back} aria-label="Back" className="grid size-11 place-items-center rounded-full">
          <BackIcon />
        </button>
        <span className="flex min-w-0 items-center gap-1.5 truncate text-[11px] font-medium uppercase tracking-[0.14em] text-dim">
          <PlatformDot platform={platform} /> {platformLabel(platform)}
        </span>
      </header>

      <section className="flex items-center gap-4 px-4 pt-3">
        <Avatar profile={{ display_name: name || '?', username: channel?.handle || name, avatar_url: channel?.avatar }} size={72} />
        <div className="min-w-0 flex-1 space-y-1">
          <h1 className="truncate text-lg font-semibold leading-tight">{name || 'Channel'}</h1>
          <p className="truncate text-xs text-dim">
            {[channel?.handle && channel.handle !== name ? channel.handle : null, channel?.subscribers > 0 ? `${compact(channel.subscribers)} ${platform === 'tiktok' ? 'followers' : 'subscribers'}` : null]
              .filter(Boolean)
              .join(' · ') || platformLabel(platform)}
          </p>
          {creatorName && <SecoreButton creator={creatorName} size="sm" />}
        </div>
      </section>

      {channel?.description && <p className="line-clamp-3 px-4 pt-3 text-xs leading-relaxed text-dim">{channel.description}</p>}

      <p role="status" className="mx-4 mt-4 rounded-2xl bg-surface px-4 py-3 text-xs leading-relaxed text-dim hairline">
        {status === 'loading' && <>Getting every video from {name || 'this channel'}…</>}
        {status === 'done' &&
          (added > 0 ? (
            <>
              <span className="font-semibold text-white">Added {added} new videos</span> to your feed.
            </>
          ) : (
            <>All of {name || 'their'} videos are in your feed.</>
          ))}
        {status === 'empty' && <>Couldn’t find this channel on {platformLabel(platform)}.</>}
        {status === 'off' && <>Live channel pages switch on once the Spectax server is connected. Showing what’s already on Spectax.</>}
        {!['loading', 'done', 'empty', 'off'].includes(status) && (
          <>
            {status}{' '}
            <button type="button" className="font-semibold text-white underline" onClick={() => setAttempt((a) => a + 1)}>
              Try again
            </button>
          </>
        )}
      </p>

      {related.length > 0 && (
        <section className="pt-5">
          <div className="flex items-center justify-between px-4 pb-2.5">
            <h2 className="text-[13px] font-semibold tracking-tight">Related channels</h2>
            <button
              type="button"
              disabled={Boolean(progress)}
              onClick={() => add(related)}
              className="rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black disabled:opacity-60"
            >
              {progress ? `Adding ${progress.done}/${progress.total}…` : 'Add all'}
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto px-4 no-scrollbar">
            {related.map((c) => (
              <ChannelChip key={c.id} channel={c} done={doneIds.has(c.id)} />
            ))}
          </div>
        </section>
      )}

      <div className="flex gap-2 px-4 pt-5" role="tablist">
        {[
          ['short', 'Shorts', shorts.length],
          ['long', 'Videos', longs.length],
        ].map(([k, label, n]) => (
          <button
            key={k}
            role="tab"
            aria-selected={shown === k}
            onClick={() => setTab(k)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${shown === k ? 'bg-white text-black' : 'bg-surface text-white/70 hairline'}`}
          >
            {label} {n > 0 && <span className="opacity-60">{n}</span>}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <p className="px-10 py-14 text-center text-xs text-dim">
          {status === 'loading' ? 'Loading…' : `No ${shown === 'short' ? 'Shorts' : 'videos'} here yet.`}
        </p>
      ) : shown === 'short' ? (
        <div className={SHORT_GRID}>
          {list.map((v) => (
            <VideoCard key={v.id} video={v} list={list} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 @6xl:grid-cols-5 gap-x-3 gap-y-5 p-3">
          {list.map((v) => (
            <VideoCard key={v.id} video={v} />
          ))}
        </div>
      )}
    </div>
  );
}
