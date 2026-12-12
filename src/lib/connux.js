/**
 * Connux inside Spectax (the Connux tab).
 *
 * Connux runs in a frame from its own address, so your Connux keys and chats stay
 * inside Connux: Spectax can't read them. Spectax can only ask it two things:
 *   { type: 'open', handle }  add someone on Connux and open your chat with them
 *   { type: 'link', sid }     link your Spectax account (Connux asks you first)
 * and hears back:
 *   { type: 'state', state }  'signed-out' | 'locked' | 'ready'
 *   { type: 'linked', token } a note signed by Connux, checked by the Spectax server
 */

export const CONNUX_URL = String(import.meta.env.VITE_CONNUX_URL || 'https://connux-app.image-gen-cloud.workers.dev').replace(/\/+$/, '');
export const CONNUX_ORIGIN = new URL(CONNUX_URL).origin;
export const CONNUX_EMBED = `${CONNUX_URL}/embed`;

let frame = null;
let state = 'loading';
const queue = [];
const subs = new Set();

export const connuxState = () => state;
export function onConnux(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export function attachConnux(el) {
  frame = el;
  state = 'loading';
}
export function detachConnux(el) {
  if (frame !== el) return;
  frame = null;
  state = 'loading';
}

function post(msg) {
  frame?.contentWindow?.postMessage({ ...msg, source: 'spectax' }, CONNUX_ORIGIN);
}
function flush() {
  if (!frame || state === 'loading') return;
  while (queue.length) post(queue.shift());
}

/** Ask Connux to do something. Waits until the Connux tab has loaded. */
export function askConnux(msg) {
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].type === msg.type) queue.splice(i, 1);
  queue.push(msg);
  flush();
}

if (typeof window !== 'undefined') {
  window.addEventListener('message', (e) => {
    if (e.origin !== CONNUX_ORIGIN || !frame || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (!d || d.source !== 'connux' || typeof d.type !== 'string') return;
    if (d.type === 'state' && ['signed-out', 'locked', 'ready'].includes(d.state)) {
      state = d.state;
      flush();
    }
    subs.forEach((fn) => fn(d));
  });
}

/** Fired after your Connux link changes, so pages can refresh. */
export const LINK_EVENT = 'spectax:connux-link';
