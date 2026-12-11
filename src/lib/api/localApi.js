/**
 * On-device backend (localStorage) — identical interface to supabaseApi.js.
 * Used for Guests when no Supabase project is connected (or it can't be reached).
 *
 * Videos = starter set + the live catalog (catalog.json, refreshed every few hours)
 *        + anything you added by link. Ids are stable ("youtube-<id>"), so your
 *        Plus / Save / Iss survive catalog refreshes; any video you interact with
 *        is kept on-device even after it rotates out of the catalog.
 */
import { STARTER_VIDEOS, RECLASSIFY_AS_LONG } from '../seed.js';
import { WEIGHTS, buildAffinity } from '../ranking.js';
import { videoKey } from '../platforms.js';
import { loadCatalog, loadCatalogRest } from '../catalog.js';
import { loadImported, saveImported } from '../imported.js';

const KEY = 'spectax:db:v2';
const V1_KEY = 'spectax:db:v1';
const HOUR = 36e5;

const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 10)}`;
const iso = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString();
const clone = (x) => structuredClone(x);

let db = null;
let catalog = new Map(); // id → row (starter + catalog.json), in memory only

const empty = () => ({ version: 2, nextCommentId: 1, profiles: [], videos: [], interactions: [], secores: [], reposts: [], comments: [] });

/** v1 (Demo Mode) → v2: keep your profile + activity, drop demo users, move to stable ids. */
function migrateV1(old) {
  const d = empty();
  const isDemo = (id) => typeof id === 'string' && id.startsWith('demo-');
  const idMap = new Map((old.videos || []).map((v) => [v.id, videoKey(v)]));
  const remap = (r) => ({ ...r, video_id: idMap.get(r.video_id) || r.video_id });

  d.profiles = (old.profiles || []).filter((p) => !isDemo(p.id));
  d.interactions = (old.interactions || []).filter((r) => !isDemo(r.user_id)).map(remap);
  d.reposts = (old.reposts || []).filter((r) => !isDemo(r.user_id)).map(remap);
  d.comments = (old.comments || []).filter((r) => !isDemo(r.user_id)).map(remap);
  d.secores = (old.secores || []).filter((s) => !isDemo(s.follower_id) && !isDemo(s.target_user_id));
  d.nextCommentId = Math.max(1, ...d.comments.map((c) => c.id + 1));

  const used = new Set([...d.interactions, ...d.reposts, ...d.comments].map((r) => r.video_id));
  d.videos = (old.videos || [])
    .map((v) => ({
      ...v,
      id: idMap.get(v.id),
      format: v.platform === 'youtube' && RECLASSIFY_AS_LONG.has(v.video_id) ? 'long' : v.format,
      comment_count: d.comments.filter((c) => c.video_id === idMap.get(v.id)).length,
    }))
    .filter((v) => v.added_by || used.has(v.id));
  return d;
}

function getDb() {
  if (db) return db;
  try {
    db = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    db = null;
  }
  if (db?.version !== 2) {
    let old = null;
    try {
      old = JSON.parse(localStorage.getItem(V1_KEY) || 'null');
    } catch {
      /* unreadable → start fresh */
    }
    db = old?.version === 1 ? migrateV1(old) : empty();
    save();
    try {
      localStorage.removeItem(V1_KEY);
    } catch {
      /* noop */
    }
  }
  return db;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    /* storage full / private mode — keep working in memory */
  }
}

function starterRows() {
  return STARTER_VIDEOS.map((v, i) => ({
    ...v,
    id: videoKey(v),
    comment_count: 0,
    added_by: null,
    views: 0,
    created_at: iso((24 * 45 + i) * HOUR), // older than the live catalog
  }));
}

const toLocal = (v) => ({ ...v, id: videoKey(v), comment_count: 0, added_by: null, created_at: v.created_at || iso() });

async function ensureCatalog() {
  if (catalog.size) return catalog;
  const { videos } = await loadCatalog();
  const rows = [...starterRows(), ...videos.map(toLocal)];
  catalog = new Map(rows.map((r) => [r.id, r]));
  // What you found through live search / channel pages stays in your feed
  for (const r of loadImported().map(toLocal)) if (!catalog.has(r.id)) catalog.set(r.id, r);
  return catalog;
}

const findVideo = (id) => getDb().videos.find((v) => v.id === id) || catalog.get(id) || null;

/** Copies a catalog video on-device so it (and its score / comments) outlive catalog rotation. */
function pin(id) {
  const d = getDb();
  let v = d.videos.find((x) => x.id === id);
  if (!v && catalog.has(id)) {
    v = clone(catalog.get(id));
    d.videos.push(v);
  }
  return v || null;
}

const profileById = (id) => getDb().profiles.find((p) => p.id === id) || null;

/** Creates (or returns) the on-device user. */
export function ensureLocalUser({ id, username } = {}) {
  const d = getDb();
  let me = id && profileById(id);
  if (me) return clone(me);
  const base = (username || 'guest').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'guest';
  let name = base === 'guest' ? `guest_${Math.random().toString(36).slice(2, 7)}` : base;
  while (d.profiles.some((p) => p.username === name)) name = `${base}_${Math.random().toString(36).slice(2, 6)}`;
  me = { id: id || uid('local'), username: name, display_name: username || 'Guest', avatar_url: null, bio: null, is_guest: !username, created_at: iso() };
  d.profiles.push(me);
  save();
  return clone(me);
}

/** Your on-device activity, for bringing it into a new account. */
export async function exportLocal(userId) {
  await ensureCatalog();
  const d = getDb();
  const items = d.interactions
    .filter((r) => r.user_id === userId)
    .map((r) => {
      const v = r.type === 'view' ? null : findVideo(r.video_id);
      return { video_id: r.video_id, type: r.type, created_at: r.created_at, video: v ? clone(v) : undefined };
    });
  const creators = d.secores.filter((r) => r.follower_id === userId && r.creator_key).map((r) => r.creator_key);
  return { items, creators };
}

/** Clears your on-device activity (Plus / Save / Iss / history) but keeps your profile. */
export function resetLocalDb() {
  const d = getDb();
  db = { ...empty(), profiles: d.profiles };
  save();
}

const delay = (v) => Promise.resolve(clone(v));

export const localApi = {
  mode: 'local',

  async loadVideos() {
    await ensureCatalog();
    const merged = new Map(catalog);
    for (const v of getDb().videos) merged.set(v.id, v);
    return clone([...merged.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
  },

  /** The rest of the catalog, after the first screen is up. Returns only videos not loaded yet. */
  async loadMoreVideos() {
    await ensureCatalog();
    const added = [];
    for (const v of (await loadCatalogRest()).map(toLocal)) {
      if (catalog.has(v.id)) continue;
      catalog.set(v.id, v);
      added.push(v);
    }
    return clone(added);
  },

  /**
   * Adds videos found by live search / channel pages to the catalog (kept on this device).
   * Returns every row with its Spectax id; `added` = the ones that weren't here before.
   */
  async importVideos(rows) {
    await ensureCatalog();
    const all = [];
    const added = [];
    for (const r of rows.map(toLocal)) {
      const have = catalog.get(r.id);
      if (have) {
        // fill in what the catalog row lacked (channel id, views)
        if (!have.channel_id && r.channel_id) have.channel_id = r.channel_id;
        if (!(have.views > 0) && r.views > 0) have.views = r.views;
        all.push(have);
      } else {
        catalog.set(r.id, r);
        added.push(r);
        all.push(r);
      }
    }
    saveImported(added);
    return clone({ all, added });
  },

  async getVideo(id) {
    await ensureCatalog();
    return clone(findVideo(id));
  },

  async loadMine(userId) {
    const mine = { plus: new Set(), save: new Set(), iss: new Set(), view: new Set(), at: {} };
    for (const r of getDb().interactions) {
      if (r.user_id !== userId) continue;
      mine[r.type]?.add(r.video_id);
      mine.at[`${r.type}:${r.video_id}`] = r.created_at;
    }
    return mine;
  },

  async loadAffinity(userId) {
    await ensureCatalog();
    const d = getDb();
    const byId = new Map([...catalog, ...d.videos.map((v) => [v.id, v])]);
    return buildAffinity(d.interactions.filter((i) => i.user_id === userId), byId);
  },

  async loadSecores(userId) {
    const rows = getDb().secores.filter((s) => s.follower_id === userId);
    return {
      creators: new Set(rows.filter((r) => r.creator_key).map((r) => r.creator_key)),
      users: new Set(rows.filter((r) => r.target_user_id).map((r) => r.target_user_id)),
    };
  },

  async loadFriends(userId) {
    const s = getDb().secores;
    return s
      .filter((r) => r.follower_id === userId && r.target_user_id)
      .map((a) => {
        const b = s.find((r) => r.follower_id === a.target_user_id && r.target_user_id === userId);
        const p = b && profileById(a.target_user_id);
        return p && { ...clone(p), since: a.created_at > b.created_at ? a.created_at : b.created_at };
      })
      .filter(Boolean);
  },

  async loadFriendReposts(friends) {
    const byId = new Map(friends.map((f) => [f.id, f]));
    return clone(
      getDb()
        .reposts.filter((r) => byId.has(r.user_id))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((r) => ({ ...r, user: byId.get(r.user_id) })),
    );
  },

  async setInteraction(userId, videoId, type, on) {
    const d = getDb();
    const idx = d.interactions.findIndex((r) => r.user_id === userId && r.video_id === videoId && r.type === type);
    const v = pin(videoId);
    if (on && idx === -1) {
      d.interactions.push({ user_id: userId, video_id: videoId, type, weight: WEIGHTS[type], created_at: iso() });
      if (v) v.score = Math.max(0, (v.score || 0) + WEIGHTS[type]);
    } else if (!on && idx !== -1) {
      d.interactions.splice(idx, 1);
      if (v) v.score = Math.max(0, (v.score || 0) - WEIGHTS[type]);
    }
    save();
  },

  async setIss(userId, videoId, on) {
    const d = getDb();
    const idx = d.reposts.findIndex((r) => r.user_id === userId && r.video_id === videoId);
    if (on && idx === -1) d.reposts.push({ user_id: userId, video_id: videoId, caption: null, created_at: iso() });
    if (!on && idx !== -1) d.reposts.splice(idx, 1);
    await this.setInteraction(userId, videoId, 'iss', on); // mirrors the SQL trigger
  },

  async setSecore(userId, target, on) {
    const d = getDb();
    const match = (r) =>
      r.follower_id === userId &&
      (target.userId ? r.target_user_id === target.userId : r.creator_key === target.creatorKey);
    const idx = d.secores.findIndex(match);
    if (on && idx === -1)
      d.secores.push({
        follower_id: userId,
        target_user_id: target.userId || null,
        creator_key: target.userId ? null : target.creatorKey,
        created_at: iso(),
      });
    if (!on && idx !== -1) d.secores.splice(idx, 1);
    save();
  },

  async listComments(videoId) {
    return clone(
      getDb()
        .comments.filter((c) => c.video_id === videoId)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((c) => ({ ...c, user: profileById(c.user_id) })),
    );
  },

  async addComment(userId, videoId, body) {
    const d = getDb();
    const c = { id: d.nextCommentId++, user_id: userId, video_id: videoId, body: body.trim(), created_at: iso() };
    d.comments.push(c);
    const v = pin(videoId);
    if (v) v.comment_count = (v.comment_count || 0) + 1;
    save();
    return clone({ ...c, user: profileById(userId) });
  },

  async deleteComment(id) {
    const d = getDb();
    const idx = d.comments.findIndex((c) => c.id === id);
    if (idx === -1) return;
    const [c] = d.comments.splice(idx, 1);
    const v = d.videos.find((x) => x.id === c.video_id);
    if (v) v.comment_count = Math.max(0, (v.comment_count || 1) - 1);
    save();
  },

  subscribeComments() {
    return () => {}; // single device — nothing to listen to
  },

  async getProfile({ id, username }) {
    const p = getDb().profiles.find((x) => (id ? x.id === id : x.username === username));
    return p ? clone(p) : null;
  },

  async updateProfile(userId, patch) {
    const d = getDb();
    if (patch.username && d.profiles.some((p) => p.username === patch.username && p.id !== userId)) {
      throw new Error('That username is taken');
    }
    const p = profileById(userId);
    Object.assign(p, patch);
    save();
    return clone(p);
  },

  async getUserReposts(userId) {
    await ensureCatalog();
    return clone(
      getDb()
        .reposts.filter((r) => r.user_id === userId)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((r) => ({ created_at: r.created_at, caption: r.caption, video: findVideo(r.video_id) }))
        .filter((r) => r.video),
    );
  },

  async getSocial(userId) {
    const s = getDb().secores;
    const outRows = s.filter((r) => r.follower_id === userId);
    const secoring = outRows.filter((r) => r.target_user_id).map((r) => profileById(r.target_user_id)).filter(Boolean);
    const creators = outRows.filter((r) => r.creator_key).map((r) => r.creator_key);
    const secoredBy = s.filter((r) => r.target_user_id === userId).map((r) => profileById(r.follower_id)).filter(Boolean);
    const backIds = new Set(secoredBy.map((p) => p.id));
    return clone({ secoring, secoredBy, creators, friends: secoring.filter((p) => backIds.has(p.id)) });
  },

  async suggestUsers(userId, exclude = new Set()) {
    return clone(getDb().profiles.filter((p) => p.id !== userId && !p.is_guest && !exclude.has(p.id)).slice(0, 12));
  },

  async searchUsers(q) {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return clone(
      getDb().profiles.filter((p) => p.username.includes(t) || (p.display_name || '').toLowerCase().includes(t)),
    );
  },
};
