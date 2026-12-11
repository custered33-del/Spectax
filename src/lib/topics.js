/**
 * Topics: what a video is about, from its title and tags, in a form the
 * algorithm can compare ("3D printed boat" and "3D printing a Benchy" both
 * say "3d" + "print"). Used to steer the feed toward what you engage with,
 * and to pick what to go and find more of ("3d print", "plane", "sonic").
 */

// Words that say nothing about what a video is about
const STOP = new Set(
  `a an the and or but if of to in on at by for from with without into onto over under about after before
  is are was were be been being am do does did done doing have has had having will would can could should may might must
  i me my mine we us our you your yours he him his she her it its they them their this that these those there here
  what which who whom whose why how when where all any both each every few more most other some such no nor not only own
  same so than too very just also again ever never always still even really much many lot lots get got gets getting go
  goes going gone went make makes made making take took see seen saw look looks looking watch watching try tried trying
  one two three first last new old best top big small good bad great way day days time times thing things part ep
  episode full official video videos clip clips short shorts reel reels tiktok youtube yt fyp foryou foryoupage viral
  trending subscribe like likes comment follow channel live stream vs ft feat amp quot don doesn didn isn wasn aren
  won can't don't it's i'm you're that's what's let lets let's vlog update news today now`.split(/\s+/),
);

const WORD = /[\p{L}\p{N}]+/gu;

/** Light stemming, so "printing" / "printed" / "prints" meet at "print". */
export function stem(w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) return w.slice(0, -1);
  return w;
}

const keep = (w) => (w.length >= 3 || /\d/.test(w)) && w.length <= 24 && !STOP.has(w) && !/^\d+$/.test(w);

/** The title's meaningful words, stemmed, in order. */
export function titleWords(title = '') {
  const out = [];
  for (const m of String(title).toLowerCase().matchAll(WORD)) {
    const w = m[0];
    if (keep(w)) out.push(stem(w));
  }
  return out;
}

const cache = new WeakMap();
/**
 * What a video is about → { words: Set, bigrams: Set, surface: Map(stem → word as written) }.
 * Remembered per video object.
 */
export function termsOf(video) {
  if (!video || typeof video !== 'object') return { words: new Set(), bigrams: new Set(), surface: new Map() };
  let t = cache.get(video);
  if (t) return t;
  const surface = new Map();
  const ordered = [];
  for (const m of String(video.title || '').toLowerCase().matchAll(WORD)) {
    const w = m[0];
    if (!keep(w)) continue;
    const s = stem(w);
    ordered.push(s);
    if (!surface.has(s)) surface.set(s, w);
  }
  const words = new Set(ordered);
  for (const tag of video.tags || []) {
    const s = String(tag).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (s && keep(s)) {
      words.add(s);
      if (!surface.has(s)) surface.set(s, s);
    }
  }
  const bigrams = new Set();
  for (let i = 1; i < ordered.length; i++) if (ordered[i] !== ordered[i - 1]) bigrams.add(`${ordered[i - 1]} ${ordered[i]}`);
  t = { words, bigrams, surface };
  cache.set(video, t);
  return t;
}

/** How many of `videos` each word appears in (for telling rare, meaningful words from common ones). */
export function wordCounts(videos) {
  const df = new Map();
  for (const v of videos) for (const w of termsOf(v).words) df.set(w, (df.get(w) || 0) + 1);
  return df;
}

/** 0…1: how telling a word is. In one video → 1, in every video → 0. */
export function rarity(df, n, w) {
  if (n < 2) return 1;
  const d = Math.max(1, df.get(w) || 1);
  return Math.max(0, Math.log(n / d) / Math.log(n));
}

/**
 * The topic you keep coming back to, from the videos you Plus'd / Saved / Iss'd
 * (newest first): a pair of words or one word that turns up in at least
 * `min` of them and isn't something every video says. → { query, key } or null
 */
export function pickTopic(engagedVideos, { df = new Map(), n = 0, min = 2, skip = new Set() } = {}) {
  const recent = engagedVideos.slice(0, 24);
  if (recent.length < min) return null;
  const count = new Map();
  const surface = new Map();
  for (const v of recent) {
    const t = termsOf(v);
    for (const w of t.words) count.set(w, (count.get(w) || 0) + 1);
    for (const b of t.bigrams) count.set(b, (count.get(b) || 0) + 1);
    for (const [s, w] of t.surface) if (!surface.has(s)) surface.set(s, w);
  }
  let best = null;
  for (const [term, c] of count) {
    if (c < min || skip.has(term)) continue;
    const parts = term.split(' ');
    const r = parts.reduce((a, w) => a + rarity(df, n, w), 0) / parts.length;
    if (n > 20 && r < 0.25) continue; // in a quarter of everything: not a topic
    const score = c * (0.5 + r) * (parts.length > 1 ? 1.35 : 1);
    if (!best || score > best.score) best = { term, score };
  }
  if (!best) return null;
  const query = best.term
    .split(' ')
    .map((w) => surface.get(w) || w)
    .join(' ');
  return { key: best.term, query };
}
