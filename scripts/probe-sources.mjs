/**
 * What can Spectax show from X, YouTube Live and TikTok LIVE?
 * Run in GitHub Actions (the dev sandbox can't reach these sites):
 *   node scripts/probe-sources.mjs
 * Prints one ::notice line per check (status, sizes, what was found) and a few
 * "SAMPLE" lines with trimmed JSON so the parsers can be written against real data.
 * Read-only GETs (and YouTube's public search POST) against fixed public URLs.
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const say = (name, msg) => console.log(`::notice title=${name}::${String(msg).replace(/\n/g, ' ').slice(0, 900)}`);
const sample = (name, obj) => console.log(`SAMPLE ${name} ${JSON.stringify(obj).slice(0, 6000)}`);

async function get(url, { headers = {}, timeout = 12000, method = 'GET', body } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  const t0 = Date.now();
  try {
    const res = await fetch(url, { method, body, headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9', ...headers }, redirect: 'follow', signal: ctrl.signal });
    const text = await res.text();
    return { status: res.status, text, headers: res.headers, ms: Date.now() - t0, url: res.url };
  } catch (err) {
    return { status: 0, text: '', headers: new Headers(), ms: Date.now() - t0, error: err?.cause?.code || err?.name || String(err) };
  } finally {
    clearTimeout(t);
  }
}
const uniq = (a) => [...new Set(a)];
const nextData = (html) => {
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  try {
    return m ? JSON.parse(m[1]) : null;
  } catch {
    return null;
  }
};
// Shorten a JSON value for printing: long strings cut, long arrays cut to 3.
const trim = (v, d = 0) => {
  if (Array.isArray(v)) return v.slice(0, d > 3 ? 1 : 3).map((x) => trim(x, d + 1));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, d > 7 ? typeof x : trim(x, d + 1)]));
  if (typeof v === 'string' && v.length > 160) return v.slice(0, 160) + '…';
  return v;
};

// ── X ────────────────────────────────────────────────────
async function probeX() {
  let firstVideo = null;
  for (const u of ['NASA', 'Rainmaker1973', 'wonderofscience', 'NatGeo', 'historyinmemes', 'SpaceX']) {
    const r = await get(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${u}`);
    const data = nextData(r.text);
    const entries = data?.props?.pageProps?.timeline?.entries || [];
    const tweets = entries.map((e) => e?.content?.tweet).filter(Boolean);
    const withVideo = tweets.filter((t) => (t.extended_entities?.media || t.entities?.media || []).some((m) => m.type === 'video' || m.type === 'animated_gif'));
    const withPhoto = tweets.filter((t) => (t.extended_entities?.media || t.entities?.media || []).some((m) => m.type === 'photo'));
    const dates = tweets.map((t) => Date.parse(t.created_at)).filter(Boolean).sort((a, b) => b - a);
    say(
      `x timeline ${u}`,
      `HTTP ${r.status} ${r.error || ''} in ${r.ms} ms: pageProps keys ${Object.keys(data?.props?.pageProps || {}).join(',')}; ${entries.length} entries, ${tweets.length} tweets, ${withVideo.length} video, ${withPhoto.length} photo, newest ${dates[0] ? new Date(dates[0]).toISOString() : '?'}, oldest ${dates.at(-1) ? new Date(dates.at(-1)).toISOString() : '?'}, entry types ${uniq(entries.map((e) => e.type)).join(',')}`,
    );
    if (u === 'NASA' && tweets[0]) sample('x tweet', trim(tweets[0]));
    if (!firstVideo && withVideo[0]) {
      firstVideo = withVideo[0];
      sample('x video tweet', trim(firstVideo));
    }
  }
  const media = (firstVideo?.extended_entities?.media || firstVideo?.entities?.media || []).find((m) => m.video_info);
  const mp4s = (media?.video_info?.variants || []).filter((v) => v.content_type === 'video/mp4').sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  if (mp4s[0]) {
    for (const [label, headers] of [
      ['no referer', { Range: 'bytes=0-1000' }],
      ['from app', { Range: 'bytes=0-1000', Origin: 'https://custered33-del.github.io', Referer: 'https://custered33-del.github.io/Spectax/' }],
    ]) {
      const v = await get(mp4s.at(-1).url, { headers, timeout: 8000 });
      say(`x video file ${label}`, `HTTP ${v.status} ${v.error || ''}, type ${v.headers.get('content-type')}, CORS ${v.headers.get('access-control-allow-origin') || 'none'}, ${mp4s.length} mp4 sizes, url host ${new URL(mp4s[0].url).host}`);
    }
  } else say('x video file', 'no video found in timelines');
}

// ── YouTube Live ─────────────────────────────────────────
async function probeYouTubeLive() {
  const body = (query, params) => JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20261120.00.00', hl: 'en', gl: 'GB' } }, query, params });
  const r = await get('https://www.youtube.com/youtubei/v1/search?prettyPrint=false', { method: 'POST', body: body('live', 'EgJAAQ=='), headers: { 'Content-Type': 'application/json' } });
  let j = null;
  try {
    j = JSON.parse(r.text);
  } catch {
    /* not json */
  }
  const renderers = [];
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (o.videoRenderer) renderers.push(o.videoRenderer);
    for (const v of Object.values(o)) walk(v);
  };
  walk(j);
  say('yt live renderers', `HTTP ${r.status}: ${renderers.length} videoRenderers; keys ${Object.keys(renderers[0] || {}).join(',')}`);
  if (renderers[0]) sample('yt live videoRenderer', trim(renderers[0]));
  for (const v of renderers.slice(0, 3)) {
    const o = await get(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${v.videoId}`)}&format=json`);
    say(`yt live embeddable ${v.videoId}`, `oembed HTTP ${o.status}; watching ${v.viewCountText?.runs?.map((x) => x.text).join('') || v.viewCountText?.simpleText || '?'}`);
  }
}

