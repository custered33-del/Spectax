# Spectax

**TikTok, YouTube (Shorts, long-form and Live), Twitch and X in one ad-free For You feed.**
It's a mobile-first PWA built with React (Vite), Tailwind CSS v4 and Supabase (free tier).

- **Scroll view:** full-screen snap feed of **real YouTube Shorts and TikToks** (over a thousand, refreshed every 3 hours). Plays with sound; tap to pause, double-tap to Plus. Tap the caption to open a drawer with the platform, creator, tags, a **Secore** button and *why you're seeing this*.
- **Grid view (Explore):** a *Shorts for you* shelf, long-form YouTube, Twitch channels, VODs and clips, and Trending. Shorts and TikToks are always shown in their real 9:16 shape, and tapping one plays it full screen in the swipe feed, followed by the ones next to it. Tapping a normal video opens a distraction-free player with the same actions.
- **Lives:** YouTube streams and TikTok LIVEs that are on air right now, in a *Live now* row and a **Live** tab in Explore (with Twitch channels). TikTok LIVEs play in Spectax's own player.
- **X posts:** recent posts, pictures and videos from public X accounts (science, space, nature, sport, games), in a random order: a *From X* row and an **X** tab in Explore. Videos play right in the post.
- **Choose (Settings):** switch TikTok, YouTube Shorts, YouTube videos, Twitch, Lives and X posts on or off. What's off leaves the feeds, Explore and search (your Saved stays). With an account, the choice follows you to every device.
- **Learns what you like:** a new account starts with the most-watched videos. After a couple of Plus on one kind of thing (3D printing, planes, Sonic…) the feed leans that way, and Spectax searches YouTube and TikTok for more of it by itself.
- **Spectax actions:** `+` **Plus** (like) · `×` **Save** (private) · `=` **Iss** (repost to your profile and Friends) · 💬 **Comments** (live) · **Secore** (follow a creator or a person).
- **Friends:** when two people Secore each other they become Friends. Friends' Iss reposts nudge your For You feed and appear as *"Reposted (Iss) by @friend"*.
- **Everything comes in by itself:** no links to paste. Every 3 hours a scraper pulls the newest videos from about 85 hand-picked YouTube channels, plus channels it **finds by itself** by searching YouTube for ~100 topics (remembered from run to run, up to 1,200), and 116 TikTok creators. The catalog grows with every run.
- **Variety:** the same creator never shows up twice within 6 videos, and YouTube and TikTok take turns rather than one flooding the feed. Tap **Not interested in …** in a video's drawer to drop a creator (undo it in Settings).
- **Installable PWA** for the iOS and Android home screen, with an offline app shell.
- **Spectax accounts:** create an account with a username and password, or link a TV or new device by typing its 6-character code on a signed-in phone. Plus, Saves, Iss, Secores and Friends follow you to every device. A guest's activity comes along when they make an account.
- **TV and Windows apps:** an Android TV / Google TV / Fire TV app (`apps/android-tv`) driven by the remote, and a Windows app (`apps/windows`). TVs, the Windows app and wide screens get a big-screen layout: menu on the left, the video in the middle, what's playing on the right.
- **Full screen:** one button hides everything but the video.

> **Runs immediately.** Guests watch straight away and their Plus / Save / Iss stay on the device (localStorage). Accounts live on the same Cloudflare Worker as the live search (see *Spectax accounts* below); Supabase is an optional alternative.

---

## 1. Quick start

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173 and choose **Start watching**. Use Chrome DevTools' device toolbar for the phone layout.

```bash
npm run ingest
```

`npm run ingest` scrapes the live catalog into `public/catalog.json` (see section 2b). Without it, local dev only has the small starter set.

```bash
npm test
```

```bash
npm run build
```

`npm test` runs the unit tests for the ranking algorithm, the URL parser and the YouTube feed parser. `npm run build` writes the production build and service worker to `dist/`.

---

## 2. Project structure

