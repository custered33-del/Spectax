/**
 * The one HTTP entry point for Spectax's scraper, shared by the local dev server
 * (server/dev.mjs) and the Cloudflare Worker (server/worker.mjs).
 *
 *   GET ?op=search&q=…                    YouTube + TikTok results for a search
 *   GET ?op=search&q=…&type=shorts        YouTube Shorts only
 *   GET ?op=accounts&q=…                  every account with that name or a close one
 *   GET ?op=more&token=…                  the next page of a search
 *   GET ?op=channel&platform=youtube&id=… UC… id, @handle or a channel's name
 *   GET ?op=channel&platform=tiktok&id=…  TikTok username
 *   GET ?op=related&v=…                   videos YouTube shows next to one
 *   GET ?op=live[&q=…]                    YouTube streams live right now (on a subject)
 *   GET ?op=live&platform=tiktok          TikTok LIVEs on now (from a fixed list of accounts)
 *   GET ?op=x[&user=…]                    recent X posts (a few picked accounts, or one)
 *
 *   POST /u/<action>  {…}                  accounts (server/accounts.mjs): sign in, sync,
 *                                         device links, friends, comments. Token in
 *                                         "Authorization: Bearer …".
 *
 * Every input is checked against a strict pattern, so this can only ever reach
 * fixed YouTube / TikTok pages. Answers are cached for a few minutes and each
 * caller gets a fair share of requests.
 */
import * as scraper from './scraper.mjs';
import { ACTIONS } from './accounts.mjs';

const RX = scraper.RX;
const NAME = /^[^\u0000-\u001f<>]{1,80}$/;
const CACHE_MS = 10 * 60 * 1000;
const LIVE_CACHE_MS = 3 * 60 * 1000; // who's live changes by the minute
const X_CACHE_MS = 20 * 60 * 1000; // X allows few requests per server
const RATE = { windowMs: 60 * 1000, max: 120 }; // one search asks several things (accounts, Shorts, more pages)
const DEFAULT_ORIGINS = ['https://custered33-del.github.io', 'http://localhost:5173', 'http://localhost:4173'];

const cache = new Map(); // key → { at, body }
const hits = new Map(); // ip → [timestamps]

const nodeEnv = () => globalThis.process?.env || {};

export function allowedOrigins(env = nodeEnv()) {
  const list = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length ? list : DEFAULT_ORIGINS;
}

function cors(origin, env) {
  const allowed = allowedOrigins(env);
  const h = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

function limited(ip, now = Date.now()) {
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE.windowMs);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < RATE.windowMs)) hits.delete(k);
  return list.length > RATE.max;
}

/** Checks the query; → { key, run } or { error }. */
export function route(params) {
  const op = params.get('op');
  if (op === 'search') {
    const q = String(params.get('q') || '').trim();
    if (!q || q.length > 100 || !NAME.test(q)) return { error: 'q: 1–100 characters' };
    const type = params.get('type');
    if (type && type !== 'shorts') return { error: 'type: shorts' };
    return { key: `search:${type || 'all'}:${q.toLowerCase()}`, run: () => scraper.search(q, { type }) };
  }
  if (op === 'accounts') {
    const q = String(params.get('q') || '').trim();
    if (!q || q.length > 100 || !NAME.test(q)) return { error: 'q: 1–100 characters' };
    return { key: `accounts:${q.toLowerCase()}`, run: () => scraper.accounts(q) };
  }
  if (op === 'more') {
    const token = String(params.get('token') || '');
    if (!RX.token.test(token)) return { error: 'bad token' };
    return { key: `more:${token}`, run: () => scraper.more(token) };
  }
  if (op === 'channel') {
    const platform = params.get('platform');
    const id = String(params.get('id') || '').trim();
    if (platform === 'tiktok') {
      const user = id.replace(/^@/, '');
      if (!RX.tiktokUser.test(user)) return { error: 'bad TikTok username' };
      return { key: `tt:${user.toLowerCase()}`, run: () => scraper.channel('tiktok', user) };
    }
    if (platform === 'youtube') {
      if (!(RX.channelId.test(id) || RX.handle.test(id) || NAME.test(id))) return { error: 'bad channel' };
      return { key: `yt:${id.toLowerCase()}`, run: () => scraper.channel('youtube', id) };
    }
    return { error: 'platform: youtube or tiktok' };
  }
  if (op === 'related') {
    const v = String(params.get('v') || '');
    if (!RX.videoId.test(v)) return { error: 'bad video id' };
    return { key: `rel:${v}`, run: () => scraper.related(v) };
  }
  if (op === 'live') {
    const platform = params.get('platform') || 'youtube';
    if (platform === 'tiktok') return { key: 'live:tiktok', ttl: LIVE_CACHE_MS, run: () => scraper.tiktokLive() };
    if (platform !== 'youtube') return { error: 'platform: youtube or tiktok' };
    const q = String(params.get('q') || '').trim();
    if (q && (q.length > 100 || !NAME.test(q))) return { error: 'q: 1–100 characters' };
    return { key: `live:yt:${q.toLowerCase()}`, ttl: LIVE_CACHE_MS, run: () => scraper.liveNow(q) };
  }
  if (op === 'x') {
    const user = String(params.get('user') || '').replace(/^@/, '');
    if (user && !/^\w{1,15}$/.test(user)) return { error: 'bad X username' };
    return { key: `x:${user.toLowerCase() || 'mix'}`, ttl: X_CACHE_MS, run: () => scraper.xPosts(user || null) };
  }
  return { error: 'op: search, accounts, more, channel, related, live or x' };
}

