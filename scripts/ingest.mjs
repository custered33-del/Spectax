/**
 * Spectax catalog ingestion. Pulls fresh, real videos and writes the catalog the
 * app loads:
 *
 *   - YouTube: the hand-picked channels in sources.mjs, plus channels found by
 *     searching YouTube for topics (discover.mjs) and remembered across runs.
 *     Shorts come from each channel's UUSH playlist feed, long-form from UULF.
 *   - TikTok: creators' embed pages, every video confirmed by oEmbed (tiktok.mjs).
 *   - Twitch: a channel list for the Grid.
 *
 *   node scripts/ingest.mjs [out=public/catalog.json]
 *
 * Output (next to `out`):
 *   catalog.json     the first ~3000 videos (a few from every creator) + the list of other parts
 *   catalog-2.json…  the rest, loaded by the app once the first screen is up
 *   channels.json    discovered channels, read back by the next run so the catalog keeps growing
 *
 * Runs in GitHub Actions every 3 hours (see .github/workflows/deploy-pages.yml).
 * PREVIOUS_CATALOG_URL (the live catalog.json) lets a run build on the last one.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { YOUTUBE_CHANNELS, TWITCH_CHANNELS, TIKTOK_CREATORS, DISCOVERY_TOPICS } from './sources.mjs';
import { scrapeTikTok } from './tiktok.mjs';
import { discoverChannels } from './discover.mjs';
import { parseYouTubeFeed, shortsPlaylist, longPlaylist } from '../src/lib/youtubeFeed.js';
import { extractHashtags, cleanTags } from '../src/lib/platforms.js';
import { compactRow } from '../src/lib/catalogRows.js';

const OUT = process.argv[2] || 'public/catalog.json';
const OUT_DIR = dirname(OUT);
const LIVE = process.env.PREVIOUS_CATALOG_URL || '';
const LIVE_BASE = LIVE.replace(/[^/]*$/, '');

const CURATED = { shorts: 12, long: 6 };
// Found channels must be active and watched, so the feed doesn't fill with junk
const FOUND = { shorts: 6, long: 2, minViews: 15000, maxAgeDays: 120 };
const MAX_FOUND_CHANNELS = 1200;
const NEW_PER_RUN = 300;
const REJECT_DAYS = 30;
const PART_SIZE = 3000;
const FEED = 'https://www.youtube.com/feeds/videos.xml';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DAY = 864e5;

// ── helpers ───────────────────────────────────────────────
async function fetchFeed(query, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${FEED}?${query}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SpectaxIngest/1.0)' },
        signal: AbortSignal.timeout(15000),
      });
      if (res.status === 404) return null; // channel has no such playlist
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (i === tries - 1) throw err;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  return null;
}

async function getJson(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx], idx);
      }
    }),
  );
  return out;
}

const score = (views) => Math.min(5000, Math.round(views / 2000));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

function toRow(v, format, tags) {
  return {
    platform: 'youtube',
    format,
    video_id: v.video_id,
    // lets the app open the creator's channel page straight away
    channel_id: /^UC[\w-]{22}$/.test(v.channel_id || '') ? v.channel_id : undefined,
    title: v.title.slice(0, 300),
    creator: v.creator.slice(0, 100),
    tags: cleanTags([...tags, ...extractHashtags(`${v.title} ${v.description}`)]).slice(0, 8),
    score: score(v.views),
    views: v.views,
    created_at: v.published || new Date().toISOString(),
  };
}

/** '@handle' → 'UC…' from the channel page (canonical link / externalId). */
async function resolveHandle(handle) {
  const res = await fetch(`https://www.youtube.com/${handle}`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  const m =
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) ||
    html.match(/"externalId":"(UC[\w-]{22})"/) ||
    html.match(/itemprop="identifier" content="(UC[\w-]{22})"/);
  if (!m) throw new Error('no channel id on the page');
  return m[1];
}

/**
 * One channel's newest Shorts + long videos.
 * @returns {{ rows: object[], id: string|null, name: string, views: number, verdict: 'ok'|'small'|'inactive'|'empty'|'error' }}
 */
