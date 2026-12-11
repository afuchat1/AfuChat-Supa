-- app_banners — promotional banners shown on the home surface.
-- The client (components/ui/HomeBanner.tsx) reads active banners for the
-- current time window; the table was queried but never created, so every home
-- load logged a PostgREST 404. Writes stay server-side (service role).

create table if not exists public.app_banners (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subtitle text,
  icon text,
  action_route text,
  color text,
  is_active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '30 days',
  priority integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists app_banners_active_window_idx
  on public.app_banners (priority desc, starts_at, ends_at)
  where is_active;

alter table public.app_banners enable row level security;

-- Visitors only ever see banners that are switched on and inside their window.
drop policy if exists "Active banners are publicly readable" on public.app_banners;
create policy "Active banners are publicly readable"
  on public.app_banners
  for select
  to anon, authenticated
  using (is_active and starts_at <= now() and ends_at >= now());

grant select on public.app_banners to anon, authenticated;
