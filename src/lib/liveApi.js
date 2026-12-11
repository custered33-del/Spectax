/**
 * Talks to Spectax's scraper API (server/, a Cloudflare Worker) for live
 * search across YouTube and TikTok, channel pages and related videos.
 *
 * Set VITE_API_URL to the Worker's address. Without it these features say so
 * honestly instead of pretending: everything else keeps working from the catalog.
 */
import { expandRow } from './catalogRows.js';
import { PLATFORMS } from './platforms.js';

const BASE = String(import.meta.env.VITE_API_URL || '').trim();
export const liveEnabled = /^https?:\/\//.test(BASE);

const okRow = (v) =>
  v &&
  PLATFORMS.includes(v.platform) &&
  (v.format === 'short' || v.format === 'long') &&
  typeof v.video_id === 'string' &&
  typeof v.embed_url === 'string' &&
  typeof v.creator === 'string' &&
  v.creator.length > 0;

const okChannel = (c) => c && (c.platform === 'youtube' || c.platform === 'tiktok') && typeof c.id === 'string' && c.id.length > 1;

function shape(j = {}) {
  return {
    channel: okChannel(j.channel) ? j.channel : null,
    videos: (Array.isArray(j.videos) ? j.videos : []).map(expandRow).filter(okRow),
    channels: (Array.isArray(j.channels) ? j.channels : []).filter(okChannel),
    related: (Array.isArray(j.related) ? j.related : []).filter(okChannel),
    next: typeof j.next === 'string' ? j.next : null,
  };
}

async function call(params, { signal } = {}) {
  if (!liveEnabled) throw new Error('Live search isn’t connected yet');
  const url = new URL(BASE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (res.status === 404) return shape({});
  if (res.status === 429) throw new Error('Searching a lot — try again in a moment');
  if (!res.ok) throw new Error('YouTube / TikTok didn’t answer, try again');
  return shape(await res.json());
}

const isHttps = (u) => typeof u === 'string' && /^https:\/\/[\w.-]+\//.test(u);
const okLive = (v) =>
  v &&
  v.format === 'live' &&
  typeof v.creator === 'string' &&
  v.creator.length > 0 &&
  ((v.platform === 'youtube' && /^[\w-]{11}$/.test(v.video_id)) ||
    (v.platform === 'tiktok' && /^\d{8,25}$/.test(v.video_id) && v.stream && (isHttps(v.stream.hls) || isHttps(v.stream.flv))));

/** Streams on air now: YouTube (optionally about something) or TikTok LIVE. */
async function liveNow({ platform = 'youtube', q = '', signal } = {}) {
  if (!liveEnabled) return [];
  const url = new URL(BASE);
  url.searchParams.set('op', 'live');
  if (platform !== 'youtube') url.searchParams.set('platform', platform);
  if (q) url.searchParams.set('q', q);
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Lives didn’t load, try again');
  const j = await res.json();
  return (Array.isArray(j.lives) ? j.lives : []).filter(okLive);
}

export const live = {
  now: liveNow,
  search: (q, opts = {}) => call({ op: 'search', q, ...(opts.type ? { type: opts.type } : {}) }, opts),
  /** Every YouTube / TikTok account with that name or a close one (TikTok ones with videos). */
  accounts: (q, opts) => call({ op: 'accounts', q }, opts),
  more: (token, opts) => call({ op: 'more', token }, opts),
  channel: (platform, id, opts) => call({ op: 'channel', platform, id }, opts),
  related: (videoId, opts) => call({ op: 'related', v: videoId }, opts),
};

/** Where a creator's channel page lives in the app (null for Twitch). */
export function channelPath(video) {
  if (!video?.creator) return null;
  if (video.platform === 'tiktok') return `/c/tiktok/${encodeURIComponent(video.creator.replace(/^@/, ''))}`;
  if (video.platform === 'youtube') return `/c/youtube/${encodeURIComponent(video.channel_id || video.creator)}`;
  return null;
}
