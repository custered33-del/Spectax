/**
 * Cloudflare Worker entry for Spectax's scraper API. Bundled into
 * cloudflare/worker.js by `npm run build:worker` and deployed by
 * scripts/deploy-worker.mjs.
 */
import { handle } from './http.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const out = await handle(
      {
        method: request.method,
        query: url.searchParams,
        origin: request.headers.get('Origin') || undefined,
        ip: request.headers.get('CF-Connecting-IP') || 'unknown',
      },
      env,
    );
    return new Response(out.status === 204 ? null : out.body, { status: out.status, headers: out.headers });
  },
};
