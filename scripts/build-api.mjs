/**
 * Bundles the scraper API (server/*.mjs + the shared parsers it imports) into one
 * ES module for Cloudflare Workers: cloudflare/worker.js
 *
 *   npm run build:worker
 *   npm run deploy:worker     (build + put live, see scripts/deploy-worker.mjs)
 */
import { build } from 'rolldown';

await build({
  input: 'server/worker.mjs',
  platform: 'browser',
  output: {
    file: 'cloudflare/worker.js',
    format: 'esm',
    banner: '/* Spectax scraper API: built from server/ by scripts/build-api.mjs. Do not edit by hand. */',
  },
});
console.log('Built cloudflare/worker.js');
