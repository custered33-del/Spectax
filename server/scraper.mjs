/**
 * Spectax's live scraper: what the app asks when you search, open a channel or
 * watch a video. Reads YouTube's and TikTok's public pages (no API keys) and
 * answers in the same row format as catalog.json, so the app can add every
 * result to its catalog straight away.
 *
 *   search(q)            YouTube videos, Shorts and channels + a TikTok account named like q
 *   search(q,{type:"shorts"})  YouTube Shorts only
 *   accounts(q)          every YouTube / TikTok account with that name or a close one
 *   more(token)          the next page of YouTube results for a search
 *   channel(platform,id) a channel's Shorts and videos + channels related to it
 *   related(videoId)     what YouTube lists next to a video
 *
 * Only ever fetches fixed YouTube / TikTok URLs built from validated ids (and two
 * fixed web-search pages, to find TikTok accounts): never a URL a caller supplies.
 */
import { pageJson, innertubeConfig, videosFromData, channelsFromData, channelMeta, continuationToken, liveFromData } from './parse.mjs';
import { parseYouTubeFeed, shortsPlaylist, longPlaylist } from '../src/lib/youtubeFeed.js';
import { extractTikTokVideos, tiktokProfile, oembed as tiktokOembed, toRow as tiktokRow, idToDate } from '../scripts/tiktok.mjs';
import { extractHashtags, cleanTags } from '../src/lib/platforms.js';
import { compactRow } from '../src/lib/catalogRows.js';
import { X_ACCOUNTS, X_HANDLE, postsFromTimeline, mergePosts, postIdsIn, tweetResultUrl, fromTweetResult } from '../src/lib/xposts.js';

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
/**
 * A TikTok account's videos from its embed page. `confirm` checks each video with
 * TikTok's oEmbed (public and embeddable): right for a channel page, too many
 * requests for a search that looks at several accounts at once.
 */
export async function tiktokUser(username, { limit = 30, confirm = true } = {}) {
  const user = username.replace(/^@/, '');
  if (!RX.tiktokUser.test(user)) return null;
  const { status, text } = await fetchText(`https://www.tiktok.com/embed/@${user}`, { timeout: 8000 });
  if (status >= 400) return null;
  const found = extractTikTokVideos(text, user).slice(0, limit);
  if (!found.length) return null;
  const profile = tiktokProfile(text, user);
  const fromPage = (v) => tiktokRow(user, [], v, { title: v.desc, thumbnail_url: v.cover });
  let rows;
  if (confirm) {
    // If TikTok's oEmbed is unreachable, trust the embed page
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
    rows = checked.filter(Boolean);
    if (!rows.length && errors) rows = found.map(fromPage);
  } else {
    rows = found.map(fromPage);
  }
  for (const r of rows) r.created_at = r.created_at || idToDate(r.video_id);
  return {
    channel: { platform: 'tiktok', id: user, name: profile?.name || `@${user}`, handle: `@${user}`, avatar: profile?.avatar || null, subscribers: profile?.followers || 0 },
    videos: rows.map(compactRow),
  };
}

// ── How close a channel's name is to what was searched ────
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '');

