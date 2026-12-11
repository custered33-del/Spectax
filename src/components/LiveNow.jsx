import { useMemo } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import VideoCard from './VideoCard.jsx';
import { LONG_GRID } from './VideoSections.jsx';
import { useLives } from '../lib/lives.js';
import { parseTwitchId } from '../lib/platforms.js';
import { liveEnabled } from '../lib/liveApi.js';

const h2 = 'px-4 text-[13px] font-semibold tracking-tight';

/** A sideways row of streams on air now (Explore → For You). */
export function LiveShelf() {
  const { sources } = useSpectax();
  const on = sources.lives;
  const { lives } = useLives({ youtube: on && sources.youtube !== false, tiktok: on && sources.tiktok !== false });
  if (!on || !lives.length) return null;
  const list = lives.slice(0, 12);
  return (
    <section className="pt-4" aria-label="Live now">
      <h2 className={`${h2} flex items-center gap-1.5 pb-2.5`}>
        <span className="size-1.5 rounded-full bg-red-500" aria-hidden /> Live now
      </h2>
      <div className="flex gap-3 overflow-x-auto px-3 no-scrollbar">
        {list.map((v) => (
          <div key={v.id} className="w-[62%] shrink-0 @2xl:w-[38%] @4xl:w-[27%] @6xl:w-[21%]">
            <VideoCard video={v} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Explore → Live: YouTube streams and TikTok LIVEs on air now, then Twitch channels. */
export default function LiveTab() {
  const { videos, sources } = useSpectax();
  const on = sources.lives;
  const { lives, loading, error } = useLives({ youtube: on && sources.youtube !== false, tiktok: on && sources.tiktok !== false });
  const yt = lives.filter((v) => v.platform === 'youtube');
  const tt = lives.filter((v) => v.platform === 'tiktok');
  const twitch = useMemo(
    () => (sources.twitch ? videos.filter((v) => v.platform === 'twitch' && parseTwitchId(v.video_id).kind === 'channel') : []),
    [videos, sources.twitch],
  );

  const section = (title, list) =>
    list.length > 0 && (
      <section className="pt-4" key={title}>
        <h2 className={h2}>{title}</h2>
        <div className={LONG_GRID}>
          {list.map((v) => (
            <VideoCard key={v.id} video={v} />
          ))}
        </div>
      </section>
    );

  if (on && loading && !lives.length) {
    return (
      <div className={LONG_GRID}>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="aspect-video animate-pulse rounded-2xl bg-surface" />
        ))}
      </div>
    );
  }
  if (!yt.length && !tt.length && !twitch.length) {
    return (
      <div className="px-10 py-20 text-center">
        <p className="text-sm font-medium">{!on ? 'Lives are off' : error || 'Nobody’s live right now'}</p>
        <p className="mt-1 text-xs text-dim">
          {!on ? 'Turn on Lives in Choose (Profile → Settings).' : liveEnabled ? 'Have a look again in a few minutes.' : 'Lives need Spectax’s live search.'}
        </p>
      </div>
    );
  }
  return (
    <>
      {section('Live on YouTube', yt)}
      {section('TikTok LIVE', tt)}
      {section('Twitch channels', twitch)}
    </>
  );
}
