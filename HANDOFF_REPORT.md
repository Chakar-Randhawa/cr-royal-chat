# CR Royal Chat — Handoff Report

Generated at the end of the original build chat. Upload this zip into a new
chat and say: **"Read HANDOFF_REPORT.md and continue from Section 6."**

## 0. Quick summary (Roman Urdu)

- Project **compile-level par poora clean hai**: `tsc`, `next lint`, `next build` teeno zero errors (24 routes).
- 9 core phases + Phase 10 (3 sub-phases) **complete** hain. Zip = `cr-royal-chat-handoff.zip`.
- **Phase 11a (multi-key failover) shuru hua tha lekin container reset ki wajah se lost ho gaya — iska koi code is zip mein nahi hai.**
- Abhi tak **live Supabase/Ably/Groq ke saath runtime test nahi hua** — sirf compile-level verification hui hai. Yeh sabse bada honest caveat hai.
- Logout button, forgot-password, message edit/delete, groups, multi-panel shell, stickers — **missing** hain (Section 5).

## 1. Verification status (honest)

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `next lint` | 0 errors, 0 warnings |
| `next build` | 0 errors, 24 routes |
| Automated tests (unit/e2e) | **None exist** |
| Runtime test against real Supabase/Ably/Groq/TURN | **Never done** |
| Size | ~11.7k lines TS/TSX, ~2k lines SQL, 12 migrations |

Everything below marked "done" means: written, type-checked, linted, builds.
It does NOT mean exercised against live services. Expect some runtime bugs
on first real deploy (RLS edge cases, Realtime filters, Ably capabilities).

## 2. Tech stack

Next.js 14.2.35 (App Router, pinned) · React 18 · TypeScript strict · Tailwind
+ Radix primitives · Supabase (Postgres, Auth, Realtime, Storage, RLS) ·
Ably 2.24.0 (pinned exactly — 2.26+ ships a broken browser bundle) ·
`@supabase/ssr` ^0.12.4 (old versions break typing) · web-push · native
WebRTC (no PeerJS) · Web Crypto API · OpenAI/Groq (Chat Completions).

## 3. What is built (by phase)

**Phase 1 — Foundation/Auth**: 4-step registration (email+password+phone →
DOB → email OTP → username), isolated `private.user_security` (phone, DOB,
IP country), signed registration token, silent IP→country (GeoJS), rate
limiter (`private.check_rate_limit`), login page, security headers.

**Phase 2 — Identity/Themes**: 3 themes (AMOLED, Cyberpunk, Clean White) with
anti-flash script + server sync; real-time username availability (300ms
debounce, reserved names); profile page (bio, avatar color); column-level
UPDATE grants on `profiles`.

**Phase 3 — Messaging core**: 1:1 rooms, messages, cursor pagination, optimistic
send, delivered/read receipts (forward-only, recipient-only RPC), Ably
presence (online/away/offline/last seen), typing indicator, per-user send
rate limit, Supabase Realtime for message sync across tabs/devices.

**Phase 4 — Rich messaging**: hand-rolled sanitized Markdown (bold/italic/
code/code blocks with copy/lists), Slack-style thread sidebar, per-user labels
+ filter pills, quick replies (`/shortcut` popover + management page).

**Phase 5 — Media/Stories**: Canvas→WebP client compression, drag-drop upload
with full-screen overlay, attachments in bubbles, 24h stories (tray, viewer
with progress segments, creation page), storage buckets + RLS.

**Phase 6 — PWA/Sync**: manifest + generated icons, hand-written service worker
(cache versioning, offline shell, SWR/network-first), BroadcastChannel
cross-tab sync, offline outbox with exponential backoff, Web Push (VAPID,
pg_net trigger → webhook, expired-subscription cleanup).

**Phase 7 — Calling**: native RTCPeerConnection, signaling over Ably
(`call:{roomId}`), global CallingProvider, ringtone (synthesized), 30s
timeout, incoming modal, full-screen stage with draggable PiP, mute/camera/
screen-share (replaceTrack)/hangup, STUN + optional TURN.

**Phase 8 — E2EE/Self-destruct**: ECDH P-256 + AES-GCM (X25519 isn't in
SubtleCrypto), ephemeral per-session keys (no cache, by design),
per-message "Secret Mode", read-triggered self-destruct, RLS hides expired
rows, pg_cron + fallback cron route, instant cross-tab removal via Ably.

**Phase 9 — AI/Hardening**: AI Business Mode (pg_net trigger → `/api/ai/respond`,
idempotency ledger, loop prevention, skips encrypted msgs, 20 replies/hr
limit, "AI auto-reply" label), OTP-verify rate limiting (user+IP), CSP
hardening, COOP/CORP (COEP deliberately omitted).

**Phase 10a**: mute/pin(max 5, DB-enforced)/archive (auto-resurface), reactions
(6 emoji), global unread title badge, client-side chat search, dynamic
timestamps, call permission diagnostics, push respects mute.

**Phase 10b**: media lightbox (zoom/rotate/download), polls (2–5 options,
single-choice, live bars), message-status modal, block/unblock enforced in
RLS + room creation + Ably capability.

**Phase 10c**: voice notes (Opus via MediaRecorder + live waveform), forwarding
(not for encrypted/polls, "Forwarded" label), Markdown conversation export.

Migrations: `0001`–`0012` (see `supabase/migrations/`). Run `npx supabase db push`.

## 4. Setup

See README.md Quick Start (env table, migration table, Supabase OTP template
switch to `{{ .Token }}`, post-deploy `private.app_config` webhook rows for
push + AI, VAPID keys, optional TURN, optional Vercel cron).

## 5. NOT done / incomplete / known weaknesses