/**
 * Platform-neutral handler.
 * @param {{method:string, query:URLSearchParams, origin?:string, ip?:string}} req
 * @returns {Promise<{status:number, headers:object, body:string}>}
 */
export async function handle({ method, query, origin, ip = 'unknown', path = '/', body, token }, env = nodeEnv(), { accounts } = {}) {
  const headers = { ...cors(origin, env), 'Content-Type': 'application/json; charset=utf-8' };
  const reply = (status, obj, extra = {}) => ({ status, headers: { ...headers, ...extra }, body: JSON.stringify(obj) });

  if (method === 'OPTIONS') return { status: 204, headers, body: '' };
  if (origin && !allowedOrigins(env).includes(origin)) return reply(403, { error: 'origin not allowed' });

  // Accounts: POST /u/<action>
  const m = String(path).match(/\/u\/([a-z_]{2,20})$/);
  if (m) {
    if (method !== 'POST') return reply(405, { error: 'POST only' });
    if (!accounts) return reply(503, { error: 'accounts are not set up on this server' });
    if (!ACTIONS.has(m[1])) return reply(404, { error: 'unknown action' });
    // Its own bucket, so searching doesn't hold up syncing
    if (limited(`u:${ip}`)) return reply(429, { error: 'slow down a little' }, { 'Retry-After': '30' });
    if (body && typeof body !== 'object') return reply(400, { error: 'bad body' });
    try {
      const r = await accounts(m[1], body || {}, token || null);
      return reply(r.status, r.body, { 'Cache-Control': 'no-store' });
    } catch (err) {
      return reply(500, { error: 'accounts unavailable', detail: String(err?.message || err).slice(0, 120) });
    }
  }

  if (method !== 'GET') return reply(405, { error: 'GET only' });
  if (query.get('op') === 'ping') return reply(200, { ok: true });

  const r = route(query);
  if (r.error) return reply(400, { error: r.error });

  const now = Date.now();
  const hit = cache.get(r.key);
  const ttl = r.ttl || CACHE_MS;
  const maxAge = `public, max-age=${Math.round(Math.min(ttl, 300000) / 1000)}`;
  if (hit && now - hit.at < ttl) return { status: 200, headers: { ...headers, 'Cache-Control': maxAge }, body: hit.body };
  if (limited(ip, now)) return reply(429, { error: 'slow down a little' }, { 'Retry-After': '30' });

  try {
    const data = await r.run();
    if (!data) return reply(404, { error: 'not found' });
    const body = JSON.stringify(data);
    cache.set(r.key, { at: now, body });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return { status: 200, headers: { ...headers, 'Cache-Control': maxAge }, body };
  } catch (err) {
    return reply(502, { error: 'source unavailable', detail: String(err?.message || err).slice(0, 120) });
  }
}

/** For tests. */
export function _reset() {
  cache.clear();
  hits.clear();
}
