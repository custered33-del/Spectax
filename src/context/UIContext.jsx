import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

/** Global UI: sound, toasts, and the app-wide sheets (Info, Comments, Add Link). */
const UIContext = createContext(null);

export function UIProvider({ children }) {
  const [muted, setMuted] = useState(true); // autoplay must start muted; one tap unmutes the whole feed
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
    [muted, toasts, toast, sheet],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error('useUI must be used inside <UIProvider>');
  return ctx;
}
