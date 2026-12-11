import VideoCard from './VideoCard.jsx';

export const SHORT_GRID = 'grid grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @6xl:grid-cols-6 gap-2 p-3';
export const LONG_GRID = 'grid grid-cols-2 @2xl:grid-cols-3 @4xl:grid-cols-4 @6xl:grid-cols-5 gap-x-3 gap-y-5 p-3';

const h2 = 'px-4 text-[13px] font-semibold tracking-tight';

/** A sideways row of 9:16 tiles. */
export function ShortShelf({ videos, title, max = 30 }) {
  if (!videos.length) return null;
  const list = videos.slice(0, max);
  return (
    <section className="pt-4">
      {title && <h2 className={`${h2} pb-2.5`}>{title}</h2>}
      <div className="flex gap-2.5 overflow-x-auto px-3 no-scrollbar">
        {list.map((v) => (
          <div key={v.id} className="w-[31%] shrink-0 @2xl:w-[19%] @5xl:w-[14%]">
            <VideoCard video={v} list={list} />
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Any mix of videos, each in its real shape: Shorts and TikToks as 9:16 tiles
 * (a sideways shelf, or a grid when `layout="grid"` or there's nothing else),
 * normal videos and streams as 16:9 cards underneath.
 */
export default function VideoSections({
  videos,
  repostedBy,
  layout = 'shelf',
  shortsTitle = 'Shorts & TikToks',
  videosTitle = 'Videos',
  maxLong = 240,
}) {
  const shorts = videos.filter((v) => v.format === 'short');
  const longs = videos.filter((v) => v.format !== 'short');
  const both = shorts.length > 0 && longs.length > 0;

  return (
    <>
      {shorts.length > 0 &&
        (both && layout === 'shelf' ? (
          <ShortShelf videos={shorts} title={shortsTitle} />
        ) : (
          <section className="pt-4">
            {both && shortsTitle && <h2 className={h2}>{shortsTitle}</h2>}
            <div className={SHORT_GRID}>
              {shorts.map((v) => (
                <VideoCard key={v.id} video={v} list={shorts} />
              ))}
            </div>
          </section>
        ))}
      {longs.length > 0 && (
        <section className={both ? 'pt-5' : ''}>
          {both && videosTitle && <h2 className={h2}>{videosTitle}</h2>}
          <div className={LONG_GRID}>
            {longs.slice(0, maxLong).map((v) => (
              <VideoCard key={v.id} video={v} repostedBy={repostedBy?.(v)} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
