/**
 * Platform helpers: URL parsing, embed URLs, labels and thumbnails.
 * One place that knows how YouTube, TikTok and Twitch links are shaped.
 */

export const PLATFORMS = ['youtube', 'tiktok', 'twitch'];

/** "@MrBeast " → "mrbeast" — must match the SQL generated column videos.creator_key */
export function creatorKey(creator = '') {
  return String(creator).trim().replace(/^@/, '').toLowerCase();
}

export function platformLabel(platform, format) {
  if (format === 'live') return platform === 'tiktok' ? 'TikTok LIVE' : 'YouTube Live';
  if (platform === 'youtube') return format === 'short' ? 'YouTube Shorts' : 'YouTube';
  if (platform === 'tiktok') return 'TikTok';
  if (platform === 'x') return 'X';
  if (platform === 'twitch') return 'Twitch';
  return platform;
}

/** Twitch video_id is encoded as "channel:<login>", "video:<id>" or "clip:<slug>". */
export function parseTwitchId(videoId = '') {
  const [kind, ...rest] = String(videoId).split(':');
  return { kind, value: rest.join(':') };
}

export function twitchLabel(videoId) {
  const { kind } = parseTwitchId(videoId);
  return kind === 'channel' ? 'Live' : kind === 'clip' ? 'Clip' : 'VOD';
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

function safeUrl(input) {
  let raw = String(input || '').trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

/**
 * Detects platform + format from any YouTube / TikTok / Twitch URL.
 * Returns null when the link isn't recognised.
 *
 * { platform, format, video_id, embed_url, source_url, creator?, needsResolve? }
 */
export function parseVideoUrl(input) {
  const url = safeUrl(input);
  if (!url) return null;
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '').toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  // ── YouTube ──────────────────────────────────────────────
  if (host === 'youtu.be') {
    const id = parts[0];
    if (YT_ID.test(id || '')) return youtube(id, 'long');
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parts[0] === 'shorts' && YT_ID.test(parts[1] || '')) return youtube(parts[1], 'short');
    if (['embed', 'live', 'v', 'e'].includes(parts[0]) && YT_ID.test(parts[1] || ''))
      return youtube(parts[1], 'long');
    const v = url.searchParams.get('v');
    if (v && YT_ID.test(v)) return youtube(v, 'long');
  }

  // ── TikTok ───────────────────────────────────────────────
  if (host.endsWith('tiktok.com')) {
    // tiktok.com/@user/video/123  ·  tiktok.com/@user/photo/123
    const vIdx = parts.findIndex((p) => p === 'video' || p === 'photo');
    if (vIdx > 0 && /^\d{8,}$/.test(parts[vIdx + 1] || '')) {
      const creator = parts[0]?.startsWith('@') ? parts[0] : '';
      return tiktok(parts[vIdx + 1], creator);
    }
    // tiktok.com/embed/v2/123 · tiktok.com/player/v1/123
    const last = parts[parts.length - 1];
    if ((parts.includes('embed') || parts.includes('player')) && /^\d{8,}$/.test(last || ''))
      return tiktok(last, '');
    // vm.tiktok.com/ZMabc/ · tiktok.com/t/ZTabc/ → short links must be resolved server-side
    if (host.startsWith('vm.') || host.startsWith('vt.') || parts[0] === 't') {
      return {
        platform: 'tiktok',
        format: 'short',
        video_id: null,
        embed_url: null,
        source_url: url.href,
        needsResolve: true,
      };
    }
  }

  // ── Twitch ───────────────────────────────────────────────
  if (host === 'clips.twitch.tv') {
    const slug = parts[0] === 'embed' ? url.searchParams.get('clip') : parts[0];
    if (slug) return twitch(`clip:${slug}`, '', url.href);
  }
  if (host.endsWith('twitch.tv')) {
    if (parts[0] === 'videos' && /^\d+$/.test(parts[1] || '')) return twitch(`video:${parts[1]}`, '', url.href);
    if (parts[1] === 'clip' && parts[2]) return twitch(`clip:${parts[2]}`, parts[0], url.href);
    if (parts[1] === 'video' && /^\d+$/.test(parts[2] || '')) return twitch(`video:${parts[2]}`, parts[0], url.href);
    const channel = host === 'player.twitch.tv' ? url.searchParams.get('channel') : parts[0];
    const video = host === 'player.twitch.tv' ? url.searchParams.get('video') : null;
    if (video) return twitch(`video:${video.replace(/^v/, '')}`, '', url.href);
    const reserved = ['directory', 'search', 'settings', 'downloads', 'p', 'jobs', 'turbo', 'subscriptions'];
    if (channel && /^[a-zA-Z0-9_]{3,25}$/.test(channel) && !reserved.includes(channel.toLowerCase()))
      return twitch(`channel:${channel.toLowerCase()}`, channel, url.href);
  }

  return null;
}

