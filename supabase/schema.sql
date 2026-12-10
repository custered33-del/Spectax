-- ════════════════════════════════════════════════════════════════════
--  SPECTAX — Supabase schema (Postgres 15+)
--  Run once in Supabase → SQL Editor → New query → Run.
--  Safe to re-run: drops & recreates Spectax objects only.
-- ════════════════════════════════════════════════════════════════════

-- ── Clean slate (re-runnable) ─────────────────────────────────────────
drop trigger if exists on_auth_user_created on auth.users;
drop trigger if exists on_auth_user_upgraded on auth.users;
drop view if exists public.friends;
drop table if exists public.comments cascade;
drop table if exists public.reposts_iss cascade;
drop table if exists public.secores cascade;
drop table if exists public.interactions cascade;
drop table if exists public.videos cascade;
drop table if exists public.profiles cascade;
drop function if exists public.handle_new_user() cascade;
drop function if exists public.handle_user_upgraded() cascade;
drop function if exists public.videos_sanitize() cascade;
drop function if exists public.interactions_set_weight() cascade;
drop function if exists public.interactions_bump_score() cascade;
drop function if exists public.reposts_sync_interaction() cascade;
drop function if exists public.comments_bump_count() cascade;
drop function if exists public.get_affinity() cascade;
drop function if exists public.catalog_version() cascade;
drop function if exists public.sync_catalog(timestamptz, jsonb) cascade;
drop table if exists public.app_meta cascade;

-- ════════════════════════════════════════════════════════════════════
--  TABLES
-- ════════════════════════════════════════════════════════════════════

-- profiles: one row per auth user (incl. anonymous Guest users)
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null unique check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name  text check (char_length(display_name) <= 40),
  avatar_url    text,
  bio           text check (char_length(bio) <= 160),
  is_guest      boolean not null default false,
  created_at    timestamptz not null default now()
);

-- videos: the unified catalogue (YouTube, TikTok, Twitch)
create table public.videos (
  id             uuid primary key default gen_random_uuid(),
  platform       text not null check (platform in ('youtube', 'tiktok', 'twitch')),
  format         text not null check (format in ('short', 'long')),
  video_id       text not null,             -- YT id · TikTok id · twitch "channel:x" | "video:1" | "clip:slug"
  embed_url      text not null,
  source_url     text,
  title          text not null default '' check (char_length(title) <= 300),
  creator        text not null default '' check (char_length(creator) <= 100),
  creator_key    text generated always as (lower(regexp_replace(btrim(creator), '^@', ''))) stored,
  thumbnail_url  text,
  tags           text[] not null default '{}',
  score          double precision not null default 0,   -- global popularity (catalog base + interaction weights)
  views          bigint not null default 0,             -- platform view count at last catalog sync
  comment_count  integer not null default 0,
  added_by       uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (platform, video_id)
);
create index videos_format_score_idx on public.videos (format, score desc);
create index videos_created_idx      on public.videos (created_at desc);
create index videos_creator_key_idx  on public.videos (creator_key);
create index videos_tags_gin         on public.videos using gin (tags);

-- app_meta: small key/value state (e.g. which catalog build is already synced)
create table public.app_meta (
  key         text primary key,
  value       text not null,
  updated_at  timestamptz not null default now()
);

-- interactions: the algorithm's training signal (private to each user)
--   view (>5s) = +1 · plus (+) = +3 · save (×) = +4 · iss (=) = +5
create table public.interactions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  video_id    uuid not null references public.videos (id) on delete cascade,
  type        text not null check (type in ('view', 'plus', 'save', 'iss')),
  weight      smallint not null default 0,          -- set by trigger, never trusted from client
  created_at  timestamptz not null default now(),
  unique (user_id, video_id, type)
);
create index interactions_user_idx on public.interactions (user_id, type, created_at desc);
create index interactions_video_idx on public.interactions (video_id);

-- secores: follow a creator (by creator_key) OR another Spectax user
create table public.secores (
  id              bigint generated always as identity primary key,
  follower_id     uuid not null references public.profiles (id) on delete cascade,
  target_user_id  uuid references public.profiles (id) on delete cascade,
  creator_key     text check (creator_key = lower(creator_key) and char_length(creator_key) between 1 and 100),
  created_at      timestamptz not null default now(),
  constraint secores_one_target check ((target_user_id is null) <> (creator_key is null)),
  constraint secores_not_self check (target_user_id is distinct from follower_id),
  constraint secores_user_unique unique (follower_id, target_user_id),
  constraint secores_creator_unique unique (follower_id, creator_key)
);
create index secores_target_user_idx on public.secores (target_user_id);

