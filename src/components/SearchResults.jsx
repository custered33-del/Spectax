import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import VideoCard from './VideoCard.jsx';
import ChannelChip from './ChannelChip.jsx';
import { useAddChannels } from '../hooks/useAddChannels.js';
import { live, liveEnabled } from '../lib/liveApi.js';
import { creatorKey } from '../lib/platforms.js';

// first/top: the first answer's next-page token and top YouTube videos, kept as they were for digging deeper
const idle = { q: '', videos: [], related: [], channels: [], next: null, first: null, top: '', status: 'idle', added: 0 };

const chanKey = (c) => `${c.platform}:${String(c.id).toLowerCase()}`;

/** Adds new accounts to a list; accounts named like the search come first. */
function mergeChannels(have, incoming) {
  const map = new Map(have.map((c) => [chanKey(c), c]));
  for (const c of incoming) {
    const old = map.get(chanKey(c));
    map.set(chanKey(c), old ? { ...old, close: old.close || c.close } : c);
  }
  const list = [...map.values()];
  return [...list.filter((c) => c.close), ...list.filter((c) => !c.close)];
}

/**
 * Search: what's already on Spectax instantly, then live results from all of
 * YouTube and TikTok. Every result is added to your feed automatically. Then it
 * digs deeper by itself: every account with that name or a close one (small
 * ones too), YouTube Shorts with titles like it, more pages of results, the
 * videos YouTube lists next to the top results, and every video from the
 * closest-named accounts. Scrolling down keeps loading more.
 */
