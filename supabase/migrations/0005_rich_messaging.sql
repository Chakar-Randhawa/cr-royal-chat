-- =====================================================================
-- CR Royal Chat — Phase 4 Migration: Rich Messaging Metadata
-- =====================================================================

-- ---------------------------------------------------------------------
-- Threads: a message with parent_id set is a reply, rendered in the
-- thread sidebar rather than inline in the main channel. ON DELETE
-- SET NULL rather than CASCADE — deleting a parent message (a future
-- feature) should not silently delete its replies, just flatten them
-- back into top-level messages.
-- ---------------------------------------------------------------------
alter table public.messages
  add column parent_id uuid references public.messages (id) on delete set null;

-- Thread sidebar's core query: "all replies to message X, oldest
-- first". Partial index — the vast majority of messages are NOT
-- replies, so indexing only rows where parent_id is set keeps this
-- small and fast.
create index idx_messages_parent_id
  on public.messages (parent_id, created_at)
  where parent_id is not null;

-- A message cannot be its own parent.
alter table public.messages
  add constraint messages_no_self_parent check (id != parent_id);

-- ---------------------------------------------------------------------
-- labels: per-user, reusable across rooms (e.g. "Leads", "Personal").
-- Deliberately owned by a single user, not shared — CR Royal Chat's
-- privacy model has no concept of a shared/team label in this phase.
-- ---------------------------------------------------------------------
create table public.labels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null,
  color_hex text not null default '#7C3AED',
  created_at timestamptz not null default now(),
  constraint label_name_length check (length(btrim(name)) between 1 and 30),
  constraint label_color_format check (color_hex ~ '^#[0-9A-Fa-f]{6}$'),
  constraint label_name_unique_per_user unique (user_id, name)
);

create index idx_labels_user on public.labels (user_id);

-- ---------------------------------------------------------------------
-- room_labels: junction between a user's labels and the rooms they've
-- tagged. Labeling is per-user (I can tag a shared room "Leads" for
-- myself without it affecting how the other participant sees it) —
-- consistent with room_participants already scoping rooms per user.
-- ---------------------------------------------------------------------
create table public.room_labels (
  room_id uuid not null references public.rooms (id) on delete cascade,
  label_id uuid not null references public.labels (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (room_id, label_id)
);

create index idx_room_labels_user_room on public.room_labels (user_id, room_id);

-- ---------------------------------------------------------------------
-- quick_replies: personal text-expansion shortcuts ("/thanks" -> "Thank
-- you so much, I'll get back to you shortly!").
-- ---------------------------------------------------------------------
create table public.quick_replies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  shortcut_trigger text not null,
  response_text text not null,
  created_at timestamptz not null default now(),
  constraint shortcut_format check (shortcut_trigger ~ '^[a-zA-Z0-9_-]{1,24}$'),
  constraint response_length check (length(btrim(response_text)) between 1 and 1000),
  constraint shortcut_unique_per_user unique (user_id, shortcut_trigger)
);

create index idx_quick_replies_user on public.quick_replies (user_id);

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.labels enable row level security;
alter table public.room_labels enable row level security;
alter table public.quick_replies enable row level security;

-- labels: strictly owner-only, in every direction.
create policy "labels_select_own"
  on public.labels
  for select
  to authenticated
  using (user_id = auth.uid());

create policy "labels_insert_own"
  on public.labels
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy "labels_update_own"
  on public.labels
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "labels_delete_own"
  on public.labels
  for delete
  to authenticated
  using (user_id = auth.uid());

-- room_labels: a user may only create/see/remove their OWN tagging of
-- a room, and only for rooms they're actually a participant in, and
-- only using labels they themselves own. All three checks matter:
-- without the room-membership check, a user could tag a room they
-- have no relationship to; without the label-ownership check, they
-- could attach someone else's label id to their own room row.
create policy "room_labels_select_own"
  on public.room_labels
  for select
  to authenticated
  using (user_id = auth.uid());

create policy "room_labels_insert_own"
  on public.room_labels
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and public.is_room_participant(room_id, auth.uid())
    and exists (
      select 1 from public.labels
      where id = label_id and user_id = auth.uid()
    )
  );

create policy "room_labels_delete_own"
  on public.room_labels
  for delete
  to authenticated
  using (user_id = auth.uid());

-- quick_replies: strictly owner-only.
create policy "quick_replies_select_own"
  on public.quick_replies
  for select
  to authenticated
  using (user_id = auth.uid());

create policy "quick_replies_insert_own"
  on public.quick_replies
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy "quick_replies_update_own"
  on public.quick_replies
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy "quick_replies_delete_own"
  on public.quick_replies
  for delete
  to authenticated
  using (user_id = auth.uid());

-- =====================================================================
-- Thread reply insert policy
-- =====================================================================
-- The existing messages_insert_participant_as_self policy from Phase 3
-- already covers this (parent_id isn't referenced by it), but a reply
-- must additionally point to a parent that's actually in the same
-- room — otherwise a malicious client could set parent_id to a
-- message in a room they can see, dragging a reply across rooms.
create or replace function public.validate_reply_parent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.parent_id is not null then
    if not exists (
      select 1 from public.messages
      where id = new.parent_id
        and room_id = new.room_id
    ) then
      raise exception 'invalid_thread_parent';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_validate_reply_parent
  before insert on public.messages
  for each row
  execute function public.validate_reply_parent();

-- =====================================================================
-- Realtime wiring for the new tables
-- =====================================================================
alter table public.room_labels replica identity full;
alter publication supabase_realtime add table public.room_labels;
