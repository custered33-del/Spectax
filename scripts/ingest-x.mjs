/**
 * Collects recent X posts for the app's "From X" shelf into one file (x.json).
 * Reads X's public embed timelines (what embedded profiles show on other sites),
 * one account at a time, and stops as soon as X says "too many requests". Posts
 * from the live site's previous x.json are kept, so a short run still ships a
 * full set.
 *
 *   node scripts/ingest-x.mjs [out=public/x.json]
 *   PREVIOUS_X_URL=https://…/x.json   the live file to merge with (optional)
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { X_ACCOUNTS, postsFromTimeline, mergePosts } from '../src/lib/xposts.js';

const out = process.argv[2] || 'public/x.json';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const KEEP_DAYS = 45;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function timeline(user) {
  const res = await fetch(`https://syndication.twitter.com/srv/timeline-profile/screen-name/${user}`, {
    headers: { 'User-Agent': UA, Referer: 'https://platform.twitter.com/', 'Accept-Language': 'en-GB,en;q=0.9' },
    signal: AbortSignal.timeout(15000),
  });
  return { status: res.status, posts: res.ok ? postsFromTimeline(await res.text()) : [] };
}

let previous = [];
if (process.env.PREVIOUS_X_URL) {
  try {
    const res = await fetch(process.env.PREVIOUS_X_URL, { signal: AbortSignal.timeout(15000) });
    if (res.ok) previous = (await res.json()).posts || [];
  } catch {
    /* first run, or the site is down: start fresh */
  }
}

const fresh = [];
let read = 0;
for (const user of [...X_ACCOUNTS].sort(() => Math.random() - 0.5)) {
  let r;
  try {
    r = await timeline(user);
  } catch (e) {
    console.log(`@${user}: ${e.name === 'TimeoutError' ? 'timed out' : e.message}`);
    continue;
  }
  if (r.status === 429) {
    console.log(`@${user}: X says too many requests; stopping here`);
    break;
  }
  read++;
  console.log(`@${user}: HTTP ${r.status}, ${r.posts.length} posts (${r.posts.filter((p) => p.media.some((m) => m.mp4)).length} with video)`);
  fresh.push(r.posts);
  await wait(1500);
}

const cutoff = new Date(Date.now() - KEEP_DAYS * 86400e3).toISOString();
const posts = mergePosts([...fresh, previous], 300).filter((p) => !p.created_at || p.created_at > cutoff);
const newCount = fresh.flat().length;
console.log(`::notice::X posts: ${newCount} read from ${read}/${X_ACCOUNTS.length} accounts, ${previous.length} kept from before, ${posts.length} in x.json`);
if (!posts.length) {
  console.log('::warning::no X posts at all; the app will just not show the X shelf');
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ updated: new Date().toISOString(), posts }));
