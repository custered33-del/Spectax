/**
 * Runs the live scraper (server/scraper.mjs) against the real YouTube and TikTok
 * and prints what it found, so a CI log shows whether search, Shorts search,
 * account finding, "more", channels, related videos and lives still work. Exits 1 if the search finds nothing at all.
 *
 *   node scripts/scraper-selftest.mjs
 */
import { search, accounts, more, channel, related, liveNow, tiktokLive, xPosts } from '../server/scraper.mjs';

const say = (title, msg) => console.log(process.env.GITHUB_ACTIONS ? `::notice title=${title}::${msg}` : `${title}: ${msg}`);
const warn = (title, msg) => console.log(process.env.GITHUB_ACTIONS ? `::warning title=${title}::${msg}` : `WARN ${title}: ${msg}`);
const count = (rows, fmt) => rows.filter((r) => r.format === fmt).length;
const sample = (rows) => rows.slice(0, 3).map((r) => `${r.creator} – ${String(r.title).slice(0, 40)}`).join(' | ');

async function step(name, fn) {
  const t = Date.now();
  try {
    const out = await fn();
    return { out, ms: Date.now() - t };
  } catch (err) {
    warn(name, `failed: ${err?.message || err}`);
    return { out: null, ms: Date.now() - t };
  }
}

let ok = true;

const s = await step('search', () => search('minecraft'));
if (s.out) {
  const v = s.out.videos;
  say('search "minecraft"', `${v.length} videos (${count(v, 'short')} shorts, ${count(v, 'long')} long), ${s.out.channels.length} channels, next page: ${s.out.next ? 'yes' : 'no'} in ${s.ms} ms. ${sample(v)}`);
  if (!v.length) ok = false;
  if (s.out.next) {
    const m = await step('more', () => more(s.out.next));
    if (m.out) say('more', `${m.out.videos.length} more videos, ${m.out.channels.length} channels, next: ${m.out.next ? 'yes' : 'no'} in ${m.ms} ms`);
  }
  const longId = v.find((r) => r.format === 'long')?.video_id;
  if (longId) {
    const r = await step('related', () => related(longId));
    if (r.out) say(`related ${longId}`, `${r.out.videos.length} videos, ${r.out.channels.length} channels in ${r.ms} ms. ${sample(r.out.videos)}`);
  }
} else ok = false;

const t = await step('search TikTok account', () => search('zachking'));
if (t.out) {
  const tt = t.out.videos.filter((r) => r.platform === 'tiktok');
  say('search "zachking"', `${tt.length} TikToks, ${t.out.videos.length - tt.length} YouTube, accounts: ${t.out.channels.slice(0, 3).map((c) => `${c.platform}:${c.name}`).join(', ')}`);
}

for (const [platform, id] of [
  ['youtube', '@MrBeast'],
  ['youtube', 'UCX6OQ3DkcsbYNE6H8uQQuVA'],
  ['tiktok', 'khaby.lame'],
]) {
  const c = await step(`channel ${id}`, () => channel(platform, id));
  if (c.out) {
    const v = c.out.videos;
    say(`channel ${platform} ${id}`, `${c.out.channel?.name} (${c.out.channel?.subscribers || 0} subs): ${v.length} videos (${count(v, 'short')} shorts, ${count(v, 'long')} long), ${c.out.related?.length || 0} related channels in ${c.ms} ms${c.out.diag ? ` · fetches: ${c.out.diag}` : ''}`);
  } else warn(`channel ${platform} ${id}`, 'nothing found');
}

const sh = await step('search Shorts', () => search('minecraft', { type: 'shorts' }));
if (sh.out) say('Shorts search "minecraft"', `${sh.out.videos.length} Shorts (${sh.out.videos.filter((r) => r.creator).length} with a creator), next page: ${sh.out.next ? 'yes' : 'no'} in ${sh.ms} ms. ${sample(sh.out.videos)}`);

// Accounts with that name or a close one: YouTube's channel search + TikTok guesses / web search
for (const q of ['zach king', 'mr beest', 'khaby lame']) {
  const a = await step(`accounts ${q}`, () => accounts(q));
  if (a.out) {
    const ch = a.out.channels;
    say(
      `accounts "${q}"`,
      `${ch.length} accounts (${ch.filter((c) => c.close).length} close, ${ch.filter((c) => c.platform === 'tiktok').length} TikTok), ${a.out.videos.length} TikTok videos in ${a.ms} ms. ` +
        `${ch.slice(0, 6).map((c) => `${c.platform}:${c.name}${c.close ? '*' : ''} (${c.subscribers || 0})`).join(', ')} · ${a.out.diag}`,
    );
  }
}