async function ingestChannel(idOrHandle, tags, { shorts, long, minViews = 0, maxAgeDays = 0 }) {
  let id = idOrHandle;
  if (idOrHandle.startsWith('@')) {
    try {
      id = await resolveHandle(idOrHandle);
    } catch (err) {
      return { rows: [], id: null, name: '', views: 0, verdict: 'error', note: `couldn't look up ${idOrHandle} (${err.message})` };
    }
  }
  const rows = [];
  let shortsXml = null;
  let longXml = null;
  let failed = '';
  try {
    [shortsXml, longXml] = await Promise.all([
      fetchFeed(`playlist_id=${shortsPlaylist(id)}`),
      fetchFeed(`playlist_id=${longPlaylist(id)}`),
    ]);
  } catch (err) {
    failed = err.message;
  }
  if (shortsXml) rows.push(...parseYouTubeFeed(shortsXml, { format: 'short' }).slice(0, shorts).map((v) => toRow(v, 'short', tags)));
  if (longXml) rows.push(...parseYouTubeFeed(longXml, { format: 'long' }).slice(0, long).map((v) => toRow(v, 'long', tags)));

  // Fallback: the plain channel feed (latest 15 uploads), classified by /shorts/ links
  if (!shortsXml || !longXml) {
    try {
      const xml = await fetchFeed(`channel_id=${id}`);
      const items = xml ? parseYouTubeFeed(xml) : [];
      if (!shortsXml) rows.push(...items.filter((v) => v.isShort).slice(0, shorts).map((v) => toRow(v, 'short', tags)));
      if (!longXml) rows.push(...items.filter((v) => !v.isShort).slice(0, long).map((v) => toRow(v, 'long', tags)));
      failed = '';
    } catch (err) {
      failed = failed || err.message;
    }
  }
  const name = rows[0]?.creator || '';
  const views = median(rows.map((r) => r.views || 0));
  if (!rows.length) return { rows, id, name, views, verdict: failed ? 'error' : 'empty', note: failed };
  if (minViews && views < minViews) return { rows: [], id, name, views, verdict: 'small' };
  const newest = Math.max(...rows.map((r) => new Date(r.created_at).getTime()));
  if (maxAgeDays && Date.now() - newest > maxAgeDays * DAY) return { rows: [], id, name, views, verdict: 'inactive' };
  return { rows, id, name, views, verdict: 'ok' };
}

