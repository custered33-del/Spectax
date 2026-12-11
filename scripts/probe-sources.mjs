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
  for (const u of ['Rainmaker1973']) {
    const r = await get(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${u}`, { headers: { Referer: 'https://platform.twitter.com/' } });
    if (r.status === 429) say(`x rate limit ${u}`, `retry-after ${r.headers.get('retry-after')} reset ${r.headers.get('x-rate-limit-reset')} remaining ${r.headers.get('x-rate-limit-remaining')} limit ${r.headers.get('x-rate-limit-limit')}`);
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
    if (tweets[0] && !globalThis.__xs) (globalThis.__xs = 1), sample('x tweet', trim(tweets[0])), sample('x entry keys', { entry: Object.keys(entries[0] || {}), content: Object.keys(entries[0]?.content || {}), tweet: Object.keys(tweets[0]) });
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
// No signed discovery feed: check the live pages of creators who often go live.
const TT_LIVE_CANDIDATES = [
  'tiktok', 'tiktoklive_us', 'skynews', 'euronews', 'abcnews', 'nbcnews', 'cbsnews', 'foxnews', 'aljazeeraenglish', 'bbcnews',
  'nba', 'espn', 'ishowspeed', 'kaicenat', 'jynxzi', 'adinross', 'ninja', 'valkyrae', 'ibai', 'loud_coringa',
  'zachking', 'khaby.lame', 'mrbeast', 'charlidamelio', 'bellapoarch', 'gordonramsayofficial', 'nasa', 'natgeo', 'cnn', 'dailymail',
];
async function probeTikTokLive() {
  const live = [];
  const rooms = [];
  await Promise.all(
    TT_LIVE_CANDIDATES.map(async (u) => {
      const r = await get(`https://www.tiktok.com/@${u}/live`, { timeout: 10000 });
      const room = r.text.match(/"roomId":"(\d{8,25})"/)?.[1];
      const status = r.text.match(/"liveRoom":\{[^]*?"status":(\d)/)?.[1] || r.text.match(/"status":(\d)/)?.[1];
      if (room) rooms.push({ u, room, status });
      if (status === '2') live.push({ u, room });
    }),
  );
  say('tiktok live pages', `${rooms.length}/${TT_LIVE_CANDIDATES.length} have a room; live by page status: ${live.map((l) => l.u).join(', ') || 'none'}`);
  if (rooms.length) {
    const ids = rooms.map((r) => r.room);
    const a = await get(`https://webcast.tiktok.com/webcast/room/check_alive/?aid=1988&room_ids=${ids.join(',')}`);
    let alive = [];
    try {
      alive = JSON.parse(a.text).data.filter((d) => d.alive).map((d) => d.room_id_str);
    } catch {
      /* not json */
    }
    say('tiktok check_alive', `HTTP ${a.status}: alive ${alive.length}: ${rooms.filter((r) => alive.includes(r.room)).map((r) => r.u).join(', ')}`);
    for (const room of alive.slice(0, 2)) {
      const d = await get(`https://webcast.tiktok.com/webcast/room/info/?aid=1988&room_id=${room}`);
      let j = null;
      try {
        j = JSON.parse(d.text);
      } catch {
        /* not json */
      }
      const data = j?.data || {};
      const pull = data.stream_url || {};
      sample('tiktok live room', trim({ status: data.status, title: data.title, user_count: data.user_count, owner: { display_id: data.owner?.display_id, nickname: data.owner?.nickname, avatar_thumb: data.owner?.avatar_thumb }, cover: data.cover, stream_url: pull }));
      const flvs = pull.flv_pull_url || {};
      const hls = pull.hls_pull_url;
      const flv = flvs.SD1 || flvs.SD2 || Object.values(flvs)[0];
      for (const [kind, url] of [['hls', hls], ['flv', flv]]) {
        if (!url) continue;
        const s = await get(url, { headers: { Origin: 'https://custered33-del.github.io', Range: 'bytes=0-4000' }, timeout: 15000 });
        say(`tiktok stream ${kind} (${data.owner?.display_id})`, `HTTP ${s.status} ${s.error || ''} in ${s.ms} ms, type ${s.headers.get('content-type')}, CORS ${s.headers.get('access-control-allow-origin') || 'none'}, host ${new URL(url).host}, starts ${s.text.slice(0, 60).replace(/\s+/g, ' ')}`);
      }
    }
  }
}

