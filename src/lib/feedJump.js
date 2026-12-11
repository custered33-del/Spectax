/**
 * Opening a Short or a TikTok from anywhere (Explore, search, a channel,
 * Saved) plays it in the swipe feed, full screen, in its real 9:16 shape,
 * with the ones next to it coming up after it. The feed stays mounted, so it
 * picks the request up straight away.
 */
const subs = new Set();
let pending = null;

/** videos: the list the tapped one came from · index: which one was tapped */
export function requestFeedJump(videos, index = 0) {
  const list = (videos || []).slice(Math.max(0, index), index + 60).filter((v) => v?.format === 'short');
  if (!list.length) return false;
  pending = { videos: list };
  for (const fn of subs) fn();
  return true;
}

export function takeFeedJump() {
  const p = pending;
  pending = null;
  return p;
}

export function onFeedJump(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}
