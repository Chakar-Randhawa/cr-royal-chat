-- =====================================================================
-- CR Royal Chat — Phase 2 Migration: Profile Settings & Reserved Names
-- =====================================================================

-- ---------------------------------------------------------------------
-- avatar_color: a user-chosen accent color paired client-side with
-- their username initials. No image upload yet (that's Phase 5 media
-- work) — this keeps the profile screen fully functional without it.
-- ---------------------------------------------------------------------
alter table public.profiles
  add column avatar_color text not null default '#7C3AED',
  add constraint avatar_color_format check (avatar_color ~ '^#[0-9A-Fa-f]{6}$');

-- ---------------------------------------------------------------------
-- Column-level grants: defense in depth on top of the existing
-- profiles_update_own RLS policy. Even though RLS restricts *which
-- row* a user can update, RLS alone does not restrict *which
-- columns* — a plain UPDATE grant on the table would let an
-- authenticated client PATCH username, onboarding_step, or
-- onboarding_completed_at directly via PostgREST. We revoke the
-- blanket grant and re-grant only the columns that are meant to be
-- self-service.
-- ---------------------------------------------------------------------
revoke update on public.profiles from authenticated;
grant update (bio, avatar_color, theme, status, last_seen_at) on public.profiles to authenticated;

-- ---------------------------------------------------------------------
-- Reserved usernames — checked at claim time (server-authoritative)
-- and mirrored in lib/reserved-usernames.ts for instant client-side
-- and real-time-validation-endpoint feedback. Keep both lists in sync
-- if you add entries.
-- ---------------------------------------------------------------------
create or replace function public.claim_username(
  p_username citext
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reserved constant text[] := array[
    'admin', 'administrator', 'root', 'support', 'help', 'api',
    'official', 'moderator', 'mod', 'security', 'system', 'null',
    'undefined', 'everyone', 'here', 'channel', 'cr_royal_chat',
    'royalchat', 'crroyalchat', 'staff', 'owner', 'billing',
    'notifications', 'bot', 'webmaster'
  ];
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  if p_username !~ '^[a-zA-Z0-9_]{3,20}$' then
    raise exception 'invalid_username_format';
  end if;

  if lower(p_username::text) = any (v_reserved) then
    raise exception 'username_reserved';
  end if;

  update public.profiles
  set username = p_username,
      onboarding_step = 4,
      onboarding_completed_at = now()
  where id = auth.uid();
exception
  when unique_violation then
    raise exception 'username_taken';
end;
$$;

revoke all on function public.claim_username from public;
grant execute on function public.claim_username to authenticated;

-- ---------------------------------------------------------------------
-- update_profile_settings: the single sanctioned write path for the
-- Profile dashboard (bio, avatar_color) and the Theme Swapper
-- (theme). SECURITY INVOKER deliberately — it runs as the calling
-- "authenticated" role, so it's still bound by profiles_update_own
-- RLS and the column grants above. A bug here can't become a
-- privilege escalation the way a SECURITY DEFINER bug could.
-- Any parameter left NULL is left unchanged (partial update).
-- ---------------------------------------------------------------------
create or replace function public.update_profile_settings(
  p_bio text default null,
  p_avatar_color text default null,
  p_theme text default null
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

  if p_bio is not null and length(p_bio) > 160 then
    raise exception 'bio_too_long';
  end if;

  if p_avatar_color is not null and p_avatar_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'invalid_avatar_color';
  end if;

  if p_theme is not null and p_theme not in ('amoled_dark', 'cyberpunk', 'clean_white') then
    raise exception 'invalid_theme';
  end if;

  update public.profiles
  set bio = coalesce(p_bio, bio),
      avatar_color = coalesce(p_avatar_color, avatar_color),
      theme = coalesce(p_theme, theme)
  where id = auth.uid();
end;
$$;

revoke all on function public.update_profile_settings from public;
grant execute on function public.update_profile_settings to authenticated;
