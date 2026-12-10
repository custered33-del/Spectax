/**
 * Finds YouTube channels Spectax doesn't know yet, so the catalog keeps growing
 * instead of being stuck with a hand-picked list.
 *
 * Each run searches YouTube for a rotating slice of topics (sources.mjs →
 * DISCOVERY_TOPICS) and collects the channels behind the results. Channels are
 * remembered in channels.json, published next to the app, and every run reads
 * the live copy back, so what one run finds, the next one keeps.
 *
 * Whether a found channel actually gets into the feed is decided in ingest.mjs
 * (it has to be active and reasonably watched).
 */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CHANNEL_ID = /^UC[\w-]{22}$/;

/** Channel ids behind a YouTube search results page, with how often each appears. */
export function extractChannelIds(html) {
  const count = new Map();
  for (const m of html.matchAll(/"(?:browseId|channelId)":"(UC[\w-]{22})"/g)) count.set(m[1], (count.get(m[1]) || 0) + 1);
  return count;
}

/** Which slice of the topic list this run searches (rotates every 3 hours). */
export function topicsForRun(topics, perRun, now = Date.now()) {
  if (topics.length <= perRun) return [...topics];
  const slices = Math.ceil(topics.length / perRun);
  const slice = Math.floor(now / (3 * 3600e3)) % slices;
  return topics.slice(slice * perRun, slice * perRun + perRun);
}

async function search(query, region) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=${region}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9' },
    signal: AbortSignal.timeout(15000),
  });
  const html = await res.text();
  return { res, html };
}

/**
 * @param {string[]} topics
 * @param {object}   o
 * @param {Set}      o.known   channel ids already curated / remembered / recently rejected
 * @returns {Promise<Array<{id: string, topic: string}>>} new channels, best-evidenced first
 */
export async function discoverChannels(topics, { known = new Set(), perRun = 36, concurrency = 4 } = {}) {
  const picked = topicsForRun(topics, perRun);
  const found = new Map(); // id → { topic, hits }
  let i = 0;
  let failures = 0;
  let firstNote = '';
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (i < picked.length) {
        const idx = i++;
        const topic = picked[idx];
        try {
          // Alternate regions so the mix isn't only American
          const { res, html } = await search(idx % 3 === 2 ? topic : `${topic} shorts`, idx % 2 ? 'US' : 'GB');
          const ids = extractChannelIds(html);
          if (!firstNote) firstNote = `HTTP ${res.status}, ${Math.round(html.length / 1024)} KB, ${ids.size} channels`;
          if (!res.ok) failures++;
          for (const [id, hits] of ids) {
            if (!CHANNEL_ID.test(id) || known.has(id)) continue;
            const prev = found.get(id);
            if (!prev || hits > prev.hits) found.set(id, { topic, hits: (prev?.hits || 0) + hits });
          }
        } catch {
          failures++;
        }
      }
    }),
  );
  console.log(
    `::notice title=Discovery::searched ${picked.length} topics (${picked.slice(0, 4).join(', ')}…), ${found.size} new channels` +
      `${failures ? `, ${failures} searches failed` : ''}; first page: ${firstNote || 'none'}`,
  );
  return [...found.entries()].sort((a, b) => b[1].hits - a[1].hits).map(([id, v]) => ({ id, topic: v.topic }));
}
