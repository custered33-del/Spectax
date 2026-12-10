/**
 * TikTok for the Spectax catalog, without an API key.
 *
 * TikTok has no public feed, so for each creator in sources.mjs we read the
 * pages TikTok itself serves for embedding (the creator embed, then the
 * profile page), pull the video ids out of them, and confirm every id with
 * TikTok's official oEmbed endpoint. Only videos oEmbed vouches for (public
 * and embeddable) make it into the catalog.
 *
 * Every step logs what it saw, so when TikTok changes its pages the Actions
 * log says exactly which step stopped working.
 */
import { extractHashtags, cleanTags } from '../src/lib/platforms.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VIDEO_ID = /^\d{18,20}$/;
const USERNAME = /^[A-Za-z0-9._]{2,24}$/;

/** TikTok ids are snowflakes: the top 32 bits are the upload time (unix seconds). */
export function idToDate(id) {
  try {
    const secs = Number(BigInt(id) >> 32n);
    // Sanity window: TikTok launched in 2016; nothing from the future.
    if (secs > 1451606400 && secs * 1000 < Date.now() + 864e5) return new Date(secs * 1000).toISOString();
  } catch {
    /* not a number */
  }
  return null;
}

const STATE_SCRIPTS = ['__UNIVERSAL_DATA_FOR_REHYDRATION__', '__FRONTITY_CONNECT_STATE__', '__NEXT_DATA__', 'SIGI_STATE'];

