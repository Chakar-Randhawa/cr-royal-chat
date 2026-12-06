-- =====================================================================
-- CR Royal Chat — Phase 10c Migration: Forwarding marker
-- =====================================================================
-- Voice notes and conversation export need no schema changes — voice
-- notes reuse the existing media_meta JSONB (with two additional
-- optional keys, waveform and durationSeconds, both handled entirely
-- client-side) and the existing chat-attachments bucket; export reads
-- data that's already there. Forwarding needs exactly one thing: a way
-- to mark a message as forwarded so the UI can show that label
-- honestly instead of presenting it as if freshly typed.
-- ---------------------------------------------------------------------
alter table public.messages
  add column is_forwarded boolean not null default false;

-- No new RLS policy needed — a forwarded message is inserted through
-- the exact same insert path (and is therefore already subject to
-- messages_insert_participant_as_self_not_blocked from Sub-phase B,
-- which is precisely the safeguard that matters here: you cannot
-- forward a message into a room where you're blocked, because you
-- couldn't send any message there at all).
