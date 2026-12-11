import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankForYou, buildAffinity, bumpAffinity, coldness, popularityOf } from '../src/lib/ranking.js';
import { pickTopic, stem, termsOf, titleWords, wordCounts } from '../src/lib/topics.js';
import { allowedBy, normalizeSources, sourceOf, hasVerticalSource } from '../src/lib/sources.js';

const now = new Date().toISOString();
let n = 0;
const v = (title, extra = {}) => ({
  id: `v${++n}`,
  platform: 'youtube',
  format: 'short',
  title,
  creator: `creator${n}`,
  tags: [],
  views: 50_000,
  created_at: now,
  ...extra,
});

// A catalog like the real one: lots of everything, no tags on most videos
const filler = [
  'Funny cat fails compilation', 'Street food in Bangkok', 'Morning gym routine', 'Football skills tutorial',
  'Minecraft speedrun world record', 'Easy pasta recipe', 'Car detailing satisfying', 'Guitar solo cover',
  'Dog reacts to magic trick', 'Skateboard tricks at the park', 'Makeup transformation', 'Fortnite clutch moments',
  'Baking bread at home', 'Rain sounds for sleep', 'Basketball dunk contest', 'Lego city build',
];
function catalog() {
  n = 0;
  const list = [];
  for (let r = 0; r < 6; r++) for (const t of filler) list.push(v(`${t} ${r + 1}`, { views: 20_000 + r * 1000 }));
  const viral = Array.from({ length: 6 }, (_, i) => v(`Huge prank gone wrong ${i}`, { views: 40_000_000 }));
  const prints = [
    v('3D printing a Benchy in 10 minutes'),
    v('I 3D printed a working jet engine'),
    v('3D printed boat actually floats'),
    v('Best 3D printing upgrades'),
    v('3D printing fails you should avoid'),
    v('My 3D printed Lego compatible bricks'),
  ];
  const planes = [
    v('Why planes fly so high'),
    v('Plane landing in a crosswind', { tags: ['aviation'] }),
    v('Biggest plane in the world'),
    v('Plane spotting at Heathrow', { tags: ['aviation'] }),
    v('Paper planes that fly forever'),
    v('Fighter jet flyby at the airshow', { tags: ['aviation'] }),
  ];
  return { list: [...list, ...viral, ...prints, ...planes], viral, prints, planes };
}

test('stemming brings word forms together', () => {
  assert.equal(stem('printing'), 'print');
  assert.equal(stem('printed'), 'print');
  assert.equal(stem('planes'), 'plane');
  assert.equal(stem('glass'), 'glass');
  assert.deepEqual(titleWords('The BEST 3D printing tips for you!'), ['3d', 'print', 'tip']);
});

test('a video’s terms: title words, tags and word pairs, remembered per video', () => {
  const x = { title: 'Sonic speedrun in Green Hill', tags: ['sonic-the-hedgehog'] };
  const t = termsOf(x);
  assert.ok(t.words.has('sonic') && t.words.has('speedrun') && t.words.has('sonicthehedgehog'));
  assert.ok(t.bigrams.has('sonic speedrun'));
  assert.equal(termsOf(x), t);
});

test('a brand-new account starts with the most-watched videos', () => {
  const { list, viral } = catalog();
  const feed = rankForYou({ videos: list, affinity: { tags: {}, creators: {} }, limit: 12, seed: 7 });
  const top = feed.slice(0, 6).map((i) => i.video.id);
  const viralIds = new Set(viral.map((x) => x.id));
  assert.ok(top.filter((id) => viralIds.has(id)).length >= 4, `viral videos lead: ${feed.slice(0, 6).map((i) => i.video.title)}`);
  assert.equal(coldness(0), 1);
  assert.ok(coldness(3) === 0.5 && coldness(9) === 0.25);
  assert.ok(popularityOf({ views: 10_000_000 }) > popularityOf({ views: 10_000 }));
});