/** Levenshtein distance, giving up (→ max + 1) once it passes `max`. */
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      low = Math.min(low, row[j]);
    }
    if (low > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

/** 3 = same name, 2 = contains it, 1 = a close spelling, 0 = not close. */
export function closeness(query, names) {
  const q = norm(query);
  if (q.length < 2) return 0;
  const slack = q.length <= 3 ? 0 : q.length <= 5 ? 1 : q.length <= 10 ? 2 : 3;
  let best = 0;
  for (const n of names.map(norm)) {
    if (!n) continue;
    if (n === q) return 3;
    if (n.includes(q) || (n.length >= 4 && n.length * 2 >= q.length && q.includes(n))) best = 2;
    else if (best < 1 && slack && editDistance(n, q, slack) <= slack) best = 1;
  }
  return best;
}

/** One list of accounts, the closest names first (otherwise in the order found), each marked `close`. */
function rankChannels(query, channels) {
  const seen = new Map();
  for (const c of channels) {
    const key = `${c.platform}:${String(c.id).toLowerCase()}`;
    if (!seen.has(key)) seen.set(key, c);
  }
  return [...seen.values()]
    .map((c, i) => ({ c, i, s: closeness(query, [c.name, c.handle, c.platform === 'tiktok' ? c.id : '']) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ c, s }) => ({ ...c, close: s > 0 }));
}

/** TikTok usernames a name could be: as typed first, then 'khaby lame' → khabylame, khaby_lame, khaby.lame. */
export function tiktokGuesses(query) {
  const name = String(query || '').toLowerCase().trim().replace(/^@/, '');
  const words = name.split(/[\s_.\-]+/).filter(Boolean);
  const out = new Set([name.replace(/\s+/g, ''), words.join(''), words.join('_'), words.join('.')]);
  return [...out].filter((u) => RX.tiktokUser.test(u)).slice(0, 3);
}

/** TikTok usernames out of a web search results page (links, or "tiktok.com › @name"). */
export function tiktokUsersIn(html) {
  const found = new Set();
  const text = String(html || '').replace(/<\/?(?:strong|b|span)[^>]*>/g, '');
  for (const m of text.matchAll(/tiktok\.com(?:\/|%2F|\s*(?:›|&#8250;|&rsaquo;)\s*)(?:@|%40)([\w.]{2,24})/gi)) {
    const u = m[1].toLowerCase().replace(/\.+$/, '');
    if (RX.tiktokUser.test(u)) found.add(u);
  }
  return [...found];
}

/**
 * TikTok accounts the open web knows for a name (TikTok's own search needs a
 * signed-in app). Best effort: DuckDuckGo, then Bing. Only ever these two fixed
 * search pages, with the query encoded.
 */
async function findTikTokUsers(query, diag) {
  const q = encodeURIComponent(`${query} tiktok`);
  const engines = [
    ['ddg', `https://html.duckduckgo.com/html/?q=${q}`],
    ['bing', `https://www.bing.com/search?q=${q}&setlang=en&cc=GB`],
  ];
  // Both at once, briefly: they often turn cloud servers away, and this mustn't hold up the rest
  const lists = await Promise.all(
    engines.map(async ([name, url]) => {
      try {
        const { status, text } = await fetchText(url, { timeout: 3500 });
        const users = status < 400 ? tiktokUsersIn(text) : [];
        diag?.push(`${name}: ${status}, ${users.length} accounts`);
        return users;
      } catch (err) {
        diag?.push(`${name}: ${err?.name || 'error'}`);
        return [];
      }
    }),
  );
  return [...new Set(lists.flat())];
}

// ── Live now ───────────────────────────────────────────────
// YouTube's search with its "Live" filter, for a few broad subjects (or yours):
// streams on air right now, the most-watched first.
const LIVE_FILTER = 'EgJAAQ==';
const LIVE_SUBJECTS = ['live', 'gaming live', 'news live', 'music live', 'sports live', 'live cam'];

export async function liveNow(q) {
  const query = cleanQuery(q);
  const subjects = query ? [query, `${query} live`] : LIVE_SUBJECTS;
  const pages = await mapLimit(subjects, 3, (s) => innertube('search', { query: s, params: LIVE_FILTER }).catch(() => null));
  const seen = new Set();
  const lives = [];
  for (const data of pages) {
    for (const v of data ? liveFromData(data) : []) {
      if (seen.has(v.video_id) || !v.creator) continue;
      seen.add(v.video_id);
      lives.push({
        platform: 'youtube',
        format: 'live',
        video_id: v.video_id,
        channel_id: v.channel_id || undefined,
        handle: v.handle || undefined,
        title: String(v.title || '').slice(0, 300),
        creator: String(v.creator).slice(0, 100),
        viewers: v.viewers || 0,
      });
    }
  }
  lives.sort((a, b) => b.viewers - a.viewers);
  return { lives: lives.slice(0, 60) };
}

// ── TikTok LIVE ────────────────────────────────────────────
// TikTok's list of who's live needs a signed request, which Spectax doesn't forge.
// Instead: the public live pages of accounts that often go live (news channels,
// streamers, sport), then TikTok's public "is this room still on" and room info.
// Accounts that go LIVE on TikTok (news, sport, games, big creators). TikTok has no
// public list of who's live, so each call reads the LIVE pages of a slice of these
// (in turns) and remembers their rooms; one check_alive call covers all of them.
export const TIKTOK_LIVE_ACCOUNTS = [
  'aljazeeraenglish', 'skynews', 'gbnews', 'abcnews', 'nbcnews', 'cbsnews', 'trtworld', 'dwnews', 'cgtnofficial', 'reuters',
  'apnews', 'washingtonpost', 'itvnews', 'euronews', 'bbcnews', 'cnn', 'foxnews', 'dailymail', 'wwe', 'ufc',
  'nfl', 'nba', 'f1', 'espn', 'bleacherreport', 'houseofhighlights', 'livenation', 'ishowspeed', 'kaicenat', 'ninja',
  'sykkuno', 'dukedennis', 'lacy', 'plaqueboymax', 'adinross', 'valkyrae', 'thegrefg', 'loud_coringa', 'gaules', 'twitch',
  'tiktok', 'tiktoklive', 'tiktoklive_us', 'tiktokgaming', 'tiktok_uk', 'mrbeast', 'khaby.lame', 'zachking', 'gordonramsayofficial', 'nasa',
  'natgeo',
];
const LIVE_PAGES_PER_CALL = 30; // the rest of the ~45 requests a call may make: check_alive + room info
const liveRooms = new Map(); // user → the room on their LIVE page (a new live gets a new room, so pages are re-read in turns)
let liveTurn = 0;
const WEBCAST = 'https://webcast.tiktok.com/webcast/room';
const isUrl = (v) => typeof v === 'string' && /^https:\/\//.test(v);
// A string, or the first of a list / quality map (HD before full HD: lighter for phones and TVs)
const firstUrl = (o) => {
  if (isUrl(o)) return o;
  if (!o || typeof o !== 'object') return null;
  for (const q of ['HD1', 'SD1', 'SD2', 'FULL_HD1']) if (isUrl(o[q])) return o[q];
  return Object.values(o).find(isUrl) || null;
};

export async function tiktokLive() {
  const list = TIKTOK_LIVE_ACCOUNTS;
  const n = Math.min(LIVE_PAGES_PER_CALL, list.length);
  const from = (liveTurn++ * n) % list.length;
  const slice = Array.from({ length: n }, (_, i) => list[(from + i) % list.length]);
  await mapLimit(slice, 8, async (user) => {
    try {
      const { ok, text } = await fetchText(`https://www.tiktok.com/@${user}/live`, { timeout: 8000 });
      const room = ok ? text.match(/"roomId":"(\d{8,25})"/)?.[1] : null;
      if (room) liveRooms.set(user, room);
    } catch {
      /* this account another time */
    }
  });
  const rooms = [...liveRooms].map(([user, room]) => ({ user, room }));
  if (!rooms.length) return { lives: [] };
  const { text } = await fetchText(`${WEBCAST}/check_alive/?aid=1988&room_ids=${rooms.map((r) => r.room).join(',')}`, { timeout: 8000 });
  const alive = new Set((JSON.parse(text).data || []).filter((d) => d.alive).map((d) => String(d.room_id_str || d.room_id)));
  const on = rooms.filter((r) => alive.has(r.room)).slice(0, 8);
  const lives = await mapLimit(on, 4, async ({ user, room }) => {
    try {
      const info = JSON.parse((await fetchText(`${WEBCAST}/info/?aid=1988&room_id=${room}`, { timeout: 8000 })).text).data || {};
      if (info.status !== 2) return null;
      const pull = info.stream_url || {};
      const hls = firstUrl(pull.hls_pull_url) || firstUrl(pull.hls_pull_url_map);
      const flv = firstUrl(pull.flv_pull_url);
      if (!hls && !flv) return null;
      return {
        platform: 'tiktok',
        format: 'live',
        video_id: room,
        creator: `@${user}`,
        title: String(info.title || `${info.owner?.nickname || user} LIVE`).slice(0, 300),
        viewers: Number(info.user_count) || 0,
        thumbnail_url: firstUrl(info.cover?.url_list) || null,
        stream: { hls: hls || null, flv: flv || null },
      };
    } catch {
      return null;
    }
  });
  return { lives: lives.filter(Boolean).sort((a, b) => b.viewers - a.viewers) };
}

// ── X posts ────────────────────────────────────────────────
// What X serves for embeds on other sites: a profile's timeline (X often turns
// servers away from these) and single posts (tweet-result, which answers). Which
// posts: the ones people shared lately, found through Hacker News' public search.

/** One account's recent posts: { status, posts } (status 429 = X says not now). */
export async function xTimeline(user) {
  if (!X_HANDLE.test(user || '')) return { status: 400, posts: [] };
  const { status, text } = await fetchText(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${user}`, {
    timeout: 8000,
    headers: { Referer: 'https://platform.twitter.com/' },
  });
  return { status, posts: status === 200 ? postsFromTimeline(text) : [] };
}

const HN_SEARCH = 'https://hn.algolia.com/api/v1/search_by_date';
/** Ids of X posts people linked to lately (Hacker News stories and comments), newest first. */
export async function sharedXPostIds() {
  const urls = [
    `${HN_SEARCH}?tags=story&query=${encodeURIComponent('x.com status')}&hitsPerPage=100`,
    `${HN_SEARCH}?tags=comment&query=${encodeURIComponent('x.com status')}&hitsPerPage=100`,
    `${HN_SEARCH}?tags=story&query=${encodeURIComponent('twitter.com status')}&hitsPerPage=50`,
  ];
  const lists = await Promise.all(
    urls.map(async (url) => {
      try {
        const { ok, text } = await fetchText(url, { timeout: 8000 });
        return ok ? postIdsIn(text) : [];
      } catch {
        return [];
      }
    }),
  );
  return postIdsIn(lists.flat().map((id) => `x.com/i/status/${id}`).join(' '));
}

/** Posts by id, skipping any that are gone, protected, replies or sensitive. */
export async function xPostsById(ids, limit = 4) {
  const posts = await mapLimit(ids, limit, async (id) => {
    try {
      const { ok, text } = await fetchText(tweetResultUrl(id), { timeout: 8000 });
      return ok && text ? fromTweetResult(JSON.parse(text)) : null;
    } catch {
      return null;
    }
  });
  return posts.filter(Boolean);
}

/** For the app between collections: one account's timeline (if X allows) + shared posts. */
export async function xPosts(handle) {
  if (handle) {
    const t = await xTimeline(handle).catch(() => ({ status: 0, posts: [] }));
    return { posts: t.posts, limited: t.status === 429 };
  }
  const user = X_ACCOUNTS[Math.floor(Math.random() * X_ACCOUNTS.length)];
  const [t, ids] = await Promise.all([xTimeline(user).catch(() => ({ status: 0, posts: [] })), sharedXPostIds()]);
  // a random 30 of the newest 120 (a Worker call may make ~50 requests)
  const pick = ids.slice(0, 120).sort(() => Math.random() - 0.5).slice(0, 30);
  const shared = await xPostsById(pick, 6);
  return { posts: mergePosts([t.posts, shared], 120), limited: t.status === 429 };
}

// ── Search ─────────────────────────────────────────────────
const cleanQuery = (q) => String(q || '').trim().slice(0, 100);
const SEARCH_FILTER = { shorts: 'EgIQCQ==', channels: 'EgIQAg==' };

/** YouTube's own results (videos, Shorts, a few channels) + a TikTok account with exactly that name. */
export async function search(q, { type } = {}) {
  const query = cleanQuery(q);
  if (!query) return { videos: [], channels: [], next: null };
  if (type === 'shorts') {
    // Shorts only: more short videos with titles like the search
    const data = await innertube('search', { query, params: SEARCH_FILTER.shorts });
    const token = continuationToken(data);
    const videos = await fillCreators(videosFromData(data).map((v) => ({ ...ytRow({ ...v, format: 'short' }), handle: v.handle })), 30);
    return { videos, channels: [], next: token ? packToken({ t: token, k: CLIENT.key || undefined, v: CLIENT.version }) : null };
  }
  const [yt, ...tts] = await Promise.all([
    youtubeSearch(query).catch(() => ({ videos: [], channels: [], next: null })),
    // The name as typed, and its first other spelling
    ...tiktokGuesses(query)
      .slice(0, 2)
      .map((u) => tiktokUser(u, { limit: 12, confirm: false }).catch(() => null)),
  ]);
  const tt = tts.filter(Boolean);
  const videos = await fillCreators(yt.videos.map((v) => ({ ...ytRow(v), handle: v.handle })));
  return {
    videos: [...tt.flatMap((t) => t.videos), ...videos],
    channels: rankChannels(query, [...tt.map((t) => t.channel), ...yt.channels]),
    next: yt.next,
  };
}

/**
 * Every account with that name or one close to it: YouTube's channel search
 * (small channels included) and TikTok accounts by likely username, from a web
 * search, and with the same handle as a matching YouTube channel. TikTok
 * accounts come with their videos.
 */
export async function accounts(q) {
  const query = cleanQuery(q);
  if (!query) return { channels: [], videos: [] };
  const diag = [];
  const [ytChannels, webUsers] = await Promise.all([
    innertube('search', { query, params: SEARCH_FILTER.channels })
      .then((d) => channelsFromData(d))
      .catch((err) => {
        diag.push(`youtube channels: ${err?.message || 'error'}`);
        return [];
      }),
    findTikTokUsers(query, diag).catch(() => []),
  ]);
  diag.push(`youtube channels: ${ytChannels.length}`);
  // Creators often use the same handle on both
  const sameHandle = ytChannels
    .filter((c) => c.handle && closeness(query, [c.name, c.handle]) > 0)
    .map((c) => c.handle.replace(/^@/, '').toLowerCase())
    .filter((u) => RX.tiktokUser.test(u));
  const guesses = [...new Set([...tiktokGuesses(query), ...webUsers.slice(0, 4), ...sameHandle.slice(0, 2)])].slice(0, 8);
  const found = (await mapLimit(guesses, 4, (u) => tiktokUser(u, { limit: 12, confirm: false }).catch(() => null))).filter(Boolean);
  diag.push(`tiktok: tried ${guesses.join(', ') || 'none'} → found ${found.map((t) => t.channel.id).join(', ') || 'none'}`);
  return {
    channels: rankChannels(query, [...found.map((t) => t.channel), ...ytChannels]).slice(0, 40),
    videos: found.flatMap((t) => t.videos),
    diag: diag.join(' · '),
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
