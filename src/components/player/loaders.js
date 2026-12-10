/** Loads each official player SDK once, on demand. */
let ytPromise = null;
let twitchPromise = null;

function inject(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

/** YouTube IFrame Player API → window.YT */
export function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytPromise) {
    ytPromise = new Promise((resolve, reject) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve(window.YT);
      };
      inject('https://www.youtube.com/iframe_api').catch((e) => {
        ytPromise = null;
        reject(e);
      });
    });
  }
  return ytPromise;
}

/** Twitch Embed Player (interactive) → window.Twitch */
export function loadTwitchApi() {
  if (window.Twitch?.Player) return Promise.resolve(window.Twitch);
  if (!twitchPromise) {
    twitchPromise = inject('https://player.twitch.tv/js/embed/v1.js')
      .then(() => window.Twitch)
      .catch((e) => {
        twitchPromise = null;
        throw e;
      });
  }
  return twitchPromise;
}