-- reposts_iss: Iss (=) — public reposts shown on profiles and to Friends
create table public.reposts_iss (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  video_id    uuid not null references public.videos (id) on delete cascade,
  caption     text check (char_length(caption) <= 280),
  created_at  timestamptz not null default now(),
  unique (user_id, video_id)
);
create index reposts_iss_user_idx on public.reposts_iss (user_id, created_at desc);
create index reposts_iss_video_idx on public.reposts_iss (video_id);

-- comments: Spectax-native discussion
create table public.comments (
  id          bigint generated always as identity primary key,
  video_id    uuid not null references public.videos (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index comments_video_idx on public.comments (video_id, created_at desc);

-- friends: mutual Secores (A secores B AND B secores A)
create view public.friends with (security_invoker = true) as
select a.follower_id                       as user_id,
       a.target_user_id                    as friend_id,
       greatest(a.created_at, b.created_at) as since
from public.secores a
join public.secores b
  on b.follower_id = a.target_user_id
 and b.target_user_id = a.follower_id;

-- ════════════════════════════════════════════════════════════════════
--  FUNCTIONS & TRIGGERS
-- ════════════════════════════════════════════════════════════════════

-- Auto-create a profile for every new auth user (email, Google, or anonymous Guest)
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base      text;
  candidate text;
begin
  if coalesce(new.is_anonymous, false) then
    base := 'guest';
  else
    base := regexp_replace(
      lower(coalesce(new.raw_user_meta_data ->> 'username',
                     new.raw_user_meta_data ->> 'preferred_username',
                     split_part(new.email, '@', 1),
                     'user')),
      '[^a-z0-9_]', '', 'g');
  end if;
  base := left(coalesce(nullif(base, ''), 'user'), 18);
  if char_length(base) < 3 then base := base || '_sx'; end if;

  candidate := case when base = 'guest' then base || '_' || substr(md5(random()::text), 1, 5) else base end;
  while exists (select 1 from public.profiles p where p.username = candidate) loop
    candidate := base || '_' || substr(md5(random()::text), 1, 5);
  end loop;

  insert into public.profiles (id, username, display_name, avatar_url, is_guest)
  values (
    new.id,
    candidate,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', candidate), 40),
    new.raw_user_meta_data ->> 'avatar_url',
    coalesce(new.is_anonymous, false)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Guest → real account (email linked / Google identity linked)
create function public.handle_user_upgraded()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(old.is_anonymous, false) and not coalesce(new.is_anonymous, false) then
    update public.profiles set is_guest = false where id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_upgraded
  after update of is_anonymous on auth.users
  for each row execute function public.handle_user_upgraded();

-- Clients can't fake popularity: score/comment_count start at 0 for API inserts
create function public.videos_sanitize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- current_user is the API role for client requests, and the function owner inside
  -- trusted security-definer code (sync_catalog) or the service role / SQL editor.
  if current_user in ('anon', 'authenticated') then
    new.score := 0;
    new.comment_count := 0;
    new.added_by := (select auth.uid());
    new.tags := coalesce(new.tags[1:10], '{}');
  end if;
  return new;
end;
$$;

create trigger videos_sanitize_trg
  before insert on public.videos
  for each row execute function public.videos_sanitize();

-- Interaction weights are decided server-side
create function public.interactions_set_weight()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.weight := case new.type
    when 'view' then 1
    when 'plus' then 3
    when 'save' then 4
    when 'iss'  then 5
  end;
  return new;
end;
$$;

create trigger interactions_set_weight_trg
  before insert on public.interactions
  for each row execute function public.interactions_set_weight();

-- Keep videos.score = Σ interaction weights (powers Explore → Trending)
create function public.interactions_bump_score()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.videos set score = score + new.weight where id = new.video_id;
  elsif tg_op = 'DELETE' then
    update public.videos set score = greatest(0, score - old.weight) where id = old.video_id;
  end if;
  return null;
end;
$$;

create trigger interactions_bump_score_trg
  after insert or delete on public.interactions
  for each row execute function public.interactions_bump_score();

-- An Iss (=) repost is also a +5 algorithm signal — kept in sync automatically
create function public.reposts_sync_interaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.interactions (user_id, video_id, type)
    values (new.user_id, new.video_id, 'iss')
    on conflict (user_id, video_id, type) do nothing;
  elsif tg_op = 'DELETE' then
    delete from public.interactions
    where user_id = old.user_id and video_id = old.video_id and type = 'iss';
  end if;
  return null;
end;
$$;

create trigger reposts_sync_interaction_trg
  after insert or delete on public.reposts_iss
  for each row execute function public.reposts_sync_interaction();

-- videos.comment_count
create function public.comments_bump_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.videos set comment_count = comment_count + 1 where id = new.video_id;
  elsif tg_op = 'DELETE' then
    update public.videos set comment_count = greatest(0, comment_count - 1) where id = old.video_id;
  end if;
  return null;
end;
$$;

create trigger comments_bump_count_trg
  after insert or delete on public.comments
  for each row execute function public.comments_bump_count();

-- Caller's tag + creator affinity, aggregated in the database.
-- Returns rows like ('tag', 'cats', 12) and ('creator', 'mrbeast', 9).
create function public.get_affinity()
returns table (kind text, key text, weight bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select 'tag'::text, t.tag, sum(i.weight)::bigint
  from public.interactions i
  join public.videos v on v.id = i.video_id
  cross join lateral unnest(v.tags) as t(tag)
  where i.user_id = (select auth.uid())
  group by t.tag
  union all
  select 'creator'::text, v.creator_key, sum(i.weight)::bigint
  from public.interactions i
  join public.videos v on v.id = i.video_id
  where i.user_id = (select auth.uid()) and v.creator_key <> ''
  group by v.creator_key;
$$;

-- Live catalog sync. GitHub Actions builds catalog.json (real YouTube Shorts +
-- long-form + Twitch channels) every few hours; the first signed-in client to see
-- a new build hands it to this function. Only well-formed YouTube / Twitch-channel
-- rows are accepted; URLs and thumbnails are rebuilt here, never taken from the client.
create function public.catalog_version()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select value::timestamptz from public.app_meta where key = 'catalog_generated_at'), '-infinity'::timestamptz);
$$;

create function public.sync_catalog(generated_at timestamptz, rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer := 0;
begin
  if (select auth.uid()) is null then
    raise exception 'sign in required';
  end if;
  if generated_at is null or generated_at > now() + interval '1 hour' then
    raise exception 'invalid catalog timestamp';
  end if;
  if generated_at <= public.catalog_version() then
    return 0;
  end if;
  if jsonb_typeof(rows) <> 'array' or jsonb_array_length(rows) > 5000 then
    raise exception 'invalid catalog';
  end if;

  insert into public.videos (platform, format, video_id, embed_url, source_url, title, creator,
                             thumbnail_url, tags, score, views, created_at)
  select distinct on (r.platform, r.video_id)
         r.platform,
         case r.platform when 'twitch' then 'long' when 'tiktok' then 'short' else r.format end,
         r.video_id,
         case r.platform
           when 'youtube' then 'https://www.youtube.com/embed/' || r.video_id
           when 'tiktok'  then 'https://www.tiktok.com/player/v1/' || r.video_id
           else 'https://player.twitch.tv/?channel=' || substr(r.video_id, 9)
         end,
         case
           when r.platform = 'twitch' then 'https://www.twitch.tv/' || substr(r.video_id, 9)
           when r.platform = 'tiktok' then 'https://www.tiktok.com/' || r.creator || '/video/' || r.video_id
           when r.format = 'short'    then 'https://www.youtube.com/shorts/' || r.video_id
           else                            'https://www.youtube.com/watch?v=' || r.video_id
         end,
         left(coalesce(r.title, ''), 300),
         left(coalesce(r.creator, ''), 100),
         case r.platform
           when 'youtube' then 'https://i.ytimg.com/vi/' || r.video_id || '/hqdefault.jpg'
           -- TikTok covers are signed CDN links that can't be rebuilt: accept only TikTok's own image hosts
           when 'tiktok' then case
             when char_length(r.thumbnail_url) <= 1000
              and r.thumbnail_url ~ '^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.(tiktokcdn(-[a-z]+)?\.com|ibyteimg\.com|byteimg\.com)/[^\s"''<>\\]*$'
             then r.thumbnail_url end
           else 'https://static-cdn.jtvnw.net/previews-ttv/live_user_' || substr(r.video_id, 9) || '-640x360.jpg'
         end,
         coalesce((select array_agg(left(lower(t), 30)) from unnest(r.tags[1:10]) as t), '{}'),
         -- views → score; a TikTok without a view count gets the same neutral prior the app uses
         case when r.platform = 'tiktok' and coalesce(r.views, 0) = 0 then 300
              else least(5000, greatest(0, coalesce(r.views, 0)) / 2000.0) end,
         greatest(0, coalesce(r.views, 0)),
         least(coalesce(r.created_at, now()), now())
  from jsonb_to_recordset(rows) as r(platform text, format text, video_id text, title text, creator text,
                                     thumbnail_url text, tags text[], views bigint, created_at timestamptz)
  where r.format in ('short', 'long')
    and ((r.platform = 'youtube' and r.video_id ~ '^[A-Za-z0-9_-]{11}$')
      or (r.platform = 'twitch'  and r.video_id ~ '^channel:[a-z0-9_]{2,25}$')
      or (r.platform = 'tiktok'  and r.video_id ~ '^[0-9]{18,20}$' and r.creator ~ '^@[A-Za-z0-9._]{2,24}$'))
  order by r.platform, r.video_id, r.views desc nulls last  -- duplicates: keep the best-informed row
  on conflict (platform, video_id) do update
    set views = greatest(public.videos.views, excluded.views),
        title = case when public.videos.added_by is null then excluded.title else public.videos.title end,
        -- TikTok cover links expire, so take the fresh one
        thumbnail_url = case when public.videos.platform = 'tiktok' and excluded.thumbnail_url is not null
                             then excluded.thumbnail_url else public.videos.thumbnail_url end;

  get diagnostics n = row_count;

  insert into public.app_meta (key, value, updated_at)
  values ('catalog_generated_at', generated_at::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return n;
end;
$$;

-- ════════════════════════════════════════════════════════════════════
--  ROW LEVEL SECURITY
-- ════════════════════════════════════════════════════════════════════
alter table public.profiles     enable row level security;
alter table public.videos       enable row level security;
alter table public.interactions enable row level security;
alter table public.secores      enable row level security;
alter table public.reposts_iss  enable row level security;
alter table public.comments     enable row level security;
alter table public.app_meta     enable row level security;

-- app_meta: readable by everyone, written only by security-definer functions
create policy "app_meta is public"        on public.app_meta for select to anon, authenticated using (true);

-- profiles: public read, owner update (inserts come from the auth trigger)
create policy "profiles are public"       on public.profiles for select to anon, authenticated using (true);
create policy "update own profile"        on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- videos: public catalogue, read-only for clients. Videos arrive only through
-- sync_catalog() (the scraped catalog), never straight from the app.
create policy "videos are public"         on public.videos for select to anon, authenticated using (true);

-- interactions: strictly private
create policy "read own interactions"     on public.interactions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "insert own interactions"   on public.interactions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "delete own interactions"   on public.interactions for delete to authenticated
  using (user_id = (select auth.uid()));

-- secores: public social graph, owner writes
create policy "secores are public"        on public.secores for select to anon, authenticated using (true);
create policy "insert own secores"        on public.secores for insert to authenticated
  with check (follower_id = (select auth.uid()));
create policy "delete own secores"        on public.secores for delete to authenticated
  using (follower_id = (select auth.uid()));

-- reposts_iss: public, owner writes
create policy "reposts are public"        on public.reposts_iss for select to anon, authenticated using (true);
create policy "insert own reposts"        on public.reposts_iss for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "delete own reposts"        on public.reposts_iss for delete to authenticated
  using (user_id = (select auth.uid()));

-- comments: public read, owner writes
create policy "comments are public"       on public.comments for select to anon, authenticated using (true);
create policy "insert own comments"       on public.comments for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "delete own comments"       on public.comments for delete to authenticated
  using (user_id = (select auth.uid()));

-- Table privileges (Supabase grants these by default; explicit for clarity)
grant select on public.friends to anon, authenticated;
grant execute on function public.get_affinity() to authenticated;
revoke execute on function public.sync_catalog(timestamptz, jsonb) from public, anon;
grant execute on function public.sync_catalog(timestamptz, jsonb) to authenticated;
grant execute on function public.catalog_version() to anon, authenticated;
revoke insert, update, delete on public.app_meta from anon, authenticated;
revoke update on public.videos from anon, authenticated;
revoke update on public.interactions, public.secores, public.reposts_iss, public.comments from anon, authenticated;

-- ════════════════════════════════════════════════════════════════════
--  REALTIME (live comments)
-- ════════════════════════════════════════════════════════════════════
do $$
begin
  alter publication supabase_realtime add table public.comments;
exception when duplicate_object or undefined_object then null;
end $$;
