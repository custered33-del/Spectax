import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactRow, expandRow } from '../src/lib/catalogRows.js';
import { extractChannelIds, topicsForRun } from '../scripts/discover.mjs';

test('catalog rows drop rebuildable links and get them back', () => {
  const yt = {
    platform: 'youtube', format: 'short', video_id: 'dQw4w9WgXcQ', title: 't', creator: 'c',
    embed_url: 'https://www.youtube.com/embed/dQw4w9WgXcQ', source_url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  };
  const small = compactRow(yt);
  assert.equal(small.embed_url, undefined);
  assert.deepEqual(expandRow(small), yt);

  const tt = { platform: 'tiktok', format: 'short', video_id: '7301234567890123456', creator: '@zachking', thumbnail_url: 'https://p16.tiktokcdn.com/x.jpg' };
  const back = expandRow(compactRow({ ...tt, embed_url: 'x', source_url: 'y' }));
  assert.equal(back.embed_url, 'https://www.tiktok.com/player/v1/7301234567890123456');
  assert.equal(back.source_url, 'https://www.tiktok.com/@zachking/video/7301234567890123456');
  assert.equal(back.thumbnail_url, tt.thumbnail_url);

  const tw = { platform: 'twitch', format: 'long', video_id: 'channel:nasa', embed_url: 'https://player.twitch.tv/?channel=nasa' };
  assert.deepEqual(expandRow(compactRow(tw)), tw);
});

test('discovery reads channel ids off a search page', () => {
  const html = `var ytInitialData = {"a":{"browseId":"UCX6OQ3DkcsbYNE6H8uQQuVA"},"b":{"browseId":"UCX6OQ3DkcsbYNE6H8uQQuVA"},
    "c":{"channelId":"UCq8DICunczvLuJJq414110A"},"d":{"browseId":"FEwhat_to_watch"},"e":{"browseId":"UCshort"}};`;
  const ids = extractChannelIds(html);
  assert.equal(ids.get('UCX6OQ3DkcsbYNE6H8uQQuVA'), 2);
  assert.equal(ids.get('UCq8DICunczvLuJJq414110A'), 1);
  assert.equal(ids.size, 2);
});

test('discovery walks through every topic over successive runs', () => {
  const topics = Array.from({ length: 10 }, (_, i) => 't' + i);
  const H = 3 * 3600e3;
  const seen = new Set();
  for (let run = 0; run < 3; run++) for (const t of topicsForRun(topics, 4, run * H)) seen.add(t);
  assert.equal(seen.size, 10);
  assert.deepEqual(topicsForRun(topics, 20), topics);
});
