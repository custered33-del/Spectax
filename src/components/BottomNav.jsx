import { NavLink } from 'react-router-dom';
import { useUI } from '../context/UIContext.jsx';
import { ScrollIcon, GridIcon, LinkIcon, UserIcon } from './icons.jsx';

const item = 'flex flex-1 flex-col items-center justify-center gap-1 pt-2 pb-1.5 text-[10px] font-medium tracking-wide transition-colors';

/** Translucent bottom bar: Scroll · Grid · Add Link · Profile. */
export default function BottomNav() {
  const { openAddLink, sheet } = useUI();
  const cls = ({ isActive }) => `${item} ${isActive ? 'text-white' : 'text-white/40 hover:text-white/70'}`;
  return (
    <nav aria-label="Main" className="glass absolute inset-x-0 bottom-0 z-40 border-t border-line pb-safe">
      <div className="flex h-16">
        <NavLink to="/" end className={cls}>
          <ScrollIcon />
          Scroll
        </NavLink>
        <NavLink to="/explore" className={cls}>
          <GridIcon />
          Grid
        </NavLink>
        <button
          type="button"
          onClick={() => openAddLink()}
          className={`${item} ${sheet.type === 'addLink' ? 'text-white' : 'text-white/40 hover:text-white/70'}`}
        >
          <LinkIcon />
          Add Link
        </button>
        <NavLink to="/profile" className={cls}>
          <UserIcon />
          Profile
        </NavLink>
      </div>
    </nav>
  );
}
