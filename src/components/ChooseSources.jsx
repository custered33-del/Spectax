import { useSpectax } from '../context/SpectaxContext.jsx';
import { SOURCES } from '../lib/sources.js';

const DOT = { tiktok: '#25F4EE', shorts: '#FF3B30', youtube: '#FF3B30', twitch: '#9146FF', lives: '#FF2D55', x: '#E7E9EA' };

/** A plain on/off switch. */
export function Switch({ on, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors duration-200 ${on ? 'bg-white' : 'bg-white/15'}`}
    >
      <span
        className={`absolute top-[3px] left-[3px] size-6 rounded-full shadow transition-transform duration-200 ${on ? 'translate-x-5 bg-black' : 'bg-white/70'}`}
        aria-hidden
      />
    </button>
  );
}

/**
 * "Choose": pick what you want in Spectax. Turn a source off and it leaves
 * your feeds, Explore and search (your Saved stays as it is).
 */
export default function ChooseSources() {
  const { sources, setSource } = useSpectax();
  const vertical = sources.tiktok || sources.shorts;

  return (
    <section aria-labelledby="choose-h">
      <h3 id="choose-h" className="text-[15px] font-semibold tracking-tight">
        Choose
      </h3>
      <p className="mt-0.5 mb-3 text-xs text-dim">Pick what you want to see. Turn off anything you don’t.</p>
      <ul className="divide-y divide-white/[0.06] rounded-2xl bg-surface-2 hairline">
        {SOURCES.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-4 py-3">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: DOT[s.id] }} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-medium ${sources[s.id] ? '' : 'text-dim'}`}>{s.label}</span>
              <span className="block text-[11px] text-dim">{s.hint}</span>
            </span>
            <Switch on={sources[s.id]} onChange={(on) => setSource(s.id, on)} label={s.label} />
          </li>
        ))}
      </ul>
      {!vertical && (
        <p className="mt-2 text-[11px] text-dim">
          With TikTok and Shorts both off, the swipe feed is empty. Your videos are in Explore.
        </p>
      )}
    </section>
  );
}
