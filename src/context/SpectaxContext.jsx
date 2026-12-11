import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useUI } from './UIContext.jsx';
import { getApi } from '../lib/api/index.js';
import { WEIGHTS, buildAffinity, bumpAffinity, rankForYou } from '../lib/ranking.js';
import { creatorKey } from '../lib/platforms.js';

/**
 * The Spectax store: catalogue, the user's taste signals, social graph,
 * and optimistic actions for Plus (+), Save (×), Iss (=) and Secore.
 */
const SpectaxContext = createContext(null);

const emptyMine = () => ({ plus: new Set(), save: new Set(), iss: new Set(), view: new Set(), at: {} });
const emptySecores = () => ({ creators: new Set(), users: new Set() });

function withSet(obj, key, id, on) {
  const next = new Set(obj[key]);
  on ? next.add(id) : next.delete(id);
  return { ...obj, [key]: next };
}

const HIDDEN_KEY = 'spectax:hidden-creators';
function loadHidden() {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

const ACTION_COPY = {
  plus: ['Plus’d — more like this', 'Removed Plus'],
  save: ['Saved to your collection', 'Removed from Saved'],
  iss: ['Iss’d to your profile & Friends', 'Iss removed'],
};

export function SpectaxProvider({ children }) {
  const { status, mode, user } = useAuth();
  const { toast } = useUI();
  const api = useMemo(() => getApi(mode), [mode]);
  const uid = user?.id;

  const [ready, setReady] = useState(false);
  const [videos, setVideos] = useState([]);
  const [mine, setMine] = useState(emptyMine);
  const [affinity, setAffinity] = useState({ tags: {}, creators: {} });
  const [secores, setSecores] = useState(emptySecores);
  const [friends, setFriends] = useState([]);
  const [friendReposts, setFriendReposts] = useState([]);
  const [tasteVersion, setTasteVersion] = useState(0); // bumps when the algorithm should re-rank
  const [hiddenCreators, setHiddenCreators] = useState(loadHidden);
  const sessionSeed = useRef(Math.floor(Math.random() * 1e9));

  // Latest state for async callbacks
  const live = useRef({});
  live.current = { mine, secores, videos };

  // ── Load everything for the signed-in user ──────────────
  const loadSocial = useCallback(async () => {
    if (!uid) return;
    const f = await api.loadFriends(uid);
    setFriends(f);
    const reposts = await api.loadFriendReposts(f);
    // Videos your Friends reposted that this device hasn't got yet
    const have = new Set(live.current.videos.map((v) => v.id));
    const missing = [...new Set(reposts.map((r) => r.video_id))].filter((id) => !have.has(id));
    if (missing.length) {
      const got = (await Promise.all(missing.map((id) => api.getVideo(id).catch(() => null)))).filter(Boolean);
      if (got.length)
        setVideos((vs) => {
          const ids = new Set(vs.map((v) => v.id));
          return [...vs, ...got.filter((v) => !ids.has(v.id))];
        });
    }
    setFriendReposts(reposts);
    return f;
  }, [api, uid]);

  useEffect(() => {
    if (status !== 'ready' || !uid) {
      setReady(false);
      setMine(emptyMine());
      setSecores(emptySecores());
      setAffinity({ tags: {}, creators: {} });
      setFriends([]);
      setFriendReposts([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [vids, m, s] = await Promise.all([api.loadVideos(), api.loadMine(uid), api.loadSecores(uid)]);
        let aff;
        try {
          aff = await api.loadAffinity(uid);
        } catch {
          // RPC missing? Rebuild from the interactions we already have.
          const byId = new Map(vids.map((v) => [v.id, v]));
          const list = ['view', 'plus', 'save', 'iss'].flatMap((type) => [...m[type]].map((video_id) => ({ video_id, type })));
          aff = buildAffinity(list, byId);
        }
        if (cancelled) return;
        setVideos(vids);
        setMine(m);
        setSecores(s);
        setAffinity(aff);
        await loadSocial();
      } catch (err) {
        if (err?.status === 401) return; // signed out on this device: the opening page takes over
        console.error(err);
        toast(`Couldn’t load Spectax: ${err.message}`, { tone: 'error', ms: 5000 });
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, uid, api, loadSocial, toast]);

  // The rest of the catalog arrives after the first screen (thousands more videos)
  useEffect(() => {
    if (!ready || !api.loadMoreVideos) return undefined;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const more = await api.loadMoreVideos();
        if (cancelled || !more.length) return;
        setVideos((vs) => {
          const have = new Set(vs.map((v) => v.id));
          return [...vs, ...more.filter((v) => !have.has(v.id))];
        });
      } catch {
        /* the first part is enough to keep going */
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [ready, api]);

  // ── Derived ─────────────────────────────────────────────
  const videosById = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]);

  const friendRepostMap = useMemo(() => {
    const map = new Map();
    for (const r of friendReposts) {
      const list = map.get(r.video_id) || [];
      if (r.user && !list.some((u) => u.id === r.user.id)) list.push(r.user);
      map.set(r.video_id, list);
    }
    return map;
  }, [friendReposts]);

  const engaged = useMemo(() => new Set([...mine.plus, ...mine.save, ...mine.iss]), [mine]);

  /** Ranked For You queue for a format ('short' | 'long' | 'all'), minus creators you hid. */
  const buildFeed = useCallback(
    ({ format = 'short', limit = 20, exclude = new Set(), seedOffset = 0, recent = [] } = {}) =>
      rankForYou({
        videos: videos.filter(
          (v) => (format === 'all' || v.format === format) && !hiddenCreators.has(creatorKey(v.creator)),
        ),
        affinity,
        secoredCreators: secores.creators,
        friendReposts,
        seen: mine.view,
        engaged,
        exclude,
        limit,
        seed: sessionSeed.current + seedOffset,
        recent,
      }),
    [videos, affinity, secores.creators, friendReposts, mine.view, engaged, hiddenCreators],
  );

  /** "Not interested": keeps a creator out of your feeds (remembered on this device). */
  const hideCreator = useCallback(
    (creator, hide = true) => {
      const key = creatorKey(creator);
      if (!key) return;
      setHiddenCreators((prev) => {
        const next = new Set(prev);
        hide ? next.add(key) : next.delete(key);
        try {
          localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next]));
        } catch {
          /* private mode */
        }
        return next;
      });
      setTasteVersion((x) => x + 1);
      toast(hide ? `You won’t see ${creator} any more` : `${creator} is back in your feed`);
    },
    [toast],
  );

  // ── Actions ─────────────────────────────────────────────
  const toggle = useCallback(
    async (video, type) => {
      if (!uid) return;
      const on = !live.current.mine[type].has(video.id);
      const w = WEIGHTS[type];
      const apply = (sign) => {
        setMine((m) => withSet(m, type, video.id, sign > 0 ? on : !on));
        setAffinity((a) => bumpAffinity(a, video, (on ? w : -w) * sign));
        setVideos((vs) =>
          vs.map((v) => (v.id === video.id ? { ...v, score: Math.max(0, (v.score || 0) + (on ? w : -w) * sign) } : v)),
        );
      };
      apply(1);
      setTasteVersion((x) => x + 1);
      toast(ACTION_COPY[type][on ? 0 : 1]);
      try {
        if (type === 'iss') await api.setIss(uid, video.id, on);
        else await api.setInteraction(uid, video.id, type, on);
      } catch (err) {
        apply(-1);
        toast(`Couldn’t update: ${err.message}`, { tone: 'error' });
      }
    },
    [api, uid, toast],
  );

  /** Watching > 5 s = +1 tag affinity (once per video). */
  const trackView = useCallback(
    async (video) => {
      if (!uid || live.current.mine.view.has(video.id)) return;
      setMine((m) => withSet(m, 'view', video.id, true));
      setAffinity((a) => bumpAffinity(a, video, WEIGHTS.view));
      try {
        await api.setInteraction(uid, video.id, 'view', true);
      } catch {
        /* views are best-effort */
      }
    },
    [api, uid],
  );

  const toggleSecoreCreator = useCallback(
    async (creator) => {
      const key = creatorKey(creator);
      if (!uid || !key) return;
      const on = !live.current.secores.creators.has(key);
      setSecores((s) => withSet(s, 'creators', key, on));
      setTasteVersion((x) => x + 1);
      toast(on ? `Secored ${creator} — you’ll see more of them` : `Un-Secored ${creator}`);
      try {
        await api.setSecore(uid, { creatorKey: key }, on);
      } catch (err) {
        setSecores((s) => withSet(s, 'creators', key, !on));
        toast(`Couldn’t update: ${err.message}`, { tone: 'error' });
      }
    },
    [api, uid, toast],
  );

  const toggleSecoreUser = useCallback(
    async (profile) => {
      if (!uid || !profile?.id || profile.id === uid) return;
      const on = !live.current.secores.users.has(profile.id);
      setSecores((s) => withSet(s, 'users', profile.id, on));
      try {
        await api.setSecore(uid, { userId: profile.id }, on);
        const f = await loadSocial();
        const nowFriend = f?.some((x) => x.id === profile.id);
        toast(
          on
            ? nowFriend
              ? `You and @${profile.username} are now Friends`
              : `Secored @${profile.username}`
            : `Un-Secored @${profile.username}`,
        );
        setTasteVersion((x) => x + 1);
      } catch (err) {
        setSecores((s) => withSet(s, 'users', profile.id, !on));
        toast(`Couldn’t update: ${err.message}`, { tone: 'error' });
      }
    },
    [api, uid, loadSocial, toast],
  );

  /** Fetches a video not in the local catalogue (deep links). */
  const fetchVideo = useCallback(
    async (id) => {
      const v = await api.getVideo(id);
      if (v) setVideos((vs) => (vs.some((x) => x.id === v.id) ? vs : [v, ...vs]));
      return v;
    },
    [api],
  );

  /**
   * Adds videos from live search / channel pages to the catalog and the feed.
   * → { all: the rows with their Spectax ids (so results link to /watch/:id), added: how many are new }
   */
  const importVideos = useCallback(
    async (rows) => {
      if (!rows?.length || !api.importVideos) return { all: [], added: 0 };
      const { all, added } = await api.importVideos(rows);
      if (added.length || all.some((r) => r.channel_id)) {
        const byId = new Map(all.map((r) => [r.id, r]));
        setVideos((vs) => {
          const have = new Set(vs.map((v) => v.id));
          const merged = vs.map((v) => {
            const r = byId.get(v.id);
            return r && !v.channel_id && r.channel_id ? { ...v, channel_id: r.channel_id } : v;
          });
          return [...merged, ...added.filter((v) => !have.has(v.id))];
        });
      }
      return { all, added: added.length };
    },
    [api],
  );

  const bumpCommentCount = useCallback((videoId, delta) => {
    setVideos((vs) =>
      vs.map((v) => (v.id === videoId ? { ...v, comment_count: Math.max(0, (v.comment_count || 0) + delta) } : v)),
    );
  }, []);

  const value = useMemo(
    () => ({
      api,
      uid,
      ready,
      videos,
      videosById,
      mine,
      engaged,
      affinity,
      secores,
      friends,
      friendReposts,
      friendRepostMap,
      tasteVersion,
      buildFeed,
      toggle,
      trackView,
      toggleSecoreCreator,
      toggleSecoreUser,
      fetchVideo,
      importVideos,
      hiddenCreators,
      hideCreator,
      reloadSocial: loadSocial,
      bumpCommentCount,
    }),
    [
      api, uid, ready, videos, videosById, mine, engaged, affinity, secores, friends, friendReposts,
      friendRepostMap, tasteVersion, buildFeed, toggle, trackView, toggleSecoreCreator, toggleSecoreUser,
      fetchVideo, importVideos, hiddenCreators, hideCreator, loadSocial, bumpCommentCount,
    ],
  );

  return <SpectaxContext.Provider value={value}>{children}</SpectaxContext.Provider>;
}

export function useSpectax() {
  const ctx = useContext(SpectaxContext);
  if (!ctx) throw new Error('useSpectax must be used inside <SpectaxProvider>');
  return ctx;
}
