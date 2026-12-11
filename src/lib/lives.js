/**
 * Lives: YouTube streams and TikTok LIVEs on air right now. They aren't part of
 * the catalog (a live ends): they're fetched when you look, kept for a couple of
 * minutes, and remembered here so the player can find one by its id.
 */
import { useEffect, useState } from 'react';
import { live, liveEnabled } from './liveApi.js';

const TTL = 2 * 60 * 1000;
const known = new Map(); // id → live video
const lists = new Map(); // "youtube:q" / "tiktok" → { at, list, pending }

/** A row from the API → a video the app can show and play. */
export function toLiveVideo(r) {
  const base = { format: 'live', title: r.title || `${r.creator} LIVE`, creator: r.creator, viewers: r.viewers || 0, tags: [], created_at: new Date().toISOString() };
  if (r.platform === 'youtube') {
    return {
      ...base,
      id: `live:youtube:${r.video_id}`,
      platform: 'youtube',
      video_id: r.video_id,
      channel_id: r.channel_id || null,
      handle: r.handle || null,
      embed_url: `https://www.youtube.com/embed/${r.video_id}`,
      source_url: `https://www.youtube.com/watch?v=${r.video_id}`,
      thumbnail_url: `https://i.ytimg.com/vi/${r.video_id}/hqdefault_live.jpg`,
    };
  }
  const user = String(r.creator).replace(/^@/, '');
  return {
    ...base,
    id: `live:tiktok:${r.video_id}`,
    platform: 'tiktok',
    video_id: r.video_id,
    embed_url: null,
    source_url: `https://www.tiktok.com/@${user}/live`,
    thumbnail_url: r.thumbnail_url || null,
    stream: r.stream,
  };
}

export const findLive = (id) => known.get(id) || null;
export const isLiveId = (id) => /^live:(youtube|tiktok):/.test(String(id || ''));

/** Who's live (cached for two minutes). platform: 'youtube' | 'tiktok'. */
export function fetchLives(platform, q = '') {
  if (!liveEnabled) return Promise.resolve([]);
  const key = `${platform}:${q.toLowerCase()}`;
  const hit = lists.get(key);
  if (hit?.list && Date.now() - hit.at < TTL) return Promise.resolve(hit.list);
  if (hit?.pending) return hit.pending;
  const pending = live
    .now({ platform, q })
    .then((rows) => {
      const list = rows.map(toLiveVideo);
      for (const v of list) known.set(v.id, v);
      lists.set(key, { at: Date.now(), list });
      return list;
    })
    .catch((err) => {
      lists.delete(key);
      throw err;
    });
  lists.set(key, { ...hit, pending });
  return pending;
}

/** A live you were sent to by id (a reload on its page): look for it among who's live now. */
export async function lookUpLive(id) {
  const have = findLive(id);
  if (have) return have;
  const platform = String(id).split(':')[1];
  await fetchLives(platform).catch(() => []);
  return findLive(id);
}

/** Lives for a screen: { lives, loading, error }. Turned off (Choose) → nothing is fetched. */
export function useLives({ youtube = true, tiktok = true, q = '' } = {}) {
  const [state, setState] = useState({ lives: [], loading: liveEnabled, error: null });
  useEffect(() => {
    let alive = true;
    const want = [youtube && 'youtube', tiktok && 'tiktok'].filter(Boolean);
    if (!want.length || !liveEnabled) {
      setState({ lives: [], loading: false, error: null });
      return undefined;
    }
    setState((s) => ({ ...s, loading: true }));
    Promise.allSettled(want.map((p) => fetchLives(p, p === 'youtube' ? q : ''))).then((res) => {
      if (!alive) return;
      const lives = res.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      const error = res.every((r) => r.status === 'rejected') ? 'Lives didn’t load, try again' : null;
      setState({ lives: lives.sort((a, b) => b.viewers - a.viewers), loading: false, error });
    });
    return () => {
      alive = false;
    };
  }, [youtube, tiktok, q]);
  return state;
}
