/**
 * The live catalog: real YouTube Shorts + long-form, TikToks and Twitch channels,
 * refreshed every few hours by scripts/ingest.mjs in GitHub Actions and served
 * next to the app.
 *
 * catalog.json holds the first few thousand (a few from every creator) so the
 * feed starts fast; the rest sits in catalog-2.json… and is fetched afterwards.
 */
import { PLATFORMS } from './platforms.js';
import { expandRow } from './catalogRows.js';

let pending = null;
let rest = null;

const clean = (v) =>
  v &&
  PLATFORMS.includes(v.platform) &&
  (v.format === 'short' || v.format === 'long') &&
  typeof v.video_id === 'string' &&
  typeof v.embed_url === 'string';

const rows = (j) => (Array.isArray(j?.videos) ? j.videos.map(expandRow).filter(clean) : []);
const url = (name) => `${import.meta.env.BASE_URL}${name}`;

/** → { generated_at: string|null, videos: Row[], parts: string[] } (never throws; empty when offline / not built yet) */
export function loadCatalog({ force = false } = {}) {
  if (!pending || force) {
    rest = null;
    pending = fetch(url('catalog.json'), { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => ({
        generated_at: j?.generated_at ?? null,
        videos: rows(j),
        parts: Array.isArray(j?.parts) ? j.parts.filter((p) => /^catalog-\d+\.json$/.test(p)) : [],
      }))
      .catch(() => ({ generated_at: null, videos: [], parts: [] }));
  }
  return pending;
}

/** The rest of the catalog (everything after the first file). Never throws. */
export function loadCatalogRest() {
  if (!rest) {
    rest = loadCatalog().then(async ({ parts }) => {
      const lists = await Promise.all(
        parts.map((p) =>
          fetch(url(p), { cache: 'no-cache' })
            .then((r) => (r.ok ? r.json() : null))
            .then(rows)
            .catch(() => []),
        ),
      );
      return lists.flat();
    });
  }
  return rest;
}
