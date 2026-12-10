import { useSpectax } from '../context/SpectaxContext.jsx';
import { creatorKey } from '../lib/platforms.js';

/**
 * Secore = follow / subscribe. Works for creators (by name, across platforms)
 * and for Spectax users (mutual Secores → Friends).
 */
export default function SecoreButton({ creator, profile, size = 'md', className = '' }) {
  const { uid, secores, toggleSecoreCreator, toggleSecoreUser, friends } = useSpectax();
  if (profile && profile.id === uid) return null;

  const isUser = Boolean(profile);
  const on = isUser ? secores.users.has(profile.id) : secores.creators.has(creatorKey(creator));
  const isFriend = isUser && friends.some((f) => f.id === profile.id);
  const label = on ? (isFriend ? 'Friends' : 'Secored') : 'Secore';

  const sizing = size === 'sm' ? 'h-7 px-3 text-[11px]' : 'h-8 px-4 text-xs';
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={(e) => {
        e.stopPropagation();
        isUser ? toggleSecoreUser(profile) : toggleSecoreCreator(creator);
      }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-wide transition-all duration-200 active:scale-95 ${sizing} ${
        on ? 'bg-transparent text-white hairline' : 'bg-white text-black'
      } ${className}`}
    >
      {label}
    </button>
  );
}
