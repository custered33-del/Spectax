/**
 * Resolves a pasted link into a full Spectax video record for the Add-Link modal.
 *  1. Parse URL locally (platform + short/long auto-detect)        — always
 *  2. Supabase Edge Function (YouTube Data API v3 / Twitch Helix)  — if deployed
 *  3. Public oEmbed straight from the browser                       — best effort
 *  4. Bare parsed record (user can edit title / creator / tags)     — fallback
 */
import { parseVideoUrl, cleanTags, extractHashtags } from './platforms.js';

async function fetchJson(url, ms = 5000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function browserOEmbed(parsed) {
  if (parsed.platform === 'youtube') {
    const o = await fetchJson(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${parsed.video_id}`)}`,
    );
    return { title: o.title, creator: o.author_name, tags: extractHashtags(o.title) };
  }
  if (parsed.platform === 'tiktok') {
    const o = await fetchJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(parsed.source_url)}`);
    return {
      title: o.title,
      creator: o.author_unique_id ? `@${o.author_unique_id}` : parsed.creator,
      thumbnail_url: o.thumbnail_url,
      tags: extractHashtags(o.title),
    };
  }
  return {};
}

export async function resolveMetadata(url, api) {
  const parsed = parseVideoUrl(url);
  if (!parsed) throw new Error('That doesn’t look like a YouTube, TikTok or Twitch link.');

  let meta = { ...parsed, title: '', creator: parsed.creator || '', tags: [] };
  let source = 'parsed';

  if (api?.resolveMetadata) {
    try {
      meta = { ...meta, ...(await api.resolveMetadata(url)) };
      source = 'api';
    } catch (err) {
      if (parsed.needsResolve) throw err;
      console.info('[spectax] metadata function unavailable, falling back:', err.message);
    }
  }

  if (source === 'parsed') {
    if (parsed.needsResolve) {
      throw new Error('Short TikTok links need the Edge Function. Paste the full tiktok.com/@user/video/… link instead.');
    }
    try {
      const o = await browserOEmbed(parsed);
      meta = { ...meta, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v)) };
      source = 'oembed';
    } catch {
      /* CORS / offline — the user can fill in details */
    }
  }

  const platformTag = parsed.platform === 'twitch' ? 'twitch' : null;
  meta.tags = cleanTags([...(meta.tags || []), platformTag].filter(Boolean));
  return { meta, source };
}
