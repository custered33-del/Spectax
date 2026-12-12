import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate, run, cleanVideo } from '../server/accounts.mjs';
import { handle, _reset } from '../server/http.mjs';

function freshDb() {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    all: (q, ...a) => sqlite.prepare(q).all(...a),
    get: (q, ...a) => sqlite.prepare(q).get(...a) || null,
    run: (q, ...a) => {
      sqlite.prepare(q).run(...a);
    },
  };
  migrate(db);
  return db;
}
const P = (c) => c.repeat(64).slice(0, 64); // a stretched password (64 hex)
const vid = (n) => ({ platform: 'youtube', format: 'short', video_id: `abcdefghij${n}`, title: `Video ${n}`, creator: 'Some One', tags: ['fun'], views: 10, created_at: '2026-12-01T00:00:00.000Z' });

test('sign up, sign in, wrong password, taken name, sign out', async () => {
  const db = freshDb();
  const a = await run(db, 'signup', { username: 'Seb_1', name: 'Seb', pass: P('a'), device: 'iPhone', kind: 'phone' });
  assert.equal(a.status, 200);
  assert.equal(a.body.profile.username, 'seb_1');
  assert.match(a.body.token, /^[0-9a-f]{64}$/);
  assert.equal((await run(db, 'signup', { username: 'seb_1', pass: P('b') })).status, 409);
  assert.equal((await run(db, 'signup', { username: 'x', pass: P('b') })).status, 400);
  assert.equal((await run(db, 'login', { username: 'seb_1', pass: P('b') })).status, 401);
  const b = await run(db, 'login', { username: 'SEB_1', pass: P('a'), device: 'PC', kind: 'computer' });
  assert.equal(b.status, 200);
  assert.equal((await run(db, 'me', {}, { token: b.body.token })).body.profile.display_name, 'Seb');
  const devs = (await run(db, 'devices', {}, { token: b.body.token })).body.devices;
  assert.equal(devs.length, 2);
  assert.equal(devs.filter((d) => d.current).length, 1);
  await run(db, 'logout', {}, { token: b.body.token });
  assert.equal((await run(db, 'me', {}, { token: b.body.token })).status, 401);
  assert.equal((await run(db, 'state', {}, {})).status, 401);
});

test('too many wrong passwords → wait', async () => {
  const db = freshDb();
  await run(db, 'signup', { username: 'locky', pass: P('a') });
  let r;
  for (let i = 0; i < 12; i++) r = await run(db, 'login', { username: 'locky', pass: P('c') });
  assert.equal(r.status, 429);
});

test('a new device links with a code approved from a signed-in one', async () => {
  const db = freshDb();
  const me = (await run(db, 'signup', { username: 'tvfan', pass: P('a') })).body;
  const tv = (await run(db, 'link_start', { device: 'Living room TV', kind: 'tv' })).body;
  assert.match(tv.code, /^[A-Z2-9]{6}$/);
  assert.deepEqual((await run(db, 'link_poll', { code: tv.code, poll: tv.poll })).body, { pending: true });
  assert.equal((await run(db, 'link_poll', { code: tv.code, poll: '0'.repeat(32) })).status, 410); // someone guessing
  const ok = await run(db, 'link_approve', { code: tv.code.toLowerCase() }, { token: me.token });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.kind, 'tv');
  const got = (await run(db, 'link_poll', { code: tv.code, poll: tv.poll })).body;
  assert.equal(got.profile.username, 'tvfan');
  assert.equal((await run(db, 'me', {}, { token: got.token })).status, 200);
  assert.equal((await run(db, 'link_poll', { code: tv.code, poll: tv.poll })).status, 410); // used once
  assert.equal((await run(db, 'link_approve', { code: 'ZZZZZZ' }, { token: me.token })).status, 404);
  // An old code runs out
  const old = (await run(db, 'link_start', { device: 'x' }, { now: Date.now() - 11 * 60 * 1000 })).body;
  assert.equal((await run(db, 'link_approve', { code: old.code }, { token: me.token })).status, 404);
  // The TV can be signed out from the phone
  const devs = (await run(db, 'devices', {}, { token: me.token })).body.devices;
  const t = devs.find((d) => d.kind === 'tv');
  await run(db, 'device_remove', { id: t.id }, { token: me.token });
  assert.equal((await run(db, 'me', {}, { token: got.token })).status, 401);
});

