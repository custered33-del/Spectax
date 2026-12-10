/**
 * Spectax's live scraper: what the app asks when you search, open a channel or
 * watch a video. Reads YouTube's and TikTok's public pages (no API keys) and
 * answers in the same row format as catalog.json, so the app can add every
 * result to its catalog straight away.
 *
 *   search(q)            YouTube videos, Shorts and channels + a TikTok account named like q
 *   more(token)          the next page of YouTube results for a search
 *   channel(platform,id) a channel's Shorts and videos + channels related to it
 *   related(videoId)     what YouTube lists next to a video
 *
 * Only ever fetches fixed YouTube / TikTok URLs built from validated ids: never a
 * URL a caller supplies.
 */
import { pageJson, innertubeConfig, videosFromData, channelsFromData, channelMeta, continuationToken } from './parse.mjs';
import { parseYouTubeFeed, shortsPlaylist, longPlaylist } from '../src/lib/youtubeFeed.js';
import { extractTikTokVideos, tiktokProfile, oembed as tiktokOembed, toRow as tiktokRow, idToDate } from '../scripts/tiktok.mjs';
import { extractHashtags, cleanTags } from '../src/lib/platforms.js';
import { compactRow } from '../src/lib/catalogRows.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const RX = {
  videoId: /^[\w-]{11}$/,
  channelId: /^UC[\w-]{22}$/,
  handle: /^@[\w.-]{3,30}$/,
  tiktokUser: /^[\w.]{2,24}$/,
  token: /^[\w%=-]{20,3000}$/,
};

async function fetchText(url, { timeout = 12000, method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(url, {
    method,
    body,
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9', ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout),
  });
  return { status: res.status, ok: res.ok, text: await res.text() };
}

/** Runs fn over items, at most `limit` at a time. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

const score = (views) => Math.min(5000, Math.round((views || 0) / 2000));

/** Parsed page video → catalog row. */
function ytRow(v, extraTags = []) {
  return {
    platform: 'youtube',
    format: v.format,
    video_id: v.video_id,
    channel_id: v.channel_id || undefined,
    title: String(v.title || '').slice(0, 300),
    creator: String(v.creator || '').slice(0, 100),
    tags: cleanTags([...extraTags, ...extractHashtags(v.title || '')]).slice(0, 8),
    score: score(v.views),
    views: v.views || 0,
    created_at: v.published || new Date().toISOString(),
  };
}

/** Shorts in search results come without a creator: YouTube's oEmbed fills that in. */
async function fillCreators(rows, limit = 24) {
  const missing = rows.filter((r) => !r.creator).slice(0, limit);
  await mapLimit(missing, 8, async (r) => {
      try {
        const { ok, text } = await fetchText(
          `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/shorts/${r.video_id}`)}`,
          { timeout: 5000 },
        );
        if (!ok) return;
        const j = JSON.parse(text);
        r.creator = String(j.author_name || '').slice(0, 100);
        if (!r.title) r.title = String(j.title || '').slice(0, 300);
        const h = String(j.author_url || '').match(/\/(@[\w.-]+)/)?.[1];
        if (h) r.handle = h;
      } catch {
        /* keep it without a name */
      }
  });
  return rows.filter((r) => r.creator); // a video with no known creator can't be ranked or shown properly
}

// ── YouTube's own data API ("innertube", what youtube.com itself calls) ──
// Lighter than the HTML pages, and YouTube blocks some HTML pages (channels)
// for cloud servers such as Cloudflare while still answering these.
const CLIENT = { version: '2.20261120.00.00', key: null }; // refreshed from any page we read

async function innertube(endpoint, body, key = CLIENT.key) {
  const { ok, status, text } = await fetchText(`https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false${key ? `&key=${key}` : ''}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-YouTube-Client-Name': '1',
      'X-YouTube-Client-Version': CLIENT.version,
      Origin: 'https://www.youtube.com',
    },
    body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: CLIENT.version, hl: 'en', gl: 'GB' } }, ...body }),
  });
  if (!ok) throw new Error(`HTTP ${status}`);
  return JSON.parse(text);
}

function learnClient(html) {
  const cfg = innertubeConfig(html);
  if (cfg.version) CLIENT.version = cfg.version;
  if (cfg.key) CLIENT.key = cfg.key;
}

