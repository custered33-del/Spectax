/**
 * X (Twitter) posts for Spectax, cleaned into small records the app can show:
 * text, photos, a video. Two public sources, both what X serves for embeds on
 * other sites: profile timelines (syndication.twitter.com, often rate-limited
 * for servers) and single posts (cdn.syndication.twimg.com/tweet-result). Post
 * ids for the second come from links people share (Hacker News' public search).
 *
 * Pure functions only (no network): used by the Worker (server/scraper.mjs), the
 * scheduled collector (scripts/ingest-x.mjs) and the app, and unit-tested.
 */

/** Accounts with lots of shareable videos and pictures (science, space, nature, sport, games). */
export const X_ACCOUNTS = [
  'Rainmaker1973', 'wonderofscience', 'NASA', 'SpaceX', 'NatGeo', 'BBCEarth', 'historyinmemes', 'IGN',
  'NintendoAmerica', 'Minecraft', 'F1', 'NBA', 'ChampionsLeague', 'MrBeast', 'dog_rates', 'Dexerto',
];
export const X_HANDLE = /^\w{1,15}$/;
const X_ID = /^\d{5,25}$/;
const MEDIA_HOST = /^https:\/\/(pbs|video)\.twimg\.com\//;

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decode = (s) => String(s || '').replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m]);

/** The JSON a timeline page carries (Next.js data), or null. */
export function timelineData(html) {
  const m = String(html || '').match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

/** Post text without X's t.co links: media links dropped, other links shown as their address. */
function cleanText(t) {
  let text = decode(t.full_text ?? t.text ?? '');
  const media = [...(t.entities?.media || []), ...(t.extended_entities?.media || [])];
  for (const m of media) if (m.url) text = text.split(m.url).join('');
  for (const u of t.entities?.urls || []) if (u.url) text = text.split(u.url).join(u.display_url || u.expanded_url || '');
  return text.replace(/\s+https:\/\/t\.co\/\w+\s*$/g, '').replace(/[ \t]+\n/g, '\n').trim();
}

function mediaOf(t) {
  const list = t.extended_entities?.media || t.entities?.media || [];
  const out = [];
  for (const m of list) {
    const poster = m.media_url_https;
    if (!MEDIA_HOST.test(poster || '')) continue;
    const w = m.original_info?.width || m.sizes?.large?.w || 0;
    const h = m.original_info?.height || m.sizes?.large?.h || 0;
    if (m.type === 'photo') out.push({ type: 'photo', url: poster, w, h });
    else if (m.type === 'video' || m.type === 'animated_gif') {
      const mp4s = (m.video_info?.variants || []).filter((v) => v.content_type === 'video/mp4' && MEDIA_HOST.test(v.url || ''));
      if (!mp4s.length) continue;
      // Not the biggest: phones and TVs start sooner on the middle size
      const sorted = mp4s.sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0));
      const pick = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length / 2))];
      out.push({ type: m.type === 'animated_gif' ? 'gif' : 'video', poster, mp4: pick.url, w, h, seconds: Math.round((m.video_info?.duration_millis || 0) / 1000) });
    }
  }
  return out.slice(0, 4);
}

/**
 * One timeline post → a Spectax X post, or null (sensitive, a reply, nothing to show).
 * A repost becomes the original post, with who reposted it.
 */