test('Plus / Save / Iss / Secores follow you to every device', async () => {
  const db = freshDb();
  const phone = (await run(db, 'signup', { username: 'syncer', pass: P('a') })).body.token;
  const pc = (await run(db, 'login', { username: 'syncer', pass: P('a') })).body.token;
  await run(db, 'interaction', { video_id: 'youtube-abcdefghij1', type: 'plus', on: true, video: vid(1) }, { token: phone });
  await run(db, 'interaction', { video_id: 'youtube-abcdefghij2', type: 'save', on: true, video: vid(2) }, { token: phone });
  await run(db, 'interaction', { video_id: 'youtube-abcdefghij3', type: 'view', on: true }, { token: phone });
  await run(db, 'secore', { creatorKey: 'some one', on: true }, { token: phone });
  const s = (await run(db, 'state', {}, { token: pc })).body;
  assert.equal(s.interactions.length, 3);
  assert.deepEqual(s.secores, [{ creator_key: 'some one' }]);
  assert.deepEqual(s.videos.map((v) => v.video_id).sort(), ['abcdefghij1', 'abcdefghij2']); // views carry no video
  await run(db, 'interaction', { video_id: 'youtube-abcdefghij1', type: 'plus', on: false }, { token: pc });
  assert.equal((await run(db, 'state', {}, { token: phone })).body.interactions.filter((i) => i.type === 'plus').length, 0);
  assert.equal((await run(db, 'interaction', { video_id: 'evil', type: 'plus', on: true }, { token: pc })).status, 400);
  assert.equal((await run(db, 'interaction', { video_id: 'youtube-abcdefghij1', type: 'hack', on: true }, { token: pc })).status, 400);
});

test('a guest’s Plus / Saves / Secores come along when they make an account', async () => {
  const db = freshDb();
  const t = (await run(db, 'signup', { username: 'newbie', pass: P('a') })).body.token;
  const r = await run(db, 'import_local', {
    items: [
      { video_id: 'youtube-abcdefghij1', type: 'plus', created_at: '2026-11-01T00:00:00Z', video: vid(1) },
      { video_id: 'youtube-abcdefghij2', type: 'view' },
      { video_id: 'nope', type: 'plus' },
    ],
    creators: ['some one', ''],
  }, { token: t });
  assert.equal(r.body.imported, 2);
  const s = (await run(db, 'state', {}, { token: t })).body;
  assert.equal(s.interactions.length, 2);
  assert.deepEqual(s.secores, [{ creator_key: 'some one' }]);
});

test('friends: Secore each other → friends, and see each other’s Iss', async () => {
  const db = freshDb();
  const a = (await run(db, 'signup', { username: 'alice', pass: P('a') })).body;
  const b = (await run(db, 'signup', { username: 'bob', pass: P('b') })).body;
  const found = (await run(db, 'search_users', { q: 'BO' })).body.users;
  assert.deepEqual(found.map((u) => u.username), ['bob']);
  await run(db, 'secore', { userId: b.profile.id, on: true }, { token: a.token });
  assert.equal((await run(db, 'friends', {}, { token: a.token })).body.friends.length, 0); // not yet mutual
  await run(db, 'secore', { userId: a.profile.id, on: true }, { token: b.token });
  assert.deepEqual((await run(db, 'friends', {}, { token: a.token })).body.friends.map((f) => f.username), ['bob']);
  await run(db, 'interaction', { video_id: 'youtube-abcdefghij7', type: 'iss', on: true, video: vid(7) }, { token: b.token });
  const feed = (await run(db, 'friend_reposts', {}, { token: a.token })).body;
  assert.equal(feed.reposts.length, 1);
  assert.equal(feed.reposts[0].user_id, b.profile.id);
  assert.equal(feed.videos[0].title, 'Video 7');
  const social = (await run(db, 'social', { user: a.profile.id })).body;
  assert.equal(social.friends.length, 1);
  assert.equal((await run(db, 'reposts', { user: b.profile.id })).body.reposts[0].video.id, 'youtube-abcdefghij7');
  assert.equal((await run(db, 'secore', { userId: a.profile.id, on: true }, { token: a.token })).status, 400); // not yourself
});

