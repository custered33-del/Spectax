/**
 * Spectax "For You" ranking
 * ─────────────────────────
 * Social-weighted, tag-affinity recommender that runs on the client.
 *
 *  Signals (stored in Supabase `interactions`, weight set server-side):
 *    watch > 5s  → +1 tag affinity      Plus  (+) → +3
 *    Save  (×)   → +4                    Iss   (=) → +5
 *    Secore      → that creator's videos are prioritised
 *    Friend Iss  → slight boost + "Reposted (Iss) by @friend" tag
 *
 *  Mix: 70 % personalised / Secored · 15 % Friend-Iss · 15 % fresh discovery.
 *
 *  Variety: one prolific channel can't take over. Each extra video from the
 *  same creator scores a bit lower, the same creator never comes back within
 *  a few slides, and a long run of one platform makes room for the other.
 *
 *  Start → direction: a new account sees the most-watched videos first. Every
 *  Plus / Save / Iss shifts weight from "popular" to "what you like", which is
 *  matched on tags AND on the words in titles (rare words count most), so a
 *  couple of Plus on 3D printing, planes or Sonic is enough to steer the feed.
 */
import { creatorKey } from './platforms.js';
import { rarity, termsOf, wordCounts } from './topics.js';

export const WEIGHTS = Object.freeze({ view: 1, plus: 3, save: 4, iss: 5 });
export const MIX = Object.freeze({ personal: 0.7, friends: 0.15, fresh: 0.15 });

// Tunables
const SECORE_BOOST = 1.0;       // a Secored creator is roughly worth a strong tag match
const FRIEND_BOOST = 0.25;      // "slightly boost" videos Friends reposted (=)
const SEEN_PENALTY = 0.35;      // watched before → still eligible, but sinks
const ENGAGED_PENALTY = 0.55;   // already Plus/Saved/Iss'd → you've got it
const FRESH_MAX_MATCH = 0.2;    // fresh pool = little overlap with your taste
const CREATOR_DECAY = 0.72;     // each further video by one creator is worth this much of the last
const SECORED_DECAY = 0.9;      // …but a creator you Secore fades slower
export const CREATOR_GAP = 6;   // no creator twice within this many slides (Secored: 2)
const SECORED_GAP = 2;
export const PLATFORM_RUN = 3;  // at most this many in a row from one platform when another is on hand
const LOOKAHEAD = 60;           // how far down a pool we look for a better-fitting pick

/** Deterministic PRNG so a session's feed is stable but different per session. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds the affinity maps from raw interactions.
 * (Supabase mode uses the `get_affinity()` RPC instead; same output shape.)
 * @returns {{tags: Record<string, number>, creators: Record<string, number>}}
 */
export function buildAffinity(interactions, videosById) {
  const tags = {};
  const creators = {};
  const words = {};
  for (const i of interactions) {
    const v = videosById.get(i.video_id);
    if (!v) continue;
    const w = i.weight ?? WEIGHTS[i.type] ?? 0;
    for (const t of v.tags || []) tags[t] = (tags[t] || 0) + w;
    for (const t of termsOf(v).words) words[t] = (words[t] || 0) + w;
    const ck = creatorKey(v.creator);
    if (ck) creators[ck] = (creators[ck] || 0) + w;
  }
  return { tags, creators, words };
}

/** Applies an optimistic +/- delta to an affinity map (used right after a tap). */
export function bumpAffinity(affinity, video, delta) {
  const tags = { ...affinity.tags };
  const creators = { ...affinity.creators };
  const words = { ...(affinity.words || {}) };
  for (const t of video.tags || []) tags[t] = Math.max(0, (tags[t] || 0) + delta);
  for (const t of termsOf(video).words) words[t] = Math.max(0, (words[t] || 0) + delta);
  const ck = creatorKey(video.creator);
  if (ck) creators[ck] = Math.max(0, (creators[ck] || 0) + delta);
  return { tags, creators, words };
}

/**
 * 0…1 match between a video's words (title + tags) and the words of what you
 * engaged with. Words most videos share count for little; rare ones a lot.
 */
