-- =====================================================================
-- CR Royal Chat — Phase 6 Migration: Web Push Notifications
-- =====================================================================

-- ---------------------------------------------------------------------
-- user_subscriptions: one row per browser/device push endpoint. A
-- user can have several (phone, laptop, work desktop) — endpoint
-- itself is what's unique, not the user, since re-subscribing the
-- same browser produces the same endpoint and should overwrite
-- rather than duplicate.
-- ---------------------------------------------------------------------
create table public.user_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now()
);

create index idx_user_subscriptions_user on public.user_subscriptions (user_id);

alter table public.user_subscriptions enable row level security;

create policy "user_subscriptions_select_own"
  on public.user_subscriptions
  for select
  to authenticated
  using (user_id = auth.uid());

create policy "user_subscriptions_insert_own"
  on public.user_subscriptions
  for insert
  to authenticated
  with check (user_id = auth.uid());

-- Needed so the subscribe endpoint can upsert cleanly (re-subscribing
-- the same browser hits the endpoint's unique constraint and performs
-- an UPDATE under the hood, not a fresh INSERT).
create policy "user_subscriptions_update_own"
  on public.user_subscriptions
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "user_subscriptions_delete_own"
  on public.user_subscriptions
  for delete
  to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- private.app_config: deployment-specific settings that the message
-- trigger below needs to read but must never be reachable through the
-- client API. RLS is enabled with zero policies (same pattern as
-- private.rate_limit_events from Phase 1) — only SECURITY DEFINER
-- functions owned by the migration role can read it.
-- ---------------------------------------------------------------------
create table private.app_config (
  key text primary key,
  value text not null
);

alter table private.app_config enable row level security;
revoke all on private.app_config from anon, authenticated;

-- Placeholders — an operator must UPDATE these after deploying with
-- the real webhook URL and a secret matching NOTIFICATION_WEBHOOK_SECRET
-- in the app's environment. Left empty rather than omitted so the
-- trigger below has a row to read (and can cleanly no-op) even before
-- an operator configures it, rather than every message insert failing
-- because the row doesn't exist.
insert into private.app_config (key, value) values
  ('notification_webhook_url', ''),
  ('notification_webhook_secret', '')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- pg_net-driven message notification trigger
-- ---------------------------------------------------------------------
-- pg_net's net.http_post is fire-and-forget/async — it queues the
-- request and returns immediately, so this never adds latency to the
-- message insert itself, and a webhook outage never blocks chat.
create extension if not exists pg_net;

create or replace function public.notify_new_message()
returns trigger
language plpgsql
security definer
set search_path = public, private, net
as $$
declare
  v_webhook_url text;
  v_webhook_secret text;
begin
  select value into v_webhook_url
  from private.app_config where key = 'notification_webhook_url';

  select value into v_webhook_secret
  from private.app_config where key = 'notification_webhook_secret';

  -- Not configured yet (fresh install, operator hasn't set the
  -- webhook URL) — skip silently rather than raising, since a
  -- notification failure must never block a message from sending.
  if v_webhook_url is null or v_webhook_url = '' then
    return new;
  end if;

  perform net.http_post(
    url := v_webhook_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_webhook_secret
    ),
    body := jsonb_build_object(
      'messageId', new.id,
      'roomId', new.room_id,
      'senderId', new.sender_id,
      'content', new.content,
      'hasMedia', (new.media_meta is not null),
      'parentId', new.parent_id
    )
  );

  return new;
exception
  when others then
    -- Belt-and-suspenders: even an unexpected error inside this
    -- trigger (e.g. pg_net misconfigured) must never roll back or
    -- block the message insert that fired it.
    return new;
end;
$$;

create trigger trg_notify_new_message
  after insert on public.messages
  for each row
  execute function public.notify_new_message();
