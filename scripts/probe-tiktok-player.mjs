/**
 * Opens the live Spectax site in a phone browser (iPhone Safari's engine, and
 * Android Chrome's) with only TikToks on, and reports what TikTok's embed player
 * does: the messages it sends, whether a video plays, and whether the app says
 * "Can't play this one here". Run in GitHub Actions (it needs the real TikTok).
 *
 *   SITE=https://<user>.github.io/<repo>/ node scripts/probe-tiktok-player.mjs
 */
import { chromium, webkit, devices } from 'playwright';
import { mkdirSync } from 'node:fs';

const SITE = process.env.SITE;
const OUT = process.env.OUT || 'probe-shots';
mkdirSync(OUT, { recursive: true });
const say = (t, m) => console.log(`::notice title=${t}::${String(m).replace(/\n/g, ' ').slice(0, 1500)}`);

const ONLY_TIKTOK = JSON.stringify({ tiktok: true, shorts: false, youtube: false, twitch: false, lives: false, x: false });

// Inside TikTok's player on the slide on screen: is its video paused / loading / broken,
// what is under the middle of the screen (where a person taps), and where are its buttons
async function inside(page, device) {
  const cx = device.viewport.width / 2;
  const cy = device.viewport.height / 2;
  const top = await page.evaluate(([x, y]) => {
    const el = document.querySelector('.snap-y');
    const i = Math.round(el.scrollTop / el.clientHeight);
    const s = el.querySelectorAll('section')[i];
    const f = s?.querySelector('iframe[src*="tiktok.com/player"]');
    const at = document.elementFromPoint(x, y);
    const r = f?.getBoundingClientRect();
    const mine = window.__tt.filter((m) => f && m.src === f.contentWindow);
    return {
      atMiddle: at ? `${at.tagName.toLowerCase()}${at.dataset.testid ? `[${at.dataset.testid}]` : ''}` : null,
      frame: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
      states: mine.filter((m) => /onStateChange|onPlayerError|onPlayerReady/.test(m.data)).slice(-6).map((m) => `${m.t}:${(m.data.match(/"type":"(\w+)"/) || [])[1]}=${(m.data.match(/"value":(\d+|\{[^}]*\})/) || [])[1] ?? ''}`),
    };
  }, [cx, cy]);
  const handle = await page.evaluateHandle(() => {
    const el = document.querySelector('.snap-y');
    const i = Math.round(el.scrollTop / el.clientHeight);
    return el.querySelectorAll('section')[i]?.querySelector('iframe[src*="tiktok.com/player"]') || null;
  });
  const frame = await handle.asElement()?.contentFrame();
  if (!frame || !top.frame) return { top, inner: null };
  const inner = await frame
    .evaluate(([x, y]) => {
      const desc = (e) => {
        if (!e) return null;
        const cls = String(e.className?.baseVal ?? e.className ?? '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
        const label = e.getAttribute?.('aria-label') || e.getAttribute?.('data-e2e') || '';
        return `${e.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${label ? `[${label}]` : ''}`;
      };
      const chain = [];
      for (let e = document.elementFromPoint(x, y); e && chain.length < 4; e = e.parentElement) chain.push(desc(e));
      const videos = [...document.querySelectorAll('video')].map((v) => ({
        paused: v.paused, muted: v.muted, t: Number(v.currentTime.toFixed(2)), ready: v.readyState, net: v.networkState,
        err: v.error ? v.error.code : null, src: Boolean(v.currentSrc), auto: v.autoplay,
      }));
      const clickable = [...document.querySelectorAll('button, [role="button"], [class*="play" i], [class*="Play"], svg')]
        .map((e) => [e, e.getBoundingClientRect()])
        .filter(([, r]) => r.width > 8 && r.height > 8 && r.bottom > 0 && r.right > 0)
        .slice(0, 8)
        .map(([e, r]) => `${desc(e)}@${Math.round(r.x + r.width / 2)},${Math.round(r.y + r.height / 2)}`);
      return { size: `${innerWidth}x${innerHeight}`, videos, middle: chain, clickable, text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 100) };
    }, [cx - top.frame.x, cy - top.frame.y])
    .catch((e) => ({ failed: String(e).slice(0, 120) }));
  return { top, inner };
}

