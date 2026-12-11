import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useUI } from './UIContext.jsx';
import { getApi } from '../lib/api/index.js';
import { WEIGHTS, buildAffinity, bumpAffinity, rankForYou } from '../lib/ranking.js';
import { creatorKey } from '../lib/platforms.js';
import { allowedBy, loadSources, normalizeSources, storeSources } from '../lib/sources.js';
import { pickTopic, wordCounts } from '../lib/topics.js';
import { live as liveSearch, liveEnabled } from '../lib/liveApi.js';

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

// Going to find more of your topic: once per topic every few hours, and not too often overall
const DUG_KEY = 'spectax:dug';
const DIG_TOPIC_MS = 6 * 60 * 60 * 1000;
const DIG_GAP_MS = 2 * 60 * 1000;
function loadDug() {
  try {
    const d = JSON.parse(localStorage.getItem(DUG_KEY) || '{}');
    return d && typeof d === 'object' ? d : {};
  } catch {
    return {};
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
  const [sources, setSources] = useState(loadSources); // "Choose": TikTok / Shorts / YouTube / Twitch on or off
  const sessionSeed = useRef(Math.floor(Math.random() * 1e9));

  // Latest state for async callbacks
  const live = useRef({});
  live.current = { mine, secores, videos, sources };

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
        const prefs = api.loadPrefs ? await api.loadPrefs().catch(() => null) : null;
        if (cancelled) return;
        if (prefs?.sources) {
          const next = normalizeSources(prefs.sources);
          setSources(next);
          storeSources(next);
        }
        setVideos(vids);
        setMine(m);
        setSecores(s);
        setAffinity(aff);
        // Friends load alongside: the first video doesn't wait for them
        loadSocial()
          .then((f) => !cancelled && f?.length && setTasteVersion((x) => x + 1))
          .catch((err) => err?.status !== 401 && console.warn('friends', err));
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
  const videosById = useMemo(() => new Map(videos.map((v) => [v.id, v])), [videos]); // everything, for links and Saved
  const allowed = useMemo(() => allowedBy(sources), [sources]);
  const shown = useMemo(() => videos.filter(allowed), [videos, allowed]); // what "Choose" lets through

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
  // The pool for each format, kept as the same list until the catalog or your hidden
  // creators change (the ranking reuses its pool-wide numbers while it's the same list)
  const pools = useMemo(() => {
    const cache = new Map();
    return (format) => {
      if (!cache.has(format)) {
        cache.set(format, shown.filter((v) => (format === 'all' || v.format === format) && !hiddenCreators.has(creatorKey(v.creator))));
      }
      return cache.get(format);
    };
  }, [shown, hiddenCreators]);

  const buildFeed = useCallback(
    ({ format = 'short', limit = 20, exclude = new Set(), seedOffset = 0, recent = [] } = {}) =>
      rankForYou({
        videos: pools(format),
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
    [pools, affinity, secores.creators, friendReposts, mine.view, engaged],
  );

  /** "Choose": turn one source on or off. At least one always stays on. */
  const setSource = useCallback(
    (id, on) => {
      if (sources[id] === on) return;
      const next = { ...sources, [id]: on };
      if (!Object.values(next).some(Boolean)) {
        toast('Keep at least one on', { tone: 'error' });
        return;
      }
      setSources(next);
      storeSources(next);
      setTasteVersion((x) => x + 1);
      api.savePrefs?.({ sources: next }).catch(() => {
        /* saved on this device; the account copy catches up next time */
      });
    },
    [sources, api, toast],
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

  // ── Topic digging ───────────────────────────────────────
  // After a couple of Plus / Save / Iss on the same kind of thing (3D printing,
  // planes, Sonic…), go and find more of it: YouTube videos and Shorts, and
  // TikToks from accounts about it. They join the catalog, and the algorithm
  // (which now leans that way) brings them up in the feed.
  const lastDig = useRef(0);
  const engagedCount = engaged.size;
  useEffect(() => {
    if (!ready || !liveEnabled || engagedCount < 2) return undefined;
    const t = setTimeout(async () => {
      if (Date.now() - lastDig.current < DIG_GAP_MS) return;
      const { mine: m, videos: all } = live.current;
      const byId = new Map(all.map((v) => [v.id, v]));
      const recentIds = ['plus', 'save', 'iss']
        // (no date yet = tapped this session = newest)
        .flatMap((type) => [...m[type]].map((id) => ({ id, at: m.at?.[`${type}:${id}`] || '9999' })))
        .sort((a, b) => String(b.at).localeCompare(String(a.at)));
      const seen = new Set();
      const recent = [];
      for (const { id } of recentIds) {
        const v = byId.get(id);
        if (v && !seen.has(id) && seen.add(id)) recent.push(v);
      }
      const dug = loadDug();
      const skip = new Set(Object.keys(dug).filter((k) => Date.now() - dug[k] < DIG_TOPIC_MS));
      const topic = pickTopic(recent, { df: wordCounts(all), n: all.length, skip });
      if (!topic) return;
      lastDig.current = Date.now();
      try {
        localStorage.setItem(DUG_KEY, JSON.stringify({ ...dug, [topic.key]: Date.now() }));
      } catch {
        /* private mode */
      }
      const src = live.current.sources;
      const asks = [
        src.youtube && liveSearch.search(topic.query),
        src.shorts && liveSearch.search(topic.query, { type: 'shorts' }),
        src.tiktok && liveSearch.accounts(topic.query),
      ].filter(Boolean);
      const got = await Promise.allSettled(asks);
      const rows = got.flatMap((r) => (r.status === 'fulfilled' ? r.value.videos : [])).filter(allowedBy(src));
      if (!rows.length) return;
      try {
        const { added } = await importVideos(rows);
        if (added > 0) {
          setTasteVersion((x) => x + 1);
          toast(`Finding you more “${topic.query}”`);
        }
      } catch {
        /* best effort */
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [ready, engagedCount, importVideos, toast]);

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
      videos: shown,
      allVideos: videos,
      videosById,
      sources,
      setSource,
      allowed,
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
      api, uid, ready, shown, videos, videosById, sources, setSource, allowed, mine, engaged, affinity, secores, friends, friendReposts,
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
