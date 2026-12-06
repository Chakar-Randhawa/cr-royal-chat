-- =====================================================================
-- CR Royal Chat — Phase 8 Migration: Secret Chats (E2EE) & Self-Destruct
-- =====================================================================
-- Numbered 0008, not 0007 — 0007 is already Phase 6's push-notifications
-- migration. Colliding filenames would silently overwrite that file.
--
-- E2EE design note: encryption/decryption and the ECDH key exchange
-- happen entirely client-side (see lib/crypto-e2ee.ts). This table
-- never sees a plaintext message body or any private key material for
-- an encrypted message — it stores exactly what the client already
-- turned into ciphertext, nothing more. "Secret mode" in this phase is
-- a per-message toggle within an existing direct room (this app's room
-- model is already 1:1), not a separate room type — a message is
-- either encrypted or it isn't, tracked per-row.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Encryption + self-destruct columns
-- ---------------------------------------------------------------------
alter table public.messages
  add column is_encrypted boolean not null default false,
  add column iv text,
  add column self_destruct_seconds integer,
  add column expires_at timestamptz;

alter table public.messages
  add constraint encrypted_requires_iv check (
    (is_encrypted = false) or (iv is not null)
  );

alter table public.messages
  add constraint self_destruct_seconds_positive check (
    self_destruct_seconds is null or self_destruct_seconds > 0
  );

-- Cleanup sweep's WHERE clause and the RLS check below both filter on
-- exactly this column.
create index idx_messages_expires_at
  on public.messages (expires_at)
  where expires_at is not null;

-- ---------------------------------------------------------------------
-- RLS: an expired message becomes unreadable the instant expires_at
-- passes, independent of whether the cleanup sweep has physically
-- deleted the row yet. This closes the exact gap Phase 3's original
-- messages_select_participant policy had — replacing it (not just
-- adding a second policy) so there is one, unambiguous read rule.
-- ---------------------------------------------------------------------
drop policy if exists "messages_select_participant" on public.messages;

create policy "messages_select_participant_not_expired"
  on public.messages
  for select
  to authenticated
  using (
    public.is_room_participant(room_id)
    and (expires_at is null or expires_at > now())
  );

-- ---------------------------------------------------------------------
-- update_message_status: extended (not replaced-in-spirit — same
-- signature, same forward-only/recipient-only guarantees from Phase 3)
-- to stamp expires_at the moment a self-destruct message is actually
-- read. The countdown starts at read time, not send time — a
-- self-destruct message sitting unread indefinitely never expires,
-- matching the "read by the recipient" trigger the feature is named
-- for.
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
  set read_status = p_status,
      expires_at = case
        when p_status = 'read'
         and m.self_destruct_seconds is not null
         and m.expires_at is null
        then now() + (m.self_destruct_seconds || ' seconds')::interval
        else m.expires_at
      end
  from target
  where m.id = target.id;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

-- Ownership/grants unchanged from Phase 3 — CREATE OR REPLACE keeps
-- the existing revoke/grant in place, but re-asserting is cheap
-- insurance against migration-order drift.
revoke all on function public.update_message_status from public;
grant execute on function public.update_message_status to authenticated;

-- =====================================================================
-- Cleanup: two independent paths, since pg_cron isn't guaranteed
-- available on every Supabase plan/self-hosted setup.
-- =====================================================================

-- Path 1 (primary): pg_cron, runs inside Postgres itself every minute.
create or replace function public.purge_expired_messages()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.messages
  where expires_at is not null and expires_at <= now();

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.purge_expired_messages from public, anon, authenticated;
-- No grant to authenticated/anon — only service_role (which bypasses
-- grants) or pg_cron's internal scheduler (runs as the migration
-- role) can invoke this.

do $$
begin
  create extension if not exists pg_cron;

  -- cron.schedule upserts by job name on the pg_cron versions Supabase
  -- ships, but wrap in an exception handler regardless — a duplicate-
  -- job error here must never fail the whole migration, since Path 2
  -- below is a complete, independent fallback if pg_cron is
  -- unavailable on this project's plan entirely.
  perform cron.schedule(
    'purge-expired-messages',
    '* * * * *',
    $cron$select public.purge_expired_messages();$cron$
  );
exception
  when others then
    raise notice 'pg_cron scheduling skipped (%): the /api/cron/purge-expired-messages fallback route still covers cleanup.', sqlerrm;
end;
$$;