export function cleanPost(t) {
  if (!t || typeof t !== 'object') return null;
  const by = t.user?.screen_name;
  const orig = t.retweeted_status && typeof t.retweeted_status === 'object' ? t.retweeted_status : null;
  const p = orig || t;
  const id = String(p.id_str || '');
  const user = p.user || {};
  if (!X_ID.test(id) || !X_HANDLE.test(user.screen_name || '')) return null;
  if (p.possibly_sensitive || t.possibly_sensitive) return null;
  if (p.in_reply_to_status_id_str && !orig) return null; // replies make no sense on their own
  const text = cleanText(p);
  const media = mediaOf(p);
  if (!text && !media.length) return null;
  const created = Date.parse(p.created_at);
  return {
    id: `x:${id}`,
    platform: 'x',
    format: 'post',
    post_id: id,
    handle: user.screen_name,
    name: decode(user.name || user.screen_name).slice(0, 60),
    avatar: MEDIA_HOST.test(user.profile_image_url_https || '') ? user.profile_image_url_https.replace('_normal.', '_bigger.') : null,
    verified: Boolean(user.verified || user.is_blue_verified),
    text: text.slice(0, 600),
    media,
    likes: Number(p.favorite_count) || 0,
    reposts: Number(p.retweet_count) || 0,
    replies: Number(p.reply_count) || 0,
    created_at: Number.isFinite(created) ? new Date(created).toISOString() : null,
    reposted_by: orig && by && by !== user.screen_name ? by : null,
  };
}

/** Where X serves one post for embeds (the token is the one X's own embed script uses). */
export function tweetResultUrl(id) {
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  return `https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${token}`;
}

/** Post ids in any text (links to x.com/…/status/…), newest first. */
export function postIdsIn(text) {
  let t = String(text || '');
  try {
    t = decodeURIComponent(t);
  } catch {
    /* keep it as it is */
  }
  const ids = new Set([...t.matchAll(/(?:x|twitter)\.com\/\w{1,15}\/status(?:es)?\/(\d{10,25})/g)].map((m) => m[1]));
  return [...ids].sort((a, b) => (BigInt(b) > BigInt(a) ? 1 : -1));
}

const pixels = (url) => {
  const m = String(url).match(/\/(\d{2,4})x(\d{2,4})\//);
  return m ? Number(m[1]) * Number(m[2]) : 0;
};

/** One post as tweet-result gives it → a Spectax X post, or null. */
export function fromTweetResult(j) {
  if (!j || j.__typename !== 'Tweet') return null; // gone, protected or age-restricted posts come back as tombstones
  if (j.parent || j.in_reply_to_status_id_str) return null;
  // mp4 files sit in `video` (for the first video); `mediaDetails` often lists only the stream
  const mp4s = (j.video?.variants || [])
    .filter((v) => v.type === 'video/mp4')
    .map((v) => ({ content_type: 'video/mp4', url: v.src, bitrate: pixels(v.src) }));
  let used = false;
  const media = (j.mediaDetails || []).map((m) => {
    if ((m.type !== 'video' && m.type !== 'animated_gif') || used) return m;
    used = true;
    return { ...m, video_info: { ...m.video_info, variants: [...(m.video_info?.variants || []), ...mp4s] } };
  });
  return cleanPost({
    ...j,
    full_text: j.text,
    extended_entities: { media },
    reply_count: j.conversation_count,
    retweeted_status: undefined,
  });
}

/** Every post on a timeline page (HTML or its parsed data). */
export function postsFromTimeline(htmlOrData) {
  const data = typeof htmlOrData === 'string' ? timelineData(htmlOrData) : htmlOrData;
  const entries = data?.props?.pageProps?.timeline?.entries || [];
  const out = [];
  const seen = new Set();
  for (const e of entries) {
    const post = cleanPost(e?.content?.tweet);
    if (post && !seen.has(post.id)) {
      seen.add(post.id);
      out.push(post);
    }
  }
  return out;
}

/** Is this a post the app can show? (checks what comes back from the Worker or x.json) */
export function okPost(p) {
  return Boolean(
    p &&
      p.platform === 'x' &&
      X_ID.test(p.post_id || '') &&
      p.id === `x:${p.post_id}` &&
      X_HANDLE.test(p.handle || '') &&
      typeof p.text === 'string' &&
      Array.isArray(p.media) &&
      p.media.every((m) => MEDIA_HOST.test(m.url || m.poster || '') && (!m.mp4 || MEDIA_HOST.test(m.mp4))),
  );
}

/** Newest first, no doubles, at most `max`. */
export function mergePosts(lists, max = 300) {
  const byId = new Map();
  for (const list of lists) for (const p of list || []) if (okPost(p) && !byId.has(p.id)) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, max);
}
