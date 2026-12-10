# Spectax

**TikTok, YouTube (Shorts and long-form) and Twitch in one ad-free For You feed.**
It's a mobile-first PWA built with React (Vite), Tailwind CSS v4 and Supabase (free tier).

- **Scroll view:** full-screen snap feed of TikTok and YouTube Shorts. Videos autoplay muted; tap to unmute, double-tap to Plus. Tap the title to open a drawer with the platform, creator, tags, a **Secore** button and *why you're seeing this*.
- **Grid view:** long-form YouTube, Twitch streams, VODs and clips, and Trending. Tapping a card opens a distraction-free player with the same actions.
- **Spectax actions:** `+` **Plus** (like) · `×` **Save** (private) · `=` **Iss** (repost to your profile and Friends) · 💬 **Comments** (live) · **Secore** (follow a creator or a person).
- **Friends:** when two people Secore each other they become Friends. Friends' Iss reposts nudge your For You feed and appear as *"Reposted (Iss) by @friend"*.
- **Add Link:** paste any YouTube, TikTok or Twitch URL. Spectax detects the platform and short vs long format automatically, then fetches the details.
- **Installable PWA** for the iOS and Android home screen, with offline app shell and Android share target.

> **Runs immediately.** With no keys configured, Spectax starts in **Demo Mode**. Everything stays on the device (localStorage), with the 15 starter videos and a few demo friends. Add Supabase keys to get real accounts, sync and live comments.

---

## 1. Quick start

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173 and choose **Start watching as Guest**. Use Chrome DevTools' device toolbar for the phone layout.

```bash
npm test
```

```bash
npm run build
```

`npm test` runs the unit tests for the ranking algorithm and the URL parser. `npm run build` writes the production build and service worker to `dist/`.

---

## 2. Project structure

```
spectax/
├── index.html                    # PWA meta, manifest link, iOS tags
├── vite.config.js                # React + Tailwind v4 + vite-plugin-pwa (Workbox)
├── public/
│   ├── manifest.json             # standalone, #0A0A0A, portrait, share_target
│   ├── favicon.svg
│   ├── icons/                    # 192, 512, maskable-512, apple-touch-icon
│   └── _redirects                # Netlify SPA fallback (vercel.json for Vercel)
├── supabase/
│   ├── schema.sql                # tables, view, triggers, RPC, RLS, realtime
│   ├── seed.sql                  # 15 starter videos (generated from src/lib/seed.js)
│   └── functions/video-metadata/ # Edge Function: YouTube Data API v3 + Twitch Helix + TikTok oEmbed
├── scripts/build-seed-sql.mjs    # regenerate seed.sql after editing seed.js
├── tests/                        # node:test, ranking mix + URL detection
└── src/
    ├── main.jsx · App.jsx · index.css (design tokens)
    ├── lib/
    │   ├── ranking.js            # ★ friend-weighted For You algorithm (70/15/15)
    │   ├── platforms.js          # URL → platform/format/embed detection
    │   ├── metadata.js           # Add-Link resolver (Edge Fn → oEmbed → manual)
    │   ├── seed.js               # starter dataset + demo users
    │   ├── supabase.js           # client (null in Demo Mode)
    │   └── api/                  # supabaseApi.js and localApi.js share one interface
    ├── context/
    │   ├── AuthContext.jsx       # email, Google, Guest (anonymous) and on-device fallback
    │   ├── SpectaxContext.jsx    # store: videos, taste signals, social graph, actions
    │   └── UIContext.jsx         # sound, toasts, sheets
    ├── components/
    │   ├── player/VideoPlayer.jsx   # ★ unified <VideoPlayer/> (YouTube IFrame API, Twitch Player, TikTok Player)
    │   ├── ActionButtons.jsx        # ★ + × = 💬 (vertical stack and horizontal bar)
    │   ├── InfoDrawer.jsx           # ★ tap-title drawer
    │   ├── CommentsSheet.jsx        # ★ slide-up comments (Supabase Realtime)
    │   ├── AddLinkModal.jsx · SecoreButton.jsx · TopSwitcher.jsx · BottomNav.jsx
    │   └── BottomSheet.jsx · VideoCard.jsx · Thumb.jsx · Avatar.jsx · RepostedTag.jsx · icons.jsx
    ├── hooks/useWatchTimer.js    # the "watched > 5 s" signal
    └── pages/
        ├── ScrollFeed.jsx        # For You: vertical snap scroll
        ├── ExploreGrid.jsx       # Explore: 2-column grid with chips and search
        ├── FriendsFeed.jsx       # Friends filter
        ├── WatchPage.jsx         # distraction-free player and Up next
        ├── ProfilePage.jsx       # Saved × · Reposted = · Secores · Friends
        └── AuthPage.jsx          # Google · email · Guest
```

