/**
 * Tencent CloudBase cloud function entry (HTTP access). Bundled into
 * cloudfunctions/spectax-api/index.js by `npm run build:api`.
 *
 * CloudBase hands HTTP requests over as an event with httpMethod, headers and
 * queryStringParameters, and takes back { statusCode, headers, body }.
 */
import { handle } from './http.mjs';

export async function main(event = {}) {
  const headers = Object.fromEntries(Object.entries(event.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(event.queryStringParameters || {})) if (v != null) query.set(k, String(v));
  const ip =
    String(headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    event.requestContext?.sourceIp ||
    headers['x-real-ip'] ||
    'unknown';
  const out = await handle({ method: String(event.httpMethod || 'GET').toUpperCase(), query, origin: headers.origin, ip });
  return { statusCode: out.status, headers: out.headers, body: out.body, isBase64Encoded: false };
}