// ── TikTok LIVE: where to find more people who are live ──
const CANDIDATES = [
  'aljazeeraenglish', 'skynews', 'abcnews', 'nbcnews', 'cbsnews', 'trtworld', 'dwnews', 'france24_english', 'cgtnofficial', 'wion',
  'ndtv', 'reuters', 'apnews', 'nytimes', 'washingtonpost', 'guardian', 'itvnews', 'channel4news', 'gbnews', 'newsmax',
  'ishowspeed', 'kaicenat', 'jynxzi', 'ninja', 'tfue', 'xqc', 'pokimane', 'sykkuno', 'dukedennis', 'fanum',
  'stableronaldo', 'lacy', 'plaqueboymax', 'agent00', 'bigdawsstv', 'ibai', 'auronplay', 'elrubius', 'thegrefg', 'rivers_gg',
  'loud_coringa', 'gaules', 'casimiro', 'tiktoklive', 'tiktoklive_us', 'tiktokgaming', 'tiktok_uk', 'livenation', 'nfl', 'nba',
  'premierleague', 'ufc', 'wwe', 'f1', 'espn', 'bleacherreport', 'houseofhighlights', 'twitch', 'mrbeast', 'khaby.lame',
];
async function probeTikTokMore() {
  for (const url of ['https://www.tiktok.com/live', 'https://www.tiktok.com/live/gaming', 'https://www.tiktok.com/explore']) {
    const r = await get(url);
    const rooms = uniq([...r.text.matchAll(/"roomId":"(\d{8,25})"/g)].map((m) => m[1]));
    const users = uniq([...r.text.matchAll(/"uniqueId":"([\w.]{2,24})"/g)].map((m) => m[1]));
    say(`tiktok page ${url}`, `HTTP ${r.status} ${r.error || ''} in ${r.ms} ms, ${r.text.length} bytes, ${rooms.length} roomIds, ${users.length} users: ${users.slice(0, 12).join(',')}; scripts: ${uniq([...r.text.matchAll(/<script id="([\w-]+)"/g)].map((m) => m[1])).join(',')}`);
  }
  const found = [];
  let extraUsers = [];
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: 8 }, async (_, w) => {
      for (let i = w; i < CANDIDATES.length; i += 8) {
        const u = CANDIDATES[i];
        const r = await get(`https://www.tiktok.com/@${u}/live`, { timeout: 10000 });
        const room = r.text.match(/"roomId":"(\d{8,25})"/)?.[1];
        const others = uniq([...r.text.matchAll(/"uniqueId":"([\w.]{2,24})"/g)].map((m) => m[1])).filter((x) => x.toLowerCase() !== u.toLowerCase());
        extraUsers.push(...others);
        if (room) found.push({ u, room });
      }
    }),
  );
  say('tiktok candidates', `${found.length}/${CANDIDATES.length} pages had a roomId in ${Date.now() - t0} ms; no room: ${CANDIDATES.filter((c) => !found.some((f) => f.u === c)).join(',')}`);
  extraUsers = uniq(extraUsers);
  say('tiktok other users on live pages', `${extraUsers.length}: ${extraUsers.slice(0, 40).join(',')}`);
  const a = await get(`https://webcast.tiktok.com/webcast/room/check_alive/?aid=1988&room_ids=${found.map((f) => f.room).join(',')}`);
  let alive = [];
  try {
    alive = (JSON.parse(a.text).data || []).filter((d) => d.alive).map((d) => String(d.room_id_str || d.room_id));
  } catch {
    /* not json */
  }
  say('tiktok candidates live now', `HTTP ${a.status}: ${alive.length} live: ${found.filter((f) => alive.includes(f.room)).map((f) => f.u).join(',')}`);
}