```
spectax/
├── index.html                    # PWA meta, manifest link, iOS tags
├── vite.config.js                # React + Tailwind v4 + vite-plugin-pwa (Workbox)
├── public/
│   ├── manifest.json             # standalone, #0A0A0A, portrait
│   ├── favicon.svg
│   ├── icons/                    # 192, 512, maskable-512, apple-touch-icon
│   └── _redirects                # Netlify SPA fallback (vercel.json for Vercel)
├── supabase/
│   ├── schema.sql                # tables, view, triggers, RPC, RLS, realtime
│   ├── seed.sql                  # small starter set (generated from src/lib/seed.js)
│   └── functions/video-metadata/ # optional Edge Function: trending pull via YouTube Data API v3 + Twitch Helix
├── scripts/
│   ├── ingest.mjs                # ★ scrapes real Shorts, TikToks + long-form → catalog.json (runs in CI every 3 h)
│   ├── discover.mjs              # finds new YouTube channels by topic search (remembered in channels.json)
│   ├── tiktok.mjs                # TikTok: creator embed pages → video ids → confirmed with TikTok oEmbed
│   ├── restore-catalog.mjs       # CI fallback: re-ships the live catalog if a scrape fails
│   ├── sources.mjs               # ★ the source list: YouTube channels, TikTok creators, Twitch logins
│   └── build-seed-sql.mjs        # regenerate seed.sql after editing seed.js
├── server/                       # Cloudflare Worker: live search scraper + accounts (accounts.mjs, Durable Object)
├── apps/
│   ├── android-tv/               # Spectax TV app (Android TV / Google TV / Fire TV)
│   └── windows/                  # Spectax for Windows (Electron)
├── tests/                        # node:test: ranking mix, URL detection, feed parser, accounts
└── src/
    ├── main.jsx · App.jsx · index.css (design tokens)
    ├── lib/
    │   ├── ranking.js            # ★ friend-weighted For You algorithm (70/15/15)
    │   ├── topics.js             # what a video is about (title words, tags) and your recurring topic
    │   ├── sources.js            # Choose: TikTok / Shorts / YouTube / Twitch on or off
    │   ├── feedJump.js           # opens a Short tapped anywhere in the swipe feed
    │   ├── platforms.js          # URL → platform/format/embed detection
    │   ├── catalog.js            # loads catalog.json first, the other parts right after
    │   ├── catalogRows.js        # compact rows (links rebuilt from ids)
    │   ├── youtubeFeed.js        # YouTube RSS parser (shared by the scraper)
    │   ├── seed.js               # small starter dataset (fallback)
    │   ├── supabase.js           # client (null when no keys are set)
    │   └── api/                  # supabaseApi.js and localApi.js share one interface
    ├── context/
    │   ├── AuthContext.jsx       # email, Google, Guest (anonymous) and on-device fallback
    │   ├── SpectaxContext.jsx    # store: videos, taste signals, social graph, actions
    │   └── UIContext.jsx         # sound, toasts, sheets
    ├── components/
    │   ├── player/VideoPlayer.jsx   # ★ unified <VideoPlayer/> (YouTube IFrame API, Twitch Player, TikTok Player)
    │   ├── player/FeedStage.jsx     # ★ the one persistent YouTube player behind the Scroll feed (sound fix)
    │   ├── ActionButtons.jsx        # ★ + × = 💬 (vertical stack and horizontal bar)
    │   ├── InfoDrawer.jsx           # ★ tap-title drawer
    │   ├── CommentsSheet.jsx        # ★ slide-up comments (Supabase Realtime)
    │   ├── SecoreButton.jsx · TopSwitcher.jsx · BottomNav.jsx
    │   └── BottomSheet.jsx · VideoCard.jsx · Thumb.jsx · Avatar.jsx · RepostedTag.jsx · icons.jsx
    ├── hooks/useWatchTimer.js    # the "watched > 5 s" signal
    └── pages/
        ├── ScrollFeed.jsx        # For You: vertical snap scroll
        ├── ExploreGrid.jsx       # Explore: 2-column grid with chips and search
        ├── FriendsFeed.jsx       # Friends filter
        ├── WatchPage.jsx         # distraction-free player and Up next
        ├── ProfilePage.jsx       # Saved × · Reposted = · Secores · Friends
        └── AuthPage.jsx          # opening page: Start watching · Create account · Sign in · Link with a code
```

---

## 2b. Where the videos come from

[`scripts/ingest.mjs`](scripts/ingest.mjs) runs in GitHub Actions **every 3 hours** (and on every push). It needs no API keys:

