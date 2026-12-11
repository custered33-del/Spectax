import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timelineData, cleanPost, postsFromTimeline, okPost, mergePosts, postIdsIn, tweetResultUrl, fromTweetResult } from '../src/lib/xposts.js';
import { route } from '../server/http.mjs';

const user = (screen_name, extra = {}) => ({
  screen_name,
  name: `${screen_name} &amp; friends`,
  profile_image_url_https: `https://pbs.twimg.com/profile_images/1/${screen_name}_normal.jpg`,
  verified: false,
  is_blue_verified: true,
  ...extra,
});

const videoTweet = {
  id_str: '1860000000000000001',
  created_at: 'Tue Dec 08 10:00:00 +0000 2026',
  full_text: 'A rocket landing &gt; anything. More at https://t.co/abc123 https://t.co/media1',
  user: user('SpaceX'),
  favorite_count: 12000,
  retweet_count: 900,
  reply_count: 40,
  entities: {
    urls: [{ url: 'https://t.co/abc123', display_url: 'spacex.com/launches', expanded_url: 'https://www.spacex.com/launches' }],
    media: [{ url: 'https://t.co/media1' }],
  },
  extended_entities: {
    media: [
      {
        url: 'https://t.co/media1',
        type: 'video',
        media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/poster.jpg',
        original_info: { width: 1280, height: 720 },
        video_info: {
          duration_millis: 61500,
          variants: [
            { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/ext_tw_video/1/pu/pl/list.m3u8' },
            { content_type: 'video/mp4', bitrate: 256000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/480x270/low.mp4' },
            { content_type: 'video/mp4', bitrate: 832000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/640x360/mid.mp4' },
            { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/ext_tw_video/1/pu/vid/1280x720/high.mp4' },
          ],
        },
      },
    ],
  },
};

const photoRepost = {
  id_str: '1860000000000000002',
  created_at: 'Wed Dec 09 10:00:00 +0000 2026',
  full_text: 'RT @NASA: Saturn, up close https://t.co/p1',
  user: user('Rainmaker1973'),
  retweeted_status: {
    id_str: '1860000000000000003',
    created_at: 'Wed Dec 09 09:00:00 +0000 2026',
    full_text: 'Saturn, up close https://t.co/p1',
    user: user('NASA'),
    favorite_count: 50000,
    retweet_count: 4000,
    extended_entities: {
      media: [{ url: 'https://t.co/p1', type: 'photo', media_url_https: 'https://pbs.twimg.com/media/saturn.jpg', original_info: { width: 1000, height: 1000 } }],
    },
  },
};

const reply = { id_str: '1860000000000000004', full_text: '@someone thanks!', in_reply_to_status_id_str: '1', user: user('NASA') };
const sensitive = { id_str: '1860000000000000005', full_text: 'nope', possibly_sensitive: true, user: user('NASA') };
const badMedia = {
  id_str: '1860000000000000006',
  full_text: '',
  user: user('NASA'),
  extended_entities: { media: [{ type: 'photo', media_url_https: 'https://evil.example/x.jpg' }] },
};

const page = (tweets) =>
  `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { timeline: { entries: tweets.map((tweet) => ({ type: 'tweet', content: { tweet } })) } } },
  })}</script></html>`;

test('X timeline: reads the page data', () => {
  assert.equal(timelineData('<html>no data</html>'), null);
  assert.ok(timelineData(page([videoTweet])).props.pageProps.timeline.entries.length === 1);
});

test('X post: a video post keeps its words, a mid-size mp4 and its counts', () => {
  const p = cleanPost(videoTweet);
  assert.equal(p.id, 'x:1860000000000000001');
  assert.equal(p.handle, 'SpaceX');
  assert.equal(p.name, 'SpaceX & friends');
  assert.equal(p.text, 'A rocket landing > anything. More at spacex.com/launches');
  assert.equal(p.media.length, 1);
  assert.equal(p.media[0].type, 'video');
  assert.match(p.media[0].mp4, /mid\.mp4$/);
  assert.equal(p.media[0].seconds, 62);
  assert.equal(p.avatar, 'https://pbs.twimg.com/profile_images/1/SpaceX_bigger.jpg');
  assert.equal(p.verified, true);
  assert.equal(p.likes, 12000);
  assert.equal(p.created_at, '2026-12-08T10:00:00.000Z');
  assert.ok(okPost(p));
});

test('X post: a repost becomes the original, with who reposted it', () => {
  const p = cleanPost(photoRepost);
  assert.equal(p.id, 'x:1860000000000000003');
  assert.equal(p.handle, 'NASA');
  assert.equal(p.reposted_by, 'Rainmaker1973');
  assert.equal(p.text, 'Saturn, up close');
  assert.deepEqual(p.media, [{ type: 'photo', url: 'https://pbs.twimg.com/media/saturn.jpg', w: 1000, h: 1000 }]);
});

test('X post: replies, sensitive posts and posts with nothing safe to show are skipped', () => {
  assert.equal(cleanPost(reply), null);
  assert.equal(cleanPost(sensitive), null);
  assert.equal(cleanPost(badMedia), null);
  assert.equal(cleanPost(null), null);
  assert.equal(cleanPost({ id_str: 'abc', full_text: 'x', user: user('NASA') }), null);
});

test('X timeline → posts, no doubles; merge keeps newest first and drops bad rows', () => {
  const posts = postsFromTimeline(page([videoTweet, photoRepost, reply, sensitive, videoTweet]));
  assert.deepEqual(posts.map((p) => p.id), ['x:1860000000000000001', 'x:1860000000000000003']);
  const forged = { ...posts[0], id: 'x:1', post_id: '1' };
  const evil = { ...posts[1], id: 'x:1860000000000000009', post_id: '1860000000000000009', media: [{ type: 'photo', url: 'https://evil.example/a.jpg' }] };
  const merged = mergePosts([posts, [posts[0], forged, evil]]);
  assert.deepEqual(merged.map((p) => p.id), ['x:1860000000000000003', 'x:1860000000000000001']);
  assert.equal(mergePosts([posts], 1).length, 1);
});

test('X route: fixed accounts or one valid username, cached', () => {
  const mix = route(new URLSearchParams('op=x'));
  assert.equal(mix.key, 'x:mix');
  assert.ok(mix.ttl >= 10 * 60 * 1000);
  assert.equal(route(new URLSearchParams('op=x&user=@NASA')).key, 'x:nasa');
  assert.ok(route(new URLSearchParams('op=x&user=../../etc')).error);
  assert.ok(route(new URLSearchParams('op=x&user=waytoolongusername123')).error);
});

// The shape cdn.syndication.twimg.com/tweet-result gives (trimmed from a real answer)
const result = {
  __typename: 'Tweet',
  favorite_count: 5,
  lang: 'en',
  possibly_sensitive: false,
  created_at: '2026-12-10T06:29:36.000Z',
  entities: { media: [{ url: 'https://t.co/wtHe5agPm2' }] },
  id_str: '2130912800721760641',
  text: 'Two legends finally meet: Doom running on a Lisp Machine. https://t.co/wtHe5agPm2',
  user: { name: 'Stan', screen_name: 'full_duplex', is_blue_verified: true, verified: false, profile_image_url_https: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' },
  mediaDetails: [
    {
      media_url_https: 'https://pbs.twimg.com/amplify_video_thumb/1/img/x.jpg',
      original_info: { height: 1080, width: 1920 },
      type: 'video',
      url: 'https://t.co/wtHe5agPm2',
      video_info: { duration_millis: 54170, variants: [{ content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/amplify_video/1/pl/a.m3u8' }] },
    },
  ],
  video: {
    variants: [
      { type: 'application/x-mpegURL', src: 'https://video.twimg.com/amplify_video/1/pl/a.m3u8' },
      { type: 'video/mp4', src: 'https://video.twimg.com/amplify_video/1/vid/avc1/480x270/low.mp4' },
      { type: 'video/mp4', src: 'https://video.twimg.com/amplify_video/1/vid/avc1/640x360/mid.mp4' },
      { type: 'video/mp4', src: 'https://video.twimg.com/amplify_video/1/vid/avc1/1280x720/high.mp4' },
    ],
  },
  conversation_count: 1,
};

test('X single post (tweet-result): text, the mp4 from `video`, replies; tombstones and replies skipped', () => {
  const p = fromTweetResult(result);
  assert.equal(p.id, 'x:2130912800721760641');
  assert.equal(p.handle, 'full_duplex');
  assert.equal(p.text, 'Two legends finally meet: Doom running on a Lisp Machine.');
  assert.equal(p.media[0].type, 'video');
  assert.match(p.media[0].mp4, /640x360\/mid\.mp4$/);
  assert.equal(p.media[0].seconds, 54);
  assert.equal(p.replies, 1);
  assert.equal(p.created_at, '2026-12-10T06:29:36.000Z');
  assert.ok(okPost(p));
  assert.equal(fromTweetResult({ __typename: 'TweetTombstone' }), null);
  assert.equal(fromTweetResult({ ...result, in_reply_to_status_id_str: '1' }), null);
  assert.equal(fromTweetResult({ ...result, parent: { id_str: '1' } }), null);
  assert.equal(fromTweetResult({ ...result, possibly_sensitive: true }), null);
});

test('X post ids from shared links; tweet-result address', () => {
  const text = JSON.stringify({ hits: [{ url: 'https://x.com/NASA/status/1860000000000000001?s=20' }, { comment_text: 'see https:&#x2F;&#x2F;twitter.com/a_b/status/1860000000000000009 and x.com/NASA/status/1860000000000000001' }] })
    + ' https%3A%2F%2Fx.com%2Fzz%2Fstatus%2F1860000000000000005';
  assert.deepEqual(postIdsIn(text), ['1860000000000000009', '1860000000000000005', '1860000000000000001']);
  assert.deepEqual(postIdsIn('x.com/home and x.com/NASA/status/abc'), []);
  assert.match(tweetResultUrl('20'), /^https:\/\/cdn\.syndication\.twimg\.com\/tweet-result\?id=20&lang=en&token=[a-z0-9]+$/);
});
