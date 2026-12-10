/**
 * Spectax catalog ingestion — pulls fresh real videos from public YouTube RSS
 * feeds (Shorts via each channel's UUSH playlist, long-form via UULF) plus a
 * Twitch channel list, and writes catalog.json for the app to load.
 *
 *   node scripts/ingest.mjs [out=public/catalog.json]
 *
 * Runs in GitHub Actions every few hours (see .github/workflows/deploy-pages.yml).
 * Prints ::notice / ::warning lines so each channel's result shows in the run.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { YOUTUBE_CHANNELS, TWITCH_CHANNELS } from './sources.mjs';
import { parseYouTubeFeed, shortsPlaylist, longPlaylist } from '../src/lib/youtubeFeed.js';
import { extractHashtags, cleanTags } from '../src/lib/platforms.js';

const OUT = process.argv[2] || 'public/catalog.json';
const SHORTS_PER_CHANNEL = 15;
const LONG_PER_CHANNEL = 6;
const FEED = 'https://www.youtube.com/feeds/videos.xml';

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

const score = (views) => Math.min(5000, Math.round(views / 2000));

function toRow(v, format, tags) {
  return {
    platform: 'youtube',
    format,
    video_id: v.video_id,
    embed_url: `https://www.youtube.com/embed/${v.video_id}`,
    source_url: format === 'short' ? `https://www.youtube.com/shorts/${v.video_id}` : `https://www.youtube.com/watch?v=${v.video_id}`,
    title: v.title.slice(0, 300),
    creator: v.creator.slice(0, 100),
    thumbnail_url: `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
    tags: cleanTags([...tags, ...extractHashtags(`${v.title} ${v.description}`)]).slice(0, 8),
    score: score(v.views),
    views: v.views,
    created_at: v.published || new Date().toISOString(),
  };
}

async function ingestChannel([name, id, tags]) {
  const rows = [];
  let shortsXml = null;
  let longXml = null;
  try {
    [shortsXml, longXml] = await Promise.all([
      fetchFeed(`playlist_id=${shortsPlaylist(id)}`),
      fetchFeed(`playlist_id=${longPlaylist(id)}`),
    ]);
  } catch (err) {
    console.log(`::warning title=${name}::playlist feeds failed (${err.message})`);
  }
  if (shortsXml) rows.push(...parseYouTubeFeed(shortsXml, { format: 'short' }).slice(0, SHORTS_PER_CHANNEL).map((v) => toRow(v, 'short', tags)));
  if (longXml) rows.push(...parseYouTubeFeed(longXml, { format: 'long' }).slice(0, LONG_PER_CHANNEL).map((v) => toRow(v, 'long', tags)));

  // Fallback: the plain channel feed (latest 15 uploads), classified by /shorts/ links
  if (!shortsXml || !longXml) {
    try {
      const xml = await fetchFeed(`channel_id=${id}`);
      const items = xml ? parseYouTubeFeed(xml) : [];
      if (!shortsXml) rows.push(...items.filter((v) => v.isShort).map((v) => toRow(v, 'short', tags)));
      if (!longXml) rows.push(...items.filter((v) => !v.isShort).slice(0, LONG_PER_CHANNEL).map((v) => toRow(v, 'long', tags)));
    } catch (err) {
      console.log(`::warning title=${name}::channel feed failed (${err.message})`);
    }
  }
  const s = rows.filter((r) => r.format === 'short').length;
  console.log(rows.length ? `::notice title=${name}::${s} shorts, ${rows.length - s} long` : `::warning title=${name}::no videos (check channel id ${id})`);
  return rows;
}

async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx]);
      }
    }),
  );
  return out.flat();
}

const youtube = await pool(YOUTUBE_CHANNELS, 6, ingestChannel);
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

const seen = new Set();
const videos = [...youtube, ...twitch].filter((v) => {
  const k = `${v.platform}:${v.video_id}`;
  if (seen.has(k)) return false;
  seen.add(k);
  return true;
});

if (youtube.length < 30) {
  console.log(`::error title=Catalog::only ${youtube.length} YouTube videos scraped; keeping the previous catalog`);
  process.exit(1);
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ generated_at: new Date().toISOString(), count: videos.length, videos }));
const shorts = videos.filter((v) => v.format === 'short').length;
console.log(`::notice title=Catalog::${videos.length} videos (${shorts} shorts, ${videos.length - shorts} long) → ${OUT}`);
