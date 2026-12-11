-- AfuMusic: real play tracking, professional discovery ranking, favorite songs
-- on profiles, and music references in chats and feed posts.

-- ── Play log ────────────────────────────────────────────────────────────────
-- One row per counted listen. Aggregates drive the discovery ranking and the
-- "N plays" figure every surface shows.
create table if not exists public.music_plays (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.music_tracks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  played_at timestamptz not null default now()
);

create index if not exists music_plays_track_idx on public.music_plays (track_id, played_at desc);
create index if not exists music_plays_user_idx on public.music_plays (user_id, played_at desc);

alter table public.music_plays enable row level security;

-- Listeners see their own history; creators see who played their tracks.
drop policy if exists "music plays are visible to listener and creator" on public.music_plays;
create policy "music plays are visible to listener and creator"
  on public.music_plays for select
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.music_tracks t
      where t.id = music_plays.track_id and t.creator_id = auth.uid()
    )
  );

-- No insert/update policy: plays are only recorded through the definer
-- function below, so a client cannot write arbitrary play rows.

create or replace function public.record_music_play(p_track_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_track public.music_tracks%rowtype;
  v_last timestamptz;
  v_count integer;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_track
  from public.music_tracks
  where id = p_track_id and status = 'published';

  if not found then
    raise exception 'track_not_available';
  end if;

  -- Serialize the dedup check per listener and track: without the lock two
  -- concurrent calls could both miss the window and count the same listen twice.
  perform pg_advisory_xact_lock(hashtextextended(p_track_id::text || ':' || v_user::text, 0));

  -- A counted play needs one minute of distance from the same listener's last
  -- play of the same track. Seeking or re-opening the player cannot inflate
  -- the counter, while a genuine repeat listen still counts.
  select max(played_at) into v_last
  from public.music_plays
  where track_id = p_track_id and user_id = v_user;

  if v_last is not null and v_last > now() - interval '60 seconds' then
    return jsonb_build_object('ok', true, 'counted', false, 'play_count', coalesce(v_track.play_count, 0));
  end if;

  insert into public.music_plays (track_id, user_id) values (p_track_id, v_user);

  update public.music_tracks
  set play_count = coalesce(play_count, 0) + 1
  where id = p_track_id
  returning play_count into v_count;

  return jsonb_build_object('ok', true, 'counted', true, 'play_count', coalesce(v_count, 0));
end;
$$;

revoke all on function public.record_music_play(uuid) from public, anon;
grant execute on function public.record_music_play(uuid) to authenticated;

-- ── Favorite song on a profile ──────────────────────────────────────────────
alter table public.profiles
  add column if not exists favorite_track_id uuid references public.music_tracks(id) on delete set null;

create index if not exists profiles_favorite_track_idx
  on public.profiles (favorite_track_id)
  where favorite_track_id is not null;

create or replace function public.set_favorite_music_track(p_track_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_track public.music_tracks%rowtype;
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;

  if p_track_id is null then
    update public.profiles set favorite_track_id = null where id = v_user;
    return jsonb_build_object('ok', true, 'favorite_track_id', null);
  end if;

  select * into v_track
  from public.music_tracks
  where id = p_track_id and status = 'published';

  if not found then
    raise exception 'track_not_available';
  end if;

  -- Only music the owner can actually play becomes their public favorite.
  if v_track.creator_id <> v_user and coalesce(v_track.price_acoin, 0) > 0 then
    if not exists (
      select 1 from public.music_purchases
      where track_id = p_track_id and buyer_id = v_user
    ) then
      raise exception 'purchase_required';
    end if;
  end if;

  update public.profiles set favorite_track_id = p_track_id where id = v_user;
  return jsonb_build_object('ok', true, 'favorite_track_id', p_track_id);
end;
$$;

revoke all on function public.set_favorite_music_track(uuid) from public, anon;
grant execute on function public.set_favorite_music_track(uuid) to authenticated;

-- ── Music references in chats and posts ────────────────────────────────────
alter table public.messages
  add column if not exists music_track_id uuid references public.music_tracks(id) on delete set null;

alter table public.posts
  add column if not exists music_track_id uuid references public.music_tracks(id) on delete set null;

create index if not exists posts_music_track_idx
  on public.posts (music_track_id)
  where music_track_id is not null;

-- ── Discovery ranking ──────────────────────────────────────────────────────
-- Momentum first (plays in the last week), then lifetime popularity, editorial
-- featuring, and a decaying freshness boost so the feed keeps moving instead of
-- freezing on all-time hits.
create or replace function public.music_discover_feed(p_genre text default null, p_limit integer default 100)
returns table (
  id uuid,
  creator_id uuid,
  title text,
  artist text,
  audio_url text,
  genre text,
  price_acoin integer,
  storage_path text,
  mime_type text,
  file_size bigint,
  duration_seconds integer,
  play_count integer,
  usage_count integer,
  is_featured boolean,
  cover_url text,
  cover_storage_path text,
  created_at timestamptz,
  creator_display_name text,
  creator_handle text,
  plays_7d bigint,
  trending_score double precision
)
language sql
stable
security definer
set search_path = public
as $$
  with candidates as (
    select t.*, coalesce(p.plays_7d, 0)::bigint as plays_7d
    from public.music_tracks t
    left join (
      select track_id, count(*) as plays_7d
      from public.music_plays
      where played_at > now() - interval '7 days'
      group by track_id
    ) p on p.track_id = t.id
    where t.status = 'published'
      and (p_genre is null or btrim(p_genre) = '' or t.genre = p_genre)
  ),
  stats as (
    select greatest(max(plays_7d), 1) as top_week,
           greatest(max(coalesce(play_count, 0)), 1) as top_all
    from candidates
  ),
  scored as (
    select c.*,
      (0.45 * (c.plays_7d::double precision / s.top_week))
      + (0.25 * (coalesce(c.play_count, 0)::double precision / s.top_all))
      + (0.15 * case when coalesce(c.is_featured, false) then 1 else 0 end)
      + (0.15 * exp(-greatest(extract(epoch from (now() - c.created_at)), 0) / 1209600.0))
      as trending_score
    from candidates c
    cross join stats s
  )
  select
    sc.id,
    sc.creator_id,
    sc.title,
    sc.artist,
    sc.audio_url,
    sc.genre,
    sc.price_acoin,
    sc.storage_path,
    sc.mime_type,
    sc.file_size,
    sc.duration_seconds,
    coalesce(sc.play_count, 0),
    sc.usage_count,
    coalesce(sc.is_featured, false),
    sc.cover_url,
    sc.cover_storage_path,
    sc.created_at,
    pr.display_name,
    pr.handle,
    sc.plays_7d,
    sc.trending_score
  from scored sc
  left join public.profiles pr on pr.id = sc.creator_id
  order by sc.trending_score desc, sc.created_at desc
  limit greatest(1, least(200, coalesce(p_limit, 100)));
$$;

revoke all on function public.music_discover_feed(text, integer) from public;
grant execute on function public.music_discover_feed(text, integer) to authenticated;
