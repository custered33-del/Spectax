/**
 * Spectax accounts backend — same interface as localApi.js / supabaseApi.js.
 *
 * Videos come from the catalog on this device (localApi). Everything that is
 * yours (Plus / Save / Iss / views / Secores, profile, friends, comments) lives
 * on the Spectax server, so it's the same on every device you sign in on. A
 * video you Plus'd on your phone shows up on your TV: its details travel with it.
 */
import { localApi } from './localApi.js';
import { cloud } from '../cloud.js';

const emptyMine = () => ({ plus: new Set(), save: new Set(), iss: new Set(), view: new Set(), at: {} });

let statePromise = null; // one fetch of your library per session (loadVideos + loadMine + loadSecores share it)
const state = () => (statePromise ||= cloud('state').catch((err) => {
  statePromise = null;
  throw err;
}));
// Offline or the server is down: still open the feed, just without your library for now
const stateOrEmpty = () => state().catch(() => ({ videos: [], interactions: [], secores: [] }));

/** Only what a catalog row needs, for videos sent along with a Plus / Save / Iss. */
const slim = (v) =>
  v && {
    platform: v.platform,
    format: v.format,
    video_id: v.video_id,
    title: v.title,
    creator: v.creator,
    channel_id: v.channel_id,
    tags: v.tags,
    views: v.views,
    created_at: v.created_at,
    thumbnail_url: v.platform === 'tiktok' ? v.thumbnail_url : undefined,
  };

export const cloudApi = {
  mode: 'cloud',

  /** Call when the signed-in user changes, so their library is fetched fresh. */
  reset() {
    statePromise = null;
  },

  async loadVideos() {
    const [vids, s] = await Promise.all([localApi.loadVideos(), state().catch(() => null)]);
    if (!s?.videos?.length) return vids;
    // Videos you Plus'd / Saved / Iss'd on another device join this one's catalog
    const { added } = await localApi.importVideos(s.videos);
    return added.length ? [...vids, ...added] : vids;
  },
  loadMoreVideos: () => localApi.loadMoreVideos(),
  importVideos: (rows) => localApi.importVideos(rows),
  getVideo: (id) => localApi.getVideo(id),

  async loadMine() {
    const s = await stateOrEmpty();
    const mine = emptyMine();
    for (const r of s.interactions || []) {
      mine[r.type]?.add(r.video_id);
      mine.at[`${r.type}:${r.video_id}`] = r.created_at;
    }
    return mine;
  },

  /** Settings that follow your account ("Choose"). */
  async loadPrefs() {
    return (await stateOrEmpty()).prefs || {};
  },
  async savePrefs(prefs) {
    const r = await cloud('set_prefs', prefs);
    if (statePromise) statePromise = statePromise.then((st) => ({ ...st, prefs: r.prefs }));
    return r.prefs;
  },

  async loadAffinity() {
    throw new Error('built on the device'); // SpectaxContext rebuilds it from loadMine + the catalog
  },

  async loadSecores() {
    const s = await stateOrEmpty();
    return {
      creators: new Set(s.secores.filter((r) => r.creator_key).map((r) => r.creator_key)),
      users: new Set(s.secores.filter((r) => r.target_user_id).map((r) => r.target_user_id)),
    };
  },

  async loadFriends() {
    return (await cloud('friends')).friends;
  },

  async loadFriendReposts(friends) {
    if (!friends.length) return [];
    const { reposts, videos } = await cloud('friend_reposts');
    if (videos.length) await localApi.importVideos(videos);
    const byId = new Map(friends.map((f) => [f.id, f]));
    return reposts.map((r) => ({ ...r, user: byId.get(r.user_id) })).filter((r) => r.user);
  },

  async setInteraction(uid, videoId, type, on) {
    const video = on && type !== 'view' ? slim(await localApi.getVideo(videoId)) : undefined;
    await cloud('interaction', { video_id: videoId, type, on, video });
  },

  async setIss(uid, videoId, on) {
    await this.setInteraction(uid, videoId, 'iss', on);
  },

  async setSecore(uid, target, on) {
    await cloud('secore', target.userId ? { userId: target.userId, on } : { creatorKey: target.creatorKey, on });
  },

  async listComments(videoId) {
    return (await cloud('comments', { video_id: videoId })).comments;
  },
  async addComment(uid, videoId, body) {
    return (await cloud('add_comment', { video_id: videoId, body })).comment;
  },
  async deleteComment(id) {
    await cloud('delete_comment', { id });
  },
  /** New comments from others, checked every few seconds while the comments are open. */
  subscribeComments(videoId, { onInsert, onDelete }) {
    let known = null;
    let stopped = false;
    const check = async () => {
      try {
        const list = await this.listComments(videoId);
        if (stopped) return;
        const ids = new Set(list.map((c) => c.id));
        if (known) {
          for (const c of list) if (!known.has(c.id)) onInsert?.(c);
          for (const id of known) if (!ids.has(id)) onDelete?.(id);
        }
        known = ids;
      } catch {
        /* try again next time */
      }
    };
    check();
    const t = setInterval(check, 8000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  },

  async getProfile({ id, username }) {
    try {
      return (await cloud('profile', id ? { id } : { username })).profile;
    } catch (err) {
      if (err.status === 404) return null;
      throw err;
    }
  },
  async updateProfile(uid, patch) {
    return (await cloud('update_profile', patch)).profile;
  },
  async getUserReposts(userId) {
    const { reposts } = await cloud('reposts', { user: userId });
    if (reposts.length) await localApi.importVideos(reposts.map((r) => r.video));
    return reposts;
  },
  async getSocial(userId) {
    return cloud('social', { user: userId });
  },
  async suggestUsers(uid, exclude = new Set()) {
    return (await cloud('suggest')).users.filter((p) => p.id !== uid && !exclude.has(p.id)).slice(0, 12);
  },
  async searchUsers(q) {
    return (await cloud('search_users', { q })).users;
  },
};
