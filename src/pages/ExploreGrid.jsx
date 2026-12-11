import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useSpectax } from '../context/SpectaxContext.jsx';
import TopSwitcher from '../components/TopSwitcher.jsx';
import VideoSections, { ShortShelf } from '../components/VideoSections.jsx';
import SearchResults from '../components/SearchResults.jsx';
import LiveTab, { LiveShelf } from '../components/LiveNow.jsx';
import XTab, { XShelf } from '../components/XPosts.jsx';
import { SearchIcon } from '../components/icons.jsx';
import { rankTrending } from '../lib/ranking.js';

/** Tabs, minus the ones "Choose" has turned off. */
function chipsFor(sources) {
  const vertical = sources.tiktok || sources.shorts;
  const shortsLabel = sources.tiktok && sources.shorts ? 'Shorts & TikToks' : sources.tiktok ? 'TikToks' : 'Shorts';
  return [
    { id: 'foryou', label: 'For You' },
    { id: 'trending', label: 'Trending' },
    (sources.lives || sources.twitch) && { id: 'live', label: 'Live' },
    vertical && { id: 'shorts', label: shortsLabel },
    sources.youtube && { id: 'youtube', label: 'YouTube' },
    sources.twitch && { id: 'twitch', label: 'Twitch' },
    sources.x && { id: 'x', label: 'X' },
  ].filter(Boolean);
}

/** Explore: everything, each in its real shape (Shorts / TikToks 9:16, videos 16:9). */
export default function ExploreGrid() {
  const { ready, videos, buildFeed, affinity, friendRepostMap, sources } = useSpectax();
  const chips = useMemo(() => chipsFor(sources), [sources]);
  const [picked, setChip] = useState('foryou');
  const chip = chips.some((c) => c.id === picked) ? picked : 'foryou';
  // The search lives in the address (?q=) so it's still there when you come back from a video
  const [params, setParams] = useSearchParams();
  const query = params.get('q') || '';
  const setQuery = (v) => setParams(v ? { q: v } : {}, { replace: true });

  const searching = query.trim().length > 0;
  const hasLong = videos.some((v) => v.format === 'long');

  const shelf = useMemo(
    () =>
      chip === 'foryou' && !searching && hasLong
        ? buildFeed({ format: 'short', limit: 15, seedOffset: 7 }).map((i) => i.video)
        : [],
    [chip, searching, hasLong, buildFeed],
  );

  const items = useMemo(() => {
    if (searching) return [];
    switch (chip) {
      case 'foryou':
        return hasLong ? buildFeed({ format: 'long', limit: 200 }) : buildFeed({ format: 'short', limit: 150, seedOffset: 7 });
      case 'trending':
        return rankTrending(videos, affinity).map((video) => ({ video }));
      case 'youtube':
        return rankTrending(videos.filter((v) => v.platform === 'youtube' && v.format === 'long'), affinity).map((video) => ({ video }));
      case 'twitch':
        return rankTrending(videos.filter((v) => v.platform === 'twitch'), affinity).map((video) => ({ video }));
      case 'shorts':
        return rankTrending(videos.filter((v) => v.format === 'short'), affinity).slice(0, 150).map((video) => ({ video }));
      default:
        return [];
    }
  }, [chip, searching, hasLong, videos, buildFeed, affinity]);

  const list = useMemo(() => items.map((i) => i.video), [items]);
  const reposted = useMemo(() => new Map(items.map((i) => [i.video.id, i.repostedBy])), [items]);
  const repostedBy = (v) => reposted.get(v.id) ?? friendRepostMap.get(v.id);

  return (
    <div className="h-full overflow-y-auto pb-nav no-scrollbar">
      <TopSwitcher floating={false} />

      <div className="space-y-3 px-3 pt-3">
        <label className="flex h-10 items-center gap-2 rounded-full bg-surface px-4 text-dim hairline focus-within:border-white/25">
          <SearchIcon />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search YouTube, TikTok, @accounts"
            aria-label="Search"
            type="search"
            enterKeyHint="search"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-faint"
          />
        </label>

        {!query && (
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 no-scrollbar" role="tablist">
            {chips.map((c) => (
              <button
                key={c.id}
                role="tab"
                aria-selected={chip === c.id}
                onClick={() => setChip(c.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  chip === c.id ? 'bg-white text-black' : 'bg-surface text-white/70 hairline'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {searching ? (
        <SearchResults query={query} />
      ) : chip === 'live' ? (
        <LiveTab />
      ) : chip === 'x' ? (
        <XTab />
      ) : !ready ? (
        <div className="grid grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 @6xl:grid-cols-6 gap-3 p-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="aspect-video animate-pulse rounded-2xl bg-surface" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="px-10 py-20 text-center">
          <p className="text-sm font-medium">Nothing here yet</p>
          <p className="mt-1 text-xs text-dim">Fresh videos are pulled in every few hours.</p>
        </div>
      ) : (
        <>
          {chip === 'foryou' && <LiveShelf />}
          {shelf.length > 0 && <ShortShelf videos={shelf} title="Shorts for you" />}
          {chip === 'foryou' && <XShelf />}
          {shelf.length > 0 && <h2 className="px-4 pt-6 text-[13px] font-semibold tracking-tight">Watch</h2>}
          <VideoSections
            videos={list}
            repostedBy={repostedBy}
            shortsTitle={chip === 'trending' ? 'Trending Shorts & TikToks' : 'Shorts & TikToks'}
            videosTitle={chip === 'trending' ? 'Trending videos' : 'Videos'}
          />
        </>
      )}
    </div>
  );
}
