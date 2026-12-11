/**
 * Reading YouTube's own pages (search results, channel tabs, watch page) without
 * an API key. Every page carries its data as JSON in `ytInitialData`; this file
 * finds videos and channels in it however deeply YouTube nests them, so small
 * layout changes on YouTube's side don't break anything.
 *
 * Pure functions only (no network), so they're unit-tested with fixtures.
 */
const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;

/** The JSON object assigned to `name` inside a page's <script> (ytInitialData, ytcfg…). */
export function pageJson(html, name = 'ytInitialData') {
  const keys = [`var ${name} = `, `window["${name}"] = `, `${name} = `];
  for (const key of keys) {
    const start = html.indexOf(key);
    if (start === -1) continue;
    const from = start + key.length;
    const end = html.indexOf(';</script>', from);
    if (end === -1) continue;
    try {
      return JSON.parse(html.slice(from, end));
    } catch {
      /* try the next form */
    }
  }
  return null;
}

/** Values from ytcfg.set({...}) needed to ask for more results. */
export function innertubeConfig(html) {
  const key = html.match(/"INNERTUBE_API_KEY":"([\w-]+)"/)?.[1] || null;
  const version = html.match(/"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/)?.[1] || null;
  return { key, version };
}

/** "1,234,567 views" · "1.2M views" · "12K" · "No views" → number */
export function parseCount(text) {
  if (!text) return 0;
  const t = String(text).replace(/,/g, '').trim();
  const m = t.match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1;
  return Number.isFinite(n) ? Math.round(n * mult) : 0;
}

/** "3 days ago" · "Streamed 2 weeks ago" · "1 year ago" → ISO date (approximate) */
export function parseAgo(text, now = Date.now()) {
  const m = String(text || '').match(/(\d+)\s*(second|minute|hour|day|week|month|year)s?\s+ago/i);
  if (!m) return null;
  const unit = { second: 1e3, minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[m[2].toLowerCase()];
  return new Date(now - Number(m[1]) * unit).toISOString();
}

/** "12:34" · "1:02:03" → seconds */
export function parseLength(text) {
  const m = String(text || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

const text = (t) => {
  if (!t) return '';
  if (typeof t === 'string') return t;
  if (t.simpleText) return t.simpleText;
  if (t.content) return t.content;
  if (Array.isArray(t.runs)) return t.runs.map((r) => r.text).join('');
  return '';
};

function walk(node, visit, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 60) return;
  if (Array.isArray(node)) {
    for (const x of node) walk(x, visit, depth + 1);
    return;
  }
  if (visit(node) === false) return;
  for (const v of Object.values(node)) walk(v, visit, depth + 1);
}

/** First value under `node` that passes `test` (depth-first). */
function find(node, test) {
  let hit;
  walk(node, (n) => {
    if (hit !== undefined) return false;
    for (const v of Object.values(n)) {
      if (test(v)) {
        hit = v;
        return false;
      }
    }
    return true;
  });
  return hit;
}

/** Every text string under a node (for the newer "view model" layouts). */
function texts(node) {
  const out = [];
  walk(node, (n) => {
    if (typeof n.content === 'string') out.push(n.content);
    if (typeof n.simpleText === 'string') out.push(n.simpleText);
    if (typeof n.text === 'string') out.push(n.text);
  });
  return out;
}

function owner(r) {
  const run = (r.ownerText || r.longBylineText || r.shortBylineText)?.runs?.[0];
  const be = run?.navigationEndpoint?.browseEndpoint;
  return {
    creator: run?.text || '',
    channel_id: CHANNEL_ID.test(be?.browseId || '') ? be.browseId : null,
    handle: be?.canonicalBaseUrl?.startsWith('/@') ? be.canonicalBaseUrl.slice(1) : null,
  };
}

/**
 * Videos anywhere in a YouTube page's data.
 * @returns {Array<{video_id, format, title, creator, channel_id, handle, views, published, seconds}>}
 */
export function videosFromData(data, { now = Date.now() } = {}) {
  const out = new Map();
  const add = (v) => {
    if (!VIDEO_ID.test(v.video_id || '')) return;
    const prev = out.get(v.video_id);
    // keep the richer record if a video appears twice
    if (!prev || (!prev.creator && v.creator) || (!prev.title && v.title)) out.set(v.video_id, { ...prev, ...v });
  };
  walk(data, (n) => {
    const r = n.videoRenderer || n.compactVideoRenderer || n.gridVideoRenderer || n.playlistVideoRenderer;
    if (r?.videoId) {
      const url = r.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '';
      const len = text(r.lengthText) || find(r.thumbnailOverlays, (v) => typeof v?.simpleText === 'string' && /:\d\d$/.test(v.simpleText))?.simpleText;
      add({
        video_id: r.videoId,
        format: url.startsWith('/shorts/') ? 'short' : 'long',
        title: text(r.title),
        ...owner(r),
        views: parseCount(text(r.viewCountText)),
        published: parseAgo(text(r.publishedTimeText), now),
        seconds: parseLength(len),
      });
      return false;
    }
    if (n.reelItemRenderer?.videoId) {
      const r = n.reelItemRenderer;
      add({ video_id: r.videoId, format: 'short', title: text(r.headline), creator: '', channel_id: null, handle: null, views: parseCount(text(r.viewCountText)), published: null, seconds: 0 });
      return false;
    }
    if (n.shortsLockupViewModel) {
      const r = n.shortsLockupViewModel;
      const id = r.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId || String(r.entityId || '').replace(/^shorts-shelf-item-/, '');
      add({
        video_id: id,
        format: 'short',
        title: text(r.overlayMetadata?.primaryText) || r.accessibilityText?.split(',')[0] || '',
        creator: '',
        channel_id: null,
        handle: null,
        views: parseCount(text(r.overlayMetadata?.secondaryText)),
        published: null,
        seconds: 0,
      });
      return false;
    }
    if (n.lockupViewModel && /VIDEO/.test(n.lockupViewModel.contentType || 'VIDEO')) {
      const r = n.lockupViewModel;
      const meta = r.metadata?.lockupMetadataViewModel;
      const parts = texts(meta?.metadata);
      const views = parts.find((t) => /views?$/i.test(t));
      const ago = parts.find((t) => /ago$/i.test(t));
      const len = texts(r.contentImage).find((t) => /^\d+:\d{2}(:\d{2})?$/.test(t));
      const browse = find(r, (v) => v && typeof v.browseId === 'string' && CHANNEL_ID.test(v.browseId));
      add({
        video_id: r.contentId,
        format: 'long',
        title: text(meta?.title),
        creator: parts.find((t) => t && t !== views && t !== ago && !/^\d/.test(t)) || '',
        channel_id: browse?.browseId || null,
        handle: browse?.canonicalBaseUrl?.startsWith('/@') ? browse.canonicalBaseUrl.slice(1) : null,
        views: parseCount(views),
        published: parseAgo(ago, now),
        seconds: parseLength(len),
      });
      return false;
    }
    return true;
  });
  return [...out.values()];
}

/**
 * Streams that are live right now, from a search with YouTube's "Live" filter:
 * only those with YouTube's LIVE NOW badge (the filter also lets in premieres and
 * past streams). → [{ video_id, title, creator, channel_id, handle, viewers }]
 */
export function liveFromData(data) {
  const out = new Map();
  walk(data, (n) => {
    const r = n.videoRenderer;
    if (!r?.videoId) return true;
    const badge = (r.badges || []).some((b) => b?.metadataBadgeRenderer?.style === 'BADGE_STYLE_TYPE_LIVE_NOW');
    const overlay = (r.thumbnailOverlays || []).some((o) => o?.thumbnailOverlayTimeStatusRenderer?.style === 'LIVE');
    if ((badge || overlay) && VIDEO_ID.test(r.videoId) && !out.has(r.videoId)) {
      out.set(r.videoId, { video_id: r.videoId, title: text(r.title), ...owner(r), viewers: parseCount(text(r.viewCountText)) });
    }
    return false;
  });
  return [...out.values()];
}

/** Channels listed in a page (search results, featured channels, the channels tab). */
export function channelsFromData(data) {
  const out = new Map();
  walk(data, (n) => {
    const r = n.channelRenderer || n.gridChannelRenderer;
    if (r?.channelId && CHANNEL_ID.test(r.channelId)) {
      const thumbs = r.thumbnail?.thumbnails || [];
      const base = r.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl || '';
      const labels = [text(r.subscriberCountText), text(r.videoCountText)];
      if (!out.has(r.channelId))
        out.set(r.channelId, {
          platform: 'youtube',
          id: r.channelId,
          name: text(r.title),
          handle: base.startsWith('/@') ? base.slice(1) : labels.find((t) => t.startsWith('@')) || null,
          avatar: absolute(thumbs[thumbs.length - 1]?.url),
          subscribers: parseCount(labels.find((t) => /subscriber/i.test(t))),
        });
      return false;
    }
    return true;
  });
  return [...out.values()];
}

/** A channel page's own details (name, handle, avatar, description). */
export function channelMeta(data) {
  const m = data?.metadata?.channelMetadataRenderer;
  if (!m || !CHANNEL_ID.test(m.externalId || '')) return null;
  const thumbs = m.avatar?.thumbnails || [];
  const vanity = String(m.vanityChannelUrl || '');
  const subs = texts(data?.header).find((t) => /subscribers?$/i.test(t));
  return {
    platform: 'youtube',
    id: m.externalId,
    name: m.title || '',
    handle: vanity.includes('/@') ? vanity.slice(vanity.indexOf('/@') + 1) : null,
    avatar: absolute(thumbs[thumbs.length - 1]?.url),
    description: String(m.description || '').slice(0, 300),
    subscribers: parseCount(subs),
  };
}

/** The token YouTube uses to hand out the next page of results. */
export function continuationToken(data) {
  let token = null;
  walk(data, (n) => {
    if (token) return false;
    const t = n.continuationCommand?.token || n.nextContinuationData?.continuation;
    if (typeof t === 'string' && t.length > 20) token = t;
    return true;
  });
  return token;
}

function absolute(url) {
  if (!url) return null;
  if (url.startsWith('//')) return `https:${url}`;
  return url.startsWith('https://') ? url : null;
}
