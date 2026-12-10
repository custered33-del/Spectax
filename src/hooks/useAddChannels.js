import { useCallback, useRef, useState } from 'react';
import { useSpectax } from '../context/SpectaxContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { live } from '../lib/liveApi.js';

/**
 * "Add all": scrapes every channel in a list (two at a time) and adds all their
 * videos to your feed. → { add(channels), progress: {done,total}|null, doneIds }
 */
export function useAddChannels() {
  const { importVideos } = useSpectax();
  const { toast } = useUI();
  const [progress, setProgress] = useState(null);
  const [doneIds, setDoneIds] = useState(() => new Set());
  const busy = useRef(false);

  const add = useCallback(
    async (channels) => {
      if (busy.current || !channels.length) return;
      busy.current = true;
      const list = channels.slice(0, 16);
      let done = 0;
      let added = 0;
      setProgress({ done, total: list.length });
      let next = 0;
      const worker = async () => {
        while (next < list.length) {
          const c = list[next++];
          try {
            const r = await live.channel(c.platform, c.id);
            added += (await importVideos(r.videos)).added;
            setDoneIds((s) => new Set(s).add(c.id));
          } catch {
            /* skip this one */
          }
          setProgress({ done: ++done, total: list.length });
        }
      };
      await Promise.all([worker(), worker()]);
      busy.current = false;
      setProgress(null);
      toast(added ? `Added ${added} new videos from ${list.length} channels` : 'You already had all of those');
    },
    [importVideos, toast],
  );

  return { add, progress, doneIds };
}
