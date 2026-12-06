-- =====================================================================
-- CR Royal Chat — Phase 5 Migration: Media & Stories
-- =====================================================================

-- ---------------------------------------------------------------------
-- messages.media_meta: a message can carry an attachment alongside (or
-- instead of) text content. Kept as JSONB rather than a separate table
-- since a message has at most one attachment in this phase — a join
-- would be pure overhead. Shape: { url, type, size, width?, height?,
-- blur_hash_stub? }. The check constraint enforces the two required
-- keys exist and are the right JSON type without hand-rolling a full
-- JSON-schema validator in SQL.
-- ---------------------------------------------------------------------
alter table public.messages
  add column media_meta jsonb;

alter table public.messages
  add constraint media_meta_shape check (
    media_meta is null
    or (
      jsonb_typeof(media_meta -> 'url') = 'string'
      and jsonb_typeof(media_meta -> 'type') = 'string'
      and jsonb_typeof(media_meta -> 'size') = 'number'
    )
  );

-- A message must have text content, an attachment, or both — never
-- neither. content_not_blank (from Phase 3) already requires non-empty
-- text, which would block attachment-only messages, so it's relaxed
-- here: blank text is fine as long as media_meta is present.
alter table public.messages
  drop constraint content_not_blank;

alter table public.messages
  add constraint content_or_media_present check (
    length(btrim(content)) > 0 or media_meta is not null
  );

-- ---------------------------------------------------------------------
-- stories: ephemeral 24-hour status updates, visible to any
-- authenticated user (this platform has no "contacts" graph to scope
-- visibility further — matches the WhatsApp-style status model where
-- anyone who can see your profile can see your story).
-- ---------------------------------------------------------------------
create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  media_url text not null,
  caption text,
  mime_type text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  constraint caption_length check (caption is null or length(caption) <= 200)
);

-- Stories-tray query: "everyone's active stories, newest first" —
-- expires_at is the selective predicate, created_at orders the feed.
create index idx_stories_active
  on public.stories (expires_at, created_at desc);

create index idx_stories_user on public.stories (user_id, created_at desc);

alter table public.stories enable row level security;

create policy "stories_select_active"
  on public.stories
  for select
  to authenticated
  using (expires_at > now());

create policy "stories_insert_own"
  on public.stories
  for insert
  to authenticated
  with check (user_id = auth.uid());

create policy "stories_delete_own"
  on public.stories
  for delete
  to authenticated
  using (user_id = auth.uid());

-- No update policy — stories are immutable once posted, matching the
-- product's ephemeral, post-once nature. Deleting and re-posting is
-- the correction path, same as WhatsApp/Instagram.

alter table public.stories replica identity full;
alter publication supabase_realtime add table public.stories;

-- =====================================================================
-- Storage buckets
-- =====================================================================
insert into storage.buckets (id, name, public)
values ('chat-attachments', 'chat-attachments', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('user-stories', 'user-stories', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Storage object policies
-- ---------------------------------------------------------------------
-- Convention: every object's path is prefixed with the uploader's own
-- user id as the first path segment (e.g. "{user_id}/{uuid}.webp").
-- storage.foldername() splits the path and lets us check that prefix
-- without a lookup table. Both buckets are marked "public" above,
-- which lets anonymous GET requests (e.g. a plain <img src>) skip RLS
-- entirely — the SELECT policies below additionally cover reads made
-- through the authenticated Supabase client SDK, so both access paths
-- are explicitly allowed rather than relying on the public flag alone.

create policy "chat_attachments_select_all"
  on storage.objects
  for select
  to public
  using (bucket_id = 'chat-attachments');

create policy "chat_attachments_insert_own_folder"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "chat_attachments_delete_own_folder"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'chat-attachments'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "user_stories_select_all"
  on storage.objects
  for select
  to public
  using (bucket_id = 'user-stories');

create policy "user_stories_insert_own_folder"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'user-stories'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "user_stories_delete_own_folder"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'user-stories'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
