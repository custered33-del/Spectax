import { useEffect, useState } from 'react';
import YouTubePlayer from './YouTubePlayer.jsx';
import TwitchPlayer from './TwitchPlayer.jsx';
import TikTokPlayer from './TikTokPlayer.jsx';
import Thumb from '../Thumb.jsx';
import { ExternalIcon } from '../icons.jsx';
import { platformLabel, sourceUrl } from '../../lib/platforms.js';

const COPY = {
  stall: ['This embed is taking a while.', 'Your browser may be blocking third-party players.'],
  load: ['Couldn’t reach the player.', 'Check your connection or any content blocker.'],
  refused: ['This video can’t be played inside Spectax.', 'The creator may have disabled embedding, or it was removed.'],
};
const copyKey = (reason) => (reason === 'stall' || reason === 'load' ? reason : 'refused');

/**
 * <VideoPlayer /> — one component, three official embeds.
 *
 * @param video     Spectax video row
 * @param active    should be playing right now
 * @param muted     global sound state
 * @param variant   'feed' (chromeless, Spectax-controlled) | 'full' (native controls)
 * @param onPlayState(bool)  reported by the embed when it starts / pauses
 * @param onUnavailable()    embed refused (removed, private, embedding disabled)
 */
export default function VideoPlayer({ video, active = true, muted = true, variant = 'full', onPlayState, onUnavailable, onEnded }) {
  const [failed, setFailed] = useState(null);
  useEffect(() => setFailed(null), [video.id]);

  const fail = (reason) => {
    setFailed(reason);
    onUnavailable?.(reason);
  };

  if (failed) {
    return (
      <div className="absolute inset-0 grid place-items-center bg-ink">
        <Thumb video={video} className="absolute inset-0 opacity-30 blur-sm" />
        <div className="relative z-10 flex max-w-64 flex-col items-center gap-3 px-6 text-center">
          <p className="text-sm font-medium">{COPY[copyKey(failed)][0]}</p>
          <p className="text-xs text-dim">{COPY[copyKey(failed)][1]}</p>
          <a
            href={sourceUrl(video)}
            target="_blank"
            rel="noreferrer"
            className="pointer-events-auto mt-1 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black"
          >
            Open on {platformLabel(video.platform, video.format)} <ExternalIcon size={14} />
          </a>
        </div>
      </div>
    );
  }

  const common = { video, active, muted, variant, onPlayState, onEnded, onError: (code) => fail(code) };
  if (video.platform === 'youtube') return <YouTubePlayer {...common} />;
  if (video.platform === 'twitch') return <TwitchPlayer {...common} />;
  if (video.platform === 'tiktok') return <TikTokPlayer {...common} onStall={() => fail('stall')} />;
  return null;
}
