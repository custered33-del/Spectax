import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import VideoCard from './VideoCard.jsx';
import ChannelChip from './ChannelChip.jsx';
import { useAddChannels } from '../hooks/useAddChannels.js';
import { live, liveEnabled } from '../lib/liveApi.js';
import { creatorKey } from '../lib/platforms.js';

const idle = { q: '', videos: [], channels: [], next: null, status: 'idle', added: 0 };

/**
 * Search: what's already on Spectax instantly, then live results from all of
 * YouTube plus the TikTok account with that name. Every result is added to your
 * feed automatically, and scrolling down keeps loading more.
 */
export default function SearchResults({ query }) {
  const { videos, importVideos } = useSpectax();
  const [res, setRes] = useState(idle);
  const [loadingMore, setLoadingMore] = useState(false);
  const sentinel = useRef(null);
  const { add, progress, doneIds } = useAddChannels();
  const q = query.trim();

  // Live search, a moment after you stop typing
  useEffect(() => {
    if (!liveEnabled || q.length < 2) {
      setRes(idle);
      return undefined;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setRes((r) => ({ ...idle, q, status: 'loading', channels: r.q === q ? r.channels : [] }));
      try {
        const r = await live.search(q, { signal: ctrl.signal });
        const { all, added } = await importVideos(r.videos);
        if (ctrl.signal.aborted) return;
        setRes({ q, videos: all, channels: r.channels, next: r.next, status: 'done', added });
      } catch (err) {
        if (!ctrl.signal.aborted) setRes({ ...idle, q, status: err.message || 'error' });
      }
    }, 450);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, importVideos]);

  const loadMore = useCallback(async () => {
    if (!res.next || loadingMore) return;
    setLoadingMore(true);
    try {
      const r = await live.more(res.next);
      const { all, added } = await importVideos(r.videos);
      setRes((prev) => {
        if (prev.q !== q) return prev;
        const have = new Set(prev.videos.map((v) => v.id));
        const chans = new Set(prev.channels.map((c) => c.id));
        return {
          ...prev,
          videos: [...prev.videos, ...all.filter((v) => !have.has(v.id))],
          channels: [...prev.channels, ...r.channels.filter((c) => !chans.has(c.id))],
          next: r.next,
          added: prev.added + added,
        };
      });
    } catch {
      setRes((prev) => ({ ...prev, next: null }));
    } finally {
      setLoadingMore(false);
    }
  }, [res.next, loadingMore, importVideos, q]);

  // Endless results: load the next page as you near the bottom
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !res.next) return undefined;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMore(), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [res.next, loadMore]);

  // Already on Spectax (instant), then live results without repeats
  const local = useMemo(() => {
    const t = q.toLowerCase();
    if (!t) return [];
    return videos.filter((v) => `${v.title} ${v.creator} ${(v.tags || []).join(' ')}`.toLowerCase().includes(t)).slice(0, 120);
  }, [videos, q]);

  const merged = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const v of [...res.videos, ...local]) if (!seen.has(v.id) && seen.add(v.id)) out.push(v);
    return out;
  }, [res.videos, local]);

  const shorts = merged.filter((v) => v.format === 'short');
  const longs = merged.filter((v) => v.format === 'long');

  // Accounts: live ones first, then creators on Spectax whose name matches
  const accounts = useMemo(() => {
    const out = [...res.channels];
    const keys = new Set(out.map((c) => creatorKey(c.name)));
    const t = q.toLowerCase();
    for (const v of local) {
      const k = creatorKey(v.creator);
      if (!k.includes(t.replace(/^@/, '')) || keys.has(k) || v.platform === 'twitch') continue;
      keys.add(k);
      if (v.platform === 'tiktok') out.push({ platform: 'tiktok', id: k, name: v.creator, handle: v.creator });
      else out.push({ platform: 'youtube', id: v.channel_id || v.creator, name: v.creator, handle: null });
    }
    return out.slice(0, 30);
  }, [res.channels, local, q]);

  const searching = res.status === 'loading';
  const failed = !['idle', 'loading', 'done'].includes(res.status);

  return (
    <div className="pb-6">
      <p role="status" className="px-4 pt-3 text-[11px] text-dim">
        {!liveEnabled && 'Showing what’s on Spectax. Live search across YouTube and TikTok switches on once the Spectax server is connected.'}
        {liveEnabled && q.length < 2 && 'Type a little more to search all of YouTube and TikTok.'}
        {searching && 'Searching all of YouTube and TikTok…'}
        {res.status === 'done' && (res.added > 0 ? `Added ${res.added} new videos to your feed.` : 'Everything here is in your feed.')}
        {failed && res.status}
      </p>

      {accounts.length > 0 && (
        <section className="pt-4">
          <div className="flex items-center justify-between px-4 pb-2.5">
            <h2 className="text-[13px] font-semibold tracking-tight">Accounts</h2>
            {liveEnabled && res.channels.length > 0 && (
              <button
                type="button"
                disabled={Boolean(progress)}
                onClick={() => add(res.channels)}
                className="rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black disabled:opacity-60"
              >
                {progress ? `Adding ${progress.done}/${progress.total}…` : 'Add all'}
              </button>
            )}
          </div>
          <div className="flex gap-3 overflow-x-auto px-4 no-scrollbar">
            {accounts.map((c) => (
              <ChannelChip key={`${c.platform}:${c.id}`} channel={c} done={doneIds.has(c.id)} />
            ))}
          </div>
        </section>
      )}

      {shorts.length > 0 && (
        <section className="pt-5">
          <h2 className="px-4 pb-2.5 text-[13px] font-semibold tracking-tight">Shorts & TikToks</h2>
          <div className="flex gap-2.5 overflow-x-auto px-3 no-scrollbar">
            {shorts.map((v) => (
              <div key={v.id} className="w-[31%] shrink-0">
                <VideoCard video={v} variant="short" />
              </div>
            ))}
          </div>
        </section>
      )}

      {longs.length > 0 && (
        <section className="pt-5">
          <h2 className="px-4 text-[13px] font-semibold tracking-tight">Videos</h2>
          <div className="grid grid-cols-2 gap-x-3 gap-y-5 p-3">
            {longs.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </section>
      )}

      {!searching && merged.length === 0 && accounts.length === 0 && (
        <div className="px-10 py-16 text-center">
          <p className="text-sm font-medium">No matches</p>
          <p className="mt-1 text-xs text-dim">Try another word, creator or @account.</p>
        </div>
      )}

      {searching && merged.length === 0 && (
        <div className="grid grid-cols-2 gap-3 p-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="aspect-video animate-pulse rounded-2xl bg-surface" />
          ))}
        </div>
      )}

      {res.next && (
        <div ref={sentinel} className="py-6 text-center text-[11px] text-dim">
          {loadingMore ? 'Loading more…' : ' '}
        </div>
      )}
    </div>
  );
}