### 5a. Requested but not built
1. **Multi-key auto-failover (Ably / Groq / TURN)** — Phase 11a, lost in a
   container reset. Design is in Section 7.
2. **Multi-panel app shell** (left icon rail: Chats / Status / Calls / Settings).
   Current UI is separate pages, not a WhatsApp/Telegram/Skype-style shell.
3. **Group chats** — schema is 1:1 only (`get_or_create_direct_room`, single
   `read_status` enum). Needs per-recipient read table + group calling.
4. **Inline quoted-reply** (Telegram-style). Only the thread sidebar exists.
5. **Message edit / delete** ("edited" label). Nothing exists.
6. **Stickers / GIF picker.**
7. **Skeleton loading states, polished empty states/illustrations.**
8. **More profile options** (you asked for maximum WhatsApp/Telegram options).
9. Calls history panel; Status/story improvements (story replies, seen-by).

### 5b. Basic product gaps (important)
- **No logout button anywhere** (`signOut` never called).
- **No forgot/reset password flow.**
- No change-email / change-phone / change-password / delete-account / data export.
- No report-user / moderation / admin tooling; no Terms/Privacy pages.
- No notification preference screen beyond per-chat mute.
- Rich-text *toolbar* missing (renderer exists, no formatting buttons).
- Phone input does not auto-fill dial code (server detects country only).
- `/register` isn't redirected away for already-onboarded logged-in users.

### 5c. Technical debt / risks
- **Zero automated tests.** Zero runtime verification on live services.
- Room list loads *all* messages for all rooms to find last message (won't scale);
  unread badge recomputes on every message insert (unfiltered Realtime).
- Read receipts have status only, no timestamps ("read at 3:42").
- Blocked sender's failed insert gets retried by the offline outbox pointlessly.
- Thread sidebar: no reactions, attachments, voice, or polls.
- Thread replies don't trigger push notifications.
- Story "seen" state is session-only (not persisted); no story reply.
- Export covers top-level messages only; encrypted past-session messages exported as placeholders.
- Calls are 1:1 only; ICE failure shows generic failure.
- CSP still allows `unsafe-inline`/`unsafe-eval` (Next.js dev ergonomics) — tighten with nonces for real enterprise use.
- App icons are generated placeholders ("R" glyph); no real branding, no manifest screenshots.
- npm install prints transitive deprecation notices (eslint 8, glob, tar) — cosmetic, tied to Next 14 lint setup.
- Pinned versions that must NOT be casually bumped: `ably@2.24.0`, `next@14.2.35`, `@supabase/ssr@^0.12.4`.

### 5d. Cost reality (nothing is paywalled inside the app)
All features are unlocked in-app. External services have free tiers with
caps: Supabase, Ably, Groq/OpenAI (OpenAI is paid per use; Groq has a free
tier), TURN (Metered/Twilio free tiers). Check each provider's terms —
free-tier quotas are usually **per account/organization**, so extra keys
inside one account often do NOT add quota; and creating multiple accounts to
dodge limits may violate their terms.

## 6. Recommended roadmap for the next chat (small phases, verify each)

- **11a** Multi-key failover (Ably, AI) + multi-TURN list — see Section 7
- **11b** App shell: left icon rail (Chats/Status/Calls/Settings) + responsive 2/3-pane layout, logout, forgot-password
- **11c** Inline quoted-reply + message edit/delete + "edited" label
- **11d** Sticker/GIF picker
- **11e** Skeletons + empty-state illustrations + profile/settings expansion
- **11f** Group chats (new schema: `message_receipts` per recipient, group roles, group calls)
- **11g** Full verification: tsc/lint/build + write real tests + live-service smoke test checklist

Rule that worked all along: restore from the last verified zip after any
container reset; never ship without tsc + lint + build.

## 7. Phase 11a design (re-implement from this)

- `lib/key-pool.ts`: `parseKeyPool(poolEnv, legacyEnv)` — split on newline/comma, trim, drop empties.
- `lib/failover-pool.ts`: `FailoverPool` (round-robin cursor, per-key
  `disabledUntil` with exponential cooldown 30s→30min, cooling keys moved to
  back not dropped) + `withKeyFailover(pool, name, isRetryable, attempt)`:
  try every key in the same request; retry only on quota/429-style errors;
  throw non-retryable errors immediately; throw `AllKeysExhaustedError` at the end.
- Ably: `ABLY_API_KEYS` (fallback `ABLY_API_KEY`); cache one `Ably.Rest` per key;
  retryable = HTTP 429, codes 429xx/409xx, or message contains quota/limit;
  use inside `/api/realtime/ably-token` around `createTokenRequest`.
  Caveat: clients with an already-issued token stay on that key's app until
  token renewal (1h) — keys must be in the same logical app family or accept this.
- AI: `AI_API_KEYS` (fallback `AI_API_KEY`), retry on HTTP 429 / `insufficient_quota`;
  keep `AI_PROVIDER` single.
- TURN: no switching needed — ICE tries all servers. Support
  `NEXT_PUBLIC_TURN_SERVERS` (JSON array of `{urls, username, credential}`) and
  put all of them in `iceServers`. Add their hosts to CSP `connect-src`.
- Update `.env.local.example` + README with where to get keys
  (ably.com, console.groq.com, metered.ca / twilio).

## 8. Files to know

`HANDOFF_REPORT.md` (this) · `README.md` (setup + per-phase engineering log) ·
`.env.local.example` · `supabase/migrations/*` · `app/api/*` (auth, realtime
token, notifications, AI, cron) · `hooks/*` · `components/chat/*` ·
`context/calling-context.tsx` · `lib/crypto-e2ee.ts` · `public/sw.js`.
