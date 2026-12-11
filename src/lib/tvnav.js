/**
 * TV remotes: the arrow keys move a focus ring between buttons and videos
 * (to the nearest one in that direction), OK presses it, Back goes back.
 *
 * On the For You feed, ▲/▼ change the video (ScrollFeed does that), ◀ opens
 * the menu and ▶ goes to the Plus / Save / Iss buttons.
 *
 * The Spectax TV app hands every remote key to window.spectaxKey, so a video
 * frame (YouTube, TikTok) that grabbed focus can never swallow the remote.
 */
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])';
const DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const BACK_KEYS = new Set(['Escape', 'GoBack', 'BrowserBack', 'Backspace']);

const isTyping = (el) => el?.matches?.('input, textarea, select');
// Boxes you type in: ◀ ▶ move the text cursor there, OK submits
const isField = (el) =>
  Boolean(el?.matches?.('input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]'));
const REPEAT_GAP_MS = 110; // a held arrow moves about nine times a second, never faster than the TV can draw
const topDialog = () => [...document.querySelectorAll('[role="dialog"]')].pop() || null;
const feedEl = () => document.querySelector('.snap-y');
const inFeed = (el) => Boolean(el && feedEl()?.contains(el));
const onFeedRoute = () => Boolean(feedEl()) && !document.querySelector('main:not(.hidden)'); // other pages live in <main>

function visible(el) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  if (r.bottom < -innerHeight * 0.6 || r.top > innerHeight * 1.6 || r.right < 0 || r.left > innerWidth) return false;
  const st = getComputedStyle(el);
  if (st.visibility === 'hidden' || st.pointerEvents === 'none') return false;
  if (el.closest('[aria-hidden="true"], .invisible')) return false;
  // In the feed only the slide on screen counts
  if (inFeed(el)) {
    const s = el.closest('section')?.getBoundingClientRect();
    if (s && (s.top > innerHeight / 2 || s.bottom < innerHeight / 2)) return false;
  }
  return true;
}

function candidates(scope) {
  return [...scope.querySelectorAll(FOCUSABLE)].filter(visible);
}

/** The nearest candidate in a direction: distance that way, plus twice the sideways offset. */
function nearest(from, dir, list) {
  const a = from.getBoundingClientRect();
  const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  let best = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === from || from.contains(el) || el.contains(from)) continue;
    const b = el.getBoundingClientRect();
    const bc = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    let main;
    let side;
    if (dir === 'right' || dir === 'left') {
      main = dir === 'right' ? b.left - a.right : a.left - b.right;
      if ((dir === 'right' ? bc.x - ac.x : ac.x - bc.x) <= 2) continue;
      side = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
    } else {
      main = dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
      if ((dir === 'down' ? bc.y - ac.y : ac.y - bc.y) <= 2) continue;
      side = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
    }
    const score = Math.max(0, main) + side * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function focus(el) {
  if (!el) return false;
  el.focus({ preventScroll: true });
  if (inFeed(el)) return true;
  // Only scroll when it's near an edge, and then straight away (smooth scrolling is slow on TVs)
  const r = el.getBoundingClientRect();
  if (r.top < innerHeight * 0.08 || r.bottom > innerHeight * 0.92 || r.left < 0 || r.right > innerWidth) {
    el.scrollIntoView({ block: r.height > innerHeight * 0.8 ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
  }
  return true;
}

/** A video frame took the focus (a remote's keys would vanish into it): take it back. */
function reclaimFocus() {
  const el = document.activeElement;
  if (el?.tagName !== 'IFRAME') return false;
  el.blur();
  window.focus();
  return true;
}

/** Back button: close what's open, else go back a page. → true if it did something (false: leave the app). */
function back(navigate) {
  if (topDialog()) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return true;
  }
  const active = document.activeElement;
  if (onFeedRoute() && active && active !== document.body) {
    active.blur(); // from the menu or the buttons back to the video
    return true;
  }
  const home = !location.pathname.replace(import.meta.env.BASE_URL, '/').replace(/^\/+/, '');
  const idx = window.history.state?.idx ?? 0;
  // On the feed with nowhere to go back to: leave the app. Came from Explore (a Short
  // opened from there, say)? Back goes there first.
  if (home && idx === 0) return false;
  if (idx > 0) window.history.back();
  else navigate('/', { replace: true });
  return true;
}

export function installTvNav({ navigate }) {
  let lastMove = 0;
  const onKey = (e) => {
    const active = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;

    if (e.repeat && DIRS[e.key]) {
      const now = performance.now();
      if (now - lastMove < REPEAT_GAP_MS) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      lastMove = now;
    }

    if (BACK_KEYS.has(e.key)) {
      if (e.key === 'Backspace' && isTyping(active)) return;
      if (back(navigate)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    const dir = DIRS[e.key];
    if (!dir) return;
    if (isTyping(active) && (dir === 'left' || dir === 'right')) return; // moving the text cursor

    const dlg = topDialog();
    const scope = dlg || document;
    const stop = () => {
      e.preventDefault();
      e.stopPropagation(); // the feed's own ▲/▼ must not also run
    };

    if (!dlg && onFeedRoute()) {
      const rail = document.querySelector('[data-rail]');
      // Watching: ▲/▼ belong to the feed
      if (!active || !visible(active)) {
        if (dir === 'up' || dir === 'down') return;
        stop();
        if (dir === 'left') focus(rail?.querySelector('a[aria-current="page"]') || candidates(rail || document)[0]);
        else focus(candidates(feedEl()).find((el) => el.matches('[aria-label^="Plus"]')) || candidates(feedEl())[0]);
        return;
      }
      if (rail?.contains(active)) {
        stop();
        if (dir === 'right') active.blur(); // back to watching
        else if (dir !== 'left') focus(nearest(active, dir, candidates(rail)));
        return;
      }
      if (inFeed(active) && (dir === 'up' || dir === 'down')) {
        stop();
        const next = nearest(active, dir, candidates(feedEl()));
        if (next) focus(next);
        else active.blur(); // past the buttons: back to watching, ▲/▼ change the video again
        return;
      }
    }

    stop();
    const list = candidates(scope);
    if (!active || !scope.contains(active) || !visible(active)) {
      // Nothing chosen yet: start with the page, not the menu
      const main = list.find((el) => !el.closest('[data-rail]'));
      focus(main || list[0]);
      return;
    }
    focus(nearest(active, dir, list));
  };

  document.addEventListener('keydown', onKey);
  // The Android TV app asks this when Back is pressed (false → it closes the app)
  window.spectaxBack = () => back(navigate);
  window.spectaxKey = (key, repeat) => handleKey(key, Boolean(repeat));
  const onBlur = () => setTimeout(reclaimFocus, 0);
  window.addEventListener('blur', onBlur);
  return () => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('blur', onBlur);
    delete window.spectaxBack;
    delete window.spectaxKey;
  };
}

/**
 * One key from the Spectax TV app's remote. Runs it through the page exactly as a
 * key press would (the feed, the players, the focus ring all listen for those), and
 * presses the focused button on OK.
 * → 'native' when the app should give the key to the page itself instead (typing in a box).
 */
export function handleKey(key, repeat = false) {
  reclaimFocus();
  if (repeat && (key === 'Enter' || key.startsWith('Media'))) return 'handled'; // holding OK presses once
  const el = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
  if (isField(el) && (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Enter')) return 'native';
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, repeat });
  (el || document.body).dispatchEvent(ev);
  if (key === 'Enter' && !ev.defaultPrevented) {
    const now = document.activeElement;
    if (now && now !== document.body && typeof now.click === 'function') now.click();
  }
  return 'handled';
}
