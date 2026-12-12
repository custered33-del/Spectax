/**
 * Spectax accounts: sign up / sign in, your Plus / Save / Iss / Secores synced
 * across every device you sign in on, linking a new device (a TV, a computer)
 * with a short code, friends (people who Secore each other) and comments.
 *
 * Storage is plain SQL behind a tiny adapter, so the same code runs inside a
 * Cloudflare Durable Object (SQLite) and in Node's own sqlite for tests and
 * local development.
 *
 *   db = { all(sql, ...args), get(sql, ...args), run(sql, ...args) }
 *   await run(db, action, input, { token, now })  →  { status, body }
 *
 * Passwords: the app stretches the password on the device (PBKDF2, 150 000
 * rounds, salted with the username) and sends only that. The server salts it
 * again and keeps a SHA-256 of the result, so a stolen table still costs the
 * full stretch for every guess. Session tokens are kept only as hashes.
 */

const MAX_VIEWS = 3000; // per user: enough for "already seen" across devices
const LINK_MS = 10 * 60 * 1000; // a link code lasts 10 minutes
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const TYPES = new Set(['plus', 'save', 'iss', 'view']);
const PLATFORMS = new Set(['youtube', 'tiktok', 'twitch']);

const RX = {
  username: /^[a-z0-9_]{3,20}$/,
  pass: /^[0-9a-f]{64}$/,
  token: /^[0-9a-f]{64}$/,
  code: /^[A-Z2-9]{6}$/,
  videoKey: /^(youtube|tiktok|twitch)-[\w:.-]{2,80}$/,
  id: /^u_[0-9a-z]{12}$/,
  creatorKey: /^[\p{L}\p{N}_.@ -]{1,80}$/u,
};

