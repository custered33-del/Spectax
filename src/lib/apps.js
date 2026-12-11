/** Where the TV and Windows apps download from (built by .github/workflows/apps.yml). */
export const TV_APK_URL = new URL(`${import.meta.env.BASE_URL}tv.apk`, window.location.origin).href;
export const TV_APK_SHORT = TV_APK_URL.replace(/^https?:\/\//, '');
export const WINDOWS_URL =
  import.meta.env.VITE_WINDOWS_URL || 'https://github.com/custered33-del/Spectax/releases/download/apps/Spectax-Setup.exe';
export const isWindows = () => /Windows/.test(navigator.userAgent || '');
