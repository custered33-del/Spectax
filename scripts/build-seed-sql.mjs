// Regenerates supabase/seed.sql from src/lib/seed.js  →  node scripts/build-seed-sql.mjs
import { writeFileSync } from 'node:fs';
import { STARTER_VIDEOS } from '../src/lib/seed.js';

const q = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`);
const arr = (a) => `array[${a.map(q).join(', ')}]::text[]`;

const rows = STARTER_VIDEOS.map((v, i) =>
  `  (${[q(v.platform), q(v.format), q(v.video_id), q(v.embed_url), q(v.source_url), q(v.title), q(v.creator), q(v.thumbnail_url), arr(v.tags), v.score, `now() - interval '45 days' - interval '${i} hours'`].join(', ')})`,
).join(',\n');

const sql = `-- ════════════════════════════════════════════════════════════════════
--  SPECTAX — starter dataset (small fallback; the live catalog syncs in automatically)
--  Run after schema.sql. Re-runnable (skips rows that already exist).
--  Generated from src/lib/seed.js by scripts/build-seed-sql.mjs
-- ════════════════════════════════════════════════════════════════════
insert into public.videos
  (platform, format, video_id, embed_url, source_url, title, creator, thumbnail_url, tags, score, created_at)
values
${rows}
on conflict (platform, video_id) do nothing;
`;
writeFileSync(new URL('../supabase/seed.sql', import.meta.url), sql);
console.log(`wrote supabase/seed.sql (${STARTER_VIDEOS.length} videos)`);
