-- business_verification_requests — organization verification applications.
-- app/business-verification.tsx reads its latest application and inserts a new
-- one; the table was queried but never created, so opening the screen logged a
-- PostgREST 404 and every submission failed. Reviewers work through the service
-- role, which bypasses RLS.

create table if not exists public.business_verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  org_name text not null,
  legal_name text,
  org_type text,
  industry text,
  registration_number text,
  registration_country text,
  phone text,
  business_address text,
  website_url text,
  contact_name text,
  contact_title text,
  description text,
  notable_links text,
  social_links jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists business_verification_requests_user_idx
  on public.business_verification_requests (user_id, created_at desc);

alter table public.business_verification_requests enable row level security;

-- An applicant can only ever read their own application.
drop policy if exists "Applicants read their own application" on public.business_verification_requests;
create policy "Applicants read their own application"
  on public.business_verification_requests
  for select
  to authenticated
  using (user_id = auth.uid());

-- Submissions are always filed under the signed-in user, never on their behalf
-- of someone else.
drop policy if exists "Applicants submit their own application" on public.business_verification_requests;
create policy "Applicants submit their own application"
  on public.business_verification_requests
  for insert
  to authenticated
  with check (user_id = auth.uid());

grant select, insert on public.business_verification_requests to authenticated;
