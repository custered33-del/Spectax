/**
 * Runs Spectax's API on your computer: `npm run api` → http://localhost:8787
 * Point the app at it with VITE_API_URL=http://localhost:8787/ npm run dev
 *
 * Accounts are kept in an SQLite file (ACCOUNTS_DB, default .data/accounts.db;
 * ":memory:" for a throwaway one), using Node's built-in sqlite.
 */
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { handle } from './http.mjs';
import { migrate, run } from './accounts.mjs';

const port = Number(process.env.PORT || 8787);
const file = process.env.ACCOUNTS_DB || '.data/accounts.db';
if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
const sqlite = new DatabaseSync(file);
const db = {
  all: (q, ...a) => sqlite.prepare(q).all(...a),
  get: (q, ...a) => sqlite.prepare(q).get(...a) || null,
  run: (q, ...a) => {
    sqlite.prepare(q).run(...a);
  },
};
migrate(db);

const readBody = (req) =>
  new Promise((resolve) => {
    if (req.method !== 'POST') return resolve(undefined);
    let text = '';
    req.on('data', (c) => {
      text += c;
      if (text.length > 64 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(text ? JSON.parse(text) : {});
      } catch {
        resolve('bad');
      }
    });
  });

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const auth = req.headers.authorization || '';
  const out = await handle(
    {
      method: req.method,
      query: url.searchParams,
      path: url.pathname,
      origin: req.headers.origin,
      ip: req.socket.remoteAddress,
      body: await readBody(req),
      token: auth.startsWith('Bearer ') ? auth.slice(7).trim() : null,
    },
    undefined,
    { accounts: (action, input, token) => run(db, action, input, { token }) },
  );
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}).listen(port, () => console.log(`Spectax API on http://localhost:${port}/?op=search&q=minecraft`));
