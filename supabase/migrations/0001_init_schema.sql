-- =====================================================================
-- CR Royal Chat — Phase 1 Migration: Core Identity Schema
-- =====================================================================
-- Design principle: auth.users (managed by Supabase Auth) holds the
-- phone number, email, and password hash used for login + OTP. It is
-- NEVER queried directly by client code. public.profiles is the only
-- table exposed to the app and it intentionally excludes phone number
-- and date of birth from anything readable by other users.
-- =====================================================================

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ---------------------------------------------------------------------
-- profiles: the only user-identity table the client ever reads directly
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username citext not null unique,
  display_email citext not null,
  avatar_url text,
  bio text default '' not null,
  theme text not null default 'amoled_dark'
    check (theme in ('amoled_dark', 'cyberpunk', 'clean_white')),
  status text not null default 'offline'
    check (status in ('online', 'offline', 'away')),
  last_seen_at timestamptz not null default now(),
  onboarding_step smallint not null default 1
    check (onboarding_step between 1 and 4),
  onboarding_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint username_format check (username ~ '^[a-zA-Z0-9_]{3,20}$')
);

comment on table public.profiles is
  'Public-facing identity. Never stores phone number or DOB — those live only in auth.users / private.user_security.';

-- ---------------------------------------------------------------------
-- private schema: sensitive data that must never be exposed via the
-- public API, not even to the owning row's client through PostgREST.
-- Accessed only through SECURITY DEFINER functions below.
-- ---------------------------------------------------------------------
create schema if not exists private;

create table private.user_security (
  user_id uuid primary key references auth.users (id) on delete cascade,
  phone_number text not null,
  date_of_birth date not null,
  signup_country_code text,
  signup_ip inet,
  created_at timestamptz not null default now(),
  constraint dob_min_age check (date_of_birth <= (current_date - interval '13 years'))
);

revoke all on private.user_security from anon, authenticated;

-- ---------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------
create index idx_profiles_username on public.profiles using btree (username);
create index idx_profiles_status on public.profiles (status) where status = 'online';

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.profiles enable row level security;

-- Anyone authenticated can view public profile fields of any user
-- (needed for search-by-username, chat headers, etc). Sensitive
-- columns simply don't exist on this table, so there's nothing to leak.
create policy "profiles_select_authenticated"
  on public.profiles
  for select
  to authenticated
  using (true);

-- A user may only insert their own profile row, and only with their
-- own auth uid — prevents impersonation during onboarding.
create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

-- A user may only update their own profile row.
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- No deletes from the client. Account deletion goes through a
-- SECURITY DEFINER function that also scrubs private.user_security.
create policy "profiles_no_delete"
  on public.profiles
  for delete
  to authenticated
  using (false);

alter table private.user_security enable row level security;
-- Deliberately NO policies on private.user_security for anon/authenticated.
-- With RLS enabled and zero policies, PostgREST cannot read/write this
-- table at all through the client API — only SECURITY DEFINER functions
-- (below), which run as the table owner, can touch it.

-- =====================================================================
-- SECURITY DEFINER FUNCTIONS (controlled gateways to sensitive data)
-- =====================================================================

-- Called once, server-side, immediately after auth.users is created
-- in Step 1 of onboarding — BEFORE the email is confirmed, so there
-- is no authenticated session yet. For that reason this function is
-- driven by an explicit p_user_id rather than auth.uid(), and is
-- restricted to service_role only: it is invoked exclusively from the
-- Route Handler using the admin Supabase client, never from the
-- browser.
create or replace function public.complete_registration_step1(
  p_user_id uuid,
  p_phone_number text,
  p_display_email citext,
  p_country_code text,
  p_ip inet
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  insert into private.user_security (user_id, phone_number, date_of_birth, signup_country_code, signup_ip)
  values (p_user_id, p_phone_number, '1900-01-01', p_country_code, p_ip)
  on conflict (user_id) do update
    set phone_number = excluded.phone_number,
        signup_country_code = excluded.signup_country_code,
        signup_ip = excluded.signup_ip;

  insert into public.profiles (id, username, display_email, onboarding_step)
  values (p_user_id, 'pending_' || substr(p_user_id::text, 1, 8), p_display_email, 1)
  on conflict (id) do nothing;
end;
$$;

revoke all on function public.complete_registration_step1 from public, anon, authenticated;
-- No grant to authenticated/anon: only the service_role (which
-- bypasses grants entirely) may call this function.

-- Step 2: date of birth. Kept out of public.profiles entirely.
create or replace function public.complete_registration_step2(
  p_date_of_birth date
)
returns void
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_date_of_birth > (current_date - interval '13 years') then
    raise exception 'must_be_at_least_13';
  end if;

  update private.user_security
  set date_of_birth = p_date_of_birth
  where user_id = auth.uid();

  update public.profiles
  set onboarding_step = greatest(onboarding_step, 2)
  where id = auth.uid();
end;
$$;

revoke all on function public.complete_registration_step2 from public;
grant execute on function public.complete_registration_step2 to authenticated;

-- Step 4: username claim. Runs the format + uniqueness check inside
-- the function so a race between two users claiming the same name
-- fails cleanly on the unique constraint rather than client-side.
create or replace function public.claim_username(
  p_username citext
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_username !~ '^[a-zA-Z0-9_]{3,20}$' then
    raise exception 'invalid_username_format';
  end if;

  update public.profiles
  set username = p_username,
      onboarding_step = 4,
      onboarding_completed_at = now()
  where id = auth.uid();
exception
  when unique_violation then
    raise exception 'username_taken';
end;
$$;

revoke all on function public.claim_username from public;
grant execute on function public.claim_username to authenticated;