test('comments, profile edits and deleting an account', async () => {
  const db = freshDb();
  const a = (await run(db, 'signup', { username: 'talker', pass: P('a') })).body;
  const c = await run(db, 'add_comment', { video_id: 'tiktok-7500000000000000001', body: '  hello <b>there</b>  ' }, { token: a.token });
  assert.equal(c.status, 200);
  const list = (await run(db, 'comments', { video_id: 'tiktok-7500000000000000001' })).body.comments;
  assert.equal(list.length, 1);
  assert.equal(list[0].user.username, 'talker');
  await run(db, 'delete_comment', { id: list[0].id }, { token: a.token });
  assert.equal((await run(db, 'comments', { video_id: 'tiktok-7500000000000000001' })).body.comments.length, 0);
  const p = (await run(db, 'update_profile', { display_name: 'Big Talker', bio: 'hi', username: 'talker2' }, { token: a.token })).body.profile;
  assert.equal(p.username, 'talker2');
  assert.equal((await run(db, 'profile', { username: 'talker2' })).body.profile.display_name, 'Big Talker');
  assert.equal((await run(db, 'delete_account', { pass: P('z') }, { token: a.token })).status, 401);
  assert.equal((await run(db, 'delete_account', { pass: P('a') }, { token: a.token })).status, 200);
  assert.equal((await run(db, 'profile', { username: 'talker2' })).status, 404);
});

test('video rows from the app are cleaned before they are kept', () => {
  assert.equal(cleanVideo({ platform: 'evil', video_id: 'x' }), null);
  const v = cleanVideo({ ...vid(1), title: '<script>x</script>', thumbnail_url: 'https://evil.example/x.jpg', extra: 'nope' });
  assert.equal(v.title, 'scriptx/script');
  assert.equal(v.thumbnail_url, undefined);
  assert.equal(v.extra, undefined);
});

test('the API sends account calls to the accounts store, POST only', async () => {
  _reset();
  const db = freshDb();
  const accounts = (action, input, token) => run(db, action, input, { token });
  const env = { ALLOWED_ORIGINS: 'https://app.example' };
  const r = await handle({ method: 'POST', path: '/u/signup', origin: 'https://app.example', body: { username: 'viaapi', pass: P('a') } }, env, { accounts });
  assert.equal(r.status, 200);
  assert.equal(r.headers['Access-Control-Allow-Origin'], 'https://app.example');
  assert.match(r.headers['Access-Control-Allow-Headers'], /Authorization/);
  const token = JSON.parse(r.body).token;
  const me = await handle({ method: 'POST', path: '/u/me', origin: 'https://app.example', token }, env, { accounts });
  assert.equal(JSON.parse(me.body).profile.username, 'viaapi');
  assert.equal((await handle({ method: 'GET', path: '/u/me', token }, env, { accounts })).status, 405);
  assert.equal((await handle({ method: 'POST', path: '/u/drop_tables', token }, env, { accounts })).status, 404);
  assert.equal((await handle({ method: 'POST', path: '/u/me', origin: 'https://evil.example', token }, env, { accounts })).status, 403);
  assert.equal((await handle({ method: 'POST', path: '/u/signup', body: 'bad' }, env, { accounts })).status, 400);
  _reset();
});

test('Choose settings follow the account to every device, only known on/off values kept', async () => {
  const db = freshDb();
  const a = await run(db, 'signup', { username: 'choosy', name: 'C', pass: P('c'), device: 'iPhone', kind: 'phone' });
  const token = a.body.token;
  assert.deepEqual((await run(db, 'state', {}, { token })).body.prefs, {});
  const r = await run(db, 'set_prefs', { sources: { shorts: false, twitch: false, hack: true, youtube: 'yes' } }, { token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.prefs, { sources: { shorts: false, twitch: false } });
  // Another device, same account
  const b = await run(db, 'login', { username: 'choosy', pass: P('c'), device: 'TV', kind: 'tv' });
  assert.deepEqual((await run(db, 'state', {}, { token: b.body.token })).body.prefs, { sources: { shorts: false, twitch: false } });
  // Everything off isn't kept (the app always keeps one on)
  await run(db, 'set_prefs', { sources: { tiktok: false, shorts: false, youtube: false, twitch: false, lives: false, x: false } }, { token });
  assert.deepEqual((await run(db, 'state', {}, { token })).body.prefs.sources, { shorts: false, twitch: false });
  assert.equal((await run(db, 'set_prefs', { sources: { tiktok: false } })).status, 401);
  // Gone with the account
  await run(db, 'delete_account', { pass: P('c') }, { token });
  assert.equal(db.get('SELECT COUNT(*) AS n FROM prefs').n, 0);
});

// ── Connux link ──
const b64u = (b) => Buffer.from(b).toString('base64url');
async function connuxKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pub = b64u(await crypto.subtle.exportKey('raw', pair.publicKey));
  // Signs a note the way Connux does (worker/src/links.ts).
  const note = async (claim) => {
    const body = b64u(new TextEncoder().encode(JSON.stringify(claim)));
    const sig = await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode(body));
    return `${body}.${b64u(sig)}`;
  };
  return { pub, note };
}