---

## 3. Supabase setup (free tier, about 5 minutes)

1. Create a project at [supabase.com](https://supabase.com) (the Free plan is fine).
2. Go to **SQL Editor → New query**, paste [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. Then do the same with [`supabase/seed.sql`](supabase/seed.sql).
3. Go to **Project Settings → API** and copy the *Project URL* and the *anon / publishable* key:
   ```bash
   cp .env.example .env.local
   ```
   Then fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and restart `npm run dev`.
4. Under **Authentication → Sign In / Providers**:
   - **Email** is on by default. Turn off *Confirm email* while testing if you want instant sign-up.
   - Turn on **Allow anonymous sign-ins**. This powers **Guest Mode**. Guests get real accounts they can upgrade later. If it's off, Guest Mode falls back to on-device storage.
   - Optional: turn on **Manual linking** so Guests can attach a Google account.
5. Under **Authentication → URL Configuration**, set *Site URL* to your deployed URL. Add `http://localhost:5173` and your production URL to *Redirect URLs*.

### Google login

1. In [Google Cloud Console](https://console.cloud.google.com), go to **APIs & Services → Credentials → Create credentials → OAuth client ID** and choose **Web application**.
2. For **Authorized redirect URIs**, enter `https://<your-project-ref>.supabase.co/auth/v1/callback`.
3. Paste the Client ID and Secret into Supabase under **Authentication → Sign In / Providers → Google**, and enable it.

### What the schema gives you

| Table / object | Purpose | RLS |
|---|---|---|
| `profiles` | one per auth user, created automatically by trigger (guests get `guest_xxxxx`) | public read, owner update |
| `videos` | unified catalogue (`platform`, `format`, `video_id`, `embed_url`, `title`, `creator`, `thumbnail_url`, `tags`, `score`…) | public read; signed-in users insert; `score` cannot be faked |
| `interactions` | `view` +1 · `plus` +3 · `save` +4 · `iss` +5. **Weights are set by a trigger, never by the client** | private to the owner |
| `secores` | follow a creator (`creator_key`) **or** a user (`target_user_id`) | public read, owner write |
| `reposts_iss` | Iss reposts, mirrored into `interactions` by a trigger | public read, owner write |
| `comments` | native comments, `comment_count` maintained by a trigger, Realtime enabled | public read, owner write |
| `friends` (view) | mutual Secores | inherits from `secores` |
| `get_affinity()` | RPC returning your tag and creator affinity, aggregated in SQL | caller only |

---

## 4. API keys: YouTube Data API v3 and Twitch Helix

The keys stay **server-side** in a Supabase Edge Function, so they never ship to the browser. Without them, Add Link still works: it falls back to public oEmbed lookups, and you can type the title, creator and tags yourself.

### YouTube Data API v3 (free: 10,000 units/day, each lookup costs 1)

1. Open [Google Cloud Console](https://console.cloud.google.com), then go to **APIs & Services → Library → YouTube Data API v3 → Enable**.
2. Go to **Credentials → Create credentials → API key**. Then go to **Edit key → API restrictions → YouTube Data API v3**.

### Twitch Helix (free)

1. Go to [dev.twitch.tv/console](https://dev.twitch.tv/console) and choose **Register Your Application**.
   - OAuth Redirect URL: `http://localhost` (required by the form, but Spectax doesn't use it)
   - Category: *Website Integration* · Client type: **Confidential**
2. Copy the **Client ID** and click **New Secret** for the **Client Secret**. The function uses the app-token (client-credentials) flow.

### Deploy the Edge Function

Run these from the project folder:

```bash
npx supabase login
```

```bash
npx supabase link --project-ref <your-project-ref>
```

```bash
npx supabase secrets set YOUTUBE_API_KEY=xxx TWITCH_CLIENT_ID=xxx TWITCH_CLIENT_SECRET=xxx CRON_SECRET=$(openssl rand -hex 24)
```

```bash
npx supabase functions deploy video-metadata --no-verify-jwt
```

`--no-verify-jwt` is intentional: the function checks the caller's Supabase session itself, so it works with both legacy anon JWTs and the newer publishable keys.

### Optional: auto-ingest trending videos every 6 hours

Enable the **pg_cron** and **pg_net** extensions (**Database → Extensions**), then run this in the SQL Editor:

```sql
select cron.schedule('spectax-trending', '0 */6 * * *', $$
  select net.http_post(
    url     := 'https://<your-project-ref>.supabase.co/functions/v1/video-metadata',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<your CRON_SECRET>'),
    body    := '{"action":"trending","region":"US"}'::jsonb
  );
$$);
```

This pulls YouTube's *mostPopular* chart (videos of 60 seconds or less are filed as Shorts) and Twitch's top live streams into `videos`.

---

## 5. The For You algorithm

See [`src/lib/ranking.js`](src/lib/ranking.js). It runs on the client and is unit-tested.

1. **Signals:** your tag affinity is the sum of interaction weights per tag (watch >5 s = +1, Plus = +3, Save = +4, Iss = +5). It comes from the `get_affinity()` RPC and is updated optimistically on every tap.
2. **Scoring each video:** a saturating tag match, plus a big boost for **Secored** creators, plus creator affinity, global popularity (`score`), recency and a slight **Friend-Iss boost**. A little seeded jitter keeps it fresh. Videos you've watched or engaged with sink, but they don't disappear.
3. **Three pools:**
   - **Personalised and Secored**
   - **Friend Iss:** videos your Friends reposted, ranked by how many Friends reposted them
   - **Fresh discovery:** low overlap with your taste, mostly random, nudged by popularity
4. **Mix 70 / 15 / 15** with a smooth credit scheduler. Each slot, every pool earns its share and the richest pool spends one credit. This gives an even rhythm with no clumps. Empty pools hand their slots to the others.
5. **Live re-ranking:** after Plus, Save, Iss or Secore, everything past the next video in your Scroll queue is re-ranked straight away.

---

## 6. Deploy and install

- **GitHub Pages (free, already wired up):** `.github/workflows/deploy-pages.yml` builds and deploys on every push. One-time setup: go to **repo Settings → Pages → Source: GitHub Actions**. The app goes live at `https://<user>.github.io/<repo>/`. To leave Demo Mode, add the repo *variables* `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Settings → Secrets and variables → Actions → Variables**.
- **Vercel:** import the repo. `vercel.json` handles SPA rewrites. Add the two `VITE_` env vars.
- **Netlify:** the build command is `npm run build` and the publish directory is `dist`. `public/_redirects` handles SPA routing.
- **Install on Android:** open the site in Chrome and choose **Install app**. Spectax also shows up in the Share sheet, so you can share a link straight into it.
- **Install on iOS:** open the site in Safari, tap **Share**, then **Add to Home Screen**.

### Embed notes

- **Twitch** requires the page's domain as `parent`. Spectax fills this in automatically. Twitch only embeds on **HTTPS** domains, plus `localhost`.
- **TikTok** uses the official Embed Player (`tiktok.com/player/v1/{id}`), controlled over `postMessage`. If a browser blocks it, Spectax shows an *Open on TikTok* fallback.
- **Autoplay** starts muted (browser policy). One tap unmutes the whole feed. iOS Safari may still need a tap on the video itself the first time.
- **Starter dataset:** the 15 seed videos are well-known public clips and open movies. If one is later removed or has embedding disabled, the player shows a fallback card and the Scroll feed skips ahead. Swap any of them in `src/lib/seed.js` and run `node scripts/build-seed-sql.mjs`.
- Spectax plays through the official players only. It never downloads or re-hosts video.