const n = await step('search by name', () => channel('youtube', 'Veritasium'));
if (n.out) say('channel by name "Veritasium"', `${n.out.channel?.id} · ${n.out.videos.length} videos`);

// The deployed API itself (Cloudflare Worker), asked the way the app asks it
// Lives: YouTube streams on air, TikTok LIVEs (and whether a TikTok stream answers outside TikTok)
const yl = await step('YouTube lives', () => liveNow(''));
if (yl.out) (yl.out.lives.length ? say : warn)('YouTube lives', `${yl.out.lives.length} on air in ${yl.ms} ms: ${yl.out.lives.slice(0, 3).map((l) => `${l.creator} (${l.viewers} watching)`).join(' | ')}`);
const tl = await step('TikTok lives', () => tiktokLive().then(() => tiktokLive())); // two turns: every account's LIVE page
if (tl.out) {
  say('TikTok lives', `${tl.out.lives.length} live from the account list in ${tl.ms} ms: ${tl.out.lives.map((l) => `${l.creator} (${l.viewers})`).join(', ') || 'none right now'}`);
  const first = tl.out.lives[0];
  for (const [kind, url] of first ? [['hls', first.stream.hls], ['flv', first.stream.flv]] : []) {
    if (!url) continue;
    const ctrl = new AbortController();
    const t0 = Date.now();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Origin: 'https://custered33-del.github.io' } });
      const reader = res.body.getReader();
      const { value } = await reader.read(); // the first bytes are enough: a live stream never ends
      ctrl.abort();
      const head = new TextDecoder().decode(value?.slice(0, 16) || new Uint8Array()).replace(/\s+/g, ' ');
      (res.ok ? say : warn)(`TikTok live stream ${kind}`, `HTTP ${res.status} in ${Date.now() - t0} ms, CORS ${res.headers.get('access-control-allow-origin') || 'none'}, starts "${head}"`);
    } catch (err) {
      warn(`TikTok live stream ${kind}`, `no answer in ${Date.now() - t0} ms (${err?.name || err})`);
    } finally {
      clearTimeout(timer);
    }
  }
}

// X posts (public embed timelines) and whether their videos play from another site
const xp = await step('X posts', () => xPosts());
if (xp.out) {
  const v = xp.out.posts.filter((p) => p.media.some((m) => m.mp4));
  (xp.out.posts.length ? say : warn)('X posts', `${xp.out.posts.length} posts (${v.length} with video) in ${xp.ms} ms${xp.out.limited ? ', X said too many requests' : ''}: ${xp.out.posts.slice(0, 3).map((p) => `@${p.handle}: ${p.text.slice(0, 30)}`).join(' | ')}`);
  const mp4 = v[0]?.media.find((m) => m.mp4)?.mp4;
  if (mp4) {
    try {
      const res = await fetch(mp4, { headers: { Range: 'bytes=0-1023', Referer: 'https://custered33-del.github.io/' }, signal: AbortSignal.timeout(10000) });
      (res.status < 300 ? say : warn)('X video', `HTTP ${res.status}, ${res.headers.get('content-type')}`);
    } catch (err) {
      warn('X video', `no answer (${err?.name || err})`);
    }
  }
}