// ── X: which public endpoints answer, and may a web page read them (CORS)? ──
async function probeXCors() {
  const origin = { Origin: 'https://custered33-del.github.io', Referer: 'https://custered33-del.github.io/' };
  const tokenFor = (id) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const widget = 'dnt=true&embedId=twitter-widget-0&frame=false&hideBorder=false&hideFooter=false&hideHeader=false&hideScrollBar=false&lang=en&origin=https%3A%2F%2Fcustered33-del.github.io%2FSpectax%2F&theme=dark';
  for (const [label, url, headers] of [
    ['timeline plain', 'https://syndication.twitter.com/srv/timeline-profile/screen-name/NASA', { Referer: 'https://platform.twitter.com/' }],
    ['timeline widget', `https://syndication.twitter.com/srv/timeline-profile/screen-name/NASA?${widget}`, { Referer: 'https://platform.twitter.com/' }],
    ['timeline from app', 'https://syndication.twitter.com/srv/timeline-profile/screen-name/wonderofscience', origin],
    ['cdn timeline', 'https://cdn.syndication.twimg.com/timeline/profile?screen_name=NASA', origin],
    ['tweet-result', `https://cdn.syndication.twimg.com/tweet-result?id=1854900000000000000&lang=en&token=${tokenFor('1854900000000000000')}`, origin],
    ['tweet-result 20', `https://cdn.syndication.twimg.com/tweet-result?id=20&lang=en&token=${tokenFor('20')}`, origin],
    ['embed page', 'https://platform.twitter.com/embed/Tweet.html?id=20&theme=dark', {}],
  ]) {
    const r = await get(url, { headers, timeout: 10000 });
    const ids = uniq([...r.text.matchAll(/"id_str":"(\d{10,25})"/g)].map((m) => m[1]));
    say(
      `x ${label}`,
      `HTTP ${r.status} ${r.error || ''} in ${r.ms} ms, ${r.text.length} bytes, ${ids.length} ids, CORS ${r.headers.get('access-control-allow-origin') || 'none'}, limit ${r.headers.get('x-rate-limit-limit')} remaining ${r.headers.get('x-rate-limit-remaining')} reset ${r.headers.get('x-rate-limit-reset')}, frame ${r.headers.get('x-frame-options') || '-'} / ${(r.headers.get('content-security-policy') || '').match(/frame-ancestors[^;]*/)?.[0] || '-'}, starts ${r.text.slice(0, 80).replace(/\s+/g, ' ')}`,
    );
  }
}