/** Every JSON state blob a TikTok page embeds in <script id="…">. */
export function stateBlobs(html) {
  const out = [];
  for (const id of STATE_SCRIPTS) {
    const m = html.match(new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`));
    if (!m) continue;
    try {
      out.push({ id, data: JSON.parse(m[1]) });
    } catch {
      out.push({ id, data: null });
    }
  }
  return out;
}

const num = (x) => {
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** Walks parsed state for things that look like videos: a 19-digit id plus a caption, cover or upload time. */
function walkForVideos(node, found, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 40) return;
  if (Array.isArray(node)) {
    for (const x of node) walkForVideos(x, found, depth + 1);
    return;
  }
  const id = String(node.id ?? node.itemId ?? node.aweme_id ?? node.videoId ?? '');
  // Videos carry a caption or a video object; users (uniqueId) and sounds (playUrl) don't count
  const looksLikeVideo =
    VIDEO_ID.test(id) && (node.desc != null || node.video != null) && node.uniqueId == null && node.playUrl == null;
  if (looksLikeVideo && !found.has(id)) {
    const stats = node.stats || node.statsV2 || node.statistics || {};
    const cover = [node.coverUrl, node.originCoverUrl, node.video?.cover, node.video?.originCover, node.cover].find(
      (u) => typeof u === 'string' && u.startsWith('https://'),
    );
    found.set(id, {
      id,
      desc: typeof node.desc === 'string' ? node.desc : '',
      views: num(stats.playCount ?? stats.play_count ?? node.playCount),
      createTime: num(node.createTime ?? node.create_time),
      author: typeof node.author === 'string' ? node.author : node.author?.uniqueId || node.authorUniqueId || '',
      cover: cover || null,
      private: node.privateItem === true,
    });
  }
  for (const v of Object.values(node)) walkForVideos(v, found, depth + 1);
}

/**
 * Video ids on a TikTok page, best evidence first:
 * structured page state, then /video/ links, then any id-looking field.
 */
export function extractTikTokVideos(html, username = '') {
  const found = new Map();
  for (const b of stateBlobs(html)) if (b.data) walkForVideos(b.data, found);
  const add = (id) => {
    if (VIDEO_ID.test(id) && !found.has(id)) found.set(id, { id, desc: '', views: 0, createTime: 0, author: '', cover: null, private: false });
  };
  for (const m of html.matchAll(/\/video\/(\d{18,20})/g)) add(m[1]);
  // Field names TikTok uses for video ids (never for users or sounds)
  for (const m of html.matchAll(/"(?:itemId|aweme_id|videoId|item_id)"\s*:\s*"?(\d{18,20})/g)) add(m[1]);
  const user = username.toLowerCase();
  return [...found.values()].filter((v) => !v.private && (!v.author || !user || v.author.toLowerCase() === user));
}

/** The creator's own profile (name, avatar) if the page carries it. */
export function tiktokProfile(html, username) {
  const user = username.toLowerCase();
  let hit = null;
  const walk = (n, d) => {
    if (hit || !n || typeof n !== 'object' || d > 40) return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, d + 1));
    if (String(n.uniqueId || '').toLowerCase() === user && (n.nickname || n.avatarThumb || n.avatarLarger)) {
      const avatar = [n.avatarLarger, n.avatarMedium, n.avatarThumb].find((u) => typeof u === 'string' && u.startsWith('https://'));
      hit = { name: String(n.nickname || username), avatar: avatar || null, followers: num(n.followerCount ?? n.stats?.followerCount) };
      return;
    }
    for (const v of Object.values(n)) walk(v, d + 1);
  };
  for (const b of stateBlobs(html)) if (b.data) walk(b.data, 0);
  return hit;
}

/** One-line description of a page for the log: status, size, which state blobs it carried. */
export function describePage(res, html) {
  const blobs = stateBlobs(html).map((b) => (b.data ? b.id : `${b.id}(unparsed)`));
  const title = (html.match(/<title[^>]*>([^<]{0,60})/) || [])[1] || '';
  return `HTTP ${res.status}, ${Math.round(html.length / 1024)} KB, state: ${blobs.join('+') || 'none'}${title ? `, title "${title.trim()}"` : ''}`;
}

export async function get(url, { json = false, tries = 2 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': UA,
          Accept: json ? 'application/json' : 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      const body = await res.text();
      return { res, body };
    } catch (err) {
      last = err;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw last;
}

/** oEmbed: TikTok's own word on whether a video is public and embeddable, plus its caption and cover. */
export async function oembed(username, id) {
  const url = `https://www.tiktok.com/oembed?url=${encodeURIComponent(`https://www.tiktok.com/@${username}/video/${id}`)}`;
  const { res, body } = await get(url, { json: true });
  if (!res.ok) return null;
  try {
    const j = JSON.parse(body);
    if (!j || j.type !== 'video' || !String(j.html || '').includes(id)) return null;
    return j;
  } catch {
    return null;
  }
}

export function toRow(username, tags, v, o) {
  const handle = String(o.author_unique_id || username);
  const title = String(o.title || v.desc || '').slice(0, 300);
  return {
    platform: 'tiktok',
    format: 'short',
    video_id: v.id,
    embed_url: `https://www.tiktok.com/player/v1/${v.id}`,
    source_url: `https://www.tiktok.com/@${handle}/video/${v.id}`,
    title,
    creator: `@${handle}`,
    thumbnail_url: typeof o.thumbnail_url === 'string' && o.thumbnail_url.startsWith('https://') ? o.thumbnail_url : v.cover || null,
    tags: cleanTags([...tags, ...extractHashtags(title)]).slice(0, 8),
    // Views only when the page told us; otherwise a neutral prior so TikToks aren't buried
    score: v.views ? Math.min(5000, Math.round(v.views / 2000)) : 300,
    views: v.views || 0,
    created_at: v.createTime ? new Date(v.createTime * 1000).toISOString() : idToDate(v.id) || new Date().toISOString(),
  };
}

const PAGES = (u) => [
  ['creator embed', `https://www.tiktok.com/embed/@${u}`],
  ['profile', `https://www.tiktok.com/@${u}`],
];

/** Where the video lists sit inside a page's state, and what fields they carry (for the log). */
export function describeState(data) {
  const out = [];
  const walk = (node, path, depth) => {
    if (!node || typeof node !== 'object' || depth > 12 || out.length >= 6) return;
    if (Array.isArray(node)) {
      const first = node.find((x) => x && typeof x === 'object' && VIDEO_ID.test(String(x.id ?? x.itemId ?? '')));
      if (first) out.push(`${path}[${node.length}] {${Object.keys(first).slice(0, 18).join(',')}}`);
      else node.slice(0, 3).forEach((x, i) => walk(x, `${path}[${i}]`, depth + 1));
      return;
    }
    for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k, depth + 1);
  };
  walk(data, '', 0);
  return out;
}

async function scrapeCreator([username, tags], perCreator, verbose, known) {
  if (!USERNAME.test(username)) {
    console.log(`::warning title=TikTok @${username}::not a valid TikTok username`);
    return [];
  }
  let candidates = [];
  const notes = [];
  for (const [label, url] of PAGES(username)) {
    try {
      const { res, body } = await get(url);
      candidates = extractTikTokVideos(body, username);
      notes.push(`${label}: ${describePage(res, body)}, ${candidates.length} ids`);
      if (verbose) for (const b of stateBlobs(body)) if (b.data) notes.push(`${b.id} → ${describeState(b.data).join(' ; ') || 'no video lists'}`);
    } catch (err) {
      notes.push(`${label}: ${err.message}`);
    }
    if (candidates.length) break;
  }

  // Newest first (ids sort by upload time), then confirm with oEmbed
  candidates.sort((a, b) => (BigInt(b.id) > BigInt(a.id) ? 1 : -1));
  const rows = [];
  let rejected = 0;
  let reused = 0;
  for (const v of candidates.slice(0, perCreator * 2)) {
    if (rows.length >= perCreator) break;
    // Already confirmed by an earlier run: no need to ask oEmbed again
    const prev = known.get(v.id);
    if (prev) {
      rows.push({ ...prev, views: Math.max(prev.views || 0, v.views || 0) });
      reused++;
      continue;
    }
    try {
      const o = await oembed(username, v.id);
      if (o) rows.push(toRow(username, tags, v, o));
      else rejected++;
    } catch {
      rejected++;
    }
  }
  const msg = `${rows.length} videos${reused ? ` (${reused} known)` : ''}${rejected ? `, ${rejected} rejected by oEmbed` : ''}`;
  if (verbose || !rows.length) console.log(`  TikTok @${username}: ${notes.join(' | ')}`);
  console.log(rows.length ? `::notice title=TikTok @${username}::${msg}` : `::warning title=TikTok @${username}::${msg}`);
  return rows;
}

/**
 * @param {Array<[string, string[]]>} creators  [username, tags]
 * @param {object} o
 * @param {Map}    o.known  video id → catalog row from the live catalog (skips re-checking those)
 * @returns {Promise<object[]>} catalog rows
 */
export async function scrapeTikTok(creators, { perCreator = 10, concurrency = 3, known = new Map() } = {}) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (i < creators.length) {
        const idx = i++;
        out[idx] = await scrapeCreator(creators[idx], perCreator, idx < 1, known).catch((err) => {
          console.log(`::warning title=TikTok @${creators[idx][0]}::${err.message}`);
          return [];
        });
      }
    }),
  );
  return out.flat();
}
