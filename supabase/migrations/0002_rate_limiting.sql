-- =====================================================================
-- CR Royal Chat — Rate limiting primitives
-- Generic sliding-window counter table, used by Route Handlers before
-- they call Supabase Auth's OTP endpoints (Supabase Auth has its own
-- internal cooldown too, but we add an app-level layer we control).
-- =====================================================================

create table private.rate_limit_events (
  id bigint generated always as identity primary key,
  bucket text not null,
  identifier text not null,
  created_at timestamptz not null default now()
);

create index idx_rate_limit_lookup
  on private.rate_limit_events (bucket, identifier, created_at desc);

-- Auto-prune events older than 1 day on every write so the table
-- never grows unbounded (cheap enough at this event volume; revisit
-- with a scheduled job if OTP volume gets heavy).
create or replace function private.prune_rate_limit_events()
returns trigger
language plpgsql
as $$
begin
  delete from private.rate_limit_events
  where created_at < now() - interval '1 day';
  return new;
end;
$$;

create trigger trg_prune_rate_limit
  after insert on private.rate_limit_events
  execute function private.prune_rate_limit_events();

revoke all on private.rate_limit_events from anon, authenticated;

-- Checks + records an attempt in one atomic call. Returns true if the
-- caller is within limits (and records the attempt), false if the
-- caller has exceeded p_max_attempts within p_window.
create or replace function private.check_rate_limit(
  p_bucket text,
  p_identifier text,
  p_max_attempts int,
  p_window interval
)
returns boolean
language plpgsql
security definer
set search_path = private
as $$
declare
  v_count int;
begin
  select count(*) into v_count
  from private.rate_limit_events
  where bucket = p_bucket
    and identifier = p_identifier
    and created_at > now() - p_window;

  if v_count >= p_max_attempts then
    return false;
  end if;

  insert into private.rate_limit_events (bucket, identifier)
  values (p_bucket, p_identifier);

  return true;
end;
$$;

revoke all on function private.check_rate_limit from public, anon, authenticated;
-- Only callable from server-side code using the service_role key
-- (Route Handlers), never from the browser client.

-- ---------------------------------------------------------------------
-- Public gateway wrapper. Route Handlers use the default (public
-- schema) Supabase client for everything else, so this thin wrapper
-- avoids switching schemas per-call — it simply forwards into
-- private.check_rate_limit. Still service_role-only.
-- ---------------------------------------------------------------------
create or replace function public.check_rate_limit(
  p_bucket text,
  p_identifier text,
  p_max_attempts int,
  p_window interval
)
returns boolean
language sql
security definer
set search_path = private
as $$
  select private.check_rate_limit(p_bucket, p_identifier, p_max_attempts, p_window);
$$;

revoke all on function public.check_rate_limit from public, anon, authenticated;
-- Callable only via service_role (used from register-credentials and
-- resend-otp Route Handlers).
