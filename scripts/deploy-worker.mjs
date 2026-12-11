/**
 * Puts Spectax's API (scraper + accounts) live on Cloudflare Workers (free plan) as "spectax-api",
 * on the account's workers.dev address. Needs a Cloudflare API token made with
 * the "Edit Cloudflare Workers" template, in CLOUDFLARE_API_TOKEN.
 *
 *   npm run deploy:worker      (builds cloudflare/worker.js first)
 *
 * Accounts live in a Durable Object class "Accounts" with SQLite storage (on the
 * free plan); the first deploy creates it (migration "v1"), later ones keep it.
 *
 * Prints the address the app should use as VITE_API_URL.
 */
import { readFileSync } from 'node:fs';

const API = 'https://api.cloudflare.com/client/v4';
const NAME = 'spectax-api';
const TOKEN = process.env.CLOUDFLARE_API_TOKEN || 'set-by-proxy';
const ORIGINS = process.env.ALLOWED_ORIGINS || 'https://custered33-del.github.io';

async function cf(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(API + path, { method, body, headers: { Authorization: `Bearer ${TOKEN}`, ...headers } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.success === false) {
    const msg = (j.errors || []).map((e) => `${e.code}: ${e.message}`).join('; ') || `HTTP ${res.status}`;
    const err = new Error(`${method} ${path} → ${msg}`);
    err.status = res.status;
    err.codes = (j.errors || []).map((e) => e.code);
    throw err;
  }
  return j.result;
}

const accounts = await cf('/accounts');
const account = process.env.CLOUDFLARE_ACCOUNT_ID || accounts[0]?.id;
if (!account) throw new Error('No Cloudflare account visible to this token');
console.log('Cloudflare account found');

// The account's workers.dev name (made once; a new account may not have one yet)
let sub = null;
try {
  sub = (await cf(`/accounts/${account}/workers/subdomain`))?.subdomain || null;
} catch (err) {
  if (err.status !== 404 && !err.codes?.includes(10007)) throw err;
}
if (!sub) {
  const want = `spectax-${Math.random().toString(36).slice(2, 7)}`;
  sub = (await cf(`/accounts/${account}/workers/subdomain`, { method: 'PUT', body: JSON.stringify({ subdomain: want }), headers: { 'Content-Type': 'application/json' } })).subdomain;
  console.log(`Created workers.dev name: ${sub}`);
}

// Upload the script (ES module) with its settings
const code = readFileSync('cloudflare/worker.js');
async function upload(withMigration) {
  const metadata = {
    main_module: 'worker.js',
    compatibility_date: '2026-12-01',
    bindings: [
      { type: 'plain_text', name: 'ALLOWED_ORIGINS', text: ORIGINS },
      { type: 'durable_object_namespace', name: 'ACCOUNTS', class_name: 'Accounts' },
    ],
    ...(withMigration ? { migrations: { new_tag: 'v1', new_sqlite_classes: ['Accounts'] } } : {}),
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('worker.js', new Blob([code], { type: 'application/javascript+module' }), 'worker.js');
  await cf(`/accounts/${account}/workers/scripts/${NAME}`, { method: 'PUT', body: form });
}
try {
  await upload(true);
  console.log(`Uploaded ${NAME} (accounts storage created)`);
} catch (err) {
  // Already created on an earlier deploy: upload without the migration
  if (!/migration|tag/i.test(err.message)) throw err;
  await upload(false);
  console.log(`Uploaded ${NAME}`);
}

// Serve it on workers.dev
await cf(`/accounts/${account}/workers/scripts/${NAME}/subdomain`, { method: 'POST', body: JSON.stringify({ enabled: true, previews_enabled: false }), headers: { 'Content-Type': 'application/json' } });

const url = `https://${NAME}.${sub}.workers.dev/`;
console.log(`Live at ${url}`);
console.log(`VITE_API_URL=${url}`);
