/**
 * What can Spectax show from X, YouTube Live and TikTok LIVE?
 * Run in GitHub Actions (the dev sandbox can't reach these sites):
 *   node scripts/probe-sources.mjs
 * Prints one ::notice line per check: status, sizes, what was found. Read-only GETs
 * (and YouTube's public search POST) against fixed public URLs.
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const say = (name, msg) => console.log(`::notice title=${name}::${String(msg).replace(/\n/g, ' ').slice(0, 900)}`);

async function get(url, { headers = {}, timeout = 12000, method = 'GET', body } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method, body, headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9', ...headers }, redirect: 'follow', signal: ctrl.signal });
    const text = await res.text();
    return { status: res.status, text, headers: res.headers, ms: Date.now() - t0, url: res.url };
  } catch (err) {
    return { status: 0, text: '', headers: new Headers(), ms: Date.now() - t0, error: err?.name || String(err) };
  } finally {
    clearTimeout(t);
  }
}
const uniq = (a) => [...new Set(a)];

// ── X ────────────────────────────────────────────────────
const tweetToken = (id) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');

async function probeX() {
  const users = ['NASA', 'Rainmaker1973', 'wonderofscience', 'NatGeo'];
  const ids = [];
  for (const u of users.slice(0, 2)) {
    const r = await get(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${u}`);
    const found = uniq([...r.text.matchAll(/"id_str":"(\d{10,20})"/g)].map((m) => m[1]));
    ids.push(...found);
    say(`x timeline ${u}`, `HTTP ${r.status} ${r.error || ''} ${r.text.length} bytes, ${found.length} post ids, next_data: ${r.text.includes('__NEXT_DATA__')}, login wall: ${/log in|sign in/i.test(r.text.slice(0, 4000))} in ${r.ms} ms`);
  }
  for (const [name, url] of [
    ['ddg', `https://html.duckduckgo.com/html/?q=${encodeURIComponent('site:x.com/NASA/status')}`],
    ['bing', `https://www.bing.com/search?q=${encodeURIComponent('site:x.com/NASA/status')}&setlang=en&cc=GB`],
  ]) {
    const r = await get(url, { timeout: 6000 });
    const found = uniq([...r.text.matchAll(/(?:x|twitter)\.com(?:\/|%2F)(\w{1,15})(?:\/|%2F)status(?:\/|%2F)(\d{10,20})/gi)].map((m) => `${m[1]}/${m[2]}`));
    ids.push(...found.map((f) => f.split('/')[1]));
    say(`x search ${name}`, `HTTP ${r.status} ${r.error || ''}: ${found.length} posts: ${found.slice(0, 6).join(', ')}`);
  }
  const sample = uniq(ids).slice(0, 4);
  if (!sample.length) sample.push('1846987139428634858'); // a public NASA post, as a fallback probe
  for (const id of sample) {
    const r = await get(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&token=${tweetToken(id)}&lang=en`);
    let j = null;
    try {
      j = JSON.parse(r.text);
    } catch {
      /* not json */
    }
    const media = j?.mediaDetails || [];
    const video = media.find((m) => m.type === 'video' || m.type === 'animated_gif');
    const mp4 = video?.video_info?.variants?.filter((v) => v.content_type === 'video/mp4') || [];
    say(`x post ${id}`, `HTTP ${r.status} ${r.error || ''}: ${j ? `@${j.user?.screen_name} "${(j.text || '').slice(0, 60)}" likes ${j.favorite_count} media ${media.map((m) => m.type).join('+') || 'none'} mp4 ${mp4.length}${mp4[0] ? ' ' + mp4[0].url.slice(0, 80) : ''}` : r.text.slice(0, 120)}`);
    if (mp4[0]) {
      const v = await get(mp4.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0].url, { headers: { Range: 'bytes=0-1000', Origin: 'https://custered33-del.github.io' }, timeout: 8000 });
      say('x video file', `HTTP ${v.status}, type ${v.headers.get('content-type')}, CORS ${v.headers.get('access-control-allow-origin') || 'none'}`);
    }
  }
  const e = await get(`https://platform.twitter.com/embed/Tweet.html?id=${sample[0]}`);
  say('x embed', `HTTP ${e.status}, frame rules: ${e.headers.get('x-frame-options') || 'none'} / ${(e.headers.get('content-security-policy') || '').match(/frame-ancestors[^;]*/)?.[0] || 'no frame-ancestors'}`);
  const o = await get(`https://publish.twitter.com/oembed?url=${encodeURIComponent(`https://x.com/NASA/status/${sample[0]}`)}`);
  say('x oembed', `HTTP ${o.status}: ${o.text.slice(0, 100)}`);
}

