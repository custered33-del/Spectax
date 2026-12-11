/**
 * Spectax only runs as an installed app (home-screen / desktop app), never in a
 * browser tab. This file knows whether we're installed and keeps the browser's
 * install prompt so the Install button can show it.
 */
import { isWrappedApp } from './device.js';

const MODES = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
const BYPASS_KEY = 'spectax:allow-browser'; // for automated tests only

export function isInstalled() {
  if (typeof window === 'undefined') return true;
  if (isWrappedApp()) return true; // Spectax TV / Windows apps, and TV browsers
  if (window.navigator.standalone === true) return true; // iOS home-screen app
  return MODES.some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);
}

export function browserAllowed() {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem(BYPASS_KEY) === '1';
  } catch {
    return false;
  }
}

let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((f) => f());

/** Called once at start-up: the browser fires this early, before React is up. */
export function captureInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export const canPrompt = () => Boolean(deferred);
export function onInstallChange(f) {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Shows the browser's install dialog. → 'accepted' | 'dismissed' | 'unavailable' */
export async function promptInstall() {
  if (!deferred) return 'unavailable';
  const e = deferred;
  deferred = null;
  notify();
  e.prompt();
  const { outcome } = await e.userChoice;
  return outcome;
}

/** Which install steps to show. */
export function platformHint() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return 'ios';
  if (/Android/.test(ua)) return /Firefox/.test(ua) ? 'android-firefox' : 'android';
  if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'mac-safari';
  if (/Firefox/.test(ua)) return 'desktop-firefox';
  return 'desktop';
}
