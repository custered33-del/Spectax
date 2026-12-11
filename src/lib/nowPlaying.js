import { useSyncExternalStore } from 'react';

/** The video on screen in the Scroll feed (and the next few), for the big-screen side panel. */
let now = null;
const subs = new Set();

export function setNowPlaying(next) {
  if (next?.video?.id === now?.video?.id && next?.upNext?.map((v) => v.id).join() === now?.upNext?.map((v) => v.id).join()) return;
  now = next;
  subs.forEach((f) => f());
}

export function useNowPlaying() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => now,
  );
}
