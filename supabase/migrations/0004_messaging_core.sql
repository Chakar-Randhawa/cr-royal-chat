-- =====================================================================
-- CR Royal Chat — Phase 3 Migration: Real-Time Messaging Core
-- =====================================================================
-- Scope: 1:1 direct messaging only. Group rooms are a later phase and
-- would need a per-recipient read-receipt table instead of the single
-- read_status column used here (fine for exactly two participants).
-- Content is stored as plain markdown text, cloud-synchronized —
-- Secret Chats E2EE is a deliberately separate mechanism in Phase 8,
-- not this table.
-- =====================================================================

-- ---------------------------------------------------------------------
-- rooms
-- ---------------------------------------------------------------------
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  type text not null default 'direct' check (type in ('direct')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- room_participants
-- ---------------------------------------------------------------------
create table public.room_participants (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index idx_room_participants_user on public.room_participants (user_id);

-- ---------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  content text not null,
  read_status text not null default 'sent'
    check (read_status in ('sent', 'delivered', 'read')),
  created_at timestamptz not null default now(),
  constraint content_not_blank check (length(btrim(content)) > 0),
  constraint content_max_length check (length(content) <= 4000)
);

-- The pagination workhorse: "give me the last 50 messages in this
-- room" and "give me the 50 before message X" both hit this index.
create index idx_messages_room_created
  on public.messages using btree (room_id, created_at desc);

-- Read-receipt sweeps ("mark everything in this room not sent by me
-- as read") filter on exactly these three columns together.
create index idx_messages_room_sender_status
  on public.messages (room_id, sender_id, read_status);

-- =====================================================================
-- Non-recursive participant check
-- =====================================================================
-- RLS policies on room_participants and messages both need "is this
-- user a participant of this room?". Referencing room_participants
-- from within its own RLS policy risks self-referential recursion;
-- routing through a SECURITY DEFINER function (which queries the
-- table as its owner, bypassing RLS for this one internal read) is
-- the standard, safe pattern.
-- ---------------------------------------------------------------------
create or replace function public.is_room_participant(
  p_room_id uuid,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.room_participants
    where room_id = p_room_id
      and user_id = p_user_id
  );
$$;

revoke all on function public.is_room_participant from public;
grant execute on function public.is_room_participant to authenticated;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.rooms enable row level security;
alter table public.room_participants enable row level security;
alter table public.messages enable row level security;

create policy "rooms_select_participant"
  on public.rooms
  for select
  to authenticated
  using (public.is_room_participant(id));

-- No client-side insert/update/delete on rooms — creation only
-- happens through get_or_create_direct_room below.
create policy "rooms_no_client_write"
  on public.rooms
  for all
  to authenticated
  using (false)
  with check (false);

create policy "room_participants_select_own_rooms"
  on public.room_participants
  for select
  to authenticated
  using (public.is_room_participant(room_id));

-- No client-side writes here either — only get_or_create_direct_room
-- (SECURITY DEFINER) inserts participant rows, since a normal user
-- must not be able to add themselves to someone else's room.
create policy "room_participants_no_client_write"
  on public.room_participants
  for all
  to authenticated
  using (false)
  with check (false);

create policy "messages_select_participant"
  on public.messages
  for select
  to authenticated
  using (public.is_room_participant(room_id));

create policy "messages_insert_participant_as_self"
  on public.messages
  for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_room_participant(room_id)
  );

-- No client-side UPDATE/DELETE on messages at all — read_status
-- transitions exclusively through update_message_status below, which
-- is SECURITY DEFINER and enforces its own rules (recipient-only,
-- forward-only). Editing/deleting message content isn't in scope for
-- this phase.
create policy "messages_no_client_update"
  on public.messages
  for update
  to authenticated
  using (false)
  with check (false);

create policy "messages_no_client_delete"
  on public.messages
  for delete
  to authenticated
  using (false);

-- =====================================================================
-- get_or_create_direct_room
-- =====================================================================
create or replace function public.get_or_create_direct_room(
  p_other_username citext
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_self uuid := auth.uid();
  v_other uuid;
  v_room_id uuid;
begin
  if v_self is null then
    raise exception 'not_authenticated';
  end if;

  select id into v_other
  from public.profiles
  where username = p_other_username;

  if v_other is null then
    raise exception 'user_not_found';
  end if;

  if v_other = v_self then
    raise exception 'cannot_message_self';
  end if;

  -- Find an existing direct room shared by exactly these two users.
  select rp1.room_id into v_room_id
  from public.room_participants rp1
  join public.room_participants rp2
    on rp1.room_id = rp2.room_id
   and rp2.user_id = v_other
  join public.rooms r
    on r.id = rp1.room_id
   and r.type = 'direct'
  where rp1.user_id = v_self
  limit 1;

  if v_room_id is not null then
    return v_room_id;
  end if;

  insert into public.rooms (type) values ('direct')
  returning id into v_room_id;

  insert into public.room_participants (room_id, user_id)
  values (v_room_id, v_self), (v_room_id, v_other);

  return v_room_id;
end;
$$;

revoke all on function public.get_or_create_direct_room from public;
grant execute on function public.get_or_create_direct_room to authenticated;

-- =====================================================================
-- update_message_status
-- =====================================================================
-- Bulk transition for read receipts. Only the RECIPIENT (never the
-- sender) can advance a message's status, and only forward:
-- sent -> delivered -> read. Never backward, never by the sender.
-- ---------------------------------------------------------------------
create or replace function public.update_message_status(
  p_room_id uuid,
  p_status text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_self uuid := auth.uid();
  v_updated integer;
begin
  if v_self is null then
    raise exception 'not_authenticated';
  end if;

  if p_status not in ('delivered', 'read') then
    raise exception 'invalid_status';
  end if;

  if not public.is_room_participant(p_room_id, v_self) then
    raise exception 'not_a_participant';
  end if;

  with target as (
    select id
    from public.messages
    where room_id = p_room_id
      and sender_id != v_self
      and (
        (p_status = 'delivered' and read_status = 'sent')
        or (p_status = 'read' and read_status in ('sent', 'delivered'))
      )
  )
  update public.messages m
  set read_status = p_status
  from target
  where m.id = target.id;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.update_message_status from public;
grant execute on function public.update_message_status to authenticated;

-- =====================================================================
-- Per-user send-rate limiting (defense against flooding scripts)
-- =====================================================================
create or replace function public.enforce_message_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
begin
  if not private.check_rate_limit(
    'message_send',
    new.sender_id::text,
    30,
    interval '10 seconds'
  ) then
    raise exception 'rate_limited: sending too fast, please slow down';
  end if;
  return new;
end;
$$;

create trigger trg_messages_rate_limit
  before insert on public.messages
  for each row
  execute function public.enforce_message_rate_limit();

-- =====================================================================
-- Presence status persistence
-- =====================================================================
-- Ably owns the live, ephemeral "who's connected right now" signal.
-- This RPC persists the durable side (status + last_seen_at) to
-- public.profiles so a user who isn't currently connected still shows
-- an accurate "Last seen" to others. SECURITY INVOKER — relies on the
-- profiles_update_own RLS policy and the column grants already in
-- place from 0003_profile_settings.sql (status, last_seen_at).
-- ---------------------------------------------------------------------
create or replace function public.update_presence_status(
  p_status text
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

  if p_status not in ('online', 'offline', 'away') then
    raise exception 'invalid_status';
  end if;

  update public.profiles
  set status = p_status,
      last_seen_at = now()
  where id = auth.uid();
end;
$$;

revoke all on function public.update_presence_status from public;
grant execute on function public.update_presence_status to authenticated;

-- =====================================================================
-- Realtime wiring
-- =====================================================================
-- Multi-device/multi-tab message sync (the "20 tabs open at once"
-- requirement) rides on Supabase Realtime's postgres_changes, which
-- respects the RLS policies above — a client only receives INSERT/
-- UPDATE events for rooms messages_select_participant already lets
-- them read. REPLICA IDENTITY FULL ensures UPDATE payloads include
-- the complete row (needed to read the new read_status reliably).
-- ---------------------------------------------------------------------
alter table public.messages replica identity full;
alter publication supabase_realtime add table public.messages;
