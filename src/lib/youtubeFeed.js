/**
 * Parses a YouTube Atom feed (youtube.com/feeds/videos.xml?…) into Spectax rows.
 * Dependency-free so it runs in Node (ingest script) and the browser alike.
 */
const decode = (s = '') =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
    .trim();

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : '';
};
const attr = (xml, name, attribute) => {
  const m = xml.match(new RegExp(`<${name}\\s[^>]*?${attribute}="([^"]*)"`));
  return m ? decode(m[1]) : '';
};

/**
 * @param {string} xml   feed body
 * @param {object} opts  { format?: 'short'|'long'  (force, e.g. from a UUSH/UULF playlist) }
 * @returns {Array<{video_id,title,creator,channel_id,published,views,description,isShort}>}
 */
export function parseYouTubeFeed(xml, opts = {}) {
  const feedAuthor = tag(xml.split('<entry>')[0], 'name');
  const entries = xml.split('<entry>').slice(1).map((e) => e.split('</entry>')[0]);
  return entries
    .map((e) => {
      const video_id = tag(e, 'yt:videoId');
      const link = attr(e, 'link', 'href');
      const isShort = opts.format ? opts.format === 'short' : /\/shorts\//.test(link);
      return {
        video_id,
        title: tag(e, 'media:title') || tag(e, 'title'),
        creator: tag(e, 'name') || feedAuthor,
        channel_id: tag(e, 'yt:channelId'),
        published: tag(e, 'published'),
        views: Number(attr(e, 'media:statistics', 'views') || 0),
        description: tag(e, 'media:description'),
        isShort,
      };
    })
    .filter((v) => /^[A-Za-z0-9_-]{11}$/.test(v.video_id));
}

/** UC… channel id → the auto-playlists YouTube keeps per channel. */
export const shortsPlaylist = (channelId) => `UUSH${channelId.slice(2)}`;
export const longPlaylist = (channelId) => `UULF${channelId.slice(2)}`;
