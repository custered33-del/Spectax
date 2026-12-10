import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractTikTokVideos, idToDate, stateBlobs } from '../scripts/tiktok.mjs';

test('upload time is read from the TikTok id', () => {
  assert.equal(idToDate('6718335390845095173'), '2019-07-27T13:32:33.000Z');
  assert.equal(idToDate('123'), null);
  assert.equal(idToDate('nope'), null);
});

test('videos come out of page state; users and sounds do not', () => {
  const state = {
    __DEFAULT_SCOPE__: {
      'webapp.user-detail': { userInfo: { user: { id: '6745191554350760966', uniqueId: 'zachking', createTime: 1425144149 } } },
      itemList: [
        {
          id: '7301234567890123456',
          desc: 'Magic door #magic',
          createTime: 1700000000,
          author: { uniqueId: 'zachking' },
          stats: { playCount: 4200000 },
          music: { id: '7009876543210987654', playUrl: 'https://x/y.mp3', title: 'original sound' },
          video: { cover: 'https://p16/x.jpg' },
        },
        { id: '7301234567890123999', desc: 'someone else', author: { uniqueId: 'other' }, video: {} },
      ],
    },
  };
  const html = `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(state)}</script></html>`;
  assert.deepEqual(stateBlobs(html).map((b) => b.id), ['__UNIVERSAL_DATA_FOR_REHYDRATION__']);
  const vids = extractTikTokVideos(html, 'zachking');
  assert.deepEqual(vids.map((v) => v.id), ['7301234567890123456']);
  assert.equal(vids[0].views, 4200000);
  assert.equal(vids[0].createTime, 1700000000);
  assert.equal(vids[0].desc, 'Magic door #magic');
});

test('falls back to /video/ links and id fields when the page has no state', () => {
  const html = `
    <a href="https://www.tiktok.com/@khaby.lame/video/7212345678901234567?refer=embed">x</a>
    <div data-x='{"itemId":"7212345678901234999"}'></div>
    <span>"id":"6745191554350760966"</span>`;
  const ids = extractTikTokVideos(html, 'khaby.lame').map((v) => v.id);
  assert.deepEqual(ids, ['7212345678901234567', '7212345678901234999']);
});