// ── YouTube search ────────────────────────────────────────
async function youtubeSearch(q) {
  let data = null;
  try {
    const { ok, text } = await fetchText(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en&gl=GB`);
    if (ok) {
      data = pageJson(text);
      learnClient(text);
    }
  } catch {
    /* try the API */
  }
  if (!data) data = await innertube('search', { query: q });
  const token = continuationToken(data);
  return {
    videos: videosFromData(data),
    channels: channelsFromData(data),
    next: token ? packToken({ t: token, k: CLIENT.key || undefined, v: CLIENT.version }) : null,
  };
}

// The app gets one opaque string back for "more"; inside are YouTube's own
// continuation token and the page's client key/version.
// btoa/atob (not Buffer) so this runs on Cloudflare Workers as well as Node; the contents are plain ASCII
const packToken = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unpackToken(s) {
  try {
    const o = JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof o.t === 'string' && (o.k === undefined || /^[\w-]{20,60}$/.test(o.k)) && /^[\d.]{3,20}$/.test(o.v || '')) return o;
  } catch {
    /* fall through */
  }
  return null;
}

export async function more(token) {
  const o = unpackToken(token);
  if (!o) throw new Error('bad token');
  if (o.v) CLIENT.version = o.v;
  const data = await innertube('search', { continuation: o.t }, o.k || null);
  const next = continuationToken(data);
  const videos = await fillCreators(videosFromData(data).map((v) => ({ ...ytRow(v), handle: v.handle })));
  return { videos, channels: channelsFromData(data), next: next ? packToken({ ...o, t: next }) : null };
}

// ── TikTok accounts ───────────────────────────────────────
export async function tiktokUser(username, { limit = 30 } = {}) {
  const user = username.replace(/^@/, '');
  if (!RX.tiktokUser.test(user)) return null;
  const { status, text } = await fetchText(`https://www.tiktok.com/embed/@${user}`);
  if (status >= 400) return null;
  const found = extractTikTokVideos(text, user).slice(0, limit);
  if (!found.length) return null;
  const profile = tiktokProfile(text, user);
  // Confirm with oEmbed (public + embeddable); if TikTok's oEmbed is unreachable, trust the embed page
  let errors = 0;
  const checked = await mapLimit(found, 6, async (v) => {
    try {
      const o = await tiktokOembed(user, v.id);
      return o ? tiktokRow(user, [], v, o) : null;
    } catch {
      errors++;
      return null;
    }
  });
  let rows = checked.filter(Boolean);
  if (!rows.length && errors) rows = found.map((v) => tiktokRow(user, [], v, { title: v.desc, thumbnail_url: v.cover }));
  for (const r of rows) r.created_at = r.created_at || idToDate(r.video_id);
  return {
    channel: { platform: 'tiktok', id: user, name: profile?.name || `@${user}`, handle: `@${user}`, avatar: profile?.avatar || null, subscribers: profile?.followers || 0 },
    videos: rows.map(compactRow),
  };
}

/** Everything for a search box: YouTube results + a TikTok account if one goes by that name. */
export async function search(q) {
  const query = String(q || '').trim().slice(0, 100);
  if (!query) return { videos: [], channels: [], next: null };
  const asUser = query.replace(/^@/, '').replace(/\s+/g, '').toLowerCase();
  const [yt, tt] = await Promise.all([
    youtubeSearch(query).catch(() => ({ videos: [], channels: [], next: null })),
    RX.tiktokUser.test(asUser) ? tiktokUser(asUser, { limit: 12 }).catch(() => null) : null,
  ]);
  const videos = await fillCreators(yt.videos.map((v) => ({ ...ytRow(v), handle: v.handle })));
  return {
    videos: [...(tt?.videos || []), ...videos],
    channels: [...(tt ? [tt.channel] : []), ...yt.channels],
    next: yt.next,
  };
}

// ── YouTube channels ──────────────────────────────────────
async function rss(query, format) {
  try {
    const { ok, text } = await fetchText(`https://www.youtube.com/feeds/videos.xml?${query}`, { timeout: 10000 });
    return ok ? parseYouTubeFeed(text, format ? { format } : {}) : [];
  } catch {
    return [];
  }
}

/** A YouTube page's data. `diag`, if given, collects one short line per fetch (for the CI log). */
async function page(path, diag) {
  try {
    const { ok, status, text } = await fetchText(`https://www.youtube.com${path}`);
    const data = ok ? pageJson(text) : null;
    diag?.push(`${path.split('/').pop() || 'home'}: ${status}, ${Math.round(text.length / 1024)} KB, ${data ? 'data' : `no data (${(text.match(/<title[^>]*>([^<]{0,40})/) || [])[1] || 'no title'})`}`);
    return data;
  } catch (err) {
    diag?.push(`${path.split('/').pop() || 'home'}: ${err?.name || 'error'}`);
    return null;
  }
}

// Tabs of a channel, as the API names them
const TAB_PARAMS = { videos: 'EgZ2aWRlb3PyBgQKAjoA', shorts: 'EgZzaG9ydHPyBgUKA5oBAA==' };

/** One tab of a channel: the API first, the HTML page if that fails. */
async function channelTab(id, tab, diag) {
  try {
    const data = await innertube('browse', { browseId: id, ...(TAB_PARAMS[tab] ? { params: TAB_PARAMS[tab] } : {}) });
    diag?.push(`${tab}: api ok`);
    return data;
  } catch (err) {
    diag?.push(`${tab}: api ${err?.message || 'error'}`);
    return page(`/channel/${id}${tab === 'home' ? '' : `/${tab}`}`, diag);
  }
}

/** '@handle' → 'UC…' */
async function resolveHandle(handle) {
  try {
    const d = await innertube('navigation/resolve_url', { url: `https://www.youtube.com/${handle}` });
    const id = d?.endpoint?.browseEndpoint?.browseId;
    if (RX.channelId.test(id || '')) return id;
  } catch {
    /* try the page */
  }
  return channelMeta(await page(`/${handle}`))?.id || null;
}

/** Finds a YouTube channel by display name (for videos that don't carry a channel id). */
async function channelByName(name) {
  const yt = await youtubeSearch(name);
  const want = name.toLowerCase();
  return (yt.channels.find((c) => c.name.toLowerCase() === want) || yt.channels[0] || null)?.id || null;
}

export async function youtubeChannel(idOrHandle) {
  let id = idOrHandle;
  if (!RX.channelId.test(id)) {
    if (RX.handle.test(id)) {
      id = await resolveHandle(id);
    } else {
      id = await channelByName(id);
    }
  }
  if (!id) return null;
  const diag = [];
  const [home, shortsTab, videosTab, rssShorts, rssLong] = await Promise.all([
    channelTab(id, 'home', diag),
    channelTab(id, 'shorts', diag),
    channelTab(id, 'videos', diag),
    rss(`playlist_id=${shortsPlaylist(id)}`, 'short'),
    rss(`playlist_id=${longPlaylist(id)}`, 'long'),
  ]);
  const meta = channelMeta(home) || channelMeta(videosTab) || channelMeta(shortsTab);
  const name = meta?.name || rssShorts[0]?.creator || rssLong[0]?.creator || '';
  const rows = new Map();
  const put = (r) => {
    if (!rows.has(r.video_id)) rows.set(r.video_id, r);
  };
  // RSS first: exact views and dates. Then the tabs: many more, slightly rougher numbers.
  for (const v of [...rssShorts, ...rssLong]) put(ytRow({ ...v, creator: name || v.creator, channel_id: id, format: v.isShort ? 'short' : v.format || 'long' }));
  for (const v of videosFromData(shortsTab)) put(ytRow({ ...v, format: 'short', creator: name, channel_id: id }));
  for (const v of videosFromData(videosTab)) put(ytRow({ ...v, format: v.format === 'short' ? 'short' : 'long', creator: name, channel_id: id }));
  const related = [...channelsFromData(home), ...channelsFromData(videosTab)].filter((c) => c.id !== id);
  return {
    channel: meta || { platform: 'youtube', id, name, handle: null, avatar: null, subscribers: 0 },
    videos: [...rows.values()].filter((r) => r.creator),
    related: [...new Map(related.map((c) => [c.id, c])).values()].slice(0, 24),
    diag: diag.join(' · '),
  };
}

export async function channel(platform, id) {
  if (platform === 'tiktok') {
    const r = await tiktokUser(id);
    return r ? { ...r, related: [] } : null;
  }
  return youtubeChannel(id);
}

/** What YouTube lists next to a video, plus the channels behind those videos. */
export async function related(videoId) {
  if (!RX.videoId.test(videoId)) return { videos: [], channels: [] };
  let data = await page(`/watch?v=${videoId}`);
  if (!videosFromData(data).length) data = await innertube('next', { videoId }).catch(() => null);
  const found = videosFromData(data).filter((v) => v.video_id !== videoId);
  const videos = await fillCreators(found.map((v) => ({ ...ytRow(v), handle: v.handle })), 12);
  const channels = new Map();
  for (const v of found) if (v.channel_id && !channels.has(v.channel_id)) channels.set(v.channel_id, { platform: 'youtube', id: v.channel_id, name: v.creator, handle: v.handle, avatar: null, subscribers: 0 });
  return { videos, channels: [...channels.values()].slice(0, 16) };
}
