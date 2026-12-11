import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageJson, innertubeConfig, parseCount, parseAgo, parseLength, videosFromData, channelsFromData, channelMeta, continuationToken, liveFromData } from '../server/parse.mjs';
import { route, handle, _reset } from '../server/http.mjs';
import { closeness, tiktokGuesses, tiktokUsersIn } from '../server/scraper.mjs';

const CH = 'UC' + 'a'.repeat(22);
const CH2 = 'UC' + 'b'.repeat(22);
const NOW = Date.parse('2026-12-10T12:00:00Z');

const data = {
  contents: {
    twoColumnSearchResultsRenderer: {
      primaryContents: {
        sectionListRenderer: {
          contents: [
            {
              itemSectionRenderer: {
                contents: [
                  {
                    channelRenderer: {
                      channelId: CH,
                      title: { simpleText: 'Cool Channel' },
                      thumbnail: { thumbnails: [{ url: '//yt3.ggpht.com/small' }, { url: '//yt3.ggpht.com/big' }] },
                      navigationEndpoint: { browseEndpoint: { browseId: CH, canonicalBaseUrl: '/@coolchannel' } },
                      subscriberCountText: { simpleText: '1.2M subscribers' },
                    },
                  },
                  {
                    videoRenderer: {
                      videoId: 'abcdefghijk',
                      title: { runs: [{ text: 'A long video #gaming' }] },
                      ownerText: { runs: [{ text: 'Cool Channel', navigationEndpoint: { browseEndpoint: { browseId: CH, canonicalBaseUrl: '/@coolchannel' } } }] },
                      viewCountText: { simpleText: '1,234,567 views' },
                      publishedTimeText: { simpleText: '3 days ago' },
                      lengthText: { simpleText: '12:34' },
                      navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: '/watch?v=abcdefghijk' } } },
                    },
                  },
                  {
                    videoRenderer: {
                      videoId: 'shortvid123',
                      title: { runs: [{ text: 'A short' }] },
                      ownerText: { runs: [{ text: 'Other', navigationEndpoint: { browseEndpoint: { browseId: CH2 } } }] },
                      viewCountText: { simpleText: '12K views' },
                      navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: '/shorts/shortvid123' } } },
                    },
                  },
                  { reelShelfRenderer: { items: [{ reelItemRenderer: { videoId: 'reelvideo01', headline: { simpleText: 'Reel!' }, viewCountText: { simpleText: '5.5M views' } } }] } },
                  {
                    lockupViewModel: {
                      contentId: 'lockupvid01',
                      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                      contentImage: { thumbnailViewModel: { overlays: [{ badge: { text: '1:02:03' } }] } },
                      metadata: {
                        lockupMetadataViewModel: {
                          title: { content: 'Lockup title' },
                          metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Lockup Creator' } }] }, { metadataParts: [{ text: { content: '900K views' } }, { text: { content: '2 weeks ago' } }] }] } },
                        },
                      },
                      rendererContext: { commandContext: { onTap: { innertubeCommand: { browseEndpoint: { browseId: CH2, canonicalBaseUrl: '/@lockup' } } } } },
                    },
                  },
                ],
              },
            },
            { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'TOKEN_'.padEnd(40, 'x') } } } },
          ],
        },
      },
    },
  },
};

test('reads ytInitialData and the innertube key out of a page', () => {
  const html = `<script>var ytInitialData = ${JSON.stringify({ a: 1 })};</script><script>ytcfg.set({"INNERTUBE_API_KEY":"AIzaKey_123","INNERTUBE_CLIENT_VERSION":"2.20261201.00.00"})</script>`;
  assert.deepEqual(pageJson(html), { a: 1 });
  assert.deepEqual(innertubeConfig(html), { key: 'AIzaKey_123', version: '2.20261201.00.00' });
  assert.equal(pageJson('<html>nothing</html>'), null);
});

