/**
 * On-device backend (localStorage) — identical interface to supabaseApi.js.
 * Powers Demo Mode (no Supabase keys yet) and the offline Guest fallback,
 * seeded with the 15 starter videos plus a few demo Spectax users.
 */
import { STARTER_VIDEOS, DEMO_USERS, DEMO_REPOSTS, DEMO_COMMENTS } from '../seed.js';
import { WEIGHTS, buildAffinity } from '../ranking.js';

const KEY = 'spectax:db:v1';
const HOUR = 36e5;

const uid = (p) => `${p}-${Math.random().toString(36).slice(2, 10)}`;
const iso = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString();
const clone = (x) => structuredClone(x);

let db = null;

function seed() {
  const videos = STARTER_VIDEOS.map((v, i) => ({
    ...v,
    id: `seed-${String(i + 1).padStart(2, '0')}`,
    comment_count: 0,
    added_by: null,
    created_at: iso(i * HOUR),
  }));
  const byVid = Object.fromEntries(videos.map((v) => [v.video_id, v.id]));

  const profiles = DEMO_USERS.map((u, i) => ({ ...u, bio: null, is_guest: false, created_at: iso((i + 3) * 24 * HOUR) }));
  const secores = [
    // maya ↔ leo are friends; juno follows maya; kai follows the Blender creator
    { follower_id: 'demo-maya', target_user_id: 'demo-leo', creator_key: null, created_at: iso(48 * HOUR) },
    { follower_id: 'demo-leo', target_user_id: 'demo-maya', creator_key: null, created_at: iso(47 * HOUR) },
    { follower_id: 'demo-juno', target_user_id: 'demo-maya', creator_key: null, created_at: iso(40 * HOUR) },
    { follower_id: 'demo-kai', target_user_id: null, creator_key: 'blender', created_at: iso(30 * HOUR) },
  ];
  const reposts = [];
  for (const [user_id, list] of Object.entries(DEMO_REPOSTS)) {
    list.forEach((vid, i) => {
      if (byVid[vid]) reposts.push({ user_id, video_id: byVid[vid], caption: null, created_at: iso((i + 1) * 5 * HOUR) });
    });
  }
  const comments = DEMO_COMMENTS.filter(([, vid]) => byVid[vid]).map(([user_id, vid, body], i) => ({
    id: i + 1,
    user_id,
    video_id: byVid[vid],
    body,
    created_at: iso((i + 1) * 3 * HOUR),
  }));
  for (const c of comments) videos.find((v) => v.id === c.video_id).comment_count++;

  return { version: 1, nextCommentId: comments.length + 1, profiles, videos, interactions: [], secores, reposts, comments };
}

function getDb() {
  if (db) return db;
  try {
    db = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    db = null;
  }
  if (!db?.version) {
    db = seed();
    save();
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

const profileById = (id) => getDb().profiles.find((p) => p.id === id) || null;
const bumpScore = (videoId, delta) => {
  const v = getDb().videos.find((x) => x.id === videoId);
  if (v) v.score = Math.max(0, (v.score || 0) + delta);
};

/** Creates (or returns) the on-device user and wires the demo social graph around them. */
export function ensureLocalUser({ id, username } = {}) {
  const d = getDb();
  let me = id && profileById(id);
  if (me) return clone(me);
  const base = (username || 'guest').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 18) || 'guest';
  let name = base === 'guest' ? `guest_${Math.random().toString(36).slice(2, 7)}` : base;
  while (d.profiles.some((p) => p.username === name)) name = `${base}_${Math.random().toString(36).slice(2, 6)}`;
  me = { id: id || uid('local'), username: name, display_name: username || 'Guest', avatar_url: null, bio: null, is_guest: !username, created_at: iso() };
  d.profiles.push(me);
  // Maya is already your Friend (mutual Secore); Leo Secores you — Secore back to become Friends.
  d.secores.push(
    { follower_id: me.id, target_user_id: 'demo-maya', creator_key: null, created_at: iso(HOUR) },
    { follower_id: 'demo-maya', target_user_id: me.id, creator_key: null, created_at: iso(HOUR) },
    { follower_id: 'demo-leo', target_user_id: me.id, creator_key: null, created_at: iso(2 * HOUR) },
  );
  save();
  return clone(me);
}

export function resetLocalDb() {
  db = seed();
  save();
}

const delay = (v) => Promise.resolve(clone(v));

export const localApi = {
  mode: 'local',

  loadVideos() {
    return delay([...getDb().videos].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
  },

  getVideo(id) {
    return delay(getDb().videos.find((v) => v.id === id) || null);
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
    const d = getDb();
    const byId = new Map(d.videos.map((v) => [v.id, v]));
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
    const out = s.filter((r) => r.follower_id === userId && r.target_user_id);
    return out
      .map((a) => {
        const b = s.find((r) => r.follower_id === a.target_user_id && r.target_user_id === userId);
        if (!b) return null;
        const p = profileById(a.target_user_id);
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
    if (on && idx === -1) {
      d.interactions.push({ user_id: userId, video_id: videoId, type, weight: WEIGHTS[type], created_at: iso() });
      bumpScore(videoId, WEIGHTS[type]);
    } else if (!on && idx !== -1) {
      d.interactions.splice(idx, 1);
      bumpScore(videoId, -WEIGHTS[type]);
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

  async addVideo(userId, meta) {
    const d = getDb();
    const existing = d.videos.find((v) => v.platform === meta.platform && v.video_id === meta.video_id);
    if (existing) return { video: clone(existing), existed: true };
    const video = {
      id: uid('v'),
      platform: meta.platform,
      format: meta.format,
      video_id: meta.video_id,
      embed_url: meta.embed_url,
      source_url: meta.source_url ?? null,
      title: meta.title ?? '',
      creator: meta.creator ?? '',
      thumbnail_url: meta.thumbnail_url ?? null,
      tags: meta.tags ?? [],
      score: 0,
      comment_count: 0,
      added_by: userId,
      created_at: iso(),
    };
    d.videos.push(video);
    save();
    return { video: clone(video), existed: false };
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
    const v = d.videos.find((x) => x.id === videoId);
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
    const d = getDb();
    return clone(
      d.reposts
        .filter((r) => r.user_id === userId)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((r) => ({ created_at: r.created_at, caption: r.caption, video: d.videos.find((v) => v.id === r.video_id) }))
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
      getDb().profiles.filter(
        (p) => p.username.includes(t) || (p.display_name || '').toLowerCase().includes(t),
      ),
    );
  },

  resolveMetadata: null, // no Edge Function on-device → lib/metadata.js uses public oEmbed fallbacks
};
