import { Link } from 'react-router-dom';
import Thumb from './Thumb.jsx';
import RepostedTag from './RepostedTag.jsx';
import { PlatformDot } from './icons.jsx';
import { platformLabel, parseTwitchId } from '../lib/platforms.js';

/** Grid card → opens the distraction-free player view. */
export default function VideoCard({ video, repostedBy, meta }) {
  const live = video.platform === 'twitch' && parseTwitchId(video.video_id).kind === 'channel';
  return (
    <Link to={`/watch/${video.id}`} className="group block min-w-0" aria-label={video.title}>
      <div className="relative aspect-video overflow-hidden rounded-2xl bg-surface hairline">
        <Thumb
          video={video}
          showPlaceholderText
          className="absolute inset-0 size-full transition-transform duration-500 group-hover:scale-[1.03]"
        />
        {live && (
          <span className="absolute top-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.12em] text-white backdrop-blur">
            LIVE
          </span>
        )}
        {video.format === 'short' && (
          <span className="absolute top-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[9px] font-bold tracking-[0.12em] text-white backdrop-blur">
            SHORT
          </span>
        )}
      </div>
      <div className="space-y-1 px-0.5 pt-2">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug">{video.title || 'Untitled'}</p>
        <p className="flex items-center gap-1.5 truncate text-[11px] text-dim">
          <PlatformDot platform={video.platform} />
          <span className="truncate">{video.creator || platformLabel(video.platform, video.format)}</span>
          {meta && <span className="shrink-0 text-faint">· {meta}</span>}
        </p>
        <RepostedTag users={repostedBy} />
      </div>
    </Link>
  );
}