test('counts, ages and lengths', () => {
  assert.equal(parseCount('1,234,567 views'), 1234567);
  assert.equal(parseCount('1.2M subscribers'), 1200000);
  assert.equal(parseCount('12K'), 12000);
  assert.equal(parseCount('No views'), 0);
  assert.equal(parseAgo('3 days ago', NOW), new Date(NOW - 3 * 864e5).toISOString());
  assert.equal(parseAgo('Streamed 1 year ago', NOW), new Date(NOW - 31536e6).toISOString());
  assert.equal(parseAgo('yesterday', NOW), null);
  assert.equal(parseLength('12:34'), 754);
  assert.equal(parseLength('1:02:03'), 3723);
});

test('finds every kind of video in a results page', () => {
  const v = videosFromData(data, { now: NOW });
  const by = Object.fromEntries(v.map((x) => [x.video_id, x]));
  assert.deepEqual(Object.keys(by).sort(), ['abcdefghijk', 'lockupvid01', 'reelvideo01', 'shortvid123']);
  assert.equal(by.abcdefghijk.format, 'long');
  assert.equal(by.abcdefghijk.creator, 'Cool Channel');
  assert.equal(by.abcdefghijk.channel_id, CH);
  assert.equal(by.abcdefghijk.handle, '@coolchannel');
  assert.equal(by.abcdefghijk.views, 1234567);
  assert.equal(by.abcdefghijk.seconds, 754);
  assert.equal(by.shortvid123.format, 'short');
  assert.equal(by.reelvideo01.format, 'short');
  assert.equal(by.reelvideo01.views, 5500000);
  assert.equal(by.lockupvid01.creator, 'Lockup Creator');
  assert.equal(by.lockupvid01.channel_id, CH2);
  assert.equal(by.lockupvid01.views, 900000);
  assert.equal(by.lockupvid01.seconds, 3723);
});

test('finds channels, channel details and the next-page token', () => {
  const ch = channelsFromData(data);
  assert.equal(ch.length, 1);
  assert.deepEqual(ch[0], { platform: 'youtube', id: CH, name: 'Cool Channel', handle: '@coolchannel', avatar: 'https://yt3.ggpht.com/big', subscribers: 1200000 });
  assert.equal(continuationToken(data), 'TOKEN_'.padEnd(40, 'x'));
  const meta = channelMeta({
    metadata: { channelMetadataRenderer: { externalId: CH, title: 'Cool Channel', vanityChannelUrl: 'http://www.youtube.com/@coolchannel', avatar: { thumbnails: [{ url: 'https://yt3.ggpht.com/a' }] }, description: 'hi' } },
    header: { pageHeaderRenderer: { content: { text: { content: '3.4M subscribers' } } } },
  });
  assert.equal(meta.handle, '@coolchannel');
  assert.equal(meta.subscribers, 3400000);
  assert.equal(channelMeta({}), null);
});

test('the API only accepts well-formed requests', () => {
  const q = (o) => route(new URLSearchParams(o));
  assert.ok(q({ op: 'search', q: 'minecraft parkour' }).run);
  assert.ok(q({ op: 'search', q: '' }).error);
  assert.ok(q({ op: 'search', q: 'x'.repeat(101) }).error);
  assert.ok(q({ op: 'channel', platform: 'youtube', id: CH }).run);
  assert.ok(q({ op: 'channel', platform: 'youtube', id: '@MrBeast' }).run);
  assert.ok(q({ op: 'channel', platform: 'tiktok', id: '@zachking' }).run);
  assert.ok(q({ op: 'channel', platform: 'tiktok', id: 'a/../b' }).error);
  assert.ok(q({ op: 'channel', platform: 'twitch', id: 'x' }).error);
  assert.ok(q({ op: 'related', v: 'abcdefghijk' }).run);
  assert.ok(q({ op: 'related', v: 'https://evil.example/' }).error);
  assert.ok(q({ op: 'more', token: 'short' }).error);
  assert.ok(q({ op: 'fetch', url: 'https://evil.example' }).error);
  assert.ok(q({ op: 'search', q: 'cats', type: 'shorts' }).run);
  assert.ok(q({ op: 'search', q: 'cats', type: 'https://evil.example' }).error);
  assert.ok(q({ op: 'accounts', q: 'zach king' }).run);
  assert.ok(q({ op: 'accounts', q: '<script>' }).error);
  assert.ok(q({ op: 'live' }).run);
  assert.ok(q({ op: 'live', q: 'minecraft' }).run);
  assert.ok(q({ op: 'live', platform: 'tiktok' }).run);
  assert.ok(q({ op: 'live', platform: 'https://evil.example' }).error);
  assert.ok(q({ op: 'live', q: '<b>' }).error);
  assert.equal(q({ op: 'live' }).ttl, 3 * 60 * 1000);
});

