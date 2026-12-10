/**
 * The live catalog: real YouTube Shorts + long-form + Twitch channels, refreshed
 * every few hours by scripts/ingest.mjs in GitHub Actions and served as catalog.json
 * next to the app.
 */
import { PLATFORMS } from './platforms.js';

let pending = null;

const clean = (v) =>
  v &&
  PLATFORMS.includes(v.platform) &&
  (v.format === 'short' || v.format === 'long') &&
  typeof v.video_id === 'string' &&
  typeof v.embed_url === 'string';

/** → { generated_at: string|null, videos: Row[] } (never throws; empty when offline / not built yet) */
export function loadCatalog({ force = false } = {}) {
  if (!pending || force) {
    pending = fetch(`${import.meta.env.BASE_URL}catalog.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => ({
        generated_at: j?.generated_at ?? null,
        videos: Array.isArray(j?.videos) ? j.videos.filter(clean) : [],
      }))
      .catch(() => ({ generated_at: null, videos: [] }));
  }
  return pending;
}
