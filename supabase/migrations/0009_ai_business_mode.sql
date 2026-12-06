-- =====================================================================
-- CR Royal Chat — Phase 9 Migration: AI Business Mode
-- =====================================================================

-- ---------------------------------------------------------------------
-- Business Mode settings, columns not covered by the existing
-- update_profile_settings column grants (bio, avatar_color, theme,
-- status, last_seen_at from Phase 2/3) — these get their own grant
-- below rather than being silently addable through that function,
-- since "should the AI auto-reply on my behalf" is a meaningfully
-- different kind of setting than a display preference and deserves
-- its own explicit RPC and audit trail.
-- ---------------------------------------------------------------------
alter table public.profiles
  add column ai_business_mode_enabled boolean not null default false,
  add column ai_business_context text;

alter table public.profiles
  add constraint ai_business_context_length check (
    ai_business_context is null or length(ai_business_context) <= 1000
  );

revoke update on public.profiles from authenticated;
grant update (bio, avatar_color, theme, status, last_seen_at, ai_business_mode_enabled, ai_business_context)
  on public.profiles to authenticated;

create or replace function public.update_ai_business_settings(
  p_enabled boolean,
  p_context text
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_context is not null and length(p_context) > 1000 then
    raise exception 'context_too_long';
  end if;

  update public.profiles
  set ai_business_mode_enabled = p_enabled,
      ai_business_context = p_context
  where id = auth.uid();
end;
$$;

revoke all on function public.update_ai_business_settings from public;
grant execute on function public.update_ai_business_settings to authenticated;

-- ---------------------------------------------------------------------
-- Marks a message as AI-generated — shown transparently in the UI
-- (never disguised as the human user typing) and, critically, used to
-- prevent an AI-to-AI infinite reply loop: the trigger below refuses
-- to fire on a message that is itself AI-generated.
-- ---------------------------------------------------------------------
alter table public.messages
  add column is_ai_generated boolean not null default false;

-- ---------------------------------------------------------------------
-- ai_business_replies: idempotency ledger. The unique constraint on
-- triggered_by_message_id is what actually prevents a duplicate reply
-- if the webhook is ever retried/delivered twice (pg_net, like any
-- at-least-once delivery system, can do that) — the second insert
-- attempt fails the constraint and the dispatch route treats that as
-- "already handled", not an error.
-- ---------------------------------------------------------------------
create table public.ai_business_replies (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  triggered_by_message_id uuid not null unique references public.messages (id) on delete cascade,
  reply_message_id uuid references public.messages (id) on delete set null,
  created_at timestamptz not null default now()
);

create index idx_ai_business_replies_room on public.ai_business_replies (room_id, created_at desc);

alter table public.ai_business_replies enable row level security;

-- Participants can see that an auto-reply happened in their room (for
-- a future "AI replied on your behalf" activity view) — no client
-- write path at all; only the webhook route (service_role) inserts.
create policy "ai_business_replies_select_participant"
  on public.ai_business_replies
  for select
  to authenticated
  using (public.is_room_participant(room_id));

-- ---------------------------------------------------------------------
-- Trigger: fires the AI Business Mode webhook when a message lands in
-- a room where the RECIPIENT (not the sender) has Business Mode on
-- and is currently away/offline. Loop-prevention is layered:
--   1. never fires for a message that is itself AI-generated
--   2. only ever targets the message's recipient, never re-targets
--      the original sender
--   3. the idempotency ledger above stops a duplicate dispatch even
--      if this trigger somehow fired twice for the same message
-- ---------------------------------------------------------------------
create or replace function public.notify_ai_business_mode()
returns trigger
language plpgsql
security definer
set search_path = public, private, net
as $$
declare
  v_webhook_url text;
  v_webhook_secret text;
  v_recipient record;
begin
  if new.is_ai_generated then
    return new;
  end if;

  select value into v_webhook_url
  from private.app_config where key = 'ai_webhook_url';

  select value into v_webhook_secret
  from private.app_config where key = 'ai_webhook_secret';

  if v_webhook_url is null or v_webhook_url = '' then
    return new;
  end if;

  select p.id, p.ai_business_mode_enabled, p.status
  into v_recipient
  from public.room_participants rp
  join public.profiles p on p.id = rp.user_id
  where rp.room_id = new.room_id
    and rp.user_id != new.sender_id
  limit 1;

  if v_recipient.id is null
     or not v_recipient.ai_business_mode_enabled
     or v_recipient.status not in ('away', 'offline')
  then
    return new;
  end if;

  perform net.http_post(
    url := v_webhook_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-ai-webhook-secret', v_webhook_secret
    ),
    body := jsonb_build_object(
      'messageId', new.id,
      'roomId', new.room_id,
      'senderId', new.sender_id,
      'recipientId', v_recipient.id
    )
  );

  return new;
exception
  when others then
    -- Same posture as the notification trigger: an AI dispatch
    -- failure must never block or roll back the message insert that
    -- triggered it.
    return new;
end;
$$;

create trigger trg_notify_ai_business_mode
  after insert on public.messages
  for each row
  execute function public.notify_ai_business_mode();

-- Placeholders for the AI webhook config — same pattern as
-- notification_webhook_url/secret from Phase 6. An operator sets
-- these after deploying (see README).
insert into private.app_config (key, value) values
  ('ai_webhook_url', ''),
  ('ai_webhook_secret', '')
on conflict (key) do nothing;
