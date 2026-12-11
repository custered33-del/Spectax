/**
 * X posts in the app: the set collected every few hours (x.json, next to the
 * catalog) plus a fresh handful from the scraper API, merged and shuffled once
 * per visit so the "From X" shelf feels random. Turned off in Choose → nothing
 * is fetched.
 */
import { useEffect, useState } from 'react';
import { mergePosts, okPost } from './xposts.js';

const API = String(import.meta.env.VITE_API_URL || '').trim();
let loaded = null; // Promise<post[]>

async function getJSON(url, timeout = 10000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Every X post we have, in a random order that stays the same for this visit. */
export function loadXPosts() {
  if (loaded) return loaded;
  const file = getJSON(`${import.meta.env.BASE_URL}x.json`).then((j) => j.posts || []);
  const fresh = /^https?:\/\//.test(API)
    ? getJSON(Object.assign(new URL(API), { search: '?op=x' }).href, 12000).then((j) => j.posts || [])
    : Promise.resolve([]);
  loaded = Promise.allSettled([fresh, file]).then((res) => {
    const lists = res.map((r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value.filter(okPost) : []));
    const all = mergePosts(lists, 400);
    if (!all.length) loaded = null; // nothing came: try again next time
    return shuffle(all);
  });
  return loaded;
}

/** { posts, loading } for a screen. `on` false (X turned off in Choose) → nothing. */
export function useXPosts(on = true) {
  const [state, setState] = useState({ posts: [], loading: on });
  useEffect(() => {
    if (!on) {
      setState({ posts: [], loading: false });
      return undefined;
    }
    let alive = true;
    loadXPosts().then((posts) => alive && setState({ posts, loading: false }));
    return () => {
      alive = false;
    };
  }, [on]);
  return state;
}