- **YouTube:** every channel keeps an auto-playlist of its **Shorts** (`UUSH…`) and one of its **long-form uploads** (`UULF…`), both readable as public RSS. Spectax takes the newest 12 Shorts and 6 long videos from each channel in [`scripts/sources.mjs`](scripts/sources.mjs). View counts, titles, publish dates and `#hashtags` come along and become tags for the algorithm (filler tags like `#fyp` and `#shorts` are dropped).
- **TikTok** ([`scripts/tiktok.mjs`](scripts/tiktok.mjs)): TikTok has no public feed, so for each creator Spectax reads the page TikTok serves for its own *creator embed* (then the profile page), picks out the video ids, and checks every one with TikTok's official **oEmbed** API. Only videos oEmbed confirms (public and embeddable) get in, with their caption and cover. If TikTok blocks a run, the TikToks already live are kept.
- **New channels, found automatically** ([`scripts/discover.mjs`](scripts/discover.mjs)): each run searches YouTube for a rotating slice of the topics in `DISCOVERY_TOPICS` (cooking, skateboarding, chess, aviation…) and collects the channels behind the results. A found channel joins the feed only if it's active (posted in the last 4 months) and watched (median 15k+ views); it then contributes its newest 6 Shorts and 2 long videos. Found channels are remembered in `channels.json`, published next to the app, so each run builds on the last. Channels that don't qualify are skipped for 30 days.
- **Twitch:** a list of popular channels for the Grid.

**Size:** the catalog is split so the app starts fast. `catalog.json` holds the first 3,000 videos (a few from every creator), `catalog-2.json`… hold the rest and load a moment after the first screen. Rows leave out links that can be rebuilt from the video id. *With Supabase connected, only the first file is synced into the database for now.*

The result is `catalog.json`, deployed next to the app. Guests load it directly. With Supabase connected, the first signed-in visitor after each new build hands it to the `sync_catalog()` function, which validates every row and rebuilds URLs server-side.

### Live search, channel pages and related videos

Search, channel pages and *Up next* go beyond the catalog through a small scraper API in [`server/`](server/). It reads YouTube's and TikTok's public pages (no API keys) and answers in the catalog's own row format, so **everything you search for or open is added to your feed** (kept on your device in `spectax:imported`).

- `?op=search&q=…` searches all of YouTube (videos, Shorts, channels) plus the TikTok account with that name. `&type=shorts` gives YouTube Shorts only. `?op=more&token=…` gives the next page, so results never run out.
- `?op=accounts&q=…` finds every account with that name or a close spelling, small ones included. It uses YouTube's channel search and TikTok usernames the name could be (`zach king` → `zachking`, `zach_king`, `zach.king`). It also tries TikTok accounts a web search (DuckDuckGo, then Bing) turns up, and the TikTok handle of a matching YouTube channel. TikTok accounts come with their videos. Each account is marked `close` when its name matches.
- `?op=channel&platform=youtube&id=…` takes a `UC…` id, an `@handle` or a channel's name and returns its Shorts and videos (RSS + channel tabs) and related channels. `platform=tiktok` takes a username.
- `?op=related&v=…` returns what YouTube lists next to a video.
- It only reaches fixed YouTube / TikTok addresses built from inputs that match strict patterns (plus the two fixed web-search pages above). Each caller gets about 120 requests a minute. Answers are cached for 10 minutes. CORS allows only the app (`ALLOWED_ORIGINS`).

**What a search does in the app:** it shows the first results straight away and adds them to your feed. Then it digs deeper by itself:
- every account with that name or a close one;
- YouTube Shorts with titles like the search (two pages);
- two more pages of results;
- the videos YouTube lists next to the top three results.

It then scrapes every video from the closest-named accounts (up to five, or the top two if none are close). Everything it finds goes into your feed. Changing the search stops it.

Run it locally with `npm run api` (port 8787), and start the app with `VITE_API_URL=http://localhost:8787 npm run dev`. Without `VITE_API_URL` the app says live search isn't connected and searches the catalog only.

**Live on Cloudflare Workers (free):** the API runs as the Worker `spectax-api` at `https://spectax-api.image-gen-cloud.workers.dev/`. The Pages build points the app at it, unless the repo variable `VITE_API_URL` names another address. To update it after changing `server/`, run `npm run deploy:worker` with a Cloudflare API token (made from the *Edit Cloudflare Workers* template) in `CLOUDFLARE_API_TOKEN`. The script builds `cloudflare/worker.js`, uploads it, switches on its workers.dev address and prints the URL.

Every push also runs `scripts/scraper-selftest.mjs` in Actions. It tests the scraper against the real sites, then asks the live Worker the way the app does, so the log shows whether search, channels and related still work.

### Lives and X posts

