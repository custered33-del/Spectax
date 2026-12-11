import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import BottomSheet from './BottomSheet.jsx';
import { timeAgo } from '../lib/format.js';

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

/** Link a TV / computer / phone to your account with its code, and see or remove signed-in devices. */
export default function DevicesSheet({ open, onClose }) {
  const auth = useAuth();
  const { toast } = useUI();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState(null);

  const refresh = useCallback(() => {
    auth
      .listDevices()
      .then(setDevices)
      .catch(() => setDevices([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    setCode('');
    setDevices(null);
    refresh();
  }, [open, refresh]);

  const link = async (e) => {
    e.preventDefault();
    const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length !== 6) return toast('Codes are 6 letters and numbers', { tone: 'error' });
    setBusy(true);
    try {
      const { device } = await auth.approveLink(c);
      toast(`${device} is now signed in`);
      setCode('');
      setTimeout(refresh, 600);
    } catch (err) {
      toast(err.message, { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (d) => {
    if (!window.confirm(`Sign out ${d.device}?`)) return;
    try {
      await auth.removeDevice(d.id);
      setDevices((list) => list.filter((x) => x.id !== d.id));
      toast(`${d.device} was signed out`);
    } catch (err) {
      toast(err.message, { tone: 'error' });
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="Your devices">
      <div className="space-y-6 overflow-y-auto px-5 pt-2 pb-6">
        <form onSubmit={link} className="space-y-3 rounded-3xl bg-surface-2 p-4 hairline">
          <p className="text-sm font-semibold">Link a TV, computer or phone</p>
          <p className="text-xs leading-relaxed text-dim">
            On the other device open Spectax and tap <span className="text-white">Link it with a code</span>. Type the code it shows here.
          </p>
          <div className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 7))}
              placeholder="ABC123"
              aria-label="Code from the other device"
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="one-time-code"
              spellCheck={false}
              className="h-12 min-w-0 flex-1 rounded-2xl bg-surface px-4 text-center font-mono text-lg font-bold tracking-[0.35em] uppercase outline-none hairline placeholder:tracking-[0.35em] placeholder:text-faint focus:border-white/25"
            />
            <button type="submit" disabled={busy} className="h-12 shrink-0 rounded-2xl bg-white px-5 text-sm font-semibold text-black disabled:opacity-50">
              {busy ? '…' : 'Link'}
            </button>
          </div>
        </form>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-dim">Signed in</h3>
          {devices === null ? (
            <div className="h-14 animate-pulse rounded-2xl bg-surface-2" />
          ) : (
            <ul className="divide-y divide-line rounded-2xl bg-surface-2 hairline" data-testid="device-list">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-white/80">
                    <DeviceIcon kind={d.kind} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{d.device}</p>
                    <p className="text-[11px] text-dim">{d.current ? 'This device' : `Used ${timeAgo(d.seen_at)} ago`}</p>
                  </div>
                  {!d.current && (
                    <button type="button" onClick={() => remove(d)} className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold text-red-300 hairline">
                      Sign out
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </BottomSheet>
  );
}
