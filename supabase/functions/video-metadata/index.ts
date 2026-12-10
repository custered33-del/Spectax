// ════════════════════════════════════════════════════════════════════
//  Spectax Edge Function: video-metadata
//  Keeps YouTube Data API v3 + Twitch Helix credentials server-side.
//
//  POST { url }                     → resolved metadata for the Add-Link modal
//  POST { action: "trending" }      → pulls YouTube "mostPopular" + Twitch top
//                                     streams into public.videos
//                                     (needs header  x-cron-secret: $CRON_SECRET)
//
//  Secrets:  supabase secrets set YOUTUBE_API_KEY=... TWITCH_CLIENT_ID=... \
//                                 TWITCH_CLIENT_SECRET=... CRON_SECRET=...
//  Deploy:   supabase functions deploy video-metadata --no-verify-jwt
//            (the function checks the caller itself, so it works with both
//             legacy anon JWTs and the newer publishable keys)
// ════════════════════════════════════════════════════════════════════
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const env = (k: string) => Deno.env.get(k) ?? '';
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
});

type Meta = {
  platform: 'youtube' | 'tiktok' | 'twitch';
  format: 'short' | 'long';
  video_id: string;
  embed_url: string;
  source_url: string;
  title: string;
  creator: string;
  thumbnail_url: string | null;
  tags: string[];
  duration_seconds?: number;
};

// ── helpers ─────────────────────────────────────────────────────────
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

