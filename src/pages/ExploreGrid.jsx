import { useMemo, useState } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import TopSwitcher from '../components/TopSwitcher.jsx';
import VideoCard from '../components/VideoCard.jsx';
import { SearchIcon, LinkIcon } from '../components/icons.jsx';
import { rankTrending } from '../lib/ranking.js';

const CHIPS = [
  { id: 'foryou', label: 'For You' },
  { id: 'trending', label: 'Trending' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'twitch', label: 'Twitch' },
  { id: 'shorts', label: 'Shorts' },
];

/** Grid View — long-form YouTube, Twitch streams/clips, and trending. */
export default function ExploreGrid() {
  const { ready, videos, buildFeed, affinity, friendRepostMap } = useSpectax();
  const { openAddLink } = useUI();
  const [chip, setChip] = useState('foryou');
  const [query, setQuery] = useState('');

  const shelf = useMemo(
    () => (chip === 'foryou' && !query.trim() ? buildFeed({ format: 'short', limit: 12, seedOffset: 7 }).map((i) => i.video) : []),
    [chip, query, buildFeed],
  );

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return videos
        .filter((v) => `${v.title} ${v.creator} ${(v.tags || []).join(' ')}`.toLowerCase().includes(q))
        .map((video) => ({ video }));
    }
    const long = videos.filter((v) => v.format === 'long');
    switch (chip) {
      case 'foryou':
        return buildFeed({ format: 'long', limit: 200 });
      case 'trending':
        return rankTrending(videos, affinity).map((video) => ({ video }));
      case 'youtube':
        return rankTrending(long.filter((v) => v.platform === 'youtube'), affinity).map((video) => ({ video }));
      case 'twitch':
        return rankTrending(videos.filter((v) => v.platform === 'twitch'), affinity).map((video) => ({ video }));
      case 'shorts':
        return rankTrending(videos.filter((v) => v.format === 'short'), affinity).slice(0, 150).map((video) => ({ video }));
      default:
        return [];
    }
  }, [chip, query, videos, buildFeed, affinity]);

  return (
    <div className="h-full overflow-y-auto pb-nav no-scrollbar">
      <TopSwitcher floating={false} />

      <div className="space-y-3 px-3 pt-3">
        <label className="flex h-10 items-center gap-2 rounded-full bg-surface px-4 text-dim hairline focus-within:border-white/25">
          <SearchIcon />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search videos, creators, #tags"
            aria-label="Search"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-faint"
          />
        </label>

        {!query && (
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 no-scrollbar" role="tablist">
            {CHIPS.map((c) => (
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

      {!ready ? (
        <div className="grid grid-cols-2 gap-3 p-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="aspect-video animate-pulse rounded-2xl bg-surface" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="px-10 py-20 text-center">
          <p className="text-sm font-medium">{query ? 'No matches' : 'Nothing here yet'}</p>
          <button
            type="button"
            onClick={() => openAddLink()}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-xs font-semibold text-black"
          >
            <LinkIcon size={16} /> Add a link
          </button>
        </div>
      ) : (
        <>
          {shelf.length > 0 && (
            <section className="pt-4">
              <h2 className="px-4 pb-2.5 text-[13px] font-semibold tracking-tight">Shorts for you</h2>
              <div className="flex gap-2.5 overflow-x-auto px-3 no-scrollbar">
                {shelf.map((video) => (
                  <div key={video.id} className="w-[31%] shrink-0">
                    <VideoCard video={video} variant="short" />
                  </div>
                ))}
              </div>
              <h2 className="px-4 pt-6 text-[13px] font-semibold tracking-tight">Watch</h2>
            </section>
          )}
          {chip === 'shorts' && !query ? (
            <div className="grid grid-cols-3 gap-2 p-3">
              {items.map(({ video }) => (
                <VideoCard key={video.id} video={video} variant="short" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-3 gap-y-5 p-3">
              {items.slice(0, 240).map(({ video, repostedBy }) => (
                <VideoCard key={video.id} video={video} repostedBy={repostedBy ?? friendRepostMap.get(video.id)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
