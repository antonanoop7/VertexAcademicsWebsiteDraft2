-- Tangent by Vertex Academics: database setup.
-- Paste all of this into Supabase > SQL Editor > New query, then press Run. Safe to run again.

-- Who can use the teacher view (marking, submissions inbox, PDF downloads).
create table if not exists public.admins (email text primary key);
-- Students who get in free (for example your current tutoring students). Add their Google email.
create table if not exists public.free_access (email text primary key, note text);
-- One row per signed-in person.
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text, name text, created_at timestamptz default now()
);
-- Square subscription status, kept up to date by the site's server code.
create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users on delete cascade,
  status text, square_customer_id text, square_subscription_id text,
  canceled_date text, charged_through_date text, checked_at timestamptz
);
-- Square checkouts started from the site, so a payment can be matched to the person who started it.
create table if not exists public.checkouts (
  order_id text primary key, user_id uuid references auth.users on delete cascade, created_at timestamptz default now()
);
-- Each student's saved progress and exam history.
create table if not exists public.progress (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb, updated_at timestamptz default now()
);
-- Work sent to the teacher ('subs/<student id>') and teacher feedback ('fb/<student id>').
create table if not exists public.docs (
  path text primary key, owner uuid not null references auth.users on delete cascade,
  coll text not null check (coll in ('subs', 'fb')), data jsonb not null default '{}'::jsonb, updated_at timestamptz default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

alter table public.admins enable row level security;
alter table public.free_access enable row level security;
alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.checkouts enable row level security;
alter table public.progress enable row level security;
alter table public.docs enable row level security;
-- admins, free_access, subscriptions and checkouts have no policies: only the server code can read or change them.

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "profiles write own" on public.profiles;
create policy "profiles write own" on public.profiles for insert with check (id = auth.uid());
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "progress own" on public.progress;
create policy "progress own" on public.progress for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "docs read" on public.docs;
create policy "docs read" on public.docs for select using (owner = auth.uid() or public.is_admin());
drop policy if exists "docs insert" on public.docs;
create policy "docs insert" on public.docs for insert with check (
  path = coll || '/' || owner::text and (
    (coll = 'subs' and owner = auth.uid()) or (coll = 'fb' and public.is_admin())));
drop policy if exists "docs update" on public.docs;
create policy "docs update" on public.docs for update
  using ((coll = 'subs' and owner = auth.uid()) or (coll = 'fb' and public.is_admin()))
  with check (path = coll || '/' || owner::text and ((coll = 'subs' and owner = auth.uid()) or (coll = 'fb' and public.is_admin())));

-- Photos and PDFs of working, in a private bucket. Students can only touch their own folder; teachers can read all.
insert into storage.buckets (id, name, public) values ('work', 'work', false) on conflict (id) do nothing;
drop policy if exists "work upload own" on storage.objects;
create policy "work upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'work' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "work read" on storage.objects;
create policy "work read" on storage.objects for select to authenticated
  using (bucket_id = 'work' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Last step: make yourself a teacher. Change the email to the Google account you will sign in with, then run this line.
-- insert into public.admins (email) values ('you@vertexacademics.com.au') on conflict do nothing;

-- Table permissions. Newer Supabase projects don't grant these automatically.
-- The server code (secret key) can use every table; signed-in users only the tables their rules allow.
grant usage on schema public to service_role, authenticated;
grant select, insert, update, delete on public.admins, public.free_access, public.profiles,
  public.subscriptions, public.checkouts, public.progress, public.docs to service_role;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.progress to authenticated;
grant select, insert, update on public.docs to authenticated;
grant execute on function public.is_admin() to authenticated, service_role;

-- The school each student picks the first time they sign in.
alter table public.profiles add column if not exists school text;
alter table public.profiles add column if not exists school_suburb text;