/** Round-robin over creators (newest first within each), strongest creators first in every round. */
function interleaveByCreator(rows) {
  const groups = new Map();
  for (const r of rows) {
    const k = `${r.platform}:${r.creator}`.toLowerCase();
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const lists = [...groups.values()].map((g) => g.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
  lists.sort((a, b) => Math.max(...b.map((r) => r.score || 0)) - Math.max(...a.map((r) => r.score || 0)));
  const out = [];
  for (let i = 0; ; i++) {
    let any = false;
    for (const g of lists) {
      if (g[i]) {
        out.push(g[i]);
        any = true;
      }
    }
    if (!any) break;
  }
  return out;
}

// ── 0. What's live right now ──────────────────────────────
const live = { videos: [], registry: null };
if (LIVE) {
  const head = await getJson(LIVE);
  live.videos.push(...(head?.videos || []));
  for (const part of head?.parts || []) {
    if (!/^catalog-\d+\.json$/.test(part)) continue;
    live.videos.push(...((await getJson(LIVE_BASE + part))?.videos || []));
  }
  live.registry = await getJson(`${LIVE_BASE}channels.json`);
  console.log(`::notice title=Live catalog::${live.videos.length} videos, ${live.registry?.channels?.length || 0} discovered channels remembered`);
}

// ── 1. Hand-picked YouTube channels ───────────────────────
const curated = await pool(YOUTUBE_CHANNELS, 6, async ([name, idOrHandle, tags]) => {
  const r = await ingestChannel(idOrHandle, tags, CURATED);
  const s = r.rows.filter((x) => x.format === 'short').length;
  console.log(
    r.rows.length
      ? `::notice title=${name}::${name}: ${s} shorts, ${r.rows.length - s} long${r.id !== idOrHandle ? ` (${idOrHandle} = ${r.id})` : ''}`
      : `::warning title=${name}::${name}: no videos (${r.note || `check channel ${idOrHandle}`})`,
  );
  return r;
});
const curatedIds = new Set(curated.map((r) => r.id).filter(Boolean));

// ── 2. Discovered YouTube channels ────────────────────────
const now = Date.now();
const rejected = Object.fromEntries(
  Object.entries(live.registry?.rejected || {}).filter(([, at]) => now - new Date(at).getTime() < REJECT_DAYS * DAY),
);
const remembered = (live.registry?.channels || []).filter((c) => /^UC[\w-]{22}$/.test(c.id) && !curatedIds.has(c.id));
let found = [];
try {
  found = await discoverChannels(DISCOVERY_TOPICS, {
    known: new Set([...curatedIds, ...remembered.map((c) => c.id), ...Object.keys(rejected)]),
  });
} catch (err) {
  console.log(`::warning title=Discovery::${err.message}`);
}
const toCheck = [
  ...remembered,
  ...found.slice(0, NEW_PER_RUN).map((f) => ({ id: f.id, topic: f.topic, found_at: new Date(now).toISOString() })),
];
const checked = await pool(toCheck, 8, async (c) => {
  const r = await ingestChannel(c.id, cleanTags([String(c.topic || '').replace(/\s+/g, '-')]), FOUND);
  return { c, r };
});
const tally = { ok: 0, small: 0, inactive: 0, empty: 0, error: 0 };
const keep = [];
const discoveredRows = [];
for (const { c, r } of checked) {
  tally[r.verdict]++;
  if (r.verdict === 'ok') {
    discoveredRows.push(...r.rows);
    keep.push({ id: c.id, name: r.name, topic: c.topic, found_at: c.found_at, ok_at: new Date(now).toISOString(), views: r.views });
  } else if (r.verdict === 'error' && c.ok_at) {
    keep.push(c); // a network blip isn't the channel's fault
  } else {
    rejected[c.id] = new Date(now).toISOString();
  }
}
keep.sort((a, b) => (b.views || 0) - (a.views || 0));
const registry = { updated_at: new Date(now).toISOString(), channels: keep.slice(0, MAX_FOUND_CHANNELS), rejected };
const newlyIn = checked.filter(({ c, r }) => !c.ok_at && r.verdict === 'ok').map(({ r }) => r.name);
console.log(
  `::notice title=Discovered channels::${tally.ok} in the feed (${newlyIn.length} new: ${newlyIn.slice(0, 8).join(', ')}${newlyIn.length > 8 ? '…' : ''}), ` +
    `${tally.small} too small, ${tally.inactive} inactive, ${tally.empty} empty, ${tally.error} failed → ${discoveredRows.length} videos`,
);

// ── 3. TikTok ─────────────────────────────────────────────
const liveTikTok = new Map(live.videos.filter((v) => v.platform === 'tiktok' && /^\d{18,20}$/.test(v.video_id)).map((v) => [v.video_id, v]));
let tiktok = [];
try {
  tiktok = await scrapeTikTok(TIKTOK_CREATORS, { known: liveTikTok });
} catch (err) {
  console.log(`::warning title=TikTok::scrape failed (${err.message})`);
}
// TikTok is the flakiest source: if this run came up short, keep the TikToks that are live
if (tiktok.length < 200 && liveTikTok.size) {
  const have = new Set(tiktok.map((v) => v.video_id));
  const kept = [...liveTikTok.values()].filter((v) => !have.has(v.video_id));
  tiktok.push(...kept);
  if (kept.length) console.log(`::notice title=TikTok::kept ${kept.length} TikToks from the live catalog`);
}
console.log(`::notice title=TikTok::${tiktok.length} TikToks in this build`);

// ── 4. Twitch ─────────────────────────────────────────────
const twitch = TWITCH_CHANNELS.map(([login, title, tags]) => ({
  platform: 'twitch',
  format: 'long',
  video_id: `channel:${login}`,
  embed_url: `https://player.twitch.tv/?channel=${login}`,
  source_url: `https://www.twitch.tv/${login}`,
  title,
  creator: login,
  thumbnail_url: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${login}-640x360.jpg`,
  tags,
  score: 300,
  views: 0,
  created_at: new Date().toISOString(),
}));

// ── 5. Write ──────────────────────────────────────────────
const youtube = [...curated.flatMap((r) => r.rows), ...discoveredRows];
if (youtube.length < 30) {
  console.log(`::error title=Catalog::only ${youtube.length} YouTube videos scraped; keeping the previous catalog`);
  process.exit(1);
}
const seen = new Set();
const all = [...youtube, ...tiktok].filter((v) => {
  const k = `${v.platform}:${v.video_id}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});
const ordered = [...twitch, ...interleaveByCreator(all)].map(compactRow);
const parts = [];
for (let i = 0; i < ordered.length; i += PART_SIZE) parts.push(ordered.slice(i, i + PART_SIZE));
const generated_at = new Date().toISOString();
const partNames = parts.slice(1).map((_, i) => `catalog-${i + 2}.json`);

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, JSON.stringify({ generated_at, count: ordered.length, parts: partNames, videos: parts[0] }));
partNames.forEach((name, i) => writeFileSync(join(OUT_DIR, name), JSON.stringify({ generated_at, videos: parts[i + 1] })));
writeFileSync(join(OUT_DIR, 'channels.json'), JSON.stringify(registry));

const shorts = ordered.filter((v) => v.format === 'short').length;
console.log(
  `::notice title=Catalog::${ordered.length} videos (${shorts} shorts incl. ${tiktok.length} TikToks, ${ordered.length - shorts} long) ` +
    `from ${curated.filter((r) => r.rows.length).length + tally.ok} YouTube channels and ${new Set(tiktok.map((v) => v.creator)).size} TikTok creators → ${parts.length} files`,
);
