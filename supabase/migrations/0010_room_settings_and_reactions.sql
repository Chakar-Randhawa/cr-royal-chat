-- =====================================================================
-- CR Royal Chat — Phase 10a Migration: Room Settings & Reactions
-- =====================================================================

-- ---------------------------------------------------------------------
-- room_settings: mute/pin/archive are all per-user, per-room state —
-- I muting a shared room doesn't mute it for the other participant,
-- same reasoning as room_labels back in Phase 4. One table for all
-- three rather than three separate tables: they're accessed together
-- (the room list needs all three on every load) and share identical
-- ownership/RLS semantics.
-- ---------------------------------------------------------------------
create table public.room_settings (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  is_muted boolean not null default false,
  is_pinned boolean not null default false,
  is_archived boolean not null default false,
  pinned_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index idx_room_settings_user on public.room_settings (user_id);

alter table public.room_settings enable row level security;

create policy "room_settings_select_own"
  on public.room_settings
  for select
  to authenticated
  using (user_id = auth.uid());

create policy "room_settings_upsert_own"
  on public.room_settings
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and public.is_room_participant(room_id, auth.uid())
  );

create policy "room_settings_update_own"
  on public.room_settings
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create trigger trg_room_settings_updated_at
  before update on public.room_settings
  for each row
  execute function public.set_updated_at();

-- Enforces the "pin up to 5 rooms" limit server-side — the UI can
-- disable the pin button at 5, but that's advisory only without this;
-- a second tab or a replayed request could otherwise exceed it.
create or replace function public.enforce_pin_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pinned_count integer;
begin
  if new.is_pinned and (tg_op = 'INSERT' or not old.is_pinned) then
    select count(*) into v_pinned_count
    from public.room_settings
    where user_id = new.user_id and is_pinned = true;

    if v_pinned_count >= 5 then
      raise exception 'pin_limit_reached';
    end if;

    new.pinned_at := now();
  elsif not new.is_pinned then
    new.pinned_at := null;
  end if;

  return new;
end;
$$;

create trigger trg_enforce_pin_limit
  before insert or update on public.room_settings
  for each row
  execute function public.enforce_pin_limit();

alter table public.room_settings replica identity full;
alter publication supabase_realtime add table public.room_settings;

-- ---------------------------------------------------------------------
-- message_reactions: one active reaction per user per message —
-- reacting again with a different emoji replaces, not stacks. room_id
-- is denormalized from messages so realtime subscriptions can filter
-- by room directly (matching every other realtime table in this
-- schema) without a join.
-- ---------------------------------------------------------------------
create table public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  constraint reaction_emoji_allowed check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏')),
  constraint reaction_one_per_user_per_message unique (message_id, user_id)
);

create index idx_message_reactions_message on public.message_reactions (message_id);
create index idx_message_reactions_room on public.message_reactions (room_id);

alter table public.message_reactions enable row level security;

create policy "message_reactions_select_participant"
  on public.message_reactions
  for select
  to authenticated
  using (public.is_room_participant(room_id));

create policy "message_reactions_insert_own"
  on public.message_reactions
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and public.is_room_participant(room_id)
    and exists (select 1 from public.messages where id = message_id and room_id = message_reactions.room_id)
  );

create policy "message_reactions_update_own"
  on public.message_reactions
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "message_reactions_delete_own"
  on public.message_reactions
  for delete
  to authenticated
  using (user_id = auth.uid());

alter table public.message_reactions replica identity full;
alter publication supabase_realtime add table public.message_reactions;