async function run(name, browserType, device, { args = [], slow = false, swipes = 0 } = {}) {
  const browser = await browserType.launch({ args });
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  await ctx.addInitScript((sources) => {
    localStorage.setItem('spectax:allow-browser', '1');
    localStorage.setItem('spectax:sources', sources);
    window.__tt = [];
    window.__frames = [];
    new MutationObserver(() => {
      for (const f of document.querySelectorAll('iframe[src*="tiktok.com/player"]')) {
        if (f.__seen) continue;
        f.__seen = performance.now();
        const rec = { id: f.src.match(/v1\/(\d+)/)?.[1], added: Math.round(f.__seen), loaded: null, first: null, ready: null };
        window.__frames.push(rec);
        f.__rec = rec;
        f.addEventListener('load', () => (rec.loaded = Math.round(performance.now() - f.__seen)));
      }
    }).observe(document, { childList: true, subtree: true });
    addEventListener(
      'message',
      (e) => {
        if (!/tiktok/.test(e.origin)) return;
        const frames = [...document.querySelectorAll('iframe')];
        const fromOurFrame = frames.some((f) => f.contentWindow === e.source);
        let d = e.data;
        const kind = typeof d;
        if (kind === 'string') {
          try {
            d = JSON.parse(d);
          } catch {
            /* keep */
          }
        }
        window.__tt.push({ t: Math.round(performance.now()), origin: e.origin, fromOurFrame, kind, data: JSON.stringify(d).slice(0, 160) });
        Object.defineProperty(window.__tt[window.__tt.length - 1], 'src', { value: e.source, enumerable: false });
        const f = frames.find((x) => x.contentWindow === e.source);
        if (f?.__rec) {
          if (f.__rec.first == null) f.__rec.first = Math.round(performance.now() - f.__seen);
          if (f.__rec.ready == null && /onPlayerReady/.test(JSON.stringify(d))) f.__rec.ready = Math.round(performance.now() - f.__seen);
        }
      },
      true,
    );
  }, ONLY_TIKTOK);
  const page = await ctx.newPage();
  if (slow) {
    // A phone on an ordinary mobile connection: ~1.6 Mbit/s down, 150 ms each way, CPU 4x slower
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 90000 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const docs = [];
  page.on('response', (r) => {
    if (/tiktok\.com\/player/.test(r.url())) docs.push(`${r.status()} ${r.url().replace(/\?.*/, '')}`);
  });
  page.on('requestfailed', (r) => /tiktok/.test(r.url()) && docs.push(`FAILED ${r.failure()?.errorText} ${r.url().slice(0, 100)}`));

  await page.goto(SITE, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Start watching' }).click({ timeout: 20000 });
  await page.locator('section[aria-label]').first().waitFor({ timeout: 20000 });
  for (let n = 0; n < 3; n++) {
    await page.waitForTimeout(12000);
    const st = await page.evaluate(() => {
      const el = document.querySelector('.snap-y');
      const i = el ? Math.round(el.scrollTop / el.clientHeight) : -1;
      const s = el?.querySelectorAll('section')[i];
      const f = s?.querySelector('iframe');
      return {
        slide: i,
        title: s?.getAttribute('aria-label')?.slice(0, 40),
        frame: f?.src?.replace(/\?.*/, '') || null,
        cantPlay: document.body.innerText.includes('Can’t play this one here'),
        tapToPlay: /Tap to play/.test(document.body.innerText),
        cover: Boolean(s?.querySelector('[data-testid="tt-cover"]')),
        msgs: window.__tt.length,
      };
    });
    await page.screenshot({ path: `${OUT}/${name}-${n}.png` });
    say(`${name} after ${(n + 1) * 12}s`, JSON.stringify(st));
    say(`${name} inside after ${(n + 1) * 12}s`, JSON.stringify(await inside(page, device)));
  }
  for (let k = 0; k < swipes; k++) {
    await page.evaluate(() => {
      const el = document.querySelector('.snap-y');
      el.scrollBy({ top: el.clientHeight, behavior: 'instant' });
    });
    await page.waitForTimeout(14000);
    const look = () =>
      page.evaluate(() => {
        const el = document.querySelector('.snap-y');
        const i = Math.round(el.scrollTop / el.clientHeight);
        const s = el.querySelectorAll('section')[i];
        return {
          slide: i,
          cantPlay: document.body.innerText.includes('Can’t play this one here'),
          tapToPlay: /Tap to play/.test(document.body.innerText),
          spinner: Boolean(s?.querySelector('[data-testid="tt-cover"] .animate-spin')),
          playing: !s?.querySelector('[data-testid="tt-cover"]'),
        };
      });
    const st = await look();
    say(`${name} inside swipe ${k + 1}`, JSON.stringify(await inside(page, device)));
    // stuck asking for a tap? tap the middle (TikTok's play button), as a person would
    if (st.tapToPlay) {
      await page.mouse.click(device.viewport.width / 2, device.viewport.height / 2);
      await page.waitForTimeout(4000);
    }
    say(`${name} swipe ${k + 1}`, `${JSON.stringify(st)}${st.tapToPlay ? ` → after a tap ${JSON.stringify(await look())}` : ''}`);
  }
  say(`${name} frames`, JSON.stringify(await page.evaluate(() => window.__frames)));
  const log = await page.evaluate(() => window.__tt);
  const types = {};
  for (const m of log) {
    const k = `${m.fromOurFrame ? 'ours' : 'OTHER'}:${m.kind}:${(m.data.match(/"type":"(\w+)"/) || [])[1] || m.data.slice(0, 40)}`;
    types[k] = (types[k] || 0) + 1;
  }
  say(`${name} messages`, `${log.length} from TikTok: ${JSON.stringify(types)}`);
  say(`${name} first messages`, log.slice(0, 8).map((m) => `${m.t}ms ${m.origin} ours=${m.fromOurFrame} ${m.data}`).join(' | '));
  say(`${name} player pages`, docs.slice(0, 12).join(' | ') || 'none');
  if (errors.length) say(`${name} page errors`, errors.slice(0, 5).join(' | '));

  // Taps in the middle, as a person would (to pause / play, or when it asks for one)
  const look = () =>
    page.evaluate(() => {
      const el = document.querySelector('.snap-y');
      return {
        slide: Math.round(el.scrollTop / el.clientHeight),
        cantPlay: document.body.innerText.includes('Can’t play this one here'),
        tapToPlay: /Tap to play/.test(document.body.innerText),
        errors: window.__tt.filter((m) => /onPlayerError/.test(m.data)).map((m) => m.data.slice(0, 90)).slice(-2),
        last: window.__tt.slice(-3).map((m) => m.data.slice(0, 70)),
      };
    });
  for (let k = 1; k <= 3; k++) {
    const before = await look();
    await page.mouse.click(device.viewport.width / 2, device.viewport.height / 2);
    await page.waitForTimeout(5000);
    const after = await look();
    await page.screenshot({ path: `${OUT}/${name}-tap${k}.png` });
    say(`${name} tap ${k}`, `before ${JSON.stringify(before)} → after ${JSON.stringify(after)}`);
    say(`${name} inside after tap ${k}`, JSON.stringify(await inside(page, device)));
  }
  await browser.close();
}

// The bare embed, outside Spectax: does TikTok's player talk at all?
async function bare(name, browserType, device) {
  const browser = await browserType.launch();
  const ctx = await browser.newContext({ ...device });
  const page = await ctx.newPage();
  await page.goto(SITE, { waitUntil: 'domcontentloaded' });
  const ids = await page.evaluate(async () => {
    const r = await fetch('catalog.json');
    const j = await r.json();
    const rows = j.videos || j;
    return rows.filter((v) => (v.platform || v.p) === 'tiktok' || /^\d{18,20}$/.test(String(v.video_id || v.v || ''))).slice(0, 3).map((v) => String(v.video_id || v.v));
  });
  say(`${name} bare ids`, ids.join(','));
  await page.evaluate((id) => {
    window.__bare = [];
    addEventListener('message', (e) => /tiktok/.test(e.origin) && window.__bare.push(typeof e.data === 'string' ? e.data.slice(0, 160) : JSON.stringify(e.data).slice(0, 160)));
    document.body.innerHTML = `<iframe id="f" src="https://www.tiktok.com/player/v1/${id}?autoplay=1&controls=1" style="width:360px;height:640px" allow="autoplay; fullscreen"></iframe>`;
  }, ids[0]);
  await page.waitForTimeout(10000);
  const got = await page.evaluate(() => window.__bare);
  say(`${name} bare player`, `${got.length} messages: ${got.slice(0, 6).join(' | ')}`);
  await page.screenshot({ path: `${OUT}/${name}-bare.png` });
  await browser.close();
}

for (const [name, type, device, opts] of [
  ['iphone', webkit, devices['iPhone 14'], { swipes: 3 }],
  // Like a phone: slow mobile data, slower CPU, and no video may start by itself (iPhone Low Power Mode)
  ['phone-slow', chromium, devices['Pixel 7'], { slow: true, swipes: 3, args: ['--autoplay-policy=user-gesture-required'] }],
  ['phone-noautoplay', chromium, devices['Pixel 7'], { swipes: 2, args: ['--autoplay-policy=user-gesture-required'] }],
]) {
  try {
    await run(name, type, device, opts);
  } catch (err) {
    say(`${name} crashed`, err?.stack || err);
  }
}