// ── TikTok LIVE ──────────────────────────────────────────
async function probeTikTokLive() {
  const feeds = [
    ['webcast feed', 'https://webcast.tiktok.com/webcast/feed/?aid=1988&app_language=en&app_name=tiktok_web&browser_language=en&channel=tiktok_web&channel_id=86&content_type=0&device_platform=web_pc&hidden_banner=true&req_from=pc_web_suggested_host&count=20'],
    ['live discover api', 'https://www.tiktok.com/api/live/discover/get/?aid=1988&count=20'],
  ];
  const rooms = [];
  for (const [name, url] of feeds) {
    const r = await get(url, { headers: { Referer: 'https://www.tiktok.com/live' } });
    const ids = uniq([...r.text.matchAll(/"(?:id_str|roomId|room_id)":"?(\d{15,25})/g)].map((m) => m[1]));
    const names = uniq([...r.text.matchAll(/"(?:display_id|uniqueId|unique_id)":"([\w.]{2,24})"/g)].map((m) => m[1]));
    rooms.push(...ids);
    say(`tiktok ${name}`, `HTTP ${r.status} ${r.error || ''}: ${r.text.length} bytes, ${ids.length} rooms, users ${names.slice(0, 8).join(',')}; starts ${r.text.slice(0, 160)}`);
  }
  // The @user/live page: what does it carry, and does it list other live rooms?
  const page = await get('https://www.tiktok.com/@tiktok/live');
  const roomIds = uniq([...page.text.matchAll(/"roomId":"(\d{8,25})"/g)].map((m) => m[1]));
  const liveUsers = uniq([...page.text.matchAll(/"uniqueId":"([\w.]{2,24})"/g)].map((m) => m[1]));
  say('tiktok @tiktok/live page', `HTTP ${page.status}: ${roomIds.length} roomIds, users ${liveUsers.slice(0, 10).join(',')}, statuses ${uniq((page.text.match(/"status":\d/g) || [])).join(' ')}`);
  rooms.push(...roomIds);
  const tried = uniq(rooms).slice(0, 6);
  if (tried.length) {
    const alive = await get(`https://webcast.tiktok.com/webcast/room/check_alive/?aid=1988&room_ids=${tried.join(',')}`);
    say('tiktok check_alive', `HTTP ${alive.status}: ${alive.text.slice(0, 400)}`);
  }
  for (const room of tried.slice(0, 3)) {
    const d = await get(`https://webcast.tiktok.com/webcast/room/info/?aid=1988&room_id=${room}`);
    let j = null;
    try {
      j = JSON.parse(d.text);
    } catch {
      /* not json */
    }
    const data = j?.data || {};
    say(`tiktok room ${room}`, `HTTP ${d.status}: status_code ${j?.status_code}, room status ${data.status}, title "${(data.title || '').slice(0, 40)}", owner ${data.owner?.display_id || '?'}, viewers ${data.user_count ?? '?'}, keys ${Object.keys(data).slice(0, 30).join(',')}`);
    const pull = data.stream_url || {};
    const hls = pull.hls_pull_url || Object.values(pull.hls_pull_url_map || {})[0];
    const flv = pull.flv_pull_url && Object.values(pull.flv_pull_url)[0];
    if (data.status === 2) sample('tiktok room stream_url', trim(pull));
    for (const [kind, url] of [['hls', hls], ['flv', flv]]) {
      if (!url) continue;
      const s = await get(url, { headers: { Origin: 'https://custered33-del.github.io', Range: 'bytes=0-2000' }, timeout: 15000 });
      say(`tiktok stream ${kind}`, `HTTP ${s.status} ${s.error || ''} in ${s.ms} ms, type ${s.headers.get('content-type')}, CORS ${s.headers.get('access-control-allow-origin') || 'none'}, host ${new URL(url).host}, starts ${s.text.slice(0, 40).replace(/\s+/g, ' ')}`);
    }
  }
}

for (const [name, fn] of [['X', probeX], ['YouTube Live', probeYouTubeLive], ['TikTok LIVE', probeTikTokLive]]) {
  try {
    await fn();
  } catch (err) {
    say(name, `probe crashed: ${err?.stack || err}`);
  }
}
