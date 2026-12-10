import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeFeed, shortsPlaylist, longPlaylist } from '../src/lib/youtubeFeed.js';

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?playlist_id=UUSHX6OQ3DkcsbYNE6H8uQQuVA"/>
 <id>yt:playlist:UUSHX6OQ3DkcsbYNE6H8uQQuVA</id>
 <title>Short videos</title>
 <author><name>MrBeast</name><uri>https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA</uri></author>
 <entry>
  <id>yt:video:abcdefghijk</id>
  <yt:videoId>abcdefghijk</yt:videoId>
  <yt:channelId>UCX6OQ3DkcsbYNE6H8uQQuVA</yt:channelId>
  <title>Would You Fly To Paris For A Baguette? &amp; more</title>
  <link rel="alternate" href="https://www.youtube.com/shorts/abcdefghijk"/>
  <author><name>MrBeast</name><uri>https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA</uri></author>
  <published>2026-11-30T17:00:00+00:00</published>
  <media:group>
   <media:title>Would You Fly To Paris For A Baguette? &amp; more</media:title>
   <media:thumbnail url="https://i2.ytimg.com/vi/abcdefghijk/hqdefault.jpg" width="480" height="360"/>
   <media:description>#shorts #paris</media:description>
   <media:community><media:starRating count="1" average="5.00" min="1" max="5"/><media:statistics views="123456789"/></media:community>
  </media:group>
 </entry>
 <entry>
  <id>yt:video:LMNOPQRSTUV</id>
  <yt:videoId>LMNOPQRSTUV</yt:videoId>
  <title>Long one</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=LMNOPQRSTUV"/>
  <author><name>MrBeast</name></author>
  <published>2026-11-20T17:00:00+00:00</published>
  <media:group><media:title>Long one</media:title><media:description></media:description>
   <media:community><media:statistics views="42"/></media:community></media:group>
 </entry>
</feed>`;

test('parses entries, entities, views and shorts links', () => {
  const rows = parseYouTubeFeed(FEED);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].video_id, 'abcdefghijk');
  assert.equal(rows[0].title, 'Would You Fly To Paris For A Baguette? & more');
  assert.equal(rows[0].creator, 'MrBeast');
  assert.equal(rows[0].views, 123456789);
  assert.equal(rows[0].isShort, true);
  assert.equal(rows[1].isShort, false);
  assert.equal(rows[1].views, 42);
  assert.equal(rows[0].description, '#shorts #paris');
});

test('forced format (from UUSH / UULF playlists)', () => {
  assert.ok(parseYouTubeFeed(FEED, { format: 'short' }).every((r) => r.isShort));
  assert.ok(parseYouTubeFeed(FEED, { format: 'long' }).every((r) => !r.isShort));
});

test('playlist ids', () => {
  assert.equal(shortsPlaylist('UCX6OQ3DkcsbYNE6H8uQQuVA'), 'UUSHX6OQ3DkcsbYNE6H8uQQuVA');
  assert.equal(longPlaylist('UCX6OQ3DkcsbYNE6H8uQQuVA'), 'UULFX6OQ3DkcsbYNE6H8uQQuVA');
});