- `?op=live` lists YouTube streams on air now (YouTube's own search with its *Live* filter, several subjects, most watched first). `&q=…` asks about one subject.
- `?op=live&platform=tiktok` lists TikTok LIVEs on air now. TikTok has no public list of who's live, so it checks a fixed list of accounts that often go live (`TIKTOK_LIVE_ACCOUNTS` in `server/scraper.mjs`): their LIVE page gives the room, TikTok's public `check_alive` and `room/info` say whether it's on and give the stream (FLV, played with `mpegts.js`; HLS with `hls.js` or Safari's own player). Lives are cached for 3 minutes.
- **X posts** come from what X serves for embeds on other sites. Profile timelines (the accounts in `src/lib/xposts.js`) are used when X allows, but X usually turns servers away from them. So Spectax also reads single posts (X's `tweet-result`, which answers), choosing posts people linked to lately, found through Hacker News' public search (so they lean to tech and science). [`scripts/ingest-x.mjs`](scripts/ingest-x.mjs) collects them every 3 hours into `x.json` (kept from run to run, up to 400, at most 45 days old), and `?op=x` adds a fresh handful between runs (cached 20 minutes). Replies, sensitive posts and deleted ones are left out.

**Add sources:** in `sources.mjs`, add `['Name', '@handle', ['tags']]` (or a `UC…` channel id) for YouTube, or `['username', ['tags']]` for TikTok, and push. Each run prints one line per source in the Actions log, so a wrong handle shows up as a warning.

---

## 2c. Spectax accounts and linked devices

Accounts are part of the Cloudflare Worker (`server/accounts.mjs`), stored in a **Durable Object with SQLite** (free plan). `scripts/deploy-worker.mjs` creates it on the first deploy.

- **Sign up / sign in:** username + password. The password is stretched on the device (PBKDF2-SHA-256, 150,000 rounds) and only that result is sent; the server stores a salted hash of it. Sign-in tries are limited (10 per 15 minutes per username).
- **Sessions:** one random token per device; the server keeps only its hash. *Profile → Link a device* lists every device with **Sign out**. Changing the password signs out every other device.
- **Link a TV or new device:** on the new device choose *Link it with a code*. It shows 6 characters for 10 minutes and checks every few seconds. Type them on a signed-in device under *Profile → Link a device*; the new device signs itself in.
- **Synced:** Plus, Save, Iss, views (the newest 3,000), Secores (creators and people), profile, comments, and the *Choose* settings. Videos you act on travel with you, so a Save on the phone appears on the TV.
- **Friends:** search usernames on the Friends tab; mutual Secores are Friends, and their Iss reposts show up there.
- **Run it locally:** `npm run api` keeps accounts in `.data/accounts.db` (`ACCOUNTS_DB=:memory:` for a throwaway one).

## 2d. TV and Windows apps

`.github/workflows/apps.yml` builds both whenever `apps/` changes (or on *Run workflow*) and puts them on the **apps** release. The site then serves the TV app at `<site>/tv.apk`.

- **TV (`apps/android-tv`, Java, no extra libraries):** a launcher app for Android TV, Google TV and Fire TV (it also runs on phones and tablets). It opens the live site full screen with sound allowed and adds `SpectaxTV` to the user agent, so the site skips the install screen and uses its TV layout. **To install:** on the TV get the free *Downloader* app, open it, type `custered33-del.github.io/Spectax/tv.apk` and allow it to install apps.
- **Remote:** ▲/▼ (or Channel +/−) change the video, OK pauses or turns the sound on, ◀ opens the menu, ▶ goes to Plus / Save / Iss. Everywhere else the arrows move a focus ring to the nearest button or video, and Back closes a sheet or goes back (on the home screen it leaves the app). In a long video ◀/▶ skip 10 seconds; Play/Pause, Rewind and Fast-forward work too. The app hands every key to the page itself, so a video frame can never swallow the remote, and holding an arrow moves at a steady pace. `?tv=1` turns the TV layout on in any browser (`?tv=0` off).
- **Light on TVs:** TV boxes have slow processors, so the TV layout drops blur, glow and moving backgrounds, keeps only the video on screen and its neighbours in the feed, and jumps between videos instead of animating. If the TV's Android System WebView is very old, the app says to update it.
- **Windows (`apps/windows`, Electron):** an installer, `Spectax-Setup.exe`, from the apps release (*Settings → Spectax on your TV and computer → Download*). It isn't code-signed, so Windows SmartScreen asks once: *More info → Run anyway*. F11 toggles full screen.
- **Signing the TV app:** without secrets each build gets its own debug key, so a newer build only installs after removing the old one. The app just opens the live site, so it rarely needs updating. For updates in place, add the repo secrets `ANDROID_KEYSTORE_B64` (base64 of a `.jks` with key alias `spectax`) and `ANDROID_KEYSTORE_PASSWORD`.

## 2e. Connux

The **Connux** tab is [Connux](https://connux-app.image-gen-cloud.workers.dev), the private chat app, running inside Spectax.

- **It's Connux itself**, in a frame from Connux's own address (`/embed`). Your Connux keys and messages stay inside Connux and are end-to-end encrypted: Spectax's code can't read them. Only Spectax's address (`custered33-del.github.io`) is allowed to show Connux this way.
- **Log in** with a Connux username and password (multi-device accounts) or email. Device accounts aren't offered inside Spectax, because they live in one app on one phone. In the Connux app, go to *Settings → Make multi-device* first. New people can sign up with email right there.
- **Stays open:** the tab loads the first time you open it and stays loaded (hidden) on other tabs, so it stays unlocked and chats keep coming in. Notifications still come from the Connux app itself.
- **Link Connux** (Profile, Spectax accounts only): Connux asks you first, then signs a note (Ed25519) saying which Connux account said yes. The server (`connux_link`) checks it with Connux's public key (`CONNUX_KEY` in `server/accounts.mjs`) and that it's for you and less than 15 minutes old. **Unlink** any time.
- **Add on Connux:** only your **Friends** (mutual Secores) see your Connux username: on your profile and in their Friends list. Never in search, suggestions or anyone else's lists. Tapping it adds you on Connux and opens a chat. Your first message is a request until they accept, like anywhere in Connux.
- **Local testing:** `VITE_CONNUX_URL` points the tab at another Connux (for example a local one). That Connux must be built with `VITE_EMBED_PARENTS` set to this app's address.

## 3. Supabase setup (optional, instead of Spectax accounts)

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
| `videos` | unified catalogue (`platform`, `format`, `video_id`, `embed_url`, `title`, `creator`, `thumbnail_url`, `tags`, `score`…) | public read only; rows arrive through `sync_catalog()`; `score` cannot be faked |
| `interactions` | `view` +1 · `plus` +3 · `save` +4 · `iss` +5. **Weights are set by a trigger, never by the client** | private to the owner |
| `secores` | follow a creator (`creator_key`) **or** a user (`target_user_id`) | public read, owner write |
| `reposts_iss` | Iss reposts, mirrored into `interactions` by a trigger | public read, owner write |
| `comments` | native comments, `comment_count` maintained by a trigger, Realtime enabled | public read, owner write |
| `friends` (view) | mutual Secores | inherits from `secores` |
| `get_affinity()` | RPC returning your tag and creator affinity, aggregated in SQL | caller only |
| `sync_catalog()` / `catalog_version()` | load each new `catalog.json` build into `videos` once; only well-formed YouTube / TikTok / Twitch-channel rows, URLs rebuilt server-side | signed-in callers |
| `app_meta` | remembers which catalog build is already synced | public read, no client writes |

---

## 4. API keys: YouTube Data API v3 and Twitch Helix

**Optional.** Spectax doesn't need any API keys: the catalog comes from public feeds. Keys only power the optional trending pull below. They stay **server-side** in a Supabase Edge Function, so they never ship to the browser.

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

1. **Signals:** your affinity is the sum of interaction weights (watch >5 s = +1, Plus = +3, Save = +4, Iss = +5) per tag, per creator and per **title word** ([`src/lib/topics.js`](src/lib/topics.js): stop words dropped, light stemming so *printing* / *printed* meet at *print*). It's built on the device and updated on every tap.
2. **Scoring each video:** a saturating match on tags and title words (rare words count most, words every video has count for nothing), plus a big boost for **Secored** creators, creator affinity, popularity, recency and a slight **Friend-Iss boost**. A little seeded jitter keeps it fresh. Videos you've watched or engaged with sink, but they don't disappear.
   - **Popular first, then your direction:** popularity is measured against videos of the same kind (TikToks with TikToks, Shorts with Shorts), and its weight starts high for a new account and fades with every Plus / Save / Iss (half after 3, a quarter after 9), handing the weight to your taste.
   - **Digging:** when the same topic turns up in at least two videos you engaged with, Spectax searches for it live (YouTube videos, Shorts and TikTok accounts, only the kinds you have on in *Choose*), adds what it finds and re-ranks. Each topic is looked up at most once every 6 hours, and never more than one topic every 2 minutes.
3. **Three pools:**
   - **Personalised and Secored**
   - **Friend Iss:** videos your Friends reposted, ranked by how many Friends reposted them
   - **Fresh discovery:** low overlap with your taste, mostly random, nudged by popularity
4. **Mix 70 / 15 / 15** with a smooth credit scheduler. Each slot, every pool earns its share and the richest pool spends one credit. This gives an even rhythm with no clumps. Empty pools hand their slots to the others.
5. **Variety:** each further video by the same creator scores lower (×0.72 each time, slower for Secored creators). A pick may not repeat a creator from the last 6 slots (2 for Secored ones), and after 3 in a row from one platform the next pick comes from the other if one is near the top. If nothing else fits, the rules relax rather than leave a gap. Creators you marked *Not interested* are left out entirely.
6. **Live re-ranking:** after Plus, Save, Iss or Secore, everything past the next video in your Scroll queue is re-ranked straight away.

---

## 6. Deploy and install

- **GitHub Pages (free, already wired up):** `.github/workflows/deploy-pages.yml` builds and deploys on every push. One-time setup: go to **repo Settings → Pages → Source: GitHub Actions**. The app goes live at `https://<user>.github.io/<repo>/`. To switch on accounts, add the repo *variables* `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` under **Settings → Secrets and variables → Actions → Variables**. The same workflow re-scrapes the catalog every 3 hours. GitHub pauses scheduled workflows after 60 days with no repo activity; any push (or *Run workflow*) restarts them.
- **Vercel:** import the repo. `vercel.json` handles SPA rewrites. Add the two `VITE_` env vars.
- **Netlify:** the build command is `npm run build` and the publish directory is `dist`. `public/_redirects` handles SPA routing.
- **App only:** in a browser tab Spectax shows only an install screen (with an *Install* button where the browser offers one). It runs once opened from the home screen or as a desktop app. Automated tests can set `localStorage['spectax:allow-browser'] = '1'`, and `npm run dev` is never gated.
- **Install on Android:** open the site in Chrome and choose **Install app**.
- **Install on iOS:** open the site in Safari, tap **Share**, then **Add to Home Screen**.
- **TVs and Windows:** see *TV and Windows apps* above. A TV's own browser (and the TV and Windows apps) skip the install screen.

### Embed notes

- **Twitch** requires the page's domain as `parent`. Spectax fills this in automatically. Twitch only embeds on **HTTPS** domains, plus `localhost`.
- **TikTok** uses the official Embed Player (`tiktok.com/player/v1/{id}`), controlled over `postMessage`. Each TikTok is its own player, so a TikTok can start muted when the browser blocks sound in it. The player reports that, the sound icon shows it, and one tap sends *unMute* straight to it. Whenever a TikTok isn't playing, the video's own poster covers the player, so TikTok's paused and stopped screens ("More videos on TikTok") never show. If it won't start with sound, it starts without, and one tap turns the sound on. If it won't start at all, it goes back to TikTok's start screen. Only a tap in the middle (its play button) reaches it, so a stray tap can't hit TikTok's other buttons. If it won't start again after a pause, it reloads once and continues from the same moment. A TikTok that can't play is skipped.
- **Sound:** every YouTube Short plays through **one** persistent player (`FeedStage.jsx`) that sits behind the feed, follows your swipe, and swaps videos with `loadVideoById`. Phones (iOS above all) only allow sound after a tap *inside* the player. When that's needed, Spectax shows **Tap to play with sound** and lets that tap fall through to the player. Because the player is never recreated, that one tap covers the whole session. If you mute, that choice is remembered.
- **Long-form** plays in Spectax's own player (`LongPlayer.jsx`). YouTube's frame runs without its controls, and its title bar and logo are cropped out. On top sit Spectax's controls: seek bar, ±10 s double-tap, sound, speed, full screen (turned sideways on phones), and autoplay of the next video.
- **Unplayable videos** (removed, private, embedding disabled) are skipped. Spectax never sends you out to YouTube or TikTok; sharing gives a Spectax link.
- **Starter dataset:** a few open movies, classics and two TikToks, used only until `catalog.json` loads. Edit `src/lib/seed.js`, then run `node scripts/build-seed-sql.mjs`.
- **Zoom:** double-tap and pinch zoom are disabled so double-tap can mean Plus, and inputs use 16 px text so iOS doesn't zoom into them.
- Spectax plays through the official players only. It never downloads or re-hosts video.
