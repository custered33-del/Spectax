import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { cloud } from '../lib/cloud.js';
import { CONNUX_EMBED, LINK_EVENT, attachConnux, connuxState, detachConnux, onConnux } from '../lib/connux.js';
import { ConnuxMark } from './icons.jsx';

/**
 * The Connux tab: Connux itself, in a frame. It stays loaded once you've opened it
 * (hidden on other tabs), so it stays unlocked and your chats keep coming in.
 */
export default function ConnuxDock({ visible }) {
  const ref = useRef(null);
  const navigate = useNavigate();
  const auth = useAuth();
  const { toast } = useUI();
  const [state, setState] = useState(connuxState);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const el = ref.current;
    attachConnux(el);
    setState(connuxState());
    const t = setTimeout(() => setSlow(true), 15000);
    return () => {
      clearTimeout(t);
      detachConnux(el);
    };
  }, []);

  useEffect(
    () =>
      onConnux((d) => {
        setState(connuxState());
        if (d.type === 'linked' && typeof d.token === 'string' && auth.mode === 'cloud') {
          cloud('connux_link', { note: d.token })
            .then(() => {
              window.dispatchEvent(new Event(LINK_EVENT));
              toast('Linked. Your Spectax Friends can add you on Connux.');
              navigate('/profile');
            })
            .catch((err) => toast(err?.message || 'Couldn’t link Connux', { tone: 'error' }));
        }
      }),
    [auth.mode, navigate, toast],
  );

  return (
    <section
      aria-label="Connux"
      aria-hidden={!visible}
      className={visible ? 'absolute inset-x-0 top-0 bottom-nav-offset z-30 flex flex-col bg-black' : 'hidden'}
    >
      <header className="shrink-0 border-b border-line bg-black pt-safe">
        <div className="flex h-12 items-center gap-2.5 px-4">
          <ConnuxMark size={26} />
          <span className="text-[15px] font-semibold tracking-tight">Connux</span>
          <span className="truncate text-xs text-dim">· private chats with your friends</span>
        </div>
      </header>
      <div className="relative min-h-0 flex-1">
        <iframe
          ref={ref}
          title="Connux"
          src={CONNUX_EMBED}
          allow="camera; microphone; autoplay; clipboard-write; fullscreen; publickey-credentials-get"
          referrerPolicy="origin"
          className="absolute inset-0 h-full w-full border-0 bg-black"
        />
        {state === 'loading' && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black">
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="animate-pulse">
                <ConnuxMark size={56} />
              </div>
              {slow && <p className="max-w-60 text-xs text-dim">Connux is taking a while. Check your connection.</p>}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
