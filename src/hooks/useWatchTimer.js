import { useEffect, useRef } from 'react';

/**
 * Fires `onThreshold` once after `ms` of *active, playing* time.
 * `playing === null` (embed didn't report yet) counts as playing while active.
 */
export function useWatchTimer({ key, active, playing, ms = 5000, onThreshold }) {
  const elapsed = useRef(0);
  const fired = useRef(false);
  const cb = useRef(onThreshold);
  cb.current = onThreshold;

  useEffect(() => {
    elapsed.current = 0;
    fired.current = false;
  }, [key]);

  useEffect(() => {
    if (!active || playing === false || fired.current) return undefined;
    let last = performance.now();
    const t = setInterval(() => {
      if (document.hidden) {
        last = performance.now();
        return;
      }
      const now = performance.now();
      elapsed.current += now - last;
      last = now;
      if (elapsed.current >= ms && !fired.current) {
        fired.current = true;
        cb.current?.();
        clearInterval(t);
      }
    }, 250);
    return () => clearInterval(t);
  }, [active, playing, ms, key]);
}
