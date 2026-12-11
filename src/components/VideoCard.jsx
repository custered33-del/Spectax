import { Link, useNavigate } from 'react-router-dom';
import Thumb from './Thumb.jsx';
import RepostedTag from './RepostedTag.jsx';
import { PlatformDot, PlayIcon } from './icons.jsx';
import { platformLabel, parseTwitchId } from '../lib/platforms.js';
import { compact, timeAgo } from '../lib/format.js';
import { requestFeedJump } from '../lib/feedJump.js';

const badge = 'absolute rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.12em] text-white backdrop-blur';
const TT = 'TikTok';

/** Default meta line: "1.2M views · 3d" */
function autoMeta(video) {
  if (video.format === 'live') return video.viewers > 0 ? `${compact(video.viewers)} watching` : 'Live now';
  const live = video.platform === 'twitch' && parseTwitchId(video.video_id).kind === 'channel';
  if (live) return 'Twitch channel';
  if (!(video.views > 0)) return '';
  return `${compact(video.views)} views · ${timeAgo(video.created_at)} ago`;
}

/**
 * Grid card. Shorts and TikToks are always a 9:16 tile and open in the swipe
 * feed (full screen, sound and all), followed by the rest of `list`.
 * Everything else is a 16:9 card that opens the player view.
 */
export default function VideoCard({ video, repostedBy, meta, list }) {
  const navigate = useNavigate();
  const live = video.format === 'live' || (video.platform === 'twitch' && parseTwitchId(video.video_id).kind === 'channel');
  const line = meta ?? autoMeta(video);

  if (video.format === 'short') {
    const open = (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return; // new tab: the link still works
      e.preventDefault();
      const from = list?.length ? list : [video];
      const i = Math.max(0, from.findIndex((v) => v.id === video.id));
      if (requestFeedJump(from, i)) navigate('/');
    };
    return (
      <Link
        to={`/watch/${video.id}`}
        onClick={open}
        data-short
        className="group relative block aspect-[9/16] min-w-0 overflow-hidden rounded-2xl bg-surface hairline"
        aria-label={video.title || 'Short'}
      >
        <Thumb video={video} className="absolute inset-0 size-full transition-transform duration-500 group-hover:scale-[1.03]" />
        {video.platform === 'tiktok' && (
          <span className={`${badge} top-2 left-2 font-semibold tracking-normal normal-case`}>{TT}</span>
        )}
        {repostedBy?.length > 0 && (
          <span className={`${badge} top-2 right-2 max-w-[55%] truncate font-semibold tracking-normal normal-case`}>
            = @{repostedBy[0].username}
          </span>
        )}
        <div className="scrim-bottom absolute inset-x-0 bottom-0 h-2/3" />
        <div className="absolute inset-x-0 bottom-0 space-y-0.5 p-2.5">
          <p className="line-clamp-2 text-[12px] font-semibold leading-snug drop-shadow">{video.title || 'Untitled'}</p>
          <p className="flex items-center gap-1 truncate text-[10px] text-white/70">
            <PlayIcon size={10} /> {video.views > 0 ? compact(video.views) : video.creator}
          </p>
        </div>
      </Link>
    );
  }

  return (
    <Link to={`/watch/${video.id}`} className="group block min-w-0" aria-label={video.title}>
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-surface hairline">
        <Thumb
          video={video}
          showPlaceholderText
          className="absolute inset-0 size-full transition-transform duration-500 group-hover:scale-[1.03]"
        />
        {live && <span className={`${badge} top-2 left-2 bg-red-600/90`}>LIVE</span>}
      </div>
      <div className="space-y-1 px-0.5 pt-2">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug">{video.title || 'Untitled'}</p>
        <p className="flex items-center gap-1.5 truncate text-[11px] text-dim">
          <PlatformDot platform={video.platform} />
          <span className="truncate">{video.creator || platformLabel(video.platform, video.format)}</span>
        </p>
        {line && <p className="truncate text-[11px] text-faint">{line}</p>}
        <RepostedTag users={repostedBy} />
      </div>
    </Link>
  );
}
