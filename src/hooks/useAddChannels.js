import { useCallback, useRef, useState } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { live } from '../lib/liveApi.js';

/**
 * Scrapes channels (two at a time) and adds all their videos to your feed.
 *   scrape(channels, {signal, onEach}) → {added, total}   quiet, cancellable
 *   add(channels)                                          "Add all" button: progress + toast
 * → { add, scrape, progress: {done,total}|null, doneIds }
 */
export function useAddChannels() {
  const { importVideos } = useSpectax();
  const { toast } = useUI();
  const [progress, setProgress] = useState(null);
  const [doneIds, setDoneIds] = useState(() => new Set());
  const busy = useRef(false);

  const scrape = useCallback(
    async (channels, { signal, onEach, max = 16 } = {}) => {
      const list = channels.slice(0, max);
      let done = 0;
      let added = 0;
      let next = 0;
      const worker = async () => {
        while (next < list.length && !signal?.aborted) {
          const c = list[next++];
          try {
            const r = await live.channel(c.platform, c.id, { signal });
            if (signal?.aborted) return;
            added += (await importVideos(r.videos)).added;
            setDoneIds((s) => new Set(s).add(c.id));
          } catch {
            /* skip this one */
          }
          onEach?.(++done, list.length);
        }
      };
      await Promise.all([worker(), worker()]);
      return { added, total: list.length };
    },
    [importVideos],
  );

  const add = useCallback(
    async (channels) => {
      if (busy.current || !channels.length) return;
      busy.current = true;
      setProgress({ done: 0, total: Math.min(channels.length, 16) });
      const { added, total } = await scrape(channels, { onEach: (done, all) => setProgress({ done, total: all }) });
      busy.current = false;
      setProgress(null);
      toast(added ? `Added ${added} new videos from ${total} channels` : 'You already had all of those');
    },
    [scrape, toast],
  );

  return { add, scrape, progress, doneIds };
}
