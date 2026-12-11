/**
 * What Spectax is running on. The Spectax TV app (Android TV) and the Windows
 * app add "SpectaxTV" / "SpectaxDesktop" to their user agent; a TV's own
 * browser is spotted by its name; `?tv=1` turns the TV layout on anywhere
 * (and `?tv=0` off again).
 */
const TV_UA = /SpectaxTV|Android TV|\bAFT|BRAVIA|SMART-TV|SmartTV|Tizen|Web0S|WebOS|GoogleTV|CrKey/i;
const TV_KEY = 'spectax:tv';

function tvFlag() {
  try {
    const q = new URLSearchParams(location.search).get('tv');
    if (q === '1') localStorage.setItem(TV_KEY, '1');
    if (q === '0') localStorage.removeItem(TV_KEY);
    return localStorage.getItem(TV_KEY) === '1';
  } catch {
    return false;
  }
}

const ua = () => (typeof navigator === 'undefined' ? '' : navigator.userAgent || '');

export const isTV = () => TV_UA.test(ua()) || tvFlag();
export const isSpectaxTV = () => /SpectaxTV/.test(ua());
export const isDesktopApp = () => /SpectaxDesktop/.test(ua());

/** Our own TV / Windows apps, or a TV browser (TVs can't install web apps). */
export const isWrappedApp = () => isTV() || isDesktopApp();

/** What kind of device this is, and a name for it in your devices list. */
export function thisDevice() {
  const u = ua();
  if (isTV()) return { kind: 'tv', device: isSpectaxTV() ? 'Spectax TV' : 'TV' };
  if (isDesktopApp()) return { kind: 'computer', device: /Windows/.test(u) ? 'Spectax for Windows' : 'Spectax desktop' };
  if (/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return { kind: 'tablet', device: 'iPad' };
  if (/iPhone/.test(u)) return { kind: 'phone', device: 'iPhone' };
  if (/Android/.test(u)) return /Mobile/.test(u) ? { kind: 'phone', device: 'Android phone' } : { kind: 'tablet', device: 'Android tablet' };
  if (/Windows/.test(u)) return { kind: 'computer', device: 'Windows PC' };
  if (/Macintosh/.test(u)) return { kind: 'computer', device: 'Mac' };
  if (/CrOS/.test(u)) return { kind: 'computer', device: 'Chromebook' };
  return { kind: 'computer', device: 'Computer' };
}
