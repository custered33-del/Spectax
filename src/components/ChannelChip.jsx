import { Link } from 'react-router-dom';
import Avatar from './Avatar.jsx';
import { PlatformDot } from './icons.jsx';
import { compact } from '../lib/format.js';

/** A YouTube channel or TikTok account → its Spectax channel page (which adds all its videos). */
export function channelLink(c) {
  return `/c/${c.platform}/${encodeURIComponent(c.platform === 'tiktok' ? c.id.replace(/^@/, '') : c.id)}`;
}

export default function ChannelChip({ channel: c, done = false }) {
  return (
    <Link
      to={channelLink(c)}
      state={{ channel: c }}
      className="flex w-24 shrink-0 flex-col items-center gap-1.5 text-center"
      aria-label={`${c.name} on ${c.platform === 'tiktok' ? 'TikTok' : 'YouTube'}`}
    >
      <div className="relative">
        <Avatar profile={{ display_name: c.name, username: c.handle || c.name, avatar_url: c.avatar }} size={60} />
        <span className="absolute -right-0.5 -bottom-0.5 grid size-5 place-items-center rounded-full bg-ink hairline">
          <PlatformDot platform={c.platform} />
        </span>
        {done && <span className="absolute -top-1 -left-1 rounded-full bg-white px-1.5 text-[9px] font-bold text-black">ADDED</span>}
      </div>
      <span className="line-clamp-1 w-full text-[11px] font-semibold">{c.name}</span>
      <span className="line-clamp-1 w-full text-[10px] text-dim">
        {c.subscribers > 0 ? `${compact(c.subscribers)} ${c.platform === 'tiktok' ? 'followers' : 'subs'}` : c.handle || ''}
      </span>
    </Link>
  );
}