// ── X: find post ids with a web search, then read each post (tweet-result) ──
async function probeXSearch() {
  const tokenFor = (id) => ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  const all = [];
  const since = new Date(Date.now() - 20 * 86400e3).toISOString().slice(0, 10).replace(/-/g, '');
  const grab = (text) => {
    let t = text;
    try {
      t = decodeURIComponent(text);
    } catch {
      /* keep it as it is */
    }
    return uniq([...t.matchAll(/(?:x|twitter)\.com\/(\w{1,15})\/status(?:es)?\/(\d{10,25})/g)].map((m) => `${m[1]}/${m[2]}`));
  };
  for (const [label, url] of [
    ['wayback NASA', `https://web.archive.org/cdx/search/cdx?url=x.com/NASA/status/*&output=json&from=${since}&limit=300&fl=original,timestamp&filter=statuscode:200&collapse=urlkey`],
    ['wayback Rainmaker1973', `https://web.archive.org/cdx/search/cdx?url=x.com/Rainmaker1973/status/*&output=json&from=${since}&limit=300&fl=original,timestamp&collapse=urlkey`],
    ['wayback twitter.com SpaceX', `https://web.archive.org/cdx/search/cdx?url=twitter.com/SpaceX/status/*&output=json&from=${since}&limit=300&fl=original,timestamp&collapse=urlkey`],
    ['bing NASA', `https://www.bing.com/search?q=${encodeURIComponent('site:x.com/NASA/status')}&setlang=en&cc=GB&count=50`],
    ['reddit domain', 'https://www.reddit.com/domain/x.com/top.json?t=day&limit=100'],
    ['reddit old domain', 'https://old.reddit.com/domain/x.com/hot.json?limit=100'],
    ['hn algolia', 'https://hn.algolia.com/api/v1/search_by_date?tags=story&query=x.com%20status&hitsPerPage=100'],
    ['bluesky', 'https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=x.com&domain=x.com&limit=100&sort=latest'],
  ]) {
    const r = await get(url, { timeout: 15000 });
    const ids = grab(r.text);
    say(`x ids ${label}`, `HTTP ${r.status} ${r.error || ''} in ${r.ms} ms, ${r.text.length} bytes, ${ids.length} posts: ${ids.slice(0, 6).join(' ')} … ${ids.slice(-3).join(' ')}`);
    all.push(...ids.map((x) => x.split('/')[1]));
  }
  const ids = uniq(all);
  let shown = 0;
  let video = 0;
  const years = [];
  for (const id of ids.slice(0, 25)) {
    const r = await get(`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${tokenFor(id)}`, { timeout: 8000 });
    let j = null;
    try {
      j = JSON.parse(r.text);
    } catch {
      /* empty or not json */
    }
    if (!j?.id_str) continue;
    shown++;
    years.push(String(j.created_at).slice(0, 7));
    const hasVideo = (j.mediaDetails || []).some((m) => m.type === 'video' || m.type === 'animated_gif');
    if (hasVideo) video++;
    if (shown === 1) sample('x tweet-result keys', { keys: Object.keys(j), user: Object.keys(j.user || {}) });
    if (hasVideo && video === 1) sample('x tweet-result video', trim(j));
  }
  say('x tweet-result', `${shown}/${Math.min(25, ids.length)} posts read, ${video} with video, months: ${years.join(',')}`);
}

// ── X video files: what makes video.twimg.com say yes? ──
async function probeXVideo() {
  const { sharedXPostIds, xPostsById } = await import('../server/scraper.mjs');
  const posts = await xPostsById((await sharedXPostIds()).slice(0, 30), 4);
  const vids = posts.flatMap((p) => p.media.filter((m) => m.mp4)).slice(0, 3);
  for (const m of vids) {
    for (const [label, headers] of [
      ['nothing', {}],
      ['range', { Range: 'bytes=0-1023' }],
      ['referer app', { Referer: 'https://custered33-del.github.io/' }],
      ['referer app + range', { Referer: 'https://custered33-del.github.io/', Range: 'bytes=0-1023' }],
      ['referer x', { Referer: 'https://x.com/' }],
      ['origin app', { Origin: 'https://custered33-del.github.io' }],
    ]) {
      const r = await get(m.mp4, { headers: { 'User-Agent': UA, ...headers }, timeout: 10000 });
      say(`x video ${label}`, `HTTP ${r.status} ${r.error || ''}, ${r.headers.get('content-type')}, ${r.text.length} bytes, CORS ${r.headers.get('access-control-allow-origin') || 'none'} · ${m.mp4.replace(/^https:\/\/video\.twimg\.com/, '')}`);
    }
    const poster = await get(`${m.poster}?name=small`, { headers: { Referer: 'https://custered33-del.github.io/' } });
    say('x poster', `HTTP ${poster.status}, ${poster.headers.get('content-type')}`);
  }
}

for (const [name, fn] of [['X video', probeXVideo]]) {
  try {
    await fn();
  } catch (err) {
    say(name, `probe crashed: ${err?.stack || err}`);
  }
}