// ── YouTube Live ─────────────────────────────────────────
async function probeYouTubeLive() {
  const body = (query, params) =>
    JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20261120.00.00', hl: 'en', gl: 'GB' } }, query, params });
  for (const q of ['live', 'gaming live', 'news live']) {
    const r = await get('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', { method: 'POST', body: body(q, 'EgJAAQ=='), headers: { 'Content-Type': 'application/json' } });
    const lives = [...r.text.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]);
    const badges = (r.text.match(/BADGE_STYLE_TYPE_LIVE_NOW/g) || []).length;
    const watching = (r.text.match(/watching/g) || []).length;
    say(`yt live search "${q}"`, `HTTP ${r.status} ${r.error || ''}: ${uniq(lives).length} video ids, ${badges} LIVE NOW badges, ${watching} "watching" in ${r.ms} ms`);
  }
  for (const page of ['https://www.youtube.com/@LofiGirl/live', 'https://www.youtube.com/@NASA/live', 'https://www.youtube.com/channel/UC4R8DWoMoI7CAwX8_LjQHig']) {
    const r = await get(page, { headers: { Cookie: 'CONSENT=YES+1; SOCS=CAI' } });
    const canon = r.text.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/)?.[1];
    const isLive = /"isLiveNow":true/.test(r.text) || /"isLive":true/.test(r.text);
    say(`yt live page ${page.split('/').slice(-2).join('/')}`, `HTTP ${r.status}: canonical video ${canon || 'none'}, live now ${isLive}, ${(r.text.match(/BADGE_STYLE_TYPE_LIVE_NOW/g) || []).length} live badges, ${r.text.length} bytes`);
    if (canon) {
      const o = await get(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${canon}`)}&format=json`);
      say('yt live embeddable', `oembed HTTP ${o.status} for ${canon}`);
    }
  }
}

// ── TikTok LIVE ──────────────────────────────────────────
async function probeTikTokLive() {
  const disc = await get('https://www.tiktok.com/live');
  const users = uniq([...disc.text.matchAll(/"uniqueId":"([\w.]{2,24})"/g)].map((m) => m[1])).slice(0, 8);
  say('tiktok live discover', `HTTP ${disc.status} ${disc.error || ''}: ${disc.text.length} bytes, ${users.length} users: ${users.join(', ')}, roomIds ${(disc.text.match(/"roomId":"?\d+/g) || []).length}`);
  const tryUsers = uniq([...users, 'tiktok', 'nba', 'espn', 'twitch']).slice(0, 6);
  for (const u of tryUsers) {
    const r = await get(`https://www.tiktok.com/@${u}/live`);
    const room = r.text.match(/"roomId":"(\d{8,25})"/)?.[1];
    const status = r.text.match(/"status":(\d)/)?.[1];
    const hls = r.text.match(/https?:\\?\/\\?\/[^"']+?\.m3u8[^"']*/)?.[0];
    const flv = r.text.match(/https?:\\?\/\\?\/[^"']+?\.flv[^"']*/)?.[0];
    say(`tiktok live @${u}`, `HTTP ${r.status} ${r.error || ''}: ${r.text.length} bytes, room ${room || 'none'}, status ${status || '?'}, hls ${hls ? 'yes' : 'no'}, flv ${flv ? 'yes' : 'no'}, frame rules ${r.headers.get('x-frame-options') || 'none'}`);
    if (room) {
      const d = await get(`https://webcast.tiktok.com/webcast/room/info/?aid=1988&room_id=${room}`);
      const dh = d.text.match(/https?:\\?\/\\?\/[^"']+?\.m3u8[^"']*/)?.[0]?.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
      say(`tiktok room info ${room}`, `HTTP ${d.status}: ${d.text.length} bytes, status ${d.text.match(/"status":(\d)/)?.[1] || '?'}, hls ${dh ? dh.slice(0, 70) : 'none'}`);
      const stream = dh || hls?.replace(/\\\//g, '/').replace(/\\u0026/g, '&');
      if (stream) {
        const s = await get(stream, { headers: { Origin: 'https://custered33-del.github.io' }, timeout: 8000 });
        say('tiktok live stream', `HTTP ${s.status}, ${s.text.slice(0, 30).replace(/\s+/g, ' ')}, CORS ${s.headers.get('access-control-allow-origin') || 'none'}`);
        break;
      }
    }
  }
  const e = await get('https://www.tiktok.com/embed/v2/7000000000000000000');
  say('tiktok embed frame rules', `HTTP ${e.status} ${e.headers.get('x-frame-options') || 'none'}`);
}

for (const [name, fn] of [['X', probeX], ['YouTube Live', probeYouTubeLive], ['TikTok LIVE', probeTikTokLive]]) {
  try {
    await fn();
  } catch (err) {
    say(name, `probe crashed: ${err?.stack || err}`);
  }
}