export default function SearchResults({ query }) {
  const { videos, importVideos } = useSpectax();
  const [res, setRes] = useState(idle);
  const [deep, setDeep] = useState({ q: '', busy: false, accounts: 0 });
  const [loadingMore, setLoadingMore] = useState(false);
  const moreBusy = useRef(false);
  const sentinel = useRef(null);
  const { add, scrape, progress, doneIds } = useAddChannels();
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
        const top = all.filter((v) => v.platform === 'youtube').slice(0, 3).map((v) => v.video_id).join(',');
        setRes({ ...idle, q, videos: all, channels: mergeChannels([], r.channels), next: r.next, first: r.next, top, status: 'done', added });
      } catch (err) {
        if (!ctrl.signal.aborted) setRes({ ...idle, q, status: err.message || 'error' });
      }
    }, 450);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, importVideos]);

  /** Adds videos (and accounts) from any later answer to the feed and to these results. */
  const absorb = useCallback(
    async (rq, r, { into = 'videos', signal, next } = {}) => {
      const { all, added } = await importVideos(r.videos || []);
      if (signal?.aborted) return;
      setRes((prev) => {
        if (prev.q !== rq) return prev;
        const have = new Set([...prev.videos, ...prev.related].map((v) => v.id));
        return {
          ...prev,
          [into]: [...prev[into], ...all.filter((v) => !have.has(v.id))],
          channels: r.channels?.length ? mergeChannels(prev.channels, r.channels) : prev.channels,
          added: prev.added + added,
          ...(next !== undefined ? { next } : {}),
        };
      });
    },
    [importVideos],
  );

  /** One more page of YouTube results → the next page's token (null at the end). */
  const fetchPage = useCallback(
    async (token, rq, signal) => {
      const r = await live.more(token, { signal });
      await absorb(rq, r, { signal, next: r.next });
      return r.next;
    },
    [absorb],
  );

  const loadMore = useCallback(async () => {
    if (!res.next || moreBusy.current) return;
    moreBusy.current = true;
    setLoadingMore(true);
    try {
      await fetchPage(res.next, q);
    } catch {
      setRes((prev) => (prev.q === q ? { ...prev, next: null } : prev));
    } finally {
      moreBusy.current = false;
      setLoadingMore(false);
    }
  }, [res.next, q, fetchPage]);

  // Dig deeper once the first results are in (stops if you change the search)
  const ready = res.status === 'done' && res.q === q;
  const firstNext = ready ? res.first : null;
  const topIds = ready ? res.top : '';
  useEffect(() => {
    if (!ready) return undefined;
    const ctrl = new AbortController();
    const { signal } = ctrl;
    const quiet = (p) => p.catch(() => null);
    const t = setTimeout(async () => {
      setDeep({ q, busy: true, accounts: 0 });
      const found = quiet(
        live.accounts(q, { signal }).then(async (r) => {
          await absorb(q, r, { signal });
          return r.channels;
        }),
      );
      await Promise.all([
        found,
        // Shorts with titles like the search: two pages
        quiet(
          live.search(q, { type: 'shorts', signal }).then(async (r) => {
            await absorb(q, r, { signal });
            if (r.next && !signal.aborted) await absorb(q, await live.more(r.next, { signal }), { signal });
          }),
        ),
        // Two more pages of the main results
        quiet(
          (async () => {
            if (moreBusy.current) return;
            moreBusy.current = true;
            try {
              let token = firstNext;
              for (let i = 0; i < 2 && token && !signal.aborted; i++) token = await fetchPage(token, q, signal);
            } finally {
              moreBusy.current = false;
            }
          })(),
        ),
        // What YouTube lists next to the top results
        ...topIds
          .split(',')
          .filter(Boolean)
          .map((id) => quiet(live.related(id, { signal }).then((r) => absorb(q, { videos: r.videos }, { into: 'related', signal })))),
      ]);
      // Every video from the accounts named like the search (or the top two if none are)
      const channels = (await found) || [];
      const close = channels.filter((c) => c.close);
      const pick = close.length ? close.slice(0, 5) : channels.slice(0, 2);
      if (pick.length && !signal.aborted) {
        setDeep((d) => (d.q === q ? { ...d, accounts: pick.length } : d));
        const { added } = await scrape(pick, { signal });
        if (!signal.aborted) setRes((prev) => (prev.q === q ? { ...prev, added: prev.added + added } : prev));
      }
      if (!signal.aborted) setDeep((d) => (d.q === q ? { ...d, busy: false } : d));
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [ready, q, firstNext, topIds, absorb, fetchPage, scrape]);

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

  const relatedOnly = useMemo(() => {
    const seen = new Set(merged.map((v) => v.id));
    return res.related.filter((v) => !seen.has(v.id));
  }, [res.related, merged]);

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
  const digging = deep.busy && deep.q === q && res.status === 'done';
  const failed = !['idle', 'loading', 'done'].includes(res.status);

  return (
    <div className="pb-6">
      <p role="status" className="px-4 pt-3 text-[11px] text-dim">
        {!liveEnabled && 'Showing what’s on Spectax. Live search across YouTube and TikTok switches on once the Spectax server is connected.'}
        {liveEnabled && q.length < 2 && 'Type a little more to search all of YouTube and TikTok.'}
        {searching && 'Searching all of YouTube and TikTok…'}
        {res.status === 'done' && (res.added > 0 ? `Added ${res.added} new videos to your feed.` : digging ? '' : 'Everything here is in your feed.')}
        {digging && (deep.accounts ? ` Adding every video from ${deep.accounts} matching account${deep.accounts > 1 ? 's' : ''}…` : ' Finding every account and related video…')}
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
              <div key={v.id} className="w-[31%] shrink-0 @2xl:w-[19%] @5xl:w-[14%]">
                <VideoCard video={v} variant="short" />
              </div>
            ))}
          </div>
        </section>
      )}

      {longs.length > 0 && (
        <section className="pt-5">
          <h2 className="px-4 text-[13px] font-semibold tracking-tight">Videos</h2>
          <div className="grid grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 @6xl:grid-cols-5 gap-x-3 gap-y-5 p-3">
            {longs.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </section>
      )}

      {relatedOnly.length > 0 && (
        <section className="pt-5">
          <h2 className="px-4 text-[13px] font-semibold tracking-tight">Related videos</h2>
          <div className="grid grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 @6xl:grid-cols-5 gap-x-3 gap-y-5 p-3">
            {relatedOnly.map((v) => (
              <VideoCard key={v.id} video={v} />
            ))}
          </div>
        </section>
      )}

      {!searching && !digging && merged.length === 0 && relatedOnly.length === 0 && accounts.length === 0 && (
        <div className="px-10 py-16 text-center">
          <p className="text-sm font-medium">No matches</p>
          <p className="mt-1 text-xs text-dim">Try another word, creator or @account.</p>
        </div>
      )}

      {searching && merged.length === 0 && (
        <div className="grid grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 @6xl:grid-cols-6 gap-3 p-3">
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
