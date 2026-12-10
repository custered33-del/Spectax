/**
 * Runs the live scraper (server/scraper.mjs) against the real YouTube and TikTok
 * and prints what it found, so a CI log shows whether search, "more", channels
 * and related videos still work. Exits 1 if the search finds nothing at all.
 *
 *   node scripts/scraper-selftest.mjs
 */
import { search, more, channel, related } from '../server/scraper.mjs';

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
    say(`channel ${platform} ${id}`, `${c.out.channel?.name} (${c.out.channel?.subscribers || 0} subs): ${v.length} videos (${count(v, 'short')} shorts, ${count(v, 'long')} long), ${c.out.related?.length || 0} related channels in ${c.ms} ms`);
  } else warn(`channel ${platform} ${id}`, 'nothing found');
}

const n = await step('search by name', () => channel('youtube', 'Veritasium'));
if (n.out) say('channel by name "Veritasium"', `${n.out.channel?.id} · ${n.out.videos.length} videos`);

if (!ok) {
  console.log('::error::the live search found nothing; YouTube may have changed its page layout');
  process.exit(1);
}