const enc = new TextEncoder();
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomHex(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randomCode() {
  const a = crypto.getRandomValues(new Uint8Array(6));
  return [...a].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
}
const newId = () => `u_${randomHex(6)}`;
const iso = (ms) => new Date(ms).toISOString();
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

// ── Schema ────────────────────────────────────────────────
export function migrate(db) {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, bio TEXT NOT NULL DEFAULT '',
    avatar TEXT, pass TEXT NOT NULL, salt TEXT NOT NULL, created INTEGER NOT NULL)`);
  db.run(`CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL, device TEXT NOT NULL, kind TEXT NOT NULL,
    created INTEGER NOT NULL, seen INTEGER NOT NULL)`);
  db.run('CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)');
  db.run(`CREATE TABLE IF NOT EXISTS links (
    code TEXT PRIMARY KEY, poll TEXT NOT NULL, device TEXT NOT NULL, kind TEXT NOT NULL,
    created INTEGER NOT NULL, user_id TEXT, token TEXT)`);
  db.run('CREATE TABLE IF NOT EXISTS videos (id TEXT PRIMARY KEY, row TEXT NOT NULL)');
  db.run(`CREATE TABLE IF NOT EXISTS interactions (
    user_id TEXT NOT NULL, video_id TEXT NOT NULL, type TEXT NOT NULL, created INTEGER NOT NULL,
    PRIMARY KEY (user_id, video_id, type))`);
  db.run('CREATE INDEX IF NOT EXISTS interactions_type ON interactions(user_id, type, created)');
  db.run(`CREATE TABLE IF NOT EXISTS secores (
    follower TEXT NOT NULL, target TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (follower, target))`);
  db.run('CREATE INDEX IF NOT EXISTS secores_target ON secores(target)');
  db.run(`CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, video_id TEXT NOT NULL, user_id TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL)`);
  db.run('CREATE INDEX IF NOT EXISTS comments_video ON comments(video_id, created)');
  db.run('CREATE TABLE IF NOT EXISTS prefs (user_id TEXT PRIMARY KEY, data TEXT NOT NULL)');
  db.run(`CREATE TABLE IF NOT EXISTS connux (
    user_id TEXT PRIMARY KEY, cid TEXT NOT NULL, handle TEXT NOT NULL, name TEXT NOT NULL, linked INTEGER NOT NULL)`);
}

// ── Connux ────────────────────────────────────────────────
// Your Spectax account can be linked to your Connux account, so your Spectax Friends
// get an "Add on Connux" button. Connux signs a note (Ed25519) saying which Connux
// account said yes inside the Connux tab; this checks it with Connux's public key.
// Only you and your Friends ever see your Connux username.
export const CONNUX_KEY = '3-NFz3TqbvgiLKlsA0TWCraa9RsamPQ-_kYG67OcIlY';
const CONNUX_MS = 15 * 60 * 1000; // a note is good for 15 minutes
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

export async function checkConnuxNote(note, { key = CONNUX_KEY, sid, now = Date.now() }) {
  const parts = String(note || '').split('.');
  if (parts.length !== 2 || !/^[\w-]{20,2000}$/.test(parts[0]) || !/^[\w-]{80,90}$/.test(parts[1])) return null;
  try {
    const k = await crypto.subtle.importKey('raw', unb64u(key), { name: 'Ed25519' }, false, ['verify']);
    if (!(await crypto.subtle.verify({ name: 'Ed25519' }, k, unb64u(parts[1]), enc.encode(parts[0])))) return null;
    const c = JSON.parse(new TextDecoder().decode(unb64u(parts[0])));
    if (c.app !== 'spectax' || c.sid !== sid) return null;
    if (!(c.iat <= now + 60 * 1000 && now - c.iat < CONNUX_MS)) return null;
    if (!/^[a-z0-9]{6,40}$/.test(String(c.cid)) || !/^[a-z0-9_.]{2,32}$/.test(String(c.h))) return null;
    return { cid: String(c.cid), handle: String(c.h), name: str(c.n, 60) || String(c.h) };
  } catch {
    return null;
  }
}
const connuxOf = (db, uid) => {
  const r = db.get('SELECT handle, name FROM connux WHERE user_id = ?', uid);
  return r ? { handle: r.handle, name: r.name } : null;
};
const areFriends = (db, a, b) =>
  !!(db.get('SELECT 1 AS x FROM secores WHERE follower = ? AND target = ?', a, b) && db.get('SELECT 1 AS x FROM secores WHERE follower = ? AND target = ?', b, a));

/** Settings that follow you to every device. Only known keys, only true/false. */
const SOURCE_KEYS = ['tiktok', 'shorts', 'youtube', 'twitch', 'lives', 'x'];
export function cleanPrefs(p) {
  const out = {};
  if (p && typeof p.sources === 'object' && p.sources) {
    const s = {};
    for (const k of SOURCE_KEYS) if (typeof p.sources[k] === 'boolean') s[k] = p.sources[k];
    if (Object.keys(s).length && !SOURCE_KEYS.every((k) => s[k] === false)) out.sources = s; // never all off
  }
  return out;
}
function prefsOf(db, userId) {
  const r = db.get('SELECT data FROM prefs WHERE user_id = ?', userId);
  try {
    return r ? cleanPrefs(JSON.parse(r.data)) : {};
  } catch {
    return {};
  }
}

// ── Shapes ────────────────────────────────────────────────
const profile = (u) =>
  u && { id: u.id, username: u.username, display_name: u.name, avatar_url: u.avatar || null, bio: u.bio || null, is_guest: false, created_at: iso(u.created) };

/** Only the fields a catalog row needs, checked; anything else is dropped. */
export function cleanVideo(v) {
  if (!v || typeof v !== 'object' || !PLATFORMS.has(v.platform)) return null;
  const video_id = str(v.video_id, 80);
  if (!/^[\w:.-]{2,80}$/.test(video_id)) return null;
  const row = {
    platform: v.platform,
    format: v.format === 'long' ? 'long' : 'short',
    video_id,
    title: str(v.title, 300),
    creator: str(v.creator, 100),
    tags: (Array.isArray(v.tags) ? v.tags : []).map((t) => str(t, 40)).filter(Boolean).slice(0, 8),
    views: Math.max(0, Math.min(1e13, Number(v.views) || 0)),
    created_at: str(v.created_at, 40) || new Date().toISOString(),
  };
  if (/^UC[\w-]{22}$/.test(v.channel_id || '')) row.channel_id = v.channel_id;
  if (v.platform === 'tiktok' && /^https:\/\/[\w.-]+\.(tiktokcdn|tiktokcdn-us|ibyteimg|byteimg)\.com\//.test(v.thumbnail_url || '')) row.thumbnail_url = str(v.thumbnail_url, 600);
  return row;
}
const videoKeyOf = (row) => `${row.platform}-${row.video_id}`;

// ── Helpers ───────────────────────────────────────────────
const out = (status, body) => ({ status, body });
const bad = (msg) => out(400, { error: msg });

const attempts = new Map(); // username → [timestamps] (sign-in tries; in memory is enough)
function tooManyTries(username, now) {
  const list = (attempts.get(username) || []).filter((t) => now - t < 15 * 60 * 1000);
  list.push(now);
  attempts.set(username, list);
  if (attempts.size > 10000) attempts.clear();
  return list.length > 10;
}

async function userFromToken(db, token, now) {
  if (!RX.token.test(token || '')) return null;
  const hash = await sha256(token);
  const s = db.get('SELECT * FROM sessions WHERE token = ?', hash);
  if (!s) return null;
  if (now - s.seen > 60 * 1000) db.run('UPDATE sessions SET seen = ? WHERE token = ?', now, hash);
  const u = db.get('SELECT * FROM users WHERE id = ?', s.user_id);
  return u ? { user: u, session: s } : null;
}

async function newSession(db, userId, device, kind, now) {
  const token = randomHex(32);
  db.run('INSERT INTO sessions (token, user_id, device, kind, created, seen) VALUES (?, ?, ?, ?, ?, ?)', await sha256(token), userId, device, kind, now, now);
  return token;
}

const deviceOf = (input) => ({
  device: str(input.device, 60) || 'Device',
  kind: ['phone', 'tablet', 'computer', 'tv'].includes(input.kind) ? input.kind : 'phone',
});

function friendIds(db, uid) {
  return db
    .all('SELECT a.target AS id, MAX(a.created, b.created) AS since FROM secores a JOIN secores b ON b.follower = a.target AND b.target = a.follower WHERE a.follower = ?', uid)
    .filter((r) => RX.id.test(r.id));
}

function storeVideo(db, v) {
  const row = cleanVideo(v);
  if (!row) return null;
  db.run('INSERT INTO videos (id, row) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET row = excluded.row', videoKeyOf(row), JSON.stringify(row));
  return videoKeyOf(row);
}
function videoRows(db, ids) {
  const list = [...new Set(ids)].slice(0, 3000);
  const rows = [];
  for (let i = 0; i < list.length; i += 200) {
    const part = list.slice(i, i + 200);
    rows.push(...db.all(`SELECT row FROM videos WHERE id IN (${part.map(() => '?').join(',')})`, ...part));
  }
  return rows.map((r) => JSON.parse(r.row));
}
function profilesByIds(db, ids) {
  const list = [...new Set(ids)].slice(0, 500);
  if (!list.length) return [];
  return db.all(`SELECT * FROM users WHERE id IN (${list.map(() => '?').join(',')})`, ...list).map(profile);
}

// ── Actions ───────────────────────────────────────────────
const PUBLIC = new Set(['signup', 'login', 'link_start', 'link_poll', 'profile', 'reposts', 'social', 'comments', 'search_users', 'suggest']);

export async function run(db, action, input = {}, { token, now = Date.now(), connuxKey = CONNUX_KEY } = {}) {
  const auth = await userFromToken(db, token, now);
  if (!PUBLIC.has(action) && !auth) return out(401, { error: 'Please sign in again', signed_out: true });
  const me = auth?.user;

  switch (action) {
    // ── Accounts ──
    case 'signup': {
      const username = str(input.username, 20).toLowerCase();
      if (!RX.username.test(username)) return bad('Usernames are 3–20 letters, numbers or _');
      if (!RX.pass.test(input.pass || '')) return bad('bad password');
      if (db.get('SELECT 1 AS x FROM users WHERE username = ?', username)) return out(409, { error: 'That username is taken' });
      const salt = randomHex(16);
      const id = newId();
      const name = str(input.name, 40) || username;
      db.run('INSERT INTO users (id, username, name, bio, avatar, pass, salt, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, username, name, '', null, await sha256(`${salt}:${input.pass}`), salt, now);
      const { device, kind } = deviceOf(input);
      const t = await newSession(db, id, device, kind, now);
      return out(200, { token: t, profile: profile(db.get('SELECT * FROM users WHERE id = ?', id)) });
    }
    case 'login': {
      const username = str(input.username, 20).toLowerCase();
      if (!RX.username.test(username) || !RX.pass.test(input.pass || '')) return out(401, { error: 'Wrong username or password' });
      if (tooManyTries(username, now)) return out(429, { error: 'Too many tries. Wait 15 minutes.' });
      const u = db.get('SELECT * FROM users WHERE username = ?', username);
      if (!u || (await sha256(`${u.salt}:${input.pass}`)) !== u.pass) return out(401, { error: 'Wrong username or password' });
      attempts.delete(username);
      const { device, kind } = deviceOf(input);
      return out(200, { token: await newSession(db, u.id, device, kind, now), profile: profile(u) });
    }
    case 'me':
      return out(200, { profile: profile(me) });
    case 'logout':
      db.run('DELETE FROM sessions WHERE token = ?', auth.session.token);
      return out(200, { ok: true });
    case 'password': {
      if (!RX.pass.test(input.old || '') || !RX.pass.test(input.pass || '')) return bad('bad password');
      if ((await sha256(`${me.salt}:${input.old}`)) !== me.pass) return out(401, { error: 'Your current password is wrong' });
      const salt = randomHex(16);
      db.run('UPDATE users SET pass = ?, salt = ? WHERE id = ?', await sha256(`${salt}:${input.pass}`), salt, me.id);
      // Every other device signs in again
      db.run('DELETE FROM sessions WHERE user_id = ? AND token != ?', me.id, auth.session.token);
      return out(200, { ok: true });
    }
    case 'delete_account': {
      if (!RX.pass.test(input.pass || '') || (await sha256(`${me.salt}:${input.pass}`)) !== me.pass) return out(401, { error: 'Wrong password' });
      for (const sql of [
        'DELETE FROM sessions WHERE user_id = ?',
        'DELETE FROM interactions WHERE user_id = ?',
        'DELETE FROM secores WHERE follower = ? OR target = ?',
        'DELETE FROM comments WHERE user_id = ?',
        'DELETE FROM prefs WHERE user_id = ?',
        'DELETE FROM connux WHERE user_id = ?',
        'DELETE FROM users WHERE id = ?',
      ])
        db.run(sql, ...(sql.includes('OR') ? [me.id, me.id] : [me.id]));
      return out(200, { ok: true });
    }

    // ── Devices ──
    case 'devices': {
      const rows = db.all('SELECT token, device, kind, created, seen FROM sessions WHERE user_id = ? ORDER BY seen DESC', me.id);
      return out(200, {
        devices: rows.map((r) => ({ id: r.token.slice(0, 16), device: r.device, kind: r.kind, created_at: iso(r.created), seen_at: iso(r.seen), current: r.token === auth.session.token })),
      });
    }
    case 'device_remove': {
      const id = str(input.id, 16);
      if (!/^[0-9a-f]{16}$/.test(id)) return bad('bad device');
      const rows = db.all('SELECT token FROM sessions WHERE user_id = ?', me.id).filter((r) => r.token.startsWith(id));
      for (const r of rows) db.run('DELETE FROM sessions WHERE token = ?', r.token);
      return out(200, { removed: rows.length });
    }
    // A new device asks for a code and shows it; a signed-in device approves it.
    case 'link_start': {
      db.run('DELETE FROM links WHERE created < ?', now - LINK_MS);
      const { device, kind } = deviceOf(input);
      let code = randomCode();
      while (db.get('SELECT 1 AS x FROM links WHERE code = ?', code)) code = randomCode();
      const poll = randomHex(16);
      db.run('INSERT INTO links (code, poll, device, kind, created) VALUES (?, ?, ?, ?, ?)', code, await sha256(poll), device, kind, now);
      return out(200, { code, poll, expires_at: iso(now + LINK_MS) });
    }
    case 'link_poll': {
      const code = str(input.code, 6).toUpperCase();
      if (!RX.code.test(code) || !/^[0-9a-f]{32}$/.test(input.poll || '')) return bad('bad code');
      const l = db.get('SELECT * FROM links WHERE code = ?', code);
      if (!l || l.poll !== (await sha256(input.poll)) || now - l.created > LINK_MS) return out(410, { error: 'That code ran out. Get a new one.' });
      if (!l.user_id) return out(200, { pending: true });
      db.run('DELETE FROM links WHERE code = ?', code);
      return out(200, { token: l.token, profile: profile(db.get('SELECT * FROM users WHERE id = ?', l.user_id)) });
    }
    case 'link_approve': {
      const code = str(input.code, 8).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!RX.code.test(code)) return bad('Codes are 6 letters and numbers');
      const l = db.get('SELECT * FROM links WHERE code = ?', code);
      if (!l || now - l.created > LINK_MS) return out(404, { error: 'No device is showing that code' });
      if (l.user_id) return out(409, { error: 'That code was already used' });
      const t = await newSession(db, me.id, l.device, l.kind, now);
      db.run('UPDATE links SET user_id = ?, token = ? WHERE code = ?', me.id, t, code);
      return out(200, { device: l.device, kind: l.kind });
    }

    // ── Your library (synced everywhere) ──
    case 'state': {
      const rows = db.all('SELECT video_id, type, created FROM interactions WHERE user_id = ? ORDER BY created DESC LIMIT 6000', me.id);
      const sec = db.all('SELECT target FROM secores WHERE follower = ?', me.id);
      const keep = rows.filter((r) => r.type !== 'view').map((r) => r.video_id);
      return out(200, {
        interactions: rows.map((r) => ({ video_id: r.video_id, type: r.type, created_at: iso(r.created) })),
        secores: sec.map((r) => (RX.id.test(r.target) ? { target_user_id: r.target } : { creator_key: r.target.slice(2) })),
        videos: videoRows(db, keep),
        prefs: prefsOf(db, me.id),
      });
    }
    case 'set_prefs': {
      const next = { ...prefsOf(db, me.id), ...cleanPrefs(input) };
      db.run('INSERT INTO prefs (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data', me.id, JSON.stringify(next));
      return out(200, { prefs: next });
    }
    case 'interaction': {
      const type = input.type;
      if (!TYPES.has(type)) return bad('bad type');
      let vid = str(input.video_id, 90);
      if (input.video) vid = storeVideo(db, input.video) || vid;
      if (!RX.videoKey.test(vid)) return bad('bad video');
      if (input.on) {
        db.run('INSERT INTO interactions (user_id, video_id, type, created) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', me.id, vid, type, now);
        if (type === 'view' && Math.random() < 0.02) {
          // keep the newest views only
          const old = db.get('SELECT created FROM interactions WHERE user_id = ? AND type = ? ORDER BY created DESC LIMIT 1 OFFSET ?', me.id, 'view', MAX_VIEWS);
          if (old) db.run('DELETE FROM interactions WHERE user_id = ? AND type = ? AND created <= ?', me.id, 'view', old.created);
        }
      } else db.run('DELETE FROM interactions WHERE user_id = ? AND video_id = ? AND type = ?', me.id, vid, type);
      return out(200, { ok: true });
    }
    // A guest who makes an account brings what they did on this device along
    case 'import_local': {
      const items = Array.isArray(input.items) ? input.items.slice(0, 2000) : [];
      let n = 0;
      for (const it of items) {
        if (!it || !TYPES.has(it.type)) continue;
        let id = str(it.video_id, 90);
        if (it.video && it.type !== 'view') id = storeVideo(db, it.video) || id;
        if (!RX.videoKey.test(id)) continue;
        const at = Math.min(now, Date.parse(it.created_at) || now);
        db.run('INSERT INTO interactions (user_id, video_id, type, created) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', me.id, id, it.type, at);
        n++;
      }
      for (const c of (Array.isArray(input.creators) ? input.creators : []).slice(0, 500)) {
        const key = str(c, 80);
        if (RX.creatorKey.test(key)) db.run('INSERT INTO secores (follower, target, created) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', me.id, `c:${key}`, now);
      }
      return out(200, { imported: n });
    }
    case 'secore': {
      let target;
      if (input.userId) {
        if (!RX.id.test(input.userId) || input.userId === me.id) return bad('bad user');
        if (!db.get('SELECT 1 AS x FROM users WHERE id = ?', input.userId)) return out(404, { error: 'No such user' });
        target = input.userId;
      } else {
        const key = str(input.creatorKey, 80);
        if (!RX.creatorKey.test(key)) return bad('bad creator');
        target = `c:${key}`;
      }
      if (input.on) db.run('INSERT INTO secores (follower, target, created) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', me.id, target, now);
      else db.run('DELETE FROM secores WHERE follower = ? AND target = ?', me.id, target);
      return out(200, { ok: true });
    }

    // ── Friends (you Secore each other) ──
    case 'friends': {
      const links = friendIds(db, me.id);
      const since = Object.fromEntries(links.map((l) => [l.id, iso(l.since)]));
      return out(200, {
        friends: profilesByIds(db, links.map((l) => l.id)).map((p) => {
          const connux = connuxOf(db, p.id);
          return { ...p, since: since[p.id], ...(connux ? { connux } : {}) };
        }),
      });
    }

    // ── Connux ──
    case 'connux':
      return out(200, { connux: connuxOf(db, me.id) });
    case 'connux_link': {
      const c = await checkConnuxNote(input.note, { key: connuxKey, sid: me.id, now });
      if (!c) return bad('Connux didn’t confirm that. Try linking again.');
      db.run(
        'INSERT INTO connux (user_id, cid, handle, name, linked) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET cid = excluded.cid, handle = excluded.handle, name = excluded.name, linked = excluded.linked',
        me.id, c.cid, c.handle, c.name, now,
      );
      return out(200, { connux: connuxOf(db, me.id) });
    }
    case 'connux_unlink':
      db.run('DELETE FROM connux WHERE user_id = ?', me.id);
      return out(200, { connux: null });
    case 'friend_reposts': {
      const ids = friendIds(db, me.id).map((l) => l.id);
      if (!ids.length) return out(200, { reposts: [], videos: [] });
      const rows = db.all(
        `SELECT user_id, video_id, created FROM interactions WHERE type = 'iss' AND user_id IN (${ids.map(() => '?').join(',')}) ORDER BY created DESC LIMIT 400`,
        ...ids,
      );
      return out(200, {
        reposts: rows.map((r) => ({ user_id: r.user_id, video_id: r.video_id, caption: null, created_at: iso(r.created) })),
        videos: videoRows(db, rows.map((r) => r.video_id)),
      });
    }

    // ── Profiles ──
    case 'profile': {
      const u = input.id
        ? RX.id.test(input.id) && db.get('SELECT * FROM users WHERE id = ?', input.id)
        : db.get('SELECT * FROM users WHERE username = ?', str(input.username, 20).toLowerCase());
      if (!u) return out(404, { error: 'No such user' });
      // Their Connux username: only for them and their Friends.
      const connux = me && (me.id === u.id || areFriends(db, me.id, u.id)) ? connuxOf(db, u.id) : null;
      return out(200, { profile: { ...profile(u), ...(connux ? { connux } : {}) } });
    }
    case 'update_profile': {
      const name = input.display_name !== undefined ? str(input.display_name, 40) : me.name;
      const bio = input.bio !== undefined ? str(input.bio, 160) : me.bio;
      let username = me.username;
      if (input.username !== undefined) {
        username = str(input.username, 20).toLowerCase();
        if (!RX.username.test(username)) return bad('Usernames are 3–20 letters, numbers or _');
        if (username !== me.username && db.get('SELECT 1 AS x FROM users WHERE username = ?', username)) return out(409, { error: 'That username is taken' });
      }
      let avatar = me.avatar;
      if (input.avatar_url !== undefined) avatar = /^https:\/\/[\w./%?=&-]{5,300}$/.test(input.avatar_url || '') ? input.avatar_url : null;
      db.run('UPDATE users SET name = ?, bio = ?, username = ?, avatar = ? WHERE id = ?', name || username, bio, username, avatar, me.id);
      return out(200, { profile: profile(db.get('SELECT * FROM users WHERE id = ?', me.id)) });
    }
    case 'reposts': {
      if (!RX.id.test(input.user || '')) return bad('bad user');
      const rows = db.all("SELECT video_id, created FROM interactions WHERE user_id = ? AND type = 'iss' ORDER BY created DESC LIMIT 200", input.user);
      const byId = new Map(videoRows(db, rows.map((r) => r.video_id)).map((v) => [videoKeyOf(v), v]));
      return out(200, { reposts: rows.filter((r) => byId.has(r.video_id)).map((r) => ({ created_at: iso(r.created), caption: null, video: { ...byId.get(r.video_id), id: r.video_id } })) });
    }
    case 'social': {
      if (!RX.id.test(input.user || '')) return bad('bad user');
      const outRows = db.all('SELECT target FROM secores WHERE follower = ? ORDER BY created DESC', input.user);
      const inRows = db.all('SELECT follower FROM secores WHERE target = ? ORDER BY created DESC', input.user);
      const secoring = profilesByIds(db, outRows.map((r) => r.target).filter((t) => RX.id.test(t)));
      const secoredBy = profilesByIds(db, inRows.map((r) => r.follower));
      const back = new Set(secoredBy.map((p) => p.id));
      return out(200, {
        secoring,
        secoredBy,
        creators: outRows.map((r) => r.target).filter((t) => t.startsWith('c:')).map((t) => t.slice(2)),
        friends: secoring.filter((p) => back.has(p.id)),
      });
    }
    case 'suggest': {
      const rows = db.all('SELECT * FROM users ORDER BY created DESC LIMIT 40').filter((u) => u.id !== me?.id);
      return out(200, { users: rows.map(profile) });
    }
    case 'search_users': {
      const q = str(input.q, 40).toLowerCase().replace(/[%_]/g, '');
      if (!q) return out(200, { users: [] });
      const rows = db.all('SELECT * FROM users WHERE username LIKE ? OR lower(name) LIKE ? ORDER BY length(username) LIMIT 20', `%${q}%`, `%${q}%`);
      return out(200, { users: rows.map(profile) });
    }

    // ── Comments ──
    case 'comments': {
      const vid = str(input.video_id, 90);
      if (!RX.videoKey.test(vid)) return bad('bad video');
      const rows = db.all('SELECT * FROM comments WHERE video_id = ? ORDER BY created DESC LIMIT 200', vid);
      const users = new Map(profilesByIds(db, rows.map((r) => r.user_id)).map((p) => [p.id, p]));
      return out(200, { comments: rows.map((r) => ({ id: r.id, video_id: r.video_id, body: r.body, created_at: iso(r.created), user: users.get(r.user_id) || null })) });
    }
    case 'add_comment': {
      const vid = str(input.video_id, 90);
      const body = String(input.body ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, 500);
      if (!RX.videoKey.test(vid) || !body) return bad('Write something first');
      const recent = db.get('SELECT COUNT(*) AS n FROM comments WHERE user_id = ? AND created > ?', me.id, now - 60 * 1000);
      if (recent.n >= 10) return out(429, { error: 'Slow down a little' });
      db.run('INSERT INTO comments (video_id, user_id, body, created) VALUES (?, ?, ?, ?)', vid, me.id, body, now);
      const row = db.get('SELECT * FROM comments WHERE user_id = ? ORDER BY id DESC LIMIT 1', me.id);
      return out(200, { comment: { id: row.id, video_id: vid, body, created_at: iso(now), user: profile(me) } });
    }
    case 'delete_comment': {
      const id = Number(input.id);
      if (!Number.isInteger(id)) return bad('bad comment');
      db.run('DELETE FROM comments WHERE id = ? AND user_id = ?', id, me.id);
      return out(200, { ok: true });
    }
    default:
      return out(404, { error: 'unknown action' });
  }
}

export const ACTIONS = new Set([
  ...PUBLIC,
  'me', 'logout', 'password', 'delete_account', 'devices', 'device_remove', 'link_approve', 'state', 'interaction', 'secore', 'import_local', 'set_prefs',
  'friends', 'friend_reposts', 'update_profile', 'add_comment', 'delete_comment',
  'connux', 'connux_link', 'connux_unlink',
]);

/** SQL adapter for a Cloudflare Durable Object's storage.sql. */
export function doSql(sql) {
  return {
    all: (q, ...a) => sql.exec(q, ...a).toArray(),
    get: (q, ...a) => sql.exec(q, ...a).toArray()[0] || null,
    run: (q, ...a) => {
      sql.exec(q, ...a);
    },
  };
}
