import { Link } from 'react-router-dom';
import Thumb from './Thumb.jsx';
import RepostedTag from './RepostedTag.jsx';
import { PlatformDot, PlayIcon } from './icons.jsx';
import { platformLabel, parseTwitchId } from '../lib/platforms.js';
import { compact, timeAgo } from '../lib/format.js';

const badge = 'absolute rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.12em] text-white backdrop-blur';

/** Default meta line: "1.2M views · 3d" */
function autoMeta(video) {
  const live = video.platform === 'twitch' && parseTwitchId(video.video_id).kind === 'channel';
  if (live) return 'Twitch channel';
  if (!(video.views > 0)) return '';
  return `${compact(video.views)} views · ${timeAgo(video.created_at)} ago`;
}

/** Grid card → opens the distraction-free player view. variant="short" = 9:16 poster tile. */
export default function VideoCard({ video, repostedBy, meta, variant = 'long' }) {
  const live = video.platform === 'twitch' && parseTwitchId(video.video_id).kind === 'channel';
  const line = meta ?? autoMeta(video);

  if (variant === 'short') {
    return (
      <Link to={`/watch/${video.id}`} className="group relative block aspect-[9/16] min-w-0 overflow-hidden rounded-2xl bg-surface hairline" aria-label={video.title}>
        <Thumb video={video} className="absolute inset-0 size-full transition-transform duration-500 group-hover:scale-[1.03]" />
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
        {video.format === 'short' && <span className={`${badge} top-2 right-2`}>SHORT</span>}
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