const hashtags = (text = '') =>
  [...new Set((text.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((t) => t.slice(1).toLowerCase()))];

const cleanTags = (list: (string | undefined | null)[]) => {
  const out: string[] = [];
  for (const raw of list) {
    const t = String(raw ?? '').trim().replace(/^#/, '').toLowerCase().replace(/\s+/g, '-');
    if (t && t.length <= 32 && !out.includes(t)) out.push(t);
    if (out.length >= 10) break;
  }
  return out;
};

const isoDuration = (iso = '') => {
  const m = iso.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  const [, d, h, mi, s] = m.map((x) => Number(x || 0));
  return d * 86400 + h * 3600 + mi * 60 + s;
};

async function getJson(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${new URL(url).hostname} responded ${res.status}`);
  return res.json();
}

// ── URL parsing (mirrors src/lib/platforms.js) ──────────────────────
async function parse(input: string) {
  let raw = input.trim();
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  let url = new URL(raw);
  let host = url.hostname.replace(/^(www\.|m\.)/, '').toLowerCase();

  // Resolve TikTok short links (vm.tiktok.com / tiktok.com/t/…)
  if (host.endsWith('tiktok.com') && (host.startsWith('vm.') || host.startsWith('vt.') || url.pathname.startsWith('/t/'))) {
    const res = await fetch(url.href, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 SpectaxBot' } });
    url = new URL(res.url);
    host = url.hostname.replace(/^(www\.|m\.)/, '').toLowerCase();
  }
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' && YT_ID.test(parts[0] ?? '')) return { platform: 'youtube', id: parts[0], short: false };
  if (host.endsWith('youtube.com')) {
    if (parts[0] === 'shorts' && YT_ID.test(parts[1] ?? '')) return { platform: 'youtube', id: parts[1], short: true };
    if (['embed', 'live', 'v'].includes(parts[0]) && YT_ID.test(parts[1] ?? '')) return { platform: 'youtube', id: parts[1], short: false };
    const v = url.searchParams.get('v');
    if (v && YT_ID.test(v)) return { platform: 'youtube', id: v, short: false };
  }
  if (host.endsWith('tiktok.com')) {
    const i = parts.findIndex((p) => p === 'video' || p === 'photo');
    if (i > 0 && /^\d{8,}$/.test(parts[i + 1] ?? '')) return { platform: 'tiktok', id: parts[i + 1], user: parts[0] };
    const last = parts.at(-1) ?? '';
    if (/^\d{8,}$/.test(last)) return { platform: 'tiktok', id: last, user: '' };
  }
  if (host === 'clips.twitch.tv') return { platform: 'twitch', id: `clip:${parts[0] === 'embed' ? url.searchParams.get('clip') : parts[0]}` };
  if (host.endsWith('twitch.tv')) {
    if (parts[0] === 'videos' && /^\d+$/.test(parts[1] ?? '')) return { platform: 'twitch', id: `video:${parts[1]}` };
    if (parts[1] === 'clip' && parts[2]) return { platform: 'twitch', id: `clip:${parts[2]}` };
    if (parts[0] && /^[a-zA-Z0-9_]{3,25}$/.test(parts[0])) return { platform: 'twitch', id: `channel:${parts[0].toLowerCase()}` };
  }
  throw new Error('Unsupported link — paste a YouTube, TikTok or Twitch URL');
}

// ── YouTube ─────────────────────────────────────────────────────────
async function youtube(id: string, isShortUrl: boolean): Promise<Meta> {
  const base = {
    platform: 'youtube' as const,
    video_id: id,
    embed_url: `https://www.youtube.com/embed/${id}`,
    thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
  const key = env('YOUTUBE_API_KEY');
  if (key) {
    const data = await getJson(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${id}&key=${key}`,
    );
    const item = data.items?.[0];
    if (!item) throw new Error('YouTube video not found (private or removed?)');
    const secs = isoDuration(item.contentDetails?.duration);
    const short = isShortUrl || (secs > 0 && secs <= 60);
    const sn = item.snippet;
    return {
      ...base,
      format: short ? 'short' : 'long',
      source_url: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      title: sn.title,
      creator: sn.channelTitle,
      thumbnail_url: sn.thumbnails?.high?.url ?? base.thumbnail_url,
      tags: cleanTags([...hashtags(`${sn.title} ${sn.description}`), ...(sn.tags ?? [])]),
      duration_seconds: secs,
    };
  }
  // No key → oEmbed (title + channel only)
  const o = await getJson(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`);
  return {
    ...base,
    format: isShortUrl ? 'short' : 'long',
    source_url: isShortUrl ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
    title: o.title,
    creator: o.author_name,
    tags: cleanTags(hashtags(o.title)),
  };
}

// ── TikTok (public oEmbed, no key needed) ───────────────────────────
async function tiktok(id: string, user: string): Promise<Meta> {
  const canonical = `https://www.tiktok.com/${user || '@_'}/video/${id}`;
  let o: Record<string, string> = {};
  try {
    o = await getJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(canonical)}`);
  } catch { /* oEmbed occasionally rate-limits; fall back to bare metadata */ }
  const creator = o.author_unique_id ? `@${o.author_unique_id}` : user || '';
  return {
    platform: 'tiktok',
    format: 'short',
    video_id: id,
    embed_url: `https://www.tiktok.com/player/v1/${id}`,
    source_url: creator ? `https://www.tiktok.com/${creator}/video/${id}` : canonical,
    title: o.title || 'TikTok video',
    creator,
    thumbnail_url: o.thumbnail_url ?? null,
    tags: cleanTags(hashtags(o.title ?? '')),
  };
}

// ── Twitch Helix ────────────────────────────────────────────────────
let twitchToken: { value: string; exp: number } | null = null;

async function helix(path: string) {
  const id = env('TWITCH_CLIENT_ID');
  const secret = env('TWITCH_CLIENT_SECRET');
  if (!id || !secret) throw new Error('Twitch keys not configured (TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET)');
  if (!twitchToken || twitchToken.exp < Date.now() + 60_000) {
    const t = await getJson(
      `https://id.twitch.tv/oauth2/token?client_id=${id}&client_secret=${secret}&grant_type=client_credentials`,
      { method: 'POST' },
    );
    twitchToken = { value: t.access_token, exp: Date.now() + t.expires_in * 1000 };
  }
  return getJson(`https://api.twitch.tv/helix/${path}`, {
    headers: { 'Client-Id': id, Authorization: `Bearer ${twitchToken.value}` },
  });
}

const twitchThumb = (u?: string) => u?.replace('%{width}', '640').replace('%{height}', '360')
  .replace('{width}', '640').replace('{height}', '360') ?? null;

async function twitch(videoId: string): Promise<Meta> {
  const [kind, value] = [videoId.split(':')[0], videoId.split(':').slice(1).join(':')];
  const base = { platform: 'twitch' as const, format: 'long' as const, video_id: videoId };

  if (kind === 'clip') {
    const c = (await helix(`clips?id=${encodeURIComponent(value)}`)).data?.[0];
    if (!c) throw new Error('Twitch clip not found');
    const game = c.game_id ? (await helix(`games?id=${c.game_id}`)).data?.[0]?.name : null;
    return {
      ...base,
      embed_url: `https://clips.twitch.tv/embed?clip=${value}`,
      source_url: c.url,
      title: c.title,
      creator: c.broadcaster_name,
      thumbnail_url: c.thumbnail_url,
      tags: cleanTags(['clips', game]),
      duration_seconds: Math.round(c.duration),
    };
  }
  if (kind === 'video') {
    const v = (await helix(`videos?id=${value}`)).data?.[0];
    if (!v) throw new Error('Twitch VOD not found');
    return {
      ...base,
      embed_url: `https://player.twitch.tv/?video=v${value}`,
      source_url: v.url,
      title: v.title,
      creator: v.user_name,
      thumbnail_url: twitchThumb(v.thumbnail_url),
      tags: cleanTags(['vod', ...hashtags(v.description)]),
    };
  }
  // channel
  const user = (await helix(`users?login=${value}`)).data?.[0];
  if (!user) throw new Error('Twitch channel not found');
  const stream = (await helix(`streams?user_login=${value}`)).data?.[0];
  const chan = stream ?? (await helix(`channels?broadcaster_id=${user.id}`)).data?.[0];
  return {
    ...base,
    embed_url: `https://player.twitch.tv/?channel=${value}`,
    source_url: `https://www.twitch.tv/${value}`,
    title: chan?.title || `${user.display_name} on Twitch`,
    creator: user.login,
    thumbnail_url: stream
      ? twitchThumb(stream.thumbnail_url)
      : `https://static-cdn.jtvnw.net/previews-ttv/live_user_${value}-640x360.jpg`,
    tags: cleanTags([stream ? 'live' : 'twitch', chan?.game_name, ...(chan?.tags ?? [])]),
  };
}

async function resolve(url: string): Promise<Meta> {
  const p = await parse(url);
  if (p.platform === 'youtube') return youtube(p.id, Boolean(p.short));
  if (p.platform === 'tiktok') return tiktok(p.id, p.user ?? '');
  return twitch(p.id);
}

// ── Trending ingestion (call from pg_cron or manually) ──────────────
async function trending(region = 'US') {
  const rows: (Meta & { score: number })[] = [];

  if (env('YOUTUBE_API_KEY')) {
    const yt = await getJson(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&chart=mostPopular&maxResults=25&regionCode=${region}&key=${env('YOUTUBE_API_KEY')}`,
    );
    for (const item of yt.items ?? []) {
      const secs = isoDuration(item.contentDetails?.duration);
      const short = secs > 0 && secs <= 60;
      rows.push({
        platform: 'youtube',
        format: short ? 'short' : 'long',
        video_id: item.id,
        embed_url: `https://www.youtube.com/embed/${item.id}`,
        source_url: short ? `https://www.youtube.com/shorts/${item.id}` : `https://www.youtube.com/watch?v=${item.id}`,
        title: item.snippet.title,
        creator: item.snippet.channelTitle,
        thumbnail_url: item.snippet.thumbnails?.high?.url ?? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
        tags: cleanTags([...hashtags(item.snippet.title), ...(item.snippet.tags ?? []), 'trending']),
        score: Math.min(1000, Math.round(Number(item.statistics?.viewCount ?? 0) / 10_000)),
      });
    }
  }

  if (env('TWITCH_CLIENT_ID')) {
    const streams = (await helix('streams?first=12')).data ?? [];
    for (const s of streams) {
      rows.push({
        platform: 'twitch',
        format: 'long',
        video_id: `channel:${s.user_login}`,
        embed_url: `https://player.twitch.tv/?channel=${s.user_login}`,
        source_url: `https://www.twitch.tv/${s.user_login}`,
        title: s.title,
        creator: s.user_login,
        thumbnail_url: twitchThumb(s.thumbnail_url),
        tags: cleanTags(['live', 'trending', s.game_name, ...(s.tags ?? [])]),
        score: Math.min(1000, Math.round(s.viewer_count / 50)),
      });
    }
  }

  if (!rows.length) return { inserted: 0, note: 'No API keys configured' };
  const clean = rows.map(({ duration_seconds: _d, ...r }) => r);
  const { data, error } = await admin
    .from('videos')
    .upsert(clean, { onConflict: 'platform,video_id', ignoreDuplicates: true })
    .select('id');
  if (error) throw error;
  return { fetched: rows.length, inserted: data?.length ?? 0 };
}

// ── Entry ───────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  try {
    const body = await req.json().catch(() => ({}));

    if (body.action === 'trending') {
      if (!env('CRON_SECRET') || req.headers.get('x-cron-secret') !== env('CRON_SECRET')) {
        return json({ error: 'Forbidden' }, 403);
      }
      return json(await trending(body.region ?? 'US'));
    }

    // Metadata lookups are for signed-in Spectax users (incl. Guests) only.
    const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const { data: auth } = await admin.auth.getUser(token);
    if (!auth?.user) return json({ error: 'Sign in (or continue as Guest) first' }, 401);

    if (typeof body.url !== 'string' || body.url.length > 2048) return json({ error: 'Missing url' }, 400);
    return json(await resolve(body.url));
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
});
