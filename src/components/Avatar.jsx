/** Monochrome initial avatar (or the user's photo). */
export default function Avatar({ profile, size = 36, className = '' }) {
  const name = profile?.display_name || profile?.username || '?';
  const initial = name.replace(/^@/, '').charAt(0).toUpperCase();
  let h = 0;
  for (const c of profile?.username || name) h = (h * 31 + c.charCodeAt(0)) % 360;
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (profile?.avatar_url) {
    return (
      <img
        src={profile.avatar_url}
        alt=""
        style={style}
        referrerPolicy="no-referrer"
        className={`shrink-0 rounded-full object-cover hairline ${className}`}
      />
    );
  }
  return (
    <span
      style={{ ...style, background: `linear-gradient(140deg, hsl(${h} 14% 26%), hsl(${(h + 40) % 360} 10% 14%))` }}
      className={`grid shrink-0 place-items-center rounded-full font-semibold text-white/90 hairline ${className}`}
      aria-hidden
    >
      {initial}
    </span>
  );
}
