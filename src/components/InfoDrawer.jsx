import { useUI } from '../context/UIContext.jsx';
import { useSpectax } from '../context/SpectaxContext.jsx';
import BottomSheet from './BottomSheet.jsx';
import SecoreButton from './SecoreButton.jsx';
import Avatar from './Avatar.jsx';
import RepostedTag from './RepostedTag.jsx';
import { ExternalIcon, PlatformDot } from './icons.jsx';
import { platformLabel, sourceUrl, twitchLabel } from '../lib/platforms.js';

const REASONS = {
  secore: 'From a creator you Secore',
  friend: 'Reposted (Iss) by your Friends',
  fresh: 'Fresh discovery — something new for you',
  personal: 'Matches tags you’ve been into',
};

/** Tap-title drawer: source platform, creator, tags, Secore, and why it's in your feed. */
export default function InfoDrawer() {
  const { sheet, closeSheet } = useUI();
  const { friendRepostMap, affinity, hideCreator } = useSpectax();
  const open = sheet.type === 'info';
  const video = sheet.video;

  const topTags = video
    ? [...(video.tags || [])].sort((a, b) => (affinity.tags[b] || 0) - (affinity.tags[a] || 0))
    : [];
  const matched = topTags.filter((t) => affinity.tags[t]);

  return (
    <BottomSheet open={open && Boolean(video)} onClose={closeSheet} label="Video details">
      {video && (
        <div className="space-y-5 overflow-y-auto px-5 pt-2 pb-6">
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.14em] text-dim">
            <PlatformDot platform={video.platform} />
            {platformLabel(video.platform, video.format)}
            {video.platform === 'twitch' && <span className="text-faint">· {twitchLabel(video.video_id)}</span>}
          </div>

          <h3 className="text-[17px] font-semibold leading-snug">{video.title || 'Untitled'}</h3>

          <div className="flex items-center gap-3">
            <Avatar profile={{ username: video.creator, display_name: video.creator }} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{video.creator || 'Unknown creator'}</p>
              <p className="text-xs text-dim">Creator on {platformLabel(video.platform, video.format)}</p>
            </div>
            {video.creator && <SecoreButton creator={video.creator} />}
          </div>

          <RepostedTag users={friendRepostMap.get(video.id)} />

          {topTags.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {topTags.map((t) => (
                <span
                  key={t}
                  className={`rounded-full px-3 py-1 text-xs ${affinity.tags[t] ? 'bg-white text-black' : 'bg-surface-2 text-white/80 hairline'}`}
                >
                  #{t}
                </span>
              ))}
            </div>
          )}

          {sheet.reason && (
            <p className="rounded-2xl bg-surface-2 px-4 py-3 text-xs leading-relaxed text-dim hairline">
              <span className="font-semibold text-white">Why you’re seeing this · </span>
              {REASONS[sheet.reason]}
              {sheet.reason === 'personal' && matched.length > 0 && ` (#${matched.slice(0, 3).join(', #')})`}
            </p>
          )}

          <a
            href={sourceUrl(video)}
            target="_blank"
            rel="noreferrer"
            className="flex h-11 items-center justify-center gap-2 rounded-full bg-surface-2 text-sm font-medium hairline"
          >
            Open on {platformLabel(video.platform, video.format)} <ExternalIcon size={16} />
          </a>

          {video.creator && (
            <button
              type="button"
              onClick={() => {
                hideCreator(video.creator);
                closeSheet();
              }}
              className="h-11 w-full rounded-full text-sm font-medium text-white/60 hairline"
            >
              Not interested in {video.creator}
            </button>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
