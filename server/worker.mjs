/**
 * Cloudflare Worker entry for Spectax's API: the scraper (GET ?op=…) and
 * accounts (POST /u/…). Bundled into cloudflare/worker.js by
 * `npm run build:worker` and deployed by scripts/deploy-worker.mjs.
 *
 * Accounts live in one Durable Object ("Accounts", SQLite storage), so every
 * device sees the same data at once.
 */
import { handle } from './http.mjs';
import { migrate, run, doSql } from './accounts.mjs';

const MAX_BODY = 64 * 1024;

async function readBody(request) {
  if (request.method !== 'POST') return undefined;
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) return 'too big';
  const text = await request.text();
  if (text.length > MAX_BODY) return 'too big';
  if (!text) return {};
  try {
    const j = JSON.parse(text);
    return j && typeof j === 'object' && !Array.isArray(j) ? j : 'bad';
  } catch {
    return 'bad';
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const auth = request.headers.get('Authorization') || '';
    const out = await handle(
      {
        method: request.method,
        query: url.searchParams,
        path: url.pathname,
        origin: request.headers.get('Origin') || undefined,
        ip: request.headers.get('CF-Connecting-IP') || 'unknown',
        body: await readBody(request),
        token: auth.startsWith('Bearer ') ? auth.slice(7).trim() : null,
      },
      env,
      {
        accounts: env.ACCOUNTS
          ? async (action, input, token) => {
              const stub = env.ACCOUNTS.get(env.ACCOUNTS.idFromName('spectax'));
              const res = await stub.fetch('https://accounts/run', { method: 'POST', body: JSON.stringify({ action, input, token }) });
              return res.json();
            }
          : null,
      },
    );
    return new Response(out.status === 204 ? null : out.body, { status: out.status, headers: out.headers });
  },
};

/** The accounts database: one SQLite-backed Durable Object. */
export class Accounts {
  constructor(state) {
    this.db = doSql(state.storage.sql);
    migrate(this.db);
  }

  async fetch(request) {
    const { action, input, token } = await request.json();
    const out = await run(this.db, action, input, { token });
    return Response.json(out);
  }
}