export function wordMatch(video, wordAffinity, scale, df, n) {
  if (!wordAffinity) return 0;
  let sum = 0;
  for (const w of termsOf(video).words) {
    const a = wordAffinity[w];
    if (a) sum += a * rarity(df, n, w);
  }
  return sum / (sum + scale);
}

/** 0…1 from how many people watched it (≈1 at 10 million views). */
export function popularityOf(v) {
  const views = v.views > 0 ? v.views : Math.max(0, v.score || 0) * 2000;
  return Math.min(1.2, Math.log10(1 + views) / 7);
}

/**
 * How popular each video is next to others of its kind (TikToks with TikToks,
 * Shorts with Shorts): view counts aren't comparable across platforms, and a
 * new account should see the best of each, not just the platform with the
 * biggest numbers. → Map(video → 0…1)
 */
export function popularityWithinKind(videos) {
  const groups = new Map();
  for (const v of videos) {
    const k = `${v.platform}:${v.format}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(v);
  }
  const out = new Map();
  for (const list of groups.values()) {
    const sorted = list.map((v) => [v, popularityOf(v)]).sort((a, b) => a[1] - b[1]);
    const last = Math.max(1, sorted.length - 1);
    sorted.forEach(([v], i) => out.set(v, sorted.length === 1 ? 0.5 : i / last));
  }
  return out;
}

/**
 * Pool-wide numbers (how rare each title word is, how popular each video is next to
 * its kind) depend only on the pool, not on you: worked out once per pool and reused
 * for every batch, so the feed doesn't stall a slow TV or phone each time it grows.
 */
const poolCache = new WeakMap();
export function poolStats(videos, { words = true } = {}) {
  let s = poolCache.get(videos);
  if (!s) {
    s = { n: videos.length, within: popularityWithinKind(videos), df: null };
    poolCache.set(videos, s);
  }
  if (words && !s.df) s.df = wordCounts(videos);
  return s;
}

// Per video, worked out once: when it was posted, and its creator's key
const perVideo = new WeakMap();
function facts(v) {
  let f = perVideo.get(v);
  if (!f) {
    const t = v.created_at ? new Date(v.created_at).getTime() : NaN;
    f = { createdMs: Number.isFinite(t) ? t : null, ck: creatorKey(v.creator) };
    perVideo.set(v, f);
  }
  return f;
}

/** 1 for a brand-new account, fading as you Plus / Save / Iss (½ after 3, ¼ after 9). */
export const coldness = (engagedCount) => 1 / (1 + Math.max(0, engagedCount) / 3);

/** 0…1 saturating match between a video's tags and the user's tag affinity. */
export function tagMatch(video, tagAffinity, scale) {
  let sum = 0;
  for (const t of video.tags || []) sum += tagAffinity[t] || 0;
  return sum / (sum + scale);
}

/**
 * Scores every candidate. Exported so the Grid / "Up next" can reuse it.
 */
export function scoreVideos(videos, ctx) {
  const {
    affinity = { tags: {}, creators: {} },
    secoredCreators = new Set(),
    friendRepostMap = new Map(),
    seen = new Set(),
    engaged = new Set(),
    rand = Math.random,
    now = Date.now(),
    stats = null, // poolStats() of the whole pool these come from (else worked out here)
  } = ctx;

  const tagValues = Object.values(affinity.tags);
  const totalAffinity = tagValues.reduce((a, b) => a + b, 0);
  // Scale grows with the user's history so one Plus doesn't dominate forever.
  const scale = Math.max(4, totalAffinity / Math.max(1, Math.sqrt(tagValues.length || 1)));
  const wordValues = Object.values(affinity.words || {});
  const totalWords = wordValues.reduce((a, b) => a + b, 0);
  const wordScale = Math.max(3, totalWords / Math.max(1, Math.sqrt(wordValues.length || 1)) / 2);
  const pool = stats || poolStats(videos, { words: wordValues.length > 0 });
  if (wordValues.length && !pool.df) pool.df = wordCounts(videos);
  const df = pool.df || new Map();
  const n = pool.n;
  // New here: the most-watched videos lead. Each Plus / Save / Iss hands weight to your taste.
  const cold = coldness(engaged.size);
  const popWeight = 0.25 + 1.0 * cold;
  const within = pool.within;

  return videos.map((v) => {
    const f = facts(v);
    const tagM = tagMatch(v, affinity.tags, scale);
    const wordM = wordValues.length ? wordMatch(v, affinity.words, wordScale, df, n) : 0;
    const match = 1 - (1 - tagM) * (1 - 0.9 * wordM);
    const ck = f.ck;
    const secored = secoredCreators.has(ck);
    const creatorAff = affinity.creators[ck] || 0;
    const reposters = friendRepostMap.get(v.id) || [];

    const ageDays = Math.max(0, (now - (f.createdMs ?? now)) / 864e5);
    const popularity = 0.4 * Math.min(1, popularityOf(v)) + 0.6 * (within.get(v) ?? 0.5);
    const recency = Math.exp(-ageDays / 21) * 0.15;
    const jitter = rand() * 0.12;

    let personal =
      1.2 * match +
      (secored ? SECORE_BOOST : 0) +
      (creatorAff / (creatorAff + 12)) * 0.3 +
      popWeight * popularity +
      recency +
      (reposters.length ? FRIEND_BOOST : 0) +
      jitter;

    if (seen.has(v.id)) personal *= SEEN_PENALTY;
    if (engaged.has(v.id)) personal *= ENGAGED_PENALTY;

    return { video: v, personal, match, secored, reposters, popularity, jitter, cold };
  });
}

/**
 * Builds the For You queue.
 *
 * @param {object}   p
 * @param {Array}    p.videos            candidate videos (already filtered by format)
 * @param {object}   p.affinity          { tags, creators }
 * @param {Set}      p.secoredCreators   creator keys the user Secores
 * @param {Array}    p.friendReposts     [{ video_id, user: { id, username }, created_at }]
 * @param {Set}      p.seen              video ids watched > 5s
 * @param {Set}      p.engaged           video ids the user Plus'd / Saved / Iss'd
 * @param {Set}      p.exclude           video ids to keep out of this batch
 * @param {number}   p.limit             queue length
 * @param {number}   p.seed              PRNG seed
 * @param {Array}    p.recent            videos shown just before this batch (oldest first), so variety carries across batches
 * @returns {Array<{video, reason: 'personal'|'secore'|'friend'|'fresh', repostedBy: Array}>}
 */
export function rankForYou({
  videos,
  affinity,
  secoredCreators = new Set(),
  friendReposts = [],
  seen = new Set(),
  engaged = new Set(),
  exclude = new Set(),
  limit = 30,
  seed = Date.now(),
  mix = MIX,
  recent = [],
}) {
  const rand = mulberry32(seed);

  // Friend Iss map: video id → unique friends who reposted it (newest first)
  const friendRepostMap = new Map();
  for (const r of [...friendReposts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))) {
    const list = friendRepostMap.get(r.video_id) || [];
    if (!list.some((u) => u.id === r.user.id)) list.push(r.user);
    friendRepostMap.set(r.video_id, list);
  }

  const candidates = videos.filter((v) => !exclude.has(v.id));
  const stats = poolStats(videos, { words: Object.keys(affinity?.words || {}).length > 0 });
  const scored = scoreVideos(candidates, { affinity, secoredCreators, friendRepostMap, seen, engaged, rand, stats });

  // ── Three pools ───────────────────────────────────────────
  const personal = spreadCreators([...scored].sort((a, b) => b.personal - a.personal));

  const friends = scored
    .filter((s) => s.reposters.length && !engaged.has(s.video.id))
    .map((s) => ({ ...s, f: 0.6 * Math.min(s.reposters.length, 3) / 3 + 0.5 * s.personal }))
    .sort((a, b) => b.f - a.f);

  const fresh = scored
    .filter((s) => s.match < FRESH_MAX_MATCH && !s.secored && !seen.has(s.video.id) && !engaged.has(s.video.id))
    // mostly random, nudged by global popularity (strongly, while you're new)
    .map((s) => ({ ...s, d: (0.6 + 1.4 * s.cold) * s.popularity + rand() }))
    .sort((a, b) => b.d - a.d);

  // ── Interleave with a smooth "credit" scheduler ───────────
  // Each slot, every bucket earns its share; the richest non-empty bucket
  // spends 1 credit. This yields an even 70/15/15 rhythm (no clumps) and
  // gracefully hands empty buckets' slots to the others.
  const buckets = [
    { name: 'personal', share: mix.personal, items: personal, i: 0, credit: 0 },
    { name: 'friend', share: mix.friends, items: friends, i: 0, credit: 0 },
    { name: 'fresh', share: mix.fresh, items: fresh, i: 0, credit: 0 },
  ];
  const used = new Set();
  const out = [];
  const target = Math.min(limit, candidates.length);
  const history = recent.map((v) => ({ creator: creatorKey(v.creator), platform: v.platform }));

  const fits = (s, { platform }) => {
    const ck = creatorKey(s.video.creator);
    const gap = s.secored ? SECORED_GAP : CREATOR_GAP;
    if (ck && history.slice(-gap).some((h) => h.creator === ck)) return false;
    if (platform) {
      const run = history.slice(-PLATFORM_RUN);
      if (run.length === PLATFORM_RUN && run.every((h) => h.platform === s.video.platform)) return false;
    }
    return true;
  };

  // Best pick in a bucket: the highest-ranked item that keeps the feed varied;
  // if nothing near the top fits, relax the platform rule, then take the top item.
  const pick = (b) => {
    while (b.i < b.items.length && used.has(b.items[b.i].video.id)) b.i++;
    if (b.i >= b.items.length) return null;
    const window = [];
    for (let j = b.i; j < b.items.length && window.length < LOOKAHEAD; j++) {
      if (!used.has(b.items[j].video.id)) window.push(b.items[j]);
    }
    const lastPlatform = history.length ? history[history.length - 1].platform : null;
    const otherPlatformNearby = window.some((s) => s.video.platform !== lastPlatform);
    return (
      (otherPlatformNearby && window.find((s) => fits(s, { platform: true }))) ||
      window.find((s) => fits(s, { platform: false })) ||
      window[0]
    );
  };

  while (out.length < target) {
    for (const b of buckets) b.credit += b.share;
    const ready = buckets.filter((b) => pick(b)).sort((a, b) => b.credit - a.credit);
    if (!ready.length) break;
    const b = ready[0];
    const s = pick(b);
    b.credit -= 1;
    used.add(s.video.id);
    history.push({ creator: creatorKey(s.video.creator), platform: s.video.platform });
    out.push({
      video: s.video,
      reason: b.name === 'personal' ? (s.secored ? 'secore' : 'personal') : b.name,
      repostedBy: s.reposters,
    });
  }
  return out;
}

/**
 * Diminishing returns per creator: the 2nd video by someone keeps 72 % of its
 * score, the 3rd 52 %, and so on, so a channel that posts 15 Shorts a week
 * doesn't fill the top of the feed. Expects the list sorted best-first.
 */
function spreadCreators(sorted) {
  const count = new Map();
  return sorted
    .map((s) => {
      const ck = creatorKey(s.video.creator) || s.video.id;
      const n = count.get(ck) || 0;
      count.set(ck, n + 1);
      return { s, v: s.personal * Math.pow(s.secored ? SECORED_DECAY : CREATOR_DECAY, n) };
    })
    .sort((a, b) => b.v - a.v)
    .map((x) => x.s);
}

/** Explore "Trending": global score with a recency half-life + light personal tilt. */
export function rankTrending(videos, affinity = { tags: {} }) {
  const now = Date.now();
  return [...videos]
    .map((v) => {
      const ageDays = Math.max(0, (now - (facts(v).createdMs ?? now)) / 864e5);
      const heat = Math.log10(1 + Math.max(0, v.score || 0)) * Math.pow(0.5, ageDays / 14);
      return { v, s: heat + 0.3 * tagMatch(v, affinity.tags, 10) };
    })
    .sort((a, b) => b.s - a.s)
    .map((x) => x.v);
}
