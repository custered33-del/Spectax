import { NavLink } from 'react-router-dom';
import { useUI } from '../context/UIContext.jsx';

const TABS = [
  { to: '/', label: 'For You', end: true },
  { to: '/explore', label: 'Explore' },
  { to: '/friends', label: 'Friends' },
];

/** Minimal floating switcher: For You (Scroll) · Explore (Grid) · Friends. */
export default function TopSwitcher({ floating = true }) {
  const { wide } = useUI();
  if (wide) return null; // big screens have the menu on the left
  return (
    <nav
      aria-label="Feeds"
      className={`${floating ? 'absolute inset-x-0 top-0 z-30' : 'sticky top-0 z-30 bg-ink/85 backdrop-blur-xl'} pointer-events-none flex justify-center pt-safe`}
    >
      <div className="pointer-events-auto mt-3 flex rounded-full p-1 glass hairline">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              `rounded-full px-3 py-1.5 text-[13px] font-semibold tracking-tight transition-colors duration-200 ${
                isActive ? 'bg-white text-black' : 'text-white/60 hover:text-white'
              }`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
