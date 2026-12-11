/**
 * "Choose": what you want in Spectax. Each video belongs to one source, and a
 * source you turn off disappears from the feeds, Explore and search.
 * Saved, your profile and anything you open on purpose still work.
 */
export const SOURCES = Object.freeze([
  { id: 'tiktok', label: 'TikTok', hint: 'TikTok videos in the swipe feed' },
  { id: 'shorts', label: 'YouTube Shorts', hint: 'Short vertical YouTube videos' },
  { id: 'youtube', label: 'YouTube videos', hint: 'Normal, longer YouTube videos' },
  { id: 'twitch', label: 'Twitch', hint: 'Twitch channels' },
  { id: 'lives', label: 'Lives', hint: 'YouTube and TikTok streams on air now' },
  { id: 'x', label: 'X posts', hint: 'Posts and videos from X' },
]);

export const SOURCE_IDS = SOURCES.map((s) => s.id);
export const ALL_ON = Object.freeze(Object.fromEntries(SOURCE_IDS.map((id) => [id, true])));

/** tiktok · shorts (YouTube Shorts) · youtube (YouTube videos) · twitch · lives · x */
export function sourceOf(v) {
  if (!v) return null;
  if (v.format === 'live') return 'lives';
  if (v.platform === 'x') return 'x';
  if (v.platform === 'tiktok') return 'tiktok';
  if (v.platform === 'twitch') return 'twitch';
  if (v.platform === 'youtube') return v.format === 'short' ? 'shorts' : 'youtube';
  return null;
}

/** Fills in missing keys and makes sure at least one source stays on. */
export function normalizeSources(s) {
  const out = { ...ALL_ON };
  if (s && typeof s === 'object') for (const id of SOURCE_IDS) if (typeof s[id] === 'boolean') out[id] = s[id];
  return SOURCE_IDS.some((id) => out[id]) ? out : { ...ALL_ON };
}

export const allowedBy = (sources) => (v) => sources[sourceOf(v)] !== false;

/** The swipe feed only plays vertical videos: is either kind on? */
export const hasVerticalSource = (sources) => sources.tiktok || sources.shorts;

const KEY = 'spectax:sources';
export function loadSources() {
  try {
    return normalizeSources(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch {
    return { ...ALL_ON };
  }
}
export function storeSources(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode */
  }
}
