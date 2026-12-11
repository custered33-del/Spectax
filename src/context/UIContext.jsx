import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isDesktopApp, isTV } from '../lib/device.js';

/** Global UI: sound, toasts, and the app-wide sheets (Info, Comments). */
const UIContext = createContext(null);
const MUTE_KEY = 'spectax:muted';
const FULL_KEY = 'spectax:full';

/** Asks the device to hide its own bars too (Android, computers, TVs); iPhones keep theirs. */
function systemFullscreen(on) {
  try {
    const el = document.documentElement;
    if (on && !document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  } catch {
    /* not offered here */
  }
}

const WIDE_QUERY = '(min-width: 1000px) and (min-height: 520px) and (orientation: landscape)';

/**
 * The big-screen layout (menu on the left, video in the middle, details on the
 * right): TVs, the Windows app, and any wide landscape screen (computers, iPads).
 * → 'tv' | 'wide' | null
 */
function useWide() {
  const tv = useMemo(() => isTV(), []);
  const app = useMemo(() => isDesktopApp(), []);
  const [big, setBig] = useState(() => window.matchMedia?.(WIDE_QUERY).matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE_QUERY);
    if (!mq) return undefined;
    const on = () => setBig(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  if (tv) return 'tv';
  return app || big ? 'wide' : null;
}

export function UIProvider({ children }) {
  const layout = useWide();
  // Sound is ON unless you muted it (remembered). If the browser blocks autoplay with
  // sound, the feed shows "Tap to play with sound" — one tap and it sticks.
  const [muted, setMutedState] = useState(() => {
    try {
      return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setMuted = useCallback((v) => {
    setMutedState((prev) => {
      const next = typeof v === 'function' ? v(prev) : v;
      try {
        localStorage.setItem(MUTE_KEY, next ? '1' : '0');
      } catch {
        /* private mode */
      }
      return next;
    });
  }, []);
  // Full screen: only the video, no bars or buttons while it plays (remembered)
  const [full, setFullState] = useState(() => {
    try {
      return localStorage.getItem(FULL_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setFull = useCallback((on) => {
    setFullState(on);
    systemFullscreen(on);
    try {
      localStorage.setItem(FULL_KEY, on ? '1' : '0');
    } catch {
      /* private mode */
    }
  }, []);
  // Remembered full screen: the device's own bars go at the first tap (browsers need a tap
  // for that), and leaving the device's full screen (Esc, back) leaves ours too
  useEffect(() => {
    if (!full) return undefined;
    let was = Boolean(document.fullscreenElement);
    const onChange = () => {
      const now = Boolean(document.fullscreenElement);
      if (was && !now) setFull(false);
      was = now;
    };
    const firstTap = () => systemFullscreen(true);
    document.addEventListener('fullscreenchange', onChange);
    if (!was) window.addEventListener('pointerdown', firstTap, { once: true });
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('pointerdown', firstTap);
    };
  }, [full, setFull]);
  const [toasts, setToasts] = useState([]);
  const [sheet, setSheet] = useState({ type: null });
  const toastId = useRef(0);

  const toast = useCallback((message, { tone = 'default', ms = 2600 } = {}) => {
    const id = ++toastId.current;
    setToasts([{ id, message, tone }]); // one at a time keeps the screen calm
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
  }, []);

  const value = useMemo(
    () => ({
      muted,
      setMuted,
      toggleMuted: () => setMuted((m) => !m),
      full,
      setFull,
      layout,
      wide: Boolean(layout),
      tv: layout === 'tv',
      toasts,
      toast,
      sheet,
      openInfo: (video, extra = {}) => setSheet({ type: 'info', video, ...extra }),
      openComments: (video) => setSheet({ type: 'comments', video }),
      closeSheet: () => setSheet({ type: null }),
    }),
    [muted, setMuted, full, setFull, layout, toasts, toast, sheet],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside <UIProvider>');
  return ctx;
}
