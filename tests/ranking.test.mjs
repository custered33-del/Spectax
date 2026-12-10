import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankForYou, buildAffinity, WEIGHTS } from '../src/lib/ranking.js';

const mk = (id, tags, creator = 'c' + id, extra = {}) => ({
  id, tags, creator, score: 10, created_at: new Date().toISOString(), ...extra,
});

const videos = [
  ...Array.from({ length: 30 }, (_, i) => mk('cat' + i, ['cats', 'pets'])),
  ...Array.from({ length: 30 }, (_, i) => mk('car' + i, ['cars', 'racing'])),
  ...Array.from({ length: 30 }, (_, i) => mk('cook' + i, ['cooking', 'food'])),
];
const byId = new Map(videos.map((v) => [v.id, v]));

test('weights match the Spectax spec', () => {
  assert.deepEqual({ ...WEIGHTS }, { view: 1, plus: 3, save: 4, iss: 5 });
});

test('affinity accumulates per tag', () => {
  const aff = buildAffinity(
    [{ video_id: 'cat0', type: 'plus' }, { video_id: 'cat1', type: 'iss' }, { video_id: 'car0', type: 'view' }],
    byId,
  );
  assert.equal(aff.tags.cats, 8);
  assert.equal(aff.tags.cars, 1);
});

test('mix is ~70/15/15 and friend reposts are surfaced with attribution', () => {
  const affinity = buildAffinity(
    Array.from({ length: 6 }, (_, i) => ({ video_id: 'cat' + i, type: 'save' })),
    byId,
  );
  const friend = { id: 'u1', username: 'maya' };
  const friendReposts = ['cook3', 'cook7', 'cook9', 'car4', 'car8', 'cook11'].map((id) => ({
    video_id: id, user: friend, created_at: new Date().toISOString(),
  }));
  const feed = rankForYou({ videos, affinity, friendReposts, limit: 40, seed: 7 });
  const count = (r) => feed.filter((f) => f.reason === r).length;
  assert.equal(feed.length, 40);
  assert.equal(new Set(feed.map((f) => f.video.id)).size, 40, 'no duplicates');
  assert.equal(count('friend'), 6, '15% of 40 = 6 friend slots');
  assert.equal(count('fresh'), 6, '15% of 40 = 6 fresh slots');
  assert.equal(count('personal') + count('secore'), 28, '70% personalised');
  // personalised slots should be dominated by the user's taste (cats)
  const personalCats = feed.filter((f) => f.reason === 'personal' && f.video.tags.includes('cats')).length;
  assert.ok(personalCats >= 20, `expected cats to dominate, got ${personalCats}`);
  const fr = feed.find((f) => f.reason === 'friend');
  assert.equal(fr.repostedBy[0].username, 'maya');
});

test('Secored creators are prioritised', () => {
  const vids = [...videos, mk('star', ['knitting'], '@StarCreator')];
  const feed = rankForYou({
    videos: vids, affinity: { tags: {}, creators: {} },
    secoredCreators: new Set(['starcreator']), limit: 5, seed: 3,
  });
  assert.equal(feed[0].video.id, 'star');
  assert.equal(feed[0].reason, 'secore');
});

test('empty friend / fresh pools hand their slots to personalised content', () => {
  const feed = rankForYou({ videos: videos.slice(0, 10), affinity: { tags: {}, creators: {} }, limit: 10, seed: 1 });
  assert.equal(feed.length, 10);
});