const API_URL = process.env.API_URL;
if (API_URL) {
  const ask = async (params) => {
    const url = new URL(API_URL);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const t = Date.now();
    const res = await fetch(url, { headers: { Origin: 'https://custered33-del.github.io' } });
    const text = await res.text();
    let j = {};
    try {
      j = JSON.parse(text);
    } catch {
      /* not JSON: Cloudflare error page */
    }
    return { status: res.status, cors: res.headers.get('access-control-allow-origin'), j, text, ms: Date.now() - t };
  };
  let longId = null;
  for (const [label, params] of [
    ['search', { op: 'search', q: 'skateboarding' }],
    ['tiktok account', { op: 'search', q: 'khaby.lame' }],
    ['Shorts search', { op: 'search', q: 'cats', type: 'shorts' }],
    ['accounts', { op: 'accounts', q: 'zach king' }],
    ['channel @MrBeast', { op: 'channel', platform: 'youtube', id: '@MrBeast' }],
    ['channel tiktok', { op: 'channel', platform: 'tiktok', id: 'zachking' }],
  ]) {
    try {
      const r = await ask(params);
      const v = r.j.videos || [];
      longId = longId || v.find((x) => x.platform === 'youtube' && x.format === 'long')?.video_id;
      const line = `HTTP ${r.status}, CORS ${r.cors || 'missing'}: ${v.length} videos (${count(v, 'short')} shorts, ${count(v, 'long')} long, ${v.filter((x) => x.platform === 'tiktok').length} TikToks), ${(r.j.channels || r.j.related || []).length} channels, next: ${r.j.next ? 'yes' : 'no'} in ${r.ms} ms${r.status >= 400 ? ' · ' + r.text.slice(0, 160).replace(/\s+/g, ' ') : ''}`;
      const names = label === 'accounts' ? ` · ${(r.j.channels || []).slice(0, 6).map((c) => `${c.platform}:${c.name}${c.close ? '*' : ''}`).join(', ')}` : '';
      (r.status === 200 && (v.length || (r.j.channels || []).length) ? say : warn)(`live API ${label}`, line + names + (r.j.diag ? ` · fetches: ${r.j.diag}` : ''));
      if (label === 'search' && r.j.next) {
        const m = await ask({ op: 'more', token: r.j.next });
        say('live API more', `HTTP ${m.status}: ${(m.j.videos || []).length} more videos in ${m.ms} ms`);
      }
    } catch (err) {
      warn(`live API ${label}`, `failed: ${err?.message || err}`);
    }
  }
  for (const [label, params] of [
    ['YouTube lives', { op: 'live' }],
    ['TikTok lives', { op: 'live', platform: 'tiktok' }],
    ['X posts', { op: 'x' }],
  ]) {
    try {
      const r = await ask(params);
      const l = r.j.lives || r.j.posts || [];
      (r.status === 200 ? say : warn)(`live API ${label}`, `HTTP ${r.status}, CORS ${r.cors || 'missing'}: ${l.length} on air in ${r.ms} ms${l[0] ? ` · ${l[0].creator || '@' + l[0].handle}: ${String(l[0].title ?? l[0].text).slice(0, 40)}` : ''}${r.status >= 400 ? ' · ' + r.text.slice(0, 160) : ''}`);
    } catch (err) {
      warn(`live API ${label}`, `failed: ${err?.message || err}`);
    }
  }
  if (longId) {
    const r = await ask({ op: 'related', v: longId });
    (r.status === 200 ? say : warn)('live API related', `HTTP ${r.status}: ${(r.j.videos || []).length} videos, ${(r.j.channels || []).length} channels in ${r.ms} ms`);
  }
  // Accounts storage (Durable Object): ask for a link code (harmless, gone in 10 minutes) and a profile that doesn't exist
  const acct = async (action, input) => {
    const t0 = Date.now();
    const res = await fetch(new URL(`u/${action}`, API_URL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://custered33-del.github.io' },
      body: JSON.stringify(input),
    });
    return { status: res.status, cors: res.headers.get('access-control-allow-origin'), j: await res.json().catch(() => ({})), ms: Date.now() - t0 };
  };
  try {
    const l = await acct('link_start', { device: 'CI check', kind: 'computer' });
    (l.status === 200 && /^[A-Z2-9]{6}$/.test(l.j.code || '') ? say : warn)('live accounts link code', `HTTP ${l.status}, CORS ${l.cors || 'missing'}: code ${l.j.code ? 'ok' : 'missing'} in ${l.ms} ms${l.j.error ? ' · ' + l.j.error : ''}`);
    const p = await acct('profile', { username: 'nobody_here_ci' });
    (p.status === 404 ? say : warn)('live accounts profile', `HTTP ${p.status} for a username that doesn't exist (want 404) in ${p.ms} ms`);
    const m = await acct('me', {});
    (m.status === 401 ? say : warn)('live accounts sign-in check', `HTTP ${m.status} without a session (want 401)`);
    const c = await acct('set_prefs', { sources: { twitch: false } });
    (c.status === 401 ? say : warn)('live accounts Choose settings', `HTTP ${c.status} without a session (want 401: the action exists and is protected)`);
  } catch (err) {
    warn('live accounts', `failed: ${err?.message || err}`);
  }
}

if (!ok) {
  console.log('::error::the live search found nothing; YouTube may have changed its page layout');
  process.exit(1);
}
