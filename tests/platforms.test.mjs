import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVideoUrl, creatorKey, extractHashtags } from '../src/lib/platforms.js';

test('YouTube long + shorts', () => {
  assert.equal(parseVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3').format, 'long');
  assert.equal(parseVideoUrl('youtu.be/dQw4w9WgXcQ').video_id, 'dQw4w9WgXcQ');
  const s = parseVideoUrl('https://youtube.com/shorts/dQw4w9WgXcQ?feature=share');
  assert.equal(s.format, 'short');
  assert.equal(s.platform, 'youtube');
  assert.equal(parseVideoUrl('https://m.youtube.com/live/dQw4w9WgXcQ').video_id, 'dQw4w9WgXcQ');
});

test('TikTok', () => {
  const t = parseVideoUrl('https://www.tiktok.com/@scout2015/video/6718335390845095173?lang=en');
  assert.equal(t.platform, 'tiktok');
  assert.equal(t.format, 'short');
  assert.equal(t.video_id, '6718335390845095173');
  assert.equal(t.creator, '@scout2015');
  assert.equal(t.embed_url, 'https://www.tiktok.com/player/v1/6718335390845095173');
  assert.ok(parseVideoUrl('https://vm.tiktok.com/ZMabc123/').needsResolve);
});

test('Twitch channel / VOD / clip', () => {
  assert.equal(parseVideoUrl('https://www.twitch.tv/Monstercat').video_id, 'channel:monstercat');
  assert.equal(parseVideoUrl('https://www.twitch.tv/videos/123456789').video_id, 'video:123456789');
  assert.equal(parseVideoUrl('https://clips.twitch.tv/FunnySlugHere-abc').video_id, 'clip:FunnySlugHere-abc');
  assert.equal(parseVideoUrl('https://www.twitch.tv/nasa/clip/CoolClip-xyz').video_id, 'clip:CoolClip-xyz');
  assert.equal(parseVideoUrl('https://www.twitch.tv/nasa').format, 'long');
  assert.equal(parseVideoUrl('https://www.twitch.tv/directory'), null);
});

test('junk input', () => {
  assert.equal(parseVideoUrl('hello world'), null);
  assert.equal(parseVideoUrl('https://vimeo.com/123'), null);
});

test('helpers', () => {
  assert.equal(creatorKey(' @MrBeast '), 'mrbeast');
  assert.deepEqual(extractHashtags('so cute #Dogs #petsoftiktok #dogs'), ['dogs', 'petsoftiktok']);
});
