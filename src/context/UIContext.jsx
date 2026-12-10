import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

/** Global UI: sound, toasts, and the app-wide sheets (Info, Comments, Add Link). */
const UIContext = createContext(null);
const MUTE_KEY = 'spectax:muted';

export function UIProvider({ children }) {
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
      toasts,
      toast,
      sheet,
      openInfo: (video, extra = {}) => setSheet({ type: 'info', video, ...extra }),
      openComments: (video) => setSheet({ type: 'comments', video }),
      openAddLink: (initialUrl = '') => setSheet({ type: 'addLink', initialUrl }),
      closeSheet: () => setSheet({ type: null }),
    }),
    [muted, setMuted, toasts, toast, sheet],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside <UIProvider>');
  return ctx;
}
