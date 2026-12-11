/**
 * Talks to Spectax accounts on the Spectax server (POST <VITE_API_URL>u/<action>).
 *
 * Keeps your session (token + profile) on the device. Passwords never leave the
 * device as typed: they are stretched here first (PBKDF2-SHA-256, 150 000
 * rounds, salted with the username) and only that result is sent.
 */
const BASE = String(import.meta.env.VITE_API_URL || '').trim();
export const cloudEnabled = /^https?:\/\//.test(BASE);
const SESSION_KEY = 'spectax:session';

export function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    return s && /^[0-9a-f]{64}$/.test(s.token) && s.profile?.id ? s : null;
  } catch {
    return null;
  }
}
export function saveSession(s) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify({ token: s.token, profile: s.profile }));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* private mode */
  }
}

export class CloudError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Calls an account action. Throws CloudError (status 0 = couldn't reach the server). */
export async function cloud(action, input = {}, { token = loadSession()?.token, signal } = {}) {
  if (!cloudEnabled) throw new CloudError('Accounts aren’t connected', 0);
  let res;
  try {
    res = await fetch(new URL(`u/${action}`, BASE.endsWith('/') ? BASE : `${BASE}/`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(input),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new CloudError('Couldn’t reach Spectax. Check your connection.', 0);
  }
  let body = {};
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  // This device was signed out (from another device, or a password change): tell the app
  if (res.status === 401 && body.signed_out && token) window.dispatchEvent(new CustomEvent('spectax:signed-out'));
  if (!res.ok) throw new CloudError(body.error || 'Something went wrong', res.status);
  return body;
}

/** The password as sent: stretched on this device, salted with the username. */
export async function stretch(username, password) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`spectax:${username.toLowerCase()}`), iterations: 150000 },
    key,
    256,
  );
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export { thisDevice } from './device.js';
