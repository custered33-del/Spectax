/**
 * Starter dataset — a small fallback so Spectax works even before the live catalog loads.
 * The same rows are inserted into Supabase by supabase/seed.sql.
 *
 * Twitch video_id encoding: "channel:<login>" | "video:<id>" | "clip:<slug>"
 */
import { youtubeThumb, twitchThumb, twitchEmbedUrl, twitchSourceUrl } from './platforms.js';

const yt = (video_id, format, title, creator, tags, score) => ({
  platform: 'youtube',
  format,
  video_id,
  embed_url: `https://www.youtube.com/embed/${video_id}`,
  source_url: `https://www.youtube.com/watch?v=${video_id}`, // classic clips: watch URL works for any id
  title,
  creator,
  thumbnail_url: youtubeThumb(video_id),
  tags,
  score,
});

const tt = (video_id, creator, title, tags, score) => ({
  platform: 'tiktok',
  format: 'short',
  video_id,
  embed_url: `https://www.tiktok.com/player/v1/${video_id}`,
  source_url: `https://www.tiktok.com/${creator}/video/${video_id}`,
  title,
  creator,
  thumbnail_url: null, // TikTok thumbnails are signed + expiring; fetched via oEmbed when added by link
  tags,
  score,
});

const tw = (video_id, title, creator, tags, score) => ({
  platform: 'twitch',
  format: 'long',
  video_id,
  embed_url: twitchEmbedUrl(video_id),
  source_url: twitchSourceUrl(video_id),
  title,
  creator,
  thumbnail_url: twitchThumb(video_id),
  tags,
  score,
});

export const STARTER_VIDEOS = [
  // Short-form fallbacks. The live catalog (catalog.json) brings hundreds of real YouTube Shorts.
  tt('6718335390845095173', '@scout2015', 'Scramble up ur name & I’ll try to guess it 😍❤️ #petsoftiktok', ['pets', 'dogs', 'cute', 'comedy'], 940),
  tt('6768504823336815877', '@zachking', 'Harry Potter broomstick illusion ✨ #magic', ['magic', 'illusion', 'film', 'creative'], 1200),

  // Long-form (Grid view)
  yt('aqz-KE-bpKQ', 'long', 'Big Buck Bunny 60fps 4K — Official Blender Foundation Short Film', 'Blender', ['animation', 'film', 'animals', 'blender'], 1500),
  yt('eRsGyueVLvQ', 'long', 'Sintel — Open Movie by the Blender Foundation', 'Blender', ['animation', 'film', 'fantasy', 'blender'], 900),
  yt('R6MlUcmOul8', 'long', 'Tears of Steel — Blender VFX Open Movie', 'Blender', ['scifi', 'film', 'vfx', 'blender'], 520),
  yt('aircAruvnKk', 'long', 'But what is a neural network? | Deep learning, chapter 1', '3Blue1Brown', ['math', 'ai', 'education', 'science'], 1100),
  yt('dQw4w9WgXcQ', 'long', 'Rick Astley — Never Gonna Give You Up (Official Video)', 'Rick Astley', ['music', '80s', 'classic'], 1700),
  yt('LXb3EKWsInQ', 'long', 'COSTA RICA IN 4K 60fps HDR (ULTRA HD)', 'Jacob + Katie Schwarz', ['travel', 'nature', '4k', 'relaxing'], 800),
  tw('channel:monstercat', 'Monstercat — 24/7 music stream', 'monstercat', ['music', 'electronic', 'live'], 450),
  tw('channel:nasa', 'NASA — live from space', 'nasa', ['space', 'science', 'live'], 650),
];

/** Horizontal classics that v1 wrongly filed as Shorts — reclassified when migrating old on-device data. */
export const RECLASSIFY_AS_LONG = new Set(['J---aiyznGQ', 'jNQXAC9IVRw', '_OBlgSz8sSM', 'txqiwrbYGrs', 'SkVqJ1SGeL0']);
