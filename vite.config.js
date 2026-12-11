import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// '/' locally and on Vercel/Netlify; '/Spectax/' on GitHub Pages (set by the deploy workflow).
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      // We ship our own hand-written public/manifest.json (linked from index.html).
      manifest: false,
      includeAssets: ['favicon.svg', 'manifest.json', 'icons/*.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,json}'],
        // catalogs: refreshed every few hours → network-first below. Stream players: only
        // downloaded when you open a TikTok LIVE, not installed with the app
        globIgnores: ['**/catalog*.json', '**/channels.json', '**/x.json', '**/hls*.js', '**/mpegts*.js'],
        navigateFallback: `${base}index.html`,
        // Never hijack Supabase auth / OAuth callbacks.
        navigateFallbackDenylist: [/\/auth\/v1/, /\/rest\/v1/, /\/functions\/v1/],
        runtimeCaching: [
          {
            // The live catalog: always try for the newest build, fall back offline
            urlPattern: ({ url }) => /\/(catalog(-\d+)?|x)\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'spectax-catalog',
              networkTimeoutSeconds: 2, // slow network: start from the saved copy, the fresh one comes next time
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Pictures only (thumbnails on YouTube, Twitch, TikTok and X's CDNs): never a live
            // stream on the same CDN, nor a live stream's picture, which changes all the time
            urlPattern: ({ url, request }) =>
              request.destination === 'image' &&
              !/_live\.jpg$/.test(url.pathname) &&
              (/(^|\.)ytimg\.com$/.test(url.hostname) ||
                /(^|\.)jtvnw\.net$/.test(url.hostname) ||
                /(^|\.)twimg\.com$/.test(url.hostname) ||
                /tiktokcdn/.test(url.hostname)),
            handler: 'CacheFirst',
            options: {
              cacheName: 'spectax-thumbnails',
              expiration: { maxEntries: 800, maxAgeSeconds: 60 * 60 * 24 * 14 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Player SDKs: keep them warm for fast embeds
            urlPattern: ({ url }) =>
              url.href.startsWith('https://www.youtube.com/iframe_api') ||
              url.href.startsWith('https://www.youtube.com/s/player') ||
              url.href.startsWith('https://player.twitch.tv/js/'),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'spectax-player-sdks' },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: { host: true, port: 5173 },
});