test('Connux link: only a real note for you, and only Friends see it', async () => {
  const db = freshDb();
  const { pub, note } = await connuxKeys();
  const opts = (token) => ({ token, connuxKey: pub });
  const a = (await run(db, 'signup', { username: 'ada', pass: P('a') })).body;
  const b = (await run(db, 'signup', { username: 'ben', pass: P('b') })).body;
  const c = (await run(db, 'signup', { username: 'cal', pass: P('c') })).body;
  const claim = { app: 'spectax', sid: a.profile.id, cid: 'connuxada123', h: 'ada.cx', n: 'Ada', iat: Date.now() };

  // Forged, someone else's, too old, from another app: all refused.
  const good = await note(claim);
  const [body] = good.split('.');
  const forged = `${b64u(new TextEncoder().encode(JSON.stringify({ ...claim, h: 'evil' })))}.${good.split('.')[1]}`;
  assert.equal((await run(db, 'connux_link', { note: forged }, opts(a.token))).status, 400);
  assert.equal((await run(db, 'connux_link', { note: good }, opts(b.token))).status, 400, 'a note for Ada can’t link Ben');
  assert.equal((await run(db, 'connux_link', { note: await note({ ...claim, iat: Date.now() - 20 * 60 * 1000 }) }, opts(a.token))).status, 400);
  assert.equal((await run(db, 'connux_link', { note: await note({ ...claim, app: 'other' }) }, opts(a.token))).status, 400);
  assert.equal((await run(db, 'connux_link', { note: `${body}.x` }, opts(a.token))).status, 400);
  assert.equal((await run(db, 'connux_link', { note: good }, { token: a.token })).status, 400, 'the real Connux key doesn’t accept a test key’s note');

  const linked = await run(db, 'connux_link', { note: good }, opts(a.token));
  assert.equal(linked.status, 200);
  assert.deepEqual(linked.body.connux, { handle: 'ada.cx', name: 'Ada' });
  assert.deepEqual((await run(db, 'connux', {}, { token: a.token })).body.connux, { handle: 'ada.cx', name: 'Ada' });

  // Ben and Ada Secore each other (Friends); Cal only Secores Ada.
  await run(db, 'secore', { userId: b.profile.id, on: true }, { token: a.token });
  await run(db, 'secore', { userId: a.profile.id, on: true }, { token: b.token });
  await run(db, 'secore', { userId: a.profile.id, on: true }, { token: c.token });
  const seenBy = async (t) => (await run(db, 'profile', { username: 'ada' }, { token: t })).body.profile.connux;
  assert.deepEqual(await seenBy(b.token), { handle: 'ada.cx', name: 'Ada' }, 'a Friend sees it');
  assert.equal(await seenBy(c.token), undefined, 'not a Friend: hidden');
  assert.equal(await seenBy(null), undefined, 'signed out: hidden');
  assert.deepEqual(await seenBy(a.token), { handle: 'ada.cx', name: 'Ada' }, 'you see your own');
  const friendsOfBen = (await run(db, 'friends', {}, { token: b.token })).body.friends;
  assert.deepEqual(friendsOfBen.find((f) => f.id === a.profile.id).connux, { handle: 'ada.cx', name: 'Ada' });
  assert.ok(!JSON.stringify((await run(db, 'search_users', { q: 'ada' })).body).includes('ada.cx'), 'search never shows it');
  assert.ok(!JSON.stringify((await run(db, 'social', { user: b.profile.id })).body).includes('ada.cx'), 'friend lists never show it');

  // Unlink, and deleting the account removes it too.
  assert.equal((await run(db, 'connux_unlink', {}, { token: a.token })).body.connux, null);
  assert.equal(await seenBy(b.token), undefined);
  await run(db, 'connux_link', { note: good }, opts(a.token));
  await run(db, 'delete_account', { pass: P('a') }, { token: a.token });
  assert.equal(db.get('SELECT COUNT(*) AS n FROM connux').n, 0);
});