test('live search: only what is on air now, with how many are watching', () => {
  const vr = (id, extra) => ({ videoRenderer: { videoId: id, title: { runs: [{ text: `Stream ${id}` }] }, ownerText: { runs: [{ text: 'CBS News', navigationEndpoint: { browseEndpoint: { browseId: CH, canonicalBaseUrl: '/@CBSNews' } } }] }, ...extra } });
  const live = { badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW', label: 'LIVE' } }], viewCountText: { runs: [{ text: '1,233' }, { text: ' watching' }] } };
  const page = {
    contents: [
      vr('aaaaaaaaaaa', live),
      vr('bbbbbbbbbbb', { viewCountText: { simpleText: '2.1M views' } }), // a past stream
      vr('ccccccccccc', { thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'LIVE', text: { simpleText: 'LIVE' } } }], viewCountText: { simpleText: '12K watching' } }),
      vr('aaaaaaaaaaa', live),
    ],
  };
  const found = liveFromData(page);
  assert.deepEqual(
    found.map((v) => [v.video_id, v.viewers, v.creator, v.channel_id, v.handle]),
    [
      ['aaaaaaaaaaa', 1233, 'CBS News', CH, '@CBSNews'],
      ['ccccccccccc', 12000, 'CBS News', CH, '@CBSNews'],
    ],
  );
});

test('search knows which accounts are named like the query', () => {
  assert.equal(closeness('Zach King', ['ZachKing']), 3);
  assert.equal(closeness('zach king', ['Zach King Magic']), 2);
  assert.equal(closeness('mr beest', ['MrBeast']), 1);
  assert.equal(closeness('khaby lame', ['', '@khaby.lame']), 3);
  assert.equal(closeness('minecraft', ['Cooking with Ana']), 0);
  assert.equal(closeness('ab', ['abc']), 2);
  assert.equal(closeness('abc', ['abd']), 0); // too short to guess spellings
  assert.deepEqual(tiktokGuesses('Khaby Lame'), ['khabylame', 'khaby_lame', 'khaby.lame']);
  assert.deepEqual(tiktokGuesses('@zachking'), ['zachking']);
  assert.deepEqual(tiktokGuesses('khaby.lame'), ['khaby.lame', 'khabylame', 'khaby_lame']);
  assert.deepEqual(tiktokGuesses('a/b'), []);
  const ddg = '<a href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.tiktok.com%2F%40zachking%2Fvideo%2F123">x</a>';
  const bing = '<cite>https://www.tiktok.com › <strong>@khaby.lame</strong></cite><a href="https://www.tiktok.com/@small_one">';
  assert.deepEqual(tiktokUsersIn(ddg), ['zachking']);
  assert.deepEqual(tiktokUsersIn(bing).sort(), ['khaby.lame', 'small_one']);
});

test('the API answers only the app and slows down floods', async () => {
  _reset();
  const env = { ALLOWED_ORIGINS: 'https://app.example' };
  const ok = await handle({ method: 'GET', query: new URLSearchParams({ op: 'ping' }), origin: 'https://app.example' }, env);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers['Access-Control-Allow-Origin'], 'https://app.example');
  const bad = await handle({ method: 'GET', query: new URLSearchParams({ op: 'ping' }), origin: 'https://evil.example' }, env);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers['Access-Control-Allow-Origin'], undefined);
  const post = await handle({ method: 'POST', query: new URLSearchParams({ op: 'ping' }) }, env);
  assert.equal(post.status, 405);
  // A bad request never reaches the network; a flood gets 429
  let last;
  for (let i = 0; i < 125; i++) last = await handle({ method: 'GET', query: new URLSearchParams({ op: 'more', token: 'x'.repeat(30) }), ip: '1.2.3.4' }, env);
  assert.equal(last.status, 429);
  _reset();
});