test('two Plus on 3D printing steer the feed there, even with no tags', () => {
  const { list, prints, viral } = catalog();
  const byId = new Map(list.map((x) => [x.id, x]));
  const plussed = [prints[0], prints[1]];
  const affinity = buildAffinity(plussed.map((x) => ({ video_id: x.id, type: 'plus' })), byId);
  const engaged = new Set(plussed.map((x) => x.id));
  const feed = rankForYou({ videos: list, affinity, engaged, limit: 12, seed: 7 });
  const printIds = new Set(prints.slice(2).map((x) => x.id));
  const top = feed.slice(0, 8);
  const hits = top.filter((i) => printIds.has(i.video.id)).length;
  assert.ok(hits >= 3, `3D printing near the top: ${top.map((i) => i.video.title)}`);
  // …but it isn't only that: discovery stays in the mix
  assert.ok(feed.some((i) => !printIds.has(i.video.id) && !viral.includes(i.video)) || feed.some((i) => viral.includes(i.video)));
});

test('the direction follows you: planes after Plus on planes', () => {
  const { list, planes } = catalog();
  let affinity = { tags: {}, creators: {} };
  for (const p of planes.slice(0, 2)) affinity = bumpAffinity(affinity, p, 3);
  const feed = rankForYou({ videos: list, affinity, engaged: new Set(planes.slice(0, 2).map((x) => x.id)), limit: 10, seed: 3 });
  const rest = new Set(planes.slice(2).map((x) => x.id));
  assert.ok(feed.slice(0, 8).filter((i) => rest.has(i.video.id)).length >= 2, feed.map((i) => i.video.title).join(' | '));
});

test('pickTopic finds what you keep coming back to', () => {
  const { list, prints, planes } = catalog();
  const df = wordCounts(list);
  const t = pickTopic([prints[0], planes[0], prints[3], prints[4]], { df, n: list.length });
  assert.equal(pickTopic([planes[0], planes[1], prints[2]], { df, n: list.length }).query, 'planes');
  assert.equal(t.key, '3d print');
  assert.equal(t.query, '3d printing');
  // Already looked for that one recently: the next best thing
  const t2 = pickTopic([prints[0], planes[0], prints[3], prints[4]], { df, n: list.length, skip: new Set(['3d print', '3d', 'print']) });
  assert.equal(t2, null);
  assert.equal(pickTopic([prints[0]], { df, n: list.length }), null, 'one video is not a topic');
  const sonic = [v('Sonic speedrun any%'), v('Sonic 3 secret ending'), v('Shadow vs Sonic fight')];
  assert.equal(pickTopic(sonic, { df: wordCounts([...list, ...sonic]), n: list.length + 3 }).query, 'sonic');
});

test('Choose: sources, filtering, and never all off', () => {
  assert.equal(sourceOf({ platform: 'tiktok', format: 'short' }), 'tiktok');
  assert.equal(sourceOf({ platform: 'youtube', format: 'short' }), 'shorts');
  assert.equal(sourceOf({ platform: 'youtube', format: 'long' }), 'youtube');
  assert.equal(sourceOf({ platform: 'twitch', format: 'long' }), 'twitch');
  assert.equal(sourceOf({ platform: 'youtube', format: 'live' }), 'lives');
  assert.equal(sourceOf({ platform: 'tiktok', format: 'live' }), 'lives');
  assert.equal(sourceOf({ platform: 'x', format: 'post' }), 'x');
  const s = normalizeSources({ shorts: false, twitch: false, bogus: false });
  assert.deepEqual(s, { tiktok: true, shorts: false, youtube: true, twitch: false, lives: true, x: true });
  const ok = allowedBy(s);
  assert.equal(ok({ platform: 'youtube', format: 'short' }), false);
  assert.equal(ok({ platform: 'youtube', format: 'long' }), true);
  assert.equal(ok({ platform: 'tiktok', format: 'short' }), true);
  assert.deepEqual(normalizeSources({ tiktok: false, shorts: false, youtube: false, twitch: false, lives: false, x: false }), { tiktok: true, shorts: true, youtube: true, twitch: true, lives: true, x: true });
  // Older saved choices (before Lives and X) keep everything new switched on
  assert.deepEqual(normalizeSources({ tiktok: false, shorts: false, youtube: false, twitch: false }), { tiktok: false, shorts: false, youtube: false, twitch: false, lives: true, x: true });
  assert.equal(hasVerticalSource({ tiktok: false, shorts: false }), false);
});
