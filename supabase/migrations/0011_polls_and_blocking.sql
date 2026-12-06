-- =====================================================================
-- CR Royal Chat — Phase 10b Migration: Polls & Block/Unblock
-- =====================================================================

-- ---------------------------------------------------------------------
-- Polls: a poll is carried by a message the same way an attachment is
-- (messages.poll_id, nullable) — it appears in the timeline at the
-- position it was sent, participates in read receipts, threading,
-- everything a normal message already does, rather than being a
-- second parallel content type.
-- ---------------------------------------------------------------------
create table public.polls (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  question text not null,
  options jsonb not null,
  created_at timestamptz not null default now(),
  constraint poll_question_length check (length(btrim(question)) between 1 and 300),
  constraint poll_options_shape check (
    jsonb_typeof(options) = 'array'
    and jsonb_array_length(options) between 2 and 5
  )
);

alter table public.messages
  add column poll_id uuid references public.polls (id) on delete set null;

create table public.poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  option_index integer not null,
  created_at timestamptz not null default now(),
  constraint poll_votes_one_per_user unique (poll_id, user_id)
);

create index idx_poll_votes_poll on public.poll_votes (poll_id);

alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;

create policy "polls_select_participant"
  on public.polls
  for select
  to authenticated
  using (public.is_room_participant(room_id));

create policy "polls_insert_participant_as_self"
  on public.polls
  for insert
  to authenticated
  with check (created_by = auth.uid() and public.is_room_participant(room_id));

create policy "poll_votes_select_participant"
  on public.poll_votes
  for select
  to authenticated
  using (public.is_room_participant(room_id));

create policy "poll_votes_insert_own"
  on public.poll_votes
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and public.is_room_participant(room_id)
    and exists (
      select 1 from public.polls
      where id = poll_id
        and room_id = poll_votes.room_id
        and option_index < jsonb_array_length(options)
    )
  );

-- Changing your vote is a delete-then-insert from the client (simpler
-- than an UPDATE policy re-validating option bounds) — no update
-- policy is needed as a result.
create policy "poll_votes_delete_own"
  on public.poll_votes
  for delete
  to authenticated
  using (user_id = auth.uid());

alter table public.polls replica identity full;
alter table public.poll_votes replica identity full;
alter publication supabase_realtime add table public.polls;
alter publication supabase_realtime add table public.poll_votes;

-- ---------------------------------------------------------------------
-- Block/unblock
-- ---------------------------------------------------------------------
create table public.blocked_users (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint cannot_block_self check (blocker_id != blocked_id)
);

alter table public.blocked_users enable row level security;

-- Deliberately scoped to blocker_id = auth.uid() only, in both
-- directions of the policy — a user can see and manage who THEY
-- blocked, but never gets a list of who blocked THEM. That asymmetry
-- is intentional: block lists are private, and being blocked is not
-- something the other person's app should be able to enumerate.
create policy "blocked_users_select_own"
  on public.blocked_users
  for select
  to authenticated
  using (blocker_id = auth.uid());

create policy "blocked_users_insert_own"
  on public.blocked_users
  for insert
  to authenticated
  with check (blocker_id = auth.uid());

create policy "blocked_users_delete_own"
  on public.blocked_users
  for delete
  to authenticated
  using (blocker_id = auth.uid());

-- Checked from both sides — if either party has blocked the other,
-- the pair is blocked. A blocked-by relationship the blocker's own
-- RLS wouldn't otherwise reveal to the blocked party still correctly
-- prevents delivery here, since this function runs as SECURITY
-- DEFINER and isn't subject to the same-direction-only SELECT policy
-- above.
create or replace function public.is_blocked_pair(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.blocked_users
    where (blocker_id = p_user_a and blocked_id = p_user_b)
       or (blocker_id = p_user_b and blocked_id = p_user_a)
  );
$$;

revoke all on function public.is_blocked_pair from public;
grant execute on function public.is_blocked_pair to authenticated;

-- Text delivery short-circuit: a blocked pair cannot insert messages
-- to each other's shared room, in either direction. Replaces (not
-- adds to) the Phase 3 insert policy so there is one unambiguous rule.
drop policy if exists "messages_insert_participant_as_self" on public.messages;

create policy "messages_insert_participant_as_self_not_blocked"
  on public.messages
  for insert
  to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_room_participant(room_id)
    and not exists (
      select 1
      from public.room_participants rp
      where rp.room_id = messages.room_id
        and rp.user_id != auth.uid()
        and public.is_blocked_pair(auth.uid(), rp.user_id)
    )
  );

-- Room-creation short-circuit: two blocked users can't start (or
-- resume) a direct room at all.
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

  if public.is_blocked_pair(v_self, v_other) then
    raise exception 'user_blocked';
  end if;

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
