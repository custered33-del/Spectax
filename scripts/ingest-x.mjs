/**
 * Collects X posts for the app's "From X" row and X tab into one file (x.json).
 * Two sources, both what X serves for embeds on other sites:
 *  - the timelines of the accounts in src/lib/xposts.js (one at a time; X often
 *    says "too many requests" to servers, then this stops asking);
 *  - posts people linked to lately (Hacker News' public search), read one by one.
 * Posts from the live site's previous x.json are kept, so a thin run still ships
 * a full set.
 *
 *   node scripts/ingest-x.mjs [out=public/x.json]
 *   PREVIOUS_X_URL=https://…/x.json   the live file to merge with (optional)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { X_ACCOUNTS, mergePosts } from '../src/lib/xposts.js';
import { xTimeline, sharedXPostIds, xPostsById } from '../server/scraper.mjs';

const out = process.argv[2] || 'public/x.json';
const KEEP = 400;
const KEEP_DAYS = 45;
const NEW_PER_RUN = 160;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let previous = [];
if (process.env.PREVIOUS_X_URL) {
  try {
    const res = await fetch(process.env.PREVIOUS_X_URL, { signal: AbortSignal.timeout(15000) });
    if (res.ok) previous = (await res.json()).posts || [];
  } catch {
    /* first run, or the site is down: start fresh */
  }
}

// 1. Timelines, until X says no
const fromTimelines = [];
let read = 0;
for (const user of [...X_ACCOUNTS].sort(() => Math.random() - 0.5)) {
  let r;
  try {
    r = await xTimeline(user);
  } catch (e) {
    console.log(`@${user}: ${e.name === 'TimeoutError' ? 'timed out' : e.message}`);
    continue;
  }
  if (r.status === 429) {
    console.log(`@${user}: X says too many requests; no more timelines this run`);
    break;
  }
  read++;
  console.log(`@${user}: HTTP ${r.status}, ${r.posts.length} posts`);
  fromTimelines.push(r.posts);
  await wait(1500);
}

// 2. Posts people shared (only ones we don't have yet)
const have = new Set(previous.map((p) => p.post_id));
const ids = (await sharedXPostIds()).filter((id) => !have.has(id));
const shared = await xPostsById(ids.slice(0, NEW_PER_RUN), 4);
console.log(`shared posts: ${ids.length} new ids, ${shared.length} readable (${shared.filter((p) => p.media.some((m) => m.mp4)).length} with video)`);

const cutoff = new Date(Date.now() - KEEP_DAYS * 86400e3).toISOString();
const posts = mergePosts([...fromTimelines, shared, previous], KEEP).filter((p) => !p.created_at || p.created_at > cutoff);
const fresh = fromTimelines.flat().length + shared.length;
const videos = posts.filter((p) => p.media.some((m) => m.mp4)).length;
console.log(`::notice::X posts: ${fresh} new (${read}/${X_ACCOUNTS.length} timelines, ${shared.length} shared), ${previous.length} from before, ${posts.length} in x.json (${videos} with video)`);
if (!posts.length) console.log('::warning::no X posts at all; the app just won’t show the X row');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ updated: new Date().toISOString(), posts }));
