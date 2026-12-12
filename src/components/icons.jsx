/**
 * Spectax iconography — crisp, geometric, 24×24, stroke = currentColor.
 * The three custom symbols are pure geometry: Plus (+), Save (×), Iss (=).
 */
const base = (size, strokeWidth) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
});

/** + Plus (Like) */
export const PlusIcon = ({ size = 24, strokeWidth = 2 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** × Save (Bookmark) */
export const SaveIcon = ({ size = 24, strokeWidth = 2 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M7 7l10 10M17 7L7 17" />
  </svg>
);

/** = Iss (Repost) */
export const IssIcon = ({ size = 24, strokeWidth = 2 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M5.5 9.25h13M5.5 14.75h13" />
  </svg>
);

/** Speech bubble (Comments) */
export const CommentIcon = ({ size = 24, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M20 11.5c0 4.14-3.58 7.5-8 7.5-1.13 0-2.2-.22-3.18-.62L4 19.5l1.2-3.6A7.17 7.17 0 0 1 4 11.5C4 7.36 7.58 4 12 4s8 3.36 8 7.5Z" />
  </svg>
);

export const ScrollIcon = ({ size = 24, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <rect x="6.5" y="3" width="11" height="18" rx="2.5" />
    <path d="M10.75 9.75v4.5l3.5-2.25-3.5-2.25Z" fill="currentColor" stroke="none" />
  </svg>
);

export const GridIcon = ({ size = 24, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <rect x="4" y="4" width="7" height="7" rx="1.6" />
    <rect x="13" y="4" width="7" height="7" rx="1.6" />
    <rect x="4" y="13" width="7" height="7" rx="1.6" />
    <rect x="13" y="13" width="7" height="7" rx="1.6" />
  </svg>
);

export const UserIcon = ({ size = 24, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <circle cx="12" cy="8.5" r="3.75" />
    <path d="M4.75 20c.9-3.4 3.85-5.5 7.25-5.5s6.35 2.1 7.25 5.5" />
  </svg>
);

export const SoundOffIcon = ({ size = 20, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="M16 9.5l5 5M21 9.5l-5 5" />
  </svg>
);

export const SoundOnIcon = ({ size = 20, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="M16 9a4.2 4.2 0 0 1 0 6M18.5 6.5a7.8 7.8 0 0 1 0 11" />
  </svg>
);

export const BackIcon = ({ size = 22, strokeWidth = 2 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export const ChevronDownIcon = ({ size = 22, strokeWidth = 2 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
);

export const ExternalIcon = ({ size = 18, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4" />
  </svg>
);

export const SendIcon = ({ size = 20, strokeWidth = 2 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);

export const SearchIcon = ({ size = 18, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <circle cx="11" cy="11" r="6" />
    <path d="M20 20l-4.5-4.5" />
  </svg>
);

export const MoreIcon = ({ size = 22 }) => (
  <svg {...base(size, 0)}>
    <circle cx="5.5" cy="12" r="1.6" fill="currentColor" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.6" fill="currentColor" />
  </svg>
);

export const PlayIcon = ({ size = 20 }) => (
  <svg {...base(size, 0)}>
    <path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor" />
  </svg>
);

export const ShareIcon = ({ size = 20, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
  </svg>
);

export const PasteIcon = ({ size = 18, strokeWidth = 1.8 }) => (
  <svg {...base(size, strokeWidth)}>
    <rect x="6" y="5" width="12" height="15" rx="2" />
    <path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" />
  </svg>
);

export const Logo = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden>
    <rect width="512" height="512" rx="112" fill="#fff" />
    <path
      d="M338 156H206a50 50 0 0 0 0 100h100a50 50 0 0 1 0 100H174"
      fill="none"
      stroke="#0A0A0A"
      strokeWidth="56"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const GoogleIcon = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

/** Tiny platform glyphs (used only inside the info drawer / grid meta). */
export const PlatformDot = ({ platform }) => {
  const color = platform === 'youtube' ? '#FF3B30' : platform === 'twitch' ? '#9146FF' : platform === 'x' ? '#E7E9EA' : '#25F4EE';
  return <span className="inline-block size-1.5 rounded-full" style={{ background: color }} aria-hidden />;
};

export const ExpandIcon = ({ size = 18, strokeWidth = 2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
);

export const ShrinkIcon = ({ size = 18, strokeWidth = 2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </svg>
);

/** TV / computer / tablet / phone. */
const KIND_ICON = {
  tv: (
    <>
      <rect x="2.5" y="4" width="19" height="13" rx="2" />
      <path d="M8 20.5h8" />
    </>
  ),
  computer: (
    <>
      <rect x="4" y="4.5" width="16" height="11" rx="1.6" />
      <path d="M2 19.5h20" />
    </>
  ),
  tablet: <rect x="5" y="2.5" width="14" height="19" rx="2.4" />,
  phone: (
    <>
      <rect x="7" y="2.5" width="10" height="19" rx="2.4" />
      <path d="M11 18.5h2" />
    </>
  ),
};

export const DeviceIcon = ({ kind, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
    {KIND_ICON[kind] || KIND_ICON.phone}
  </svg>
);

/** Connux: the open "C" with its dot (nav icon, follows the text colour). */
export const ConnuxIcon = ({ size = 24, strokeWidth = 2.2 }) => (
  <svg {...base(size, strokeWidth)}>
    <path d="M19 11.39A7.03 7.03 0 1 1 12.61 5" />
    <circle cx="16.97" cy="7.03" r="1.45" fill="currentColor" stroke="none" />
  </svg>
);

/** Connux app icon: white "C" on black. */
export const ConnuxMark = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden className="shrink-0 rounded-[22%] ring-1 ring-white/15">
    <rect width="512" height="512" rx="112" fill="#000" />
    <path d="M 405.4 242.9 A 150 150 0 1 1 269.1 106.6" fill="none" stroke="#fff" strokeWidth="52" strokeLinecap="round" />
    <circle cx="362.1" cy="149.9" r="30" fill="#fff" />
  </svg>
);
