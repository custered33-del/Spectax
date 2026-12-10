/**
 * Bundles the scraper API (server/*.mjs + the shared parsers it imports) into one
 * CommonJS file for a CloudBase cloud function: cloudfunctions/spectax-api/index.js
 *
 *   npm run build:api
 *   tcb fn deploy spectax-api -e <envId> -r ap-singapore     (see cloudbaserc.json)
 */
import { build } from 'rolldown';

await build({
  input: 'server/cloudbase.mjs',
  platform: 'node',
  output: {
    file: 'cloudfunctions/spectax-api/index.js',
    format: 'cjs',
    exports: 'named',
    banner: '/* Spectax scraper API: built from server/ by scripts/build-api.mjs. Do not edit by hand. */',
  },
});
console.log('Built cloudfunctions/spectax-api/index.js');
