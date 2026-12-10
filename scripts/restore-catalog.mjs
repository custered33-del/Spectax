/**
 * Copies the live catalog (catalog.json, its parts and channels.json) into a
 * folder. The deploy workflow uses it when a scrape fails, so a bad run ships
 * the last good catalog instead of an empty one.
 *
 *   node scripts/restore-catalog.mjs <live catalog.json URL> [dir=public]
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [url, dir = 'public'] = process.argv.slice(2);
const base = url.replace(/[^/]*$/, '');
const get = async (u) => {
  const res = await fetch(u, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${u}: HTTP ${res.status}`);
  return res.text();
};

mkdirSync(dir, { recursive: true });
const head = await get(url);
writeFileSync(join(dir, 'catalog.json'), head);
const parts = (JSON.parse(head).parts || []).filter((p) => /^catalog-\d+\.json$/.test(p));
for (const p of parts) writeFileSync(join(dir, p), await get(base + p));
try {
  writeFileSync(join(dir, 'channels.json'), await get(`${base}channels.json`));
} catch {
  /* older builds had no channels.json */
}
console.log(`restored catalog.json + ${parts.length} parts`);
