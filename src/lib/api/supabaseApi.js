/**
 * Supabase backend — same interface as localApi.js.
 * All writes are protected by the RLS policies in supabase/schema.sql.
 */
import { supabase } from '../supabase.js';
import { loadCatalog } from '../catalog.js';

const PROFILE_COLS = 'id, username, display_name, avatar_url, bio, is_guest, created_at';

const ok = ({ data, error }) => {
  if (error) throw error;
  return data;
};
// Unique-violation on insert means "already there" — that's fine for toggles.
const okOrDuplicate = ({ data, error }) => {
  if (error && error.code !== '23505') throw error;
  return data;
};

export const supabaseApi = {
  mode: 'supabase',

  /**
   * Pushes the latest catalog.json into the shared videos table (at most once per
   * catalog build, for everyone: the server ignores builds it has already seen).
   */
  async syncCatalog() {
    const { generated_at, videos } = await loadCatalog();
    if (!generated_at || !videos.length) return 0;
    const seen = ok(await supabase.rpc('catalog_version'));
    if (seen && new Date(seen) >= new Date(generated_at)) return 0;
    const rows = videos.map(({ platform, format, video_id, title, creator, tags, views, created_at }) => ({
      platform, format, video_id, title, creator, tags, views, created_at,
    }));
    return ok(await supabase.rpc('sync_catalog', { generated_at, rows }));
  },

  async loadVideos() {
    try {
      await this.syncCatalog();
    } catch (err) {
      console.warn('Catalog sync skipped:', err.message);
    }
    return ok(await supabase.from('videos').select('*').order('created_at', { ascending: false }).limit(2500));
  },

  async getVideo(id) {
    return ok(await supabase.from('videos').select('*').eq('id', id).maybeSingle());
  },

  async loadMine(uid) {
    const rows = ok(
      await supabase
        .from('interactions')
        .select('video_id, type, created_at')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(3000),
    );
    const mine = { plus: new Set(), save: new Set(), iss: new Set(), view: new Set(), at: {} };
    for (const r of rows) {
      mine[r.type]?.add(r.video_id);
      mine.at[`${r.type}:${r.video_id}`] = r.created_at;
    }
    return mine;
  },

  async loadAffinity() {
    const rows = ok(await supabase.rpc('get_affinity'));
    const tags = {};
    const creators = {};
    for (const r of rows || []) (r.kind === 'tag' ? tags : creators)[r.key] = Number(r.weight);
    return { tags, creators };
  },

  async loadSecores(uid) {
    const rows = ok(await supabase.from('secores').select('creator_key, target_user_id').eq('follower_id', uid));
    return {
      creators: new Set(rows.filter((r) => r.creator_key).map((r) => r.creator_key)),
      users: new Set(rows.filter((r) => r.target_user_id).map((r) => r.target_user_id)),
    };
  },

  async loadFriends(uid) {
    const links = ok(await supabase.from('friends').select('friend_id, since').eq('user_id', uid));
    if (!links.length) return [];
    const profiles = ok(await supabase.from('profiles').select(PROFILE_COLS).in('id', links.map((l) => l.friend_id)));
    const since = Object.fromEntries(links.map((l) => [l.friend_id, l.since]));
    return profiles.map((p) => ({ ...p, since: since[p.id] }));
  },

  async loadFriendReposts(friends) {
    if (!friends.length) return [];
    const byId = new Map(friends.map((f) => [f.id, f]));
    const rows = ok(
      await supabase
        .from('reposts_iss')
        .select('video_id, user_id, caption, created_at')
        .in('user_id', [...byId.keys()])
        .order('created_at', { ascending: false })
        .limit(400),
    );
    return rows.map((r) => ({ ...r, user: byId.get(r.user_id) }));
  },

  async setInteraction(uid, videoId, type, on) {
    if (on) okOrDuplicate(await supabase.from('interactions').insert({ user_id: uid, video_id: videoId, type }));
    else ok(await supabase.from('interactions').delete().match({ user_id: uid, video_id: videoId, type }));
  },

  async setIss(uid, videoId, on) {
    // The reposts_sync_interaction trigger mirrors this into interactions (type 'iss', +5).
    if (on) okOrDuplicate(await supabase.from('reposts_iss').insert({ user_id: uid, video_id: videoId }));
    else ok(await supabase.from('reposts_iss').delete().match({ user_id: uid, video_id: videoId }));
  },

  async setSecore(uid, target, on) {
    const row = target.userId
      ? { follower_id: uid, target_user_id: target.userId }
      : { follower_id: uid, creator_key: target.creatorKey };
    if (on) okOrDuplicate(await supabase.from('secores').insert(row));
    else ok(await supabase.from('secores').delete().match(row));
  },

  async addVideo(uid, meta) {
    const existing = ok(
      await supabase.from('videos').select('*').eq('platform', meta.platform).eq('video_id', meta.video_id).maybeSingle(),
    );
    if (existing) return { video: existing, existed: true };
    const row = {
      platform: meta.platform,
      format: meta.format,
      video_id: meta.video_id,
      embed_url: meta.embed_url,
      source_url: meta.source_url ?? null,
      title: meta.title ?? '',
      creator: meta.creator ?? '',
      thumbnail_url: meta.thumbnail_url ?? null,
      tags: meta.tags ?? [],
      added_by: uid,
    };
    const { data, error } = await supabase.from('videos').insert(row).select('*').single();
    if (error?.code === '23505') {
      const again = ok(
        await supabase.from('videos').select('*').eq('platform', meta.platform).eq('video_id', meta.video_id).single(),
      );
      return { video: again, existed: true };
    }
    if (error) throw error;
    return { video: data, existed: false };
  },

  async listComments(videoId) {
    const rows = ok(
      await supabase
        .from('comments')
        .select(`id, video_id, body, created_at, user:profiles(${PROFILE_COLS})`)
        .eq('video_id', videoId)
        .order('created_at', { ascending: false })
        .limit(200),
    );
    return rows;
  },

  async addComment(uid, videoId, body) {
    return ok(
      await supabase
        .from('comments')
        .insert({ user_id: uid, video_id: videoId, body: body.trim() })
        .select(`id, video_id, body, created_at, user:profiles(${PROFILE_COLS})`)
        .single(),
    );
  },

  async deleteComment(id) {
    ok(await supabase.from('comments').delete().eq('id', id));
  },

  subscribeComments(videoId, { onInsert, onDelete }) {
    const channel = supabase
      .channel(`comments:${videoId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'comments', filter: `video_id=eq.${videoId}` },
        async ({ new: row }) => {
          const user = ok(await supabase.from('profiles').select(PROFILE_COLS).eq('id', row.user_id).maybeSingle());
          onInsert?.({ ...row, user });
        },
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'comments' }, ({ old }) =>
        onDelete?.(old.id),
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  },

  async getProfile({ id, username }) {
    const q = supabase.from('profiles').select(PROFILE_COLS);
    return ok(await (id ? q.eq('id', id) : q.eq('username', username)).maybeSingle());
  },

  async updateProfile(uid, patch) {
    return ok(await supabase.from('profiles').update(patch).eq('id', uid).select(PROFILE_COLS).single());
  },

  async getUserReposts(userId) {
    const rows = ok(
      await supabase
        .from('reposts_iss')
        .select('created_at, caption, video:videos(*)')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(200),
    );
    return rows.filter((r) => r.video);
  },

  async getSocial(userId) {
    const [out, inc] = await Promise.all([
      supabase
        .from('secores')
        .select(`creator_key, created_at, target:profiles!secores_target_user_id_fkey(${PROFILE_COLS})`)
        .eq('follower_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('secores')
        .select(`created_at, follower:profiles!secores_follower_id_fkey(${PROFILE_COLS})`)
        .eq('target_user_id', userId)
        .order('created_at', { ascending: false }),
    ]);
    const outRows = ok(out);
    const inRows = ok(inc);
    const secoring = outRows.filter((r) => r.target).map((r) => r.target);
    const creators = outRows.filter((r) => r.creator_key).map((r) => r.creator_key);
    const secoredBy = inRows.filter((r) => r.follower).map((r) => r.follower);
    const backIds = new Set(secoredBy.map((p) => p.id));
    return { secoring, secoredBy, creators, friends: secoring.filter((p) => backIds.has(p.id)) };
  },

  async suggestUsers(uid, exclude = new Set()) {
    const rows = ok(
      await supabase
        .from('profiles')
        .select(PROFILE_COLS)
        .neq('id', uid)
        .eq('is_guest', false)
        .order('created_at', { ascending: false })
        .limit(40),
    );
    return rows.filter((p) => !exclude.has(p.id)).slice(0, 12);
  },

  async searchUsers(q) {
    const term = q.replace(/[%_,()]/g, '').trim();
    if (!term) return [];
    return ok(
      await supabase
        .from('profiles')
        .select(PROFILE_COLS)
        .or(`username.ilike.%${term}%,display_name.ilike.%${term}%`)
        .limit(20),
    );
  },

  async resolveMetadata(url) {
    const { data, error } = await supabase.functions.invoke('video-metadata', { body: { url } });
    if (error) {
      // FunctionsHttpError carries the JSON body in error.context
      let msg = error.message;
      try {
        msg = (await error.context?.json?.())?.error || msg;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    if (data?.error) throw new Error(data.error);
    return data;
  },
};
