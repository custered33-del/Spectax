import { useSpectax } from '../context/SpectaxContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { PlusIcon, SaveIcon, IssIcon, CommentIcon, ShareIcon } from './icons.jsx';
import { compact } from '../lib/format.js';

/**
 * The Spectax action system.
 *   +  Plus  → like, +3 tag affinity
 *   ×  Save  → private Saved collection, +4
 *   =  Iss   → repost to profile & Friends, +5
 *   💬 Comments → Spectax-native discussion
 */
const ACTIONS = [
  { type: 'plus', label: 'Plus', Icon: PlusIcon, aria: 'Plus (like)' },
  { type: 'save', label: 'Save', Icon: SaveIcon, aria: 'Save' },
  { type: 'iss', label: 'Iss', Icon: IssIcon, aria: 'Iss (repost)' },
];

function useActions(video) {
  const { mine, toggle } = useSpectax();
  const { openComments } = useUI();
  return {
    isOn: (type) => mine[type].has(video.id),
    toggle: (type) => toggle(video, type),
    openComments: () => openComments(video),
  };
}

/** Vertical stack on the right edge of the Scroll view. */
export function ActionStack({ video }) {
  const a = useActions(video);
  return (
    <div className="flex flex-col items-center gap-4">
      {ACTIONS.map(({ type, label, Icon, aria }) => {
        const on = a.isOn(type);
        return (
          <button
            key={type}
            type="button"
            aria-label={aria}
            aria-pressed={on}
            onClick={(e) => {
              e.stopPropagation();
              a.toggle(type);
            }}
            className="group flex flex-col items-center gap-1"
          >
            <span
              key={`${type}-${on}`}
              className={`grid size-12 place-items-center rounded-full transition-colors duration-200 ${
                on ? 'animate-pop bg-white text-black' : 'glass text-white hairline group-active:scale-95'
              }`}
            >
              <Icon size={22} strokeWidth={2.1} />
            </span>
            <span className="text-[10px] font-medium tracking-wide text-white/80 drop-shadow">{label}</span>
          </button>
        );
      })}
      <button
        type="button"
        aria-label="Comments"
        onClick={(e) => {
          e.stopPropagation();
          a.openComments();
        }}
        className="group flex flex-col items-center gap-1"
      >
        <span className="glass grid size-12 place-items-center rounded-full text-white hairline group-active:scale-95">
          <CommentIcon size={22} />
        </span>
        <span className="text-[10px] font-medium tracking-wide text-white/80 drop-shadow">
          {video.comment_count ? compact(video.comment_count) : 'Talk'}
        </span>
      </button>
    </div>
  );
}

/** Horizontal bar beneath the player in Long-Form view. */
export function ActionBar({ video }) {
  const a = useActions(video);
  const { toast } = useUI();

  const share = async () => {
    // A Spectax link: it opens in the app, not on YouTube / TikTok
    const url = `${window.location.origin}${import.meta.env.BASE_URL}watch/${encodeURIComponent(video.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: video.title, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copied');
      }
    } catch {
      /* dismissed */
    }
  };

  const btn = 'flex h-11 flex-1 items-center justify-center gap-2 rounded-full text-xs font-semibold transition-all duration-200 active:scale-95';
  return (
    <div className="flex gap-2">
      {ACTIONS.map(({ type, label, Icon, aria }) => {
        const on = a.isOn(type);
        return (
          <button
            key={type}
            type="button"
            aria-label={aria}
            aria-pressed={on}
            onClick={() => a.toggle(type)}
            className={`${btn} ${on ? 'bg-white text-black' : 'bg-surface text-white hairline'}`}
          >
            <span key={`${type}-${on}`} className={on ? 'animate-pop' : ''}>
              <Icon size={18} strokeWidth={2.2} />
            </span>
            {label}
          </button>
        );
      })}
      <button type="button" aria-label="Comments" onClick={a.openComments} className={`${btn} bg-surface hairline`}>
        <CommentIcon size={18} />
        {video.comment_count ? compact(video.comment_count) : ''}
      </button>
      <button type="button" aria-label="Share" onClick={share} className={`${btn} max-w-11 bg-surface hairline`}>
        <ShareIcon size={18} />
      </button>
    </div>
  );
}