function youtube(id, format) {
  return {
    platform: 'youtube',
    format,
    video_id: id,
    embed_url: `https://www.youtube.com/embed/${id}`,
    source_url: format === 'short' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
    thumbnail_url: youtubeThumb(id),
  };
}

function tiktok(id, creator) {
  return {
    platform: 'tiktok',
    format: 'short',
    video_id: id,
    embed_url: `https://www.tiktok.com/player/v1/${id}`,
    source_url: creator ? `https://www.tiktok.com/${creator}/video/${id}` : `https://www.tiktok.com/embed/v2/${id}`,
    creator: creator || undefined,
  };
}

function twitch(videoId, creator, sourceUrl) {
  return {
    platform: 'twitch',
    format: 'long', // Twitch streams, VODs and clips live in the Grid
    video_id: videoId,
    embed_url: twitchEmbedUrl(videoId),
    source_url: sourceUrl || twitchSourceUrl(videoId),
    creator: creator || (videoId.startsWith('channel:') ? videoId.slice(8) : undefined),
    thumbnail_url: twitchThumb(videoId),
  };
}

export function youtubeThumb(id, quality = 'hqdefault') {
  return `https://i.ytimg.com/vi/${id}/${quality}.jpg`;
}

export function twitchThumb(videoId) {
  const { kind, value } = parseTwitchId(videoId);
  if (kind === 'channel') return `https://static-cdn.jtvnw.net/previews-ttv/live_user_${value}-640x360.jpg`;
  return null;
}

/** Embed URL without the runtime-only `parent` param (added by the player). */
export function twitchEmbedUrl(videoId) {
  const { kind, value } = parseTwitchId(videoId);
  if (kind === 'clip') return `https://clips.twitch.tv/embed?clip=${encodeURIComponent(value)}`;
  if (kind === 'video') return `https://player.twitch.tv/?video=v${value}`;
  return `https://player.twitch.tv/?channel=${encodeURIComponent(value)}`;
}

export function twitchSourceUrl(videoId) {
  const { kind, value } = parseTwitchId(videoId);
  if (kind === 'clip') return `https://clips.twitch.tv/${value}`;
  if (kind === 'video') return `https://www.twitch.tv/videos/${value}`;
  return `https://www.twitch.tv/${value}`;
}

/** Link to open the video on its home platform. */
export function sourceUrl(video) {
  if (video.source_url) return video.source_url;
  if (video.platform === 'youtube')
    return video.format === 'short'
      ? `https://www.youtube.com/shorts/${video.video_id}`
      : `https://www.youtube.com/watch?v=${video.video_id}`;
  if (video.platform === 'tiktok') return `https://www.tiktok.com/embed/v2/${video.video_id}`;
  return twitchSourceUrl(video.video_id);
}

/** Pulls #hashtags out of free text → ["comedy", "dogs"]. */
export function extractHashtags(text = '') {
  const tags = String(text).match(/#[\p{L}\p{N}_]+/gu) || [];
  return [...new Set(tags.map((t) => t.slice(1).toLowerCase()))];
}

/** Normalises a tag list: lowercase, trimmed, no '#', unique, max 10. */
// Hashtags that say nothing about what a video is (they'd only blur the algorithm's sense of your taste)
const NOISE_TAGS = new Set([
  'fyp', 'foryou', 'foryoupage', 'fy', 'fypシ', 'fypage', 'xyzbca', 'parati', 'trending', 'explore', 'explorepage',
  'shorts', 'short', 'youtubeshorts', 'ytshorts', 'shortsvideo', 'tiktok', 'capcut', 'viralvideo', 'reels',
]);

export function cleanTags(list = []) {
  const out = [];
  for (const raw of list) {
    const t = String(raw).trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-');
    if (t && t.length <= 32 && !NOISE_TAGS.has(t) && !out.includes(t)) out.push(t);
    if (out.length >= 10) break;
  }
  return out;
}

/** Stable on-device id for a video: "youtube-dQw4w9WgXcQ", "twitch-channel-nasa". */
export function videoKey(v) {
  return `${v.platform}-${String(v.video_id).replace(/[^A-Za-z0-9_-]/g, '-')}`;
}
