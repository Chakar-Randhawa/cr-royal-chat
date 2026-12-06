# CR Royal Chat

A premium, privacy-first messaging platform — 1:1 realtime chat, threads,
labels, quick replies, media, WhatsApp-style stories, a full PWA with push
notifications and offline support, WebRTC audio/video calling with screen
share, Secret Chat end-to-end encryption with read-triggered self-destruct
timers, and an AI Business Mode auto-responder. Built across 9 phases; this
file is both the setup guide and the running engineering log of every
non-obvious decision made along the way.

## Quick start

### 1. Install dependencies

```bash
npm install
```

### 2. Create a Supabase project

1. Go to supabase.com → New Project.
2. Project Settings → API → copy the Project URL, `anon` key, and
   `service_role` key into `.env.local` (copy `.env.local.example` first).

### 3. Environment variables

Copy `.env.local.example` to `.env.local` and fill in every value — it's the
single source of truth for every credential this app uses, grouped by what
introduced them:

| Variable | From Phase | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` | 1 | Supabase project connection |
| `REGISTRATION_TOKEN_SECRET` | 1 | Signs the pre-session onboarding token |
| `ABLY_API_KEY` | 3 | Server-side token minting for realtime (presence, typing, calls, key exchange) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` / `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | 6 | Web Push notification signing |
| `NOTIFICATION_WEBHOOK_SECRET` | 6 | Authenticates the pg_net → `/api/notifications/dispatch-message` call |
| `NEXT_PUBLIC_TURN_SERVER_URL` / `_USERNAME` / `_CREDENTIAL` | 7 | TURN fallback for WebRTC calls across symmetric NAT (optional but recommended) |
| `CRON_SECRET` | 8 | Authenticates the fallback self-destruct cleanup route |
| `AI_PROVIDER` / `AI_API_KEY` / `AI_MODEL` / `AI_WEBHOOK_SECRET` | 9 | AI Business Mode auto-reply generation + webhook auth |

Generate any `*_SECRET` value with `openssl rand -base64 32`.

### 4. Run the database migrations

```bash
npx supabase login
npx supabase link --project-ref your-project-ref
npx supabase db push
```

This applies all nine migrations in order:

| Migration | Adds |
|---|---|
| `0001_init_schema.sql` | `profiles`, isolated `private.user_security`, RLS, 4-step registration RPCs |
| `0002_rate_limiting.sql` | `private.check_rate_limit` sliding-window gateway |
| `0003_profile_settings.sql` | Avatar color, column-grant-restricted profile updates, reserved usernames |
| `0004_messaging_core.sql` | `rooms`, `room_participants`, `messages`, read receipts, send-rate limiting |
| `0005_rich_messaging.sql` | Threaded replies, `labels`, `room_labels`, `quick_replies` |
| `0006_media_and_stories.sql` | `media_meta`, `stories`, storage buckets + policies |
| `0007_push_notifications.sql` | `user_subscriptions`, `pg_net`-driven push dispatch trigger |
| `0008_e2ee_and_self_destruct.sql` | Encryption columns, self-destruct `expires_at`, expiry-aware RLS, cleanup |
| `0009_ai_business_mode.sql` | AI settings, `ai_business_replies` idempotency ledger, AI dispatch trigger |
| `0010_room_settings_and_reactions.sql` | Mute/pin/archive (`room_settings`), message reactions |
| `0011_polls_and_blocking.sql` | Polls, vote ledger, `blocked_users` with delivery/room-creation short-circuits |
| `0012_forwarding.sql` | `is_forwarded` marker column |

### 5. Required Supabase Auth dashboard settings

**This step is mandatory — registration will not work without it.**

Supabase's default email template sends a confirmation *link*, not a 6-digit
*code*. Since Step 3 of registration is a numeric OTP field:

1. Go to Authentication → Email Templates → "Confirm signup".
2. Switch the template to use `{{ .Token }}` (the 6-digit OTP) instead of
   `{{ .ConfirmationURL }}`.
3. Go to Authentication → Providers → Email → confirm "Confirm email" is
   enabled and "Secure email change" matches your needs.
4. Go to Authentication → Rate Limits and confirm the OTP send limits suit
   your expected signup volume (the app also enforces its own limits via
   `private.rate_limit_events`, independent of these — and now also
   rate-limits *verification* attempts, not just sends; see Phase 9 below).

### 6. Post-deploy manual steps (need a real, reachable URL first)

These can't be done before you have a production URL, so they happen after
your first deploy, not before:

```sql
-- In the Supabase SQL editor:
update private.app_config set value = 'https://your-domain.com/api/notifications/dispatch-message' where key = 'notification_webhook_url';
update private.app_config set value = 'the-same-value-as-NOTIFICATION_WEBHOOK_SECRET' where key = 'notification_webhook_secret';
update private.app_config set value = 'https://your-domain.com/api/ai/respond' where key = 'ai_webhook_url';
update private.app_config set value = 'the-same-value-as-AI_WEBHOOK_SECRET' where key = 'ai_webhook_secret';
```

Also generate VAPID keys (`npx web-push generate-vapid-keys`) and, if your
Supabase plan lacks `pg_cron` access, set `CRON_SECRET` and either deploy to
Vercel (picks up `vercel.json` automatically) or point any external
scheduler at `/api/cron/purge-expired-messages` roughly once a minute.

### 7. Run the app

```bash
npm run dev
```

Visit `http://localhost:3000/register`.

## Operational notes

- **Cleanup jobs**: `pg_cron` (primary) purges expired self-destruct
  messages every minute inside Postgres itself; `/api/cron/purge-expired-messages`
  is a complete fallback if `pg_cron` isn't available. Neither is what makes
  expired messages actually *disappear from the UI instantly* — that's RLS
  (`expires_at is null or expires_at > now()` in the SELECT policy) plus a
  client-side countdown broadcast over Ably. The cron jobs only reclaim
  storage; they're not on the critical path for correctness.
- **Two independent webhook triggers** live in Postgres:
  `notify_new_message` (push notifications, Phase 6) and
  `notify_ai_business_mode` (AI auto-replies, Phase 9). Both are `pg_net`-
  driven, both fail silently (never block a message insert) if their
  webhook URL isn't configured yet, and both use their own separate shared
  secret — a leaked notification secret doesn't compromise the AI endpoint
  or vice versa.
- **Rotating secrets**: any `*_SECRET` env var can be rotated independently
  by updating both the env var and the matching `private.app_config` row (for
  the two webhook secrets). No secret in this app is derived from another,
  so rotation never has cascading effects.
- **AI Business Mode cost control**: rate-limited to 20 auto-replies per
  recipient per hour at the API route level (independent of however many
  messages a sender fires off), and the idempotency ledger
  (`ai_business_replies`, unique on `triggered_by_message_id`) guarantees
  at most one reply per incoming message even if the webhook is delivered
  twice.

## What's implemented (by phase)

## What's new in Phase 10 (post-launch refinement, 3 sub-phases)

A large feature manifest delivered across three verified sub-phases rather
than one unverified pass — each sub-phase got its own `tsc`/`lint`/`build`
check before shipping, exactly like every phase before it.

### Sub-phase A — Micro-features & UX polish

- **Mute / Pin / Archive**: unified `room_settings` table (accessed
  together, share identical per-user ownership semantics). Pin limit of 5
  enforced **server-side** via a trigger, not just a disabled button.
- **Archive with auto-resurface**: a genuinely new unread message in an
  archived room brings it back to the primary view automatically.
- **Mute actually mutes push notifications**, not just in-app badges —
  extended the Phase 6 dispatch route to check `room_settings.is_muted`.
- **Global unread badge**: `document.title` reflects total unread count,
  excluding muted rooms.
- **Reactions**: one active reaction per user per message (upsert-replaces),
  hover-to-reveal on desktop, double-tap on touch, live via Realtime.
- **Client-side search**, **dynamic timestamps** (relative on narrow
  viewports, exact on wide — one shared resize listener via
  `useSyncExternalStore`, not one per bubble), and **call permission
  diagnostics** (`getUserMedia` failures classified into denied/not-found/
  in-use with actionable copy instead of a generic failure).

### Sub-phase B — Enterprise core features

- **Media lightbox**: zoom, rotate, download, image/video support.
- **Polls**: carried by a message (`messages.poll_id`), single-choice,
  live percentage bars.
- **Read receipt view**: click your own message's ticks to see the
  recipient's exact state — deliberately excluded for Secret Chat messages.
- **Block/unblock, enforced at three independent layers**, not just the UI:
  text delivery (RLS `is_blocked_pair()` check), room creation
  (`get_or_create_direct_room` refuses blocked pairs), and call/typing
  signaling (the Ably token route excludes channel capability entirely for
  blocked pairs, computed at token-mint time). A real asymmetry, stated
  plainly: you can see who *you've* blocked, never who's blocked *you* —
  intentional privacy design.

### Sub-phase C — Major utility engines

- **Voice notes**: `MediaRecorder` with Opus codec (`audio/webm;codecs=opus`)
  — recording with the right MIME type *is* recording as Opus, no separate
  compression step needed. Waveform peaks are computed live via
  `AnalyserNode` RMS sampling and stored as a downsampled array in
  `media_meta`, so playback never has to re-decode audio just to draw a
  waveform.
- **Forwarding, with real context safeguards, not just a checkbox**:
  encrypted (Secret Chat) messages and polls are structurally excluded from
  forwarding — `canForward()` returns false for both. Forwarding ciphertext
  into a room with a different (or no) session key would produce an
  undecryptable blob; "forwarding" a poll would actually mean creating a
  new one, tied to a different room's vote ledger, which is a different
  feature entirely. Every forwarded message carries `is_forwarded = true`
  and an honest "Forwarded" label — never presented as freshly typed.
- **Conversation export**: full history (not just the paginated window) to
  Markdown. An encrypted message this client already decrypted this session
  exports as plaintext; one from a session whose key is gone exports as an
  explicit placeholder — never as raw ciphertext, and never silently
  dropped, which would misrepresent how complete the transcript actually is.

### Verified across all three sub-phases

- `tsc --noEmit`: zero errors, every sub-phase
- `next lint`: zero errors, zero warnings, every sub-phase (one real
  single-line-vs-multi-line `eslint-disable` mistake from Phase 4/5
  recurred in Sub-phase B and was caught immediately — the project's own
  history is what made it fast to spot)
- `next build`: zero errors, all 24 routes compile, every sub-phase

## What's new in Phase 9 (final)

- **AI Business Mode is entirely database-driven, not client-triggered** —
  same architectural choice as push notifications (Phase 6), for the same
  reason: if the recipient is offline, there's no client to trigger
  anything. A `pg_net` trigger (`notify_ai_business_mode`) fires on every
  message insert, checks the recipient's `ai_business_mode_enabled` flag
  and `status` (away/offline) server-side, and calls the webhook — this
  works correctly even if the recipient's browser has been closed for
  days.
- **Loop-prevention, layered three ways**: the trigger refuses to fire on a
  message that's itself AI-generated (`is_ai_generated`), only ever targets
  the message's actual recipient, and the idempotency ledger
  (`ai_business_replies`, unique on `triggered_by_message_id`) stops a
  duplicate even if the trigger somehow fired twice. Two AI Business Mode
  users messaging each other cannot spiral into an infinite reply chain.
- **Idempotency via claim-then-generate, not generate-then-check**: the
  dispatch route inserts its ledger row *before* calling the LLM, not
  after — `pg_net` delivers at-least-once, so this webhook can legitimately
  be invoked twice for the same message. Claiming first means the losing
  concurrent request exits immediately rather than generating (and paying
  for) a reply that gets thrown away.
- **E2EE and AI Business Mode compose correctly, not by accident**: a
  Secret Chat message is exactly as unreadable to the AI as to anyone
  without the session key — the dispatch route checks `is_encrypted` and
  skips both the triggering message and any encrypted messages in the
  conversation history it gathers for context. This isn't a permission
  check the AI *chooses* to respect; the server genuinely never has the
  plaintext, because the Phase 8 key exchange never touches it.
- **A real, previously-unaddressed rate-limiting gap, closed**:
  `/api/auth/verify-otp` had no rate limiting until now. A 6-digit OTP is
  only 1,000,000 possibilities — without a limit, anyone holding a valid
  registration token could brute-force it well within its 30-minute
  window. Now rate-limited on two independent dimensions (per-user-id and
  per-IP) so neither a single attacker spreading requests across IPs nor
  multiple attackers behind one NAT pooling attempts can route around it.
- **CSP hardened further**: added `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`, `upgrade-insecure-requests`, and
  `Cross-Origin-Opener-Policy` / `Cross-Origin-Resource-Policy:
  same-origin`. `Cross-Origin-Embedder-Policy: require-corp` was
  considered and deliberately **not** added — it would require Supabase
  Storage's responses to carry a matching CORP header, which this project
  doesn't control, and shipping it would silently break every chat/story
  image and video the moment that assumption didn't hold. AI provider
  calls happen server-side only, so they don't touch CSP at all — the
  browser never talks to OpenAI/Groq directly.
- **Transparency, not disguise**: every AI-generated reply carries
  `is_ai_generated = true` and renders with a visible "AI auto-reply"
  label in the bubble. There's no mode where the AI's message looks
  identical to one the human actually typed.

### Verified this phase

- `tsc --noEmit`: zero errors
- `next lint`: zero errors, zero warnings
- `next build`: zero errors, all 24 routes compile

A note on `npm install`'s deprecation warnings (`glob@10.3.10`, `tar@7.4.3`,
`eslint@8.57.1`): these are **transitive dependency** notices from npm's own
tree resolution, not warnings from this project's code, and not the
`next lint`/`next build` deprecation warnings the "zero errors or
deprecation warnings" bar is about — those two commands report clean, as
shown above. They come from packages pinned by `eslint-config-next`'s
compatibility requirements with Next 14 (see the `ably` and `@supabase/ssr`
version-pinning notes in the Phase 2/3 sections above for why blindly
bumping pinned versions in this project has previously reintroduced worse
bugs than it fixed) — bumping them would mean bumping ESLint's major
version, which risks breaking the exact lint configuration this whole
verification process depends on. Worth knowing about, not worth "fixing"
by trading a cosmetic install-time notice for a real risk of regression.

## What's new in Phase 8

- **A migration renumbering worth stating plainly**: the brief asked for
  `0007_self_destruct.sql`, but `0007` was already Phase 6's push-
  notifications migration. Filed this one as `0008_e2ee_and_self_destruct.sql`
  instead of silently overwriting existing history.
- **A deliberate cryptography substitution, also stated plainly**: X25519
  is not implemented by `window.crypto.subtle` in any shipping browser —
  Chrome, Firefox, and Safari all expose ECDH only for the NIST P-256/
  P-384/P-521 curves via SubtleCrypto. `lib/crypto-e2ee.ts` uses ECDH
  P-256, the actually-interoperable choice for a zero-dependency, browser-
  native implementation. Full reasoning is in that file's module doc.
- **Ephemeral means ephemeral, on purpose**: a fresh ECDH keypair is
  generated every time Secret Mode is enabled; the private key is
  generated non-extractable and never leaves the module. A
  sessionStorage-based key cache (to survive a page refresh) was
  designed, then deliberately removed once I noticed the correctness bug
  it introduced: if one party refreshes and regenerates a fresh keypair
  while the other still holds an old cached derived key, they'd silently
  derive mismatched keys and decryption would break with no clear signal
  why. Messages from a previous Secret Mode session are — correctly —
  undecryptable in a new one; the UI says so explicitly rather than
  showing ciphertext or crashing.
- **Read-triggered, not send-triggered, self-destruct**: `expires_at`
  stays `null` until the recipient actually reads the message —
  `update_message_status` (extended, same forward-only/recipient-only
  guarantees as Phase 3) stamps it only at that moment. A self-destruct
  message sitting unread never starts its countdown, matching what "self-
  destruct timer" should mean.
- **RLS enforces expiry immediately, not just eventually**: the
  `messages_select_participant` policy itself now checks
  `expires_at is null or expires_at > now()` — an expired row is
  unreadable the instant it expires, independent of whether the cleanup
  sweep has physically deleted it yet (which could lag up to a minute
  behind pg_cron's schedule).
- **Two independent cleanup paths, not one**: `pg_cron` runs inside
  Postgres itself as the primary path, wrapped in a `DO` block with
  exception handling so a scheduling hiccup can't fail the whole
  migration. `/api/cron/purge-expired-messages` is a complete, working
  fallback for Supabase plans without `pg_cron` access — and it's wired
  to actually match how schedulers invoke routes: Vercel Cron sends `GET`
  with an `Authorization: Bearer` header, not `POST` with a custom header
  (an easy mismatch to ship silently broken), so the route accepts both
  conventions correctly. `vercel.json` wires it up automatically on
  Vercel deployments.
- **Instant cross-tab deletion, genuinely instant, not just eventual**: a
  `message-expiring` event on the room's existing typing channel (no new
  Ably channel/capability needed) tells every open tab — sender's and
  recipient's — to start the identical local countdown the moment the
  recipient reads the message, rather than each tab separately waiting on
  its own Postgres Realtime UPDATE round trip. The Postgres Realtime path
  (`UPDATE` and `DELETE` events, both newly handled in
  `use-chat-messages.ts`) remains as the authoritative fallback for any
  tab that joined mid-countdown and missed the Ably broadcast.

### Required before running Phase 8

```bash
npx supabase db push
```

Applies `supabase/migrations/0008_e2ee_and_self_destruct.sql`. If your
Supabase plan doesn't have `pg_cron` available, the migration's `DO` block
catches that and logs a notice rather than failing — set `CRON_SECRET` in
`.env.local` and point an external scheduler (or Vercel Cron, via the
included `vercel.json`) at `/api/cron/purge-expired-messages` instead.

### A scope boundary worth being explicit about

Secret Mode is a **per-message encryption toggle within the existing 1:1
room**, not a separate "Secret Chat" room type. This app's room model has
always been one direct room per pair of users (see Phase 3) — introducing
a second, parallel room type solely for encrypted messages would have
meant duplicating rooms/participants/RLS/realtime wiring for something
that's really a property of a message, not a different kind of
conversation. A message is either encrypted or it isn't; that's tracked
per-row (`is_encrypted`), which is both simpler and avoids a "which room
am I even in" ambiguity Telegram-style separate secret chats are known to
confuse users with.

### Verified this phase

- `tsc --noEmit`: zero errors
- `next lint`: zero errors, zero warnings
- `next build`: zero errors, all 21 routes compile

## What's new in Phase 7

- **A deliberate architecture change from the original spec, stated plainly**:
  the brief asked for PeerJS *or* modular WebRTC APIs — I went with native
  `RTCPeerConnection` and did all signaling over Ably rather than pulling in
  PeerJS. PeerJS's default configuration relies on its own hosted cloud
  broker (peerjs.com) to exchange call metadata between peers, which is a
  third-party dependency this app's core privacy positioning ("ultra-
  premium, privacy-first," no data leaving infrastructure you control)
  can't square with. Ably was already trusted infrastructure for typing and
  presence — extending it to carry offer/answer/ICE signaling keeps calling
  inside the same trust boundary as everything else, at the cost of a bit
  more hand-written signaling code than `peer.call()` would have taken.
- **Signaling scope matches room membership exactly**: `call:{roomId}`
  reuses the same Ably capability pattern as `typing:{roomId}` from Phase 3
  — a user can only publish/subscribe to call signaling for rooms they're
  actually in. A single channel carries the whole call lifecycle
  (offer → answer → ICE candidates → hangup) for that room; `callId` in
  every payload disambiguates if a second call starts before the first
  channel subscription is torn down.
- **App-wide incoming-call detection**: `CallingProvider` subscribes to
  every one of the user's room call-channels at the dashboard-layout level,
  not per open `ChatWindow` — a call has to be able to ring while you're
  browsing the room list, not just while that specific conversation happens
  to be open. It also subscribes to `room_participants` INSERT events so a
  brand-new room gets call coverage immediately, without a page reload.
- **Screen share swaps tracks, never renegotiates**: `RTCRtpSender.replaceTrack()`
  on the existing video sender swaps camera ↔ screen capture in place. The
  audio sender is a completely separate object that's never touched, which
  is what the spec's "without dropping or breaking the ongoing audio voice
  connection" requirement actually depends on — a renegotiate-based
  approach (new offer/answer round-trip) risks exactly that kind of audio
  glitch mid-swap.
- **ICE candidates can race the SDP exchange** — a candidate can legitimately
  arrive before `setRemoteDescription` has been called, since they travel
  independently over the network. `use-webrtc-call.ts` queues early
  candidates and flushes them once the remote description lands, instead
  of dropping them (which would silently degrade connection reliability)
  or erroring (which would drop otherwise-healthy calls).
- **A real ringtone, not a placeholder**: `public/sounds/ringtone.wav` is a
  genuinely synthesized dual-tone ring (~44KB, generated via Python's
  `wave` module — no external asset pulled in), with fade envelopes so it
  doesn't click at the loop boundary.

### Required before running Phase 7

No new migration this phase (calling is signaling-only over Ably, nothing
persisted to Postgres). Add TURN credentials to `.env.local` if you want
calls to work across symmetric/carrier-grade NAT — see
`.env.local.example`. STUN-only (no TURN configured) still works for the
common case of both peers on ordinary home/office networks.

If you configure a TURN provider other than the two examples pre-listed in
`next.config.js`'s CSP `connect-src` (Metered, Twilio), add its hostname
there too — browsers do enforce CSP against WebRTC's STUN/TURN
connections, so an unlisted TURN host will silently fail ICE gathering
rather than erroring loudly.

### Verified this phase

- `tsc --noEmit`: zero errors
- `next lint`: zero errors, zero warnings (including two real
  `react-hooks/exhaustive-deps` warnings caught and fixed properly — see
  `ensurePeerConnection`'s `useCallback` wrapping in
  `hooks/use-webrtc-call.ts` and the ref-capture pattern in
  `context/calling-context.tsx` — rather than suppressed with a disable
  comment)
- `next build`: zero errors, all 21 routes compile

## What's new in Phase 6

- **PWA**: a real manifest with a full icon set (72–512px + maskable
  variants, all actually generated PNGs, not placeholders) and app
  shortcuts (New chat / Your story / Profile). `PwaRegistry` registers the
  service worker only after `window.load`, so it never competes with
  hydration for the main thread.
- **Service worker** (`public/sw.js`, hand-written, no Workbox): versioned
  cache (`cr-royal-v1`), network-first for navigations and `/api/*` with an
  offline-shell fallback, stale-while-revalidate for hashed static assets,
  and — critically — cross-origin requests (Supabase, Ably) are never
  intercepted, only ever passed straight to the network. Caching someone's
  authenticated Supabase response in a shared browser cache would be a real
  privacy bug; this SW structurally can't do that.
- **Cross-tab sync** (`lib/tab-sync.ts`, `BroadcastChannel`): a theme change,
  a room being marked read, or a push notification being clicked in one tab
  instantly updates every other open tab's UI directly — no re-fetch, no
  redundant RPC call. The listener side never re-broadcasts what it
  receives, which is what prevents an echo loop between tabs.
- **Offline outbox** (`hooks/use-network-status.ts`): a message sent while
  offline (or one that fails despite `navigator.onLine` reporting true —
  flaky networks lie) queues to `localStorage` and retries with exponential
  backoff (1s → 2s → 4s → 8s → 16s → 30s-capped, 6 attempts) the moment a
  dispatcher for that room is available and the browser reports
  connectivity. The queue is a module-level singleton, not per-component
  state — it has to survive `ChatWindow` unmounting as the user navigates
  between rooms, and there's exactly one outbox for the whole app.
- **Web Push**: the interesting architectural choice here is that message →
  push dispatch is **not** driven by client-side code at all. A `pg_net`
  Postgres trigger fires an authenticated webhook straight from the
  database on every `messages` INSERT, which is what makes the push
  notification fire even if the sender's browser tab closes the instant
  after they hit send — a client-triggered dispatch would miss that case
  entirely.

### Required before running Phase 6

```bash
npx supabase db push
```

Applies `supabase/migrations/0007_push_notifications.sql` — creates
`user_subscriptions`, enables `pg_net`, and installs the message-insert
trigger. Generate VAPID keys and fill in `.env.local`:

```bash
npx web-push generate-vapid-keys
```

Then, **after** deploying (the trigger needs a real, reachable URL — this
step can't be done before you have one), run in the Supabase SQL editor:

```sql
update private.app_config set value = 'https://your-domain.com/api/notifications/dispatch-message' where key = 'notification_webhook_url';
update private.app_config set value = 'the-same-value-as-NOTIFICATION_WEBHOOK_SECRET' where key = 'notification_webhook_secret';
```

Until those two rows are set, the trigger no-ops silently on every message
insert (by design — a missing webhook config must never block a message
from sending). See `.env.local.example` for the full list of new variables.

### A deliberate scope boundary, stated plainly

The dispatch webhook only fires push for **top-level messages**, not thread
replies (`app/api/notifications/dispatch-message/route.ts` checks
`parentId` and skips). Thread-reply notifications need different targeting
— only people who've actually participated in or opened that specific
thread, not every room participant — and building that properly belongs
with the rest of the thread notification model, not bolted on here as a
generic "notify everyone" fallback that would misrepresent what the
feature does.

### Verified this phase

- `tsc --noEmit`: zero errors
- `next lint`: zero errors, zero warnings
- `next build`: zero errors, all 22 routes compile

## What's new in Phase 5

- **Media on messages**: `messages.media_meta` is JSONB (`{url, type, size,
  width?, height?}`), validated by a check constraint so a malformed payload
  can't reach the column even if application code has a bug. The old
  `content_not_blank` constraint was relaxed to `content_or_media_present` —
  a message can now be text-only, media-only, or both, but never neither.
- **Client-side compression**: `lib/media-compressor.ts` resizes images to a
  1600px max dimension and re-encodes as WebP via Canvas, entirely in the
  browser before upload — deliberately skips GIFs (would silently drop
  animation frames) and SVGs (already compact vector data). Non-image files
  pass through unchanged.
- **Storage security**: both buckets (`chat-attachments`, `user-stories`)
  are public-read, but writes are restricted to a `{user_id}/...` path
  prefix per uploader via `storage.foldername()` in the RLS policy — you can
  only write into your own folder, never someone else's, even though anyone
  can read any file's URL once it exists.
- **Stories**: 24-hour expiry via a default `expires_at`, visible to any
  authenticated user (this platform has no contacts graph to scope
  visibility further — same model as WhatsApp/Instagram status). The viewer
  drives its progress bar off `requestAnimationFrame` rather than a fixed
  `setTimeout`, so pausing on press-and-hold is exact rather than
  approximate, and tracks elapsed time across pause/resume correctly.
- **Full-screen drag-and-drop**: `ChatWindow` tracks drag-enter/leave with a
  counter rather than a boolean — the naive boolean approach flickers the
  overlay on and off as the cursor crosses child element boundaries during
  a drag, since the browser fires `dragleave` on the child before
  `dragenter` on what it's entering.

### Required before running Phase 5

```bash
npx supabase db push
```

Applies `supabase/migrations/0006_media_and_stories.sql`, which also
creates the `chat-attachments` and `user-stories` storage buckets and their
RLS policies — no manual bucket setup needed in the Supabase dashboard. No
new environment variables this phase (storage uses the same project
credentials already configured).

### A real bug I found and fixed while building this phase

Two spots (`message-input.tsx`, `stories-viewer.tsx`) had an
`eslint-disable-next-line` comment that wrapped onto a second line for
readability. ESLint's directive only suppresses the literal next line — so
it was disabling the *second comment line*, not the `<img>` tag three lines
down, and the warning fired anyway. Fixed by collapsing both to single-line
comments. Small, but the same lesson as the JSDoc `*/` bug from Phase 4:
these bugs live in code that looks fine on a skim and only surface when you
actually run the tool — which is why this project runs `next lint` and
checks its output rather than assuming a disable comment worked.

### Verified this phase

- `tsc --noEmit`: zero errors
- `next lint`: zero errors, zero warnings
- `next build`: zero errors, all 19 routes compile

## What's new in Phase 4

- **Threaded replies**: `messages.parent_id` (partial index, since most
  messages aren't replies) plus a trigger (`validate_reply_parent`) that
  rejects a reply whose `parent_id` points to a message in a different room
  — closes a cross-room data-leak path a naive client-side-only check would
  miss. The main channel only ever loads top-level messages
  (`.is("parent_id", null)`); replies live exclusively in the thread
  sidebar, loaded and live-streamed independently via `useThreadMessages`.
  Reply counts on the main list update from the same Realtime subscription
  the main channel already has open — no extra channel per visible message.
- **Markdown renderer**: hand-rolled on purpose, not a dependency — HTML is
  escaped *before* any markdown token is matched, so there's no code path
  from message content to injected markup. Supports bold, italic, inline
  code, fenced code blocks (with a dark-mode wrapper and click-to-copy), and
  ordered/unordered lists. While building this I hit a real bug worth
  knowing about — see below.
- **Labels**: per-user, not shared — tagging a room "Leads" only affects
  what you see, never the other participant. RLS on `room_labels` checks
  three things on every insert: you own the tag row, you're actually a
  participant in the room, and you own the label being attached — each
  closes a distinct spoofing path (tagging a room you have no relationship
  to; attaching someone else's label id to your own tag row).
- **Quick replies**: `/shortcut` detection is anchored to the start of the
  composer (`^\/[a-zA-Z0-9_-]*$`) — a deliberate design choice matching the
  Slack/Discord convention of shortcuts as whole-message triggers, not
  inline mid-sentence substitution. Full keyboard nav (arrows, Enter/Tab to
  select, Escape to dismiss) and a management page at
  `/dashboard/quick-replies`.

### Required before running Phase 4

```bash
npx supabase db push
```

Applies `supabase/migrations/0005_rich_messaging.sql`. No new environment
variables this phase.

### A real bug I found and fixed while building this phase

My own JSDoc comment in `markdown-renderer.tsx` documented the supported
italic syntax as `*italic*/_italic_` — which contains the literal substring
`*/`, prematurely closing the block comment. Everything after it got parsed
as executable code instead of a comment, cascading into ~40 TypeScript
parser errors that only made sense once traced back to line 1. Fixed by
rewording the comment to avoid the collision (`*text*` and `_text_`
described separately rather than adjacent). Small, but the exact kind of
error that's invisible in a code review skim and only surfaces when you
actually compile — which is why this project runs `tsc`, `next lint`, and
`next build` before any zip ships, not just one of the three.

### Verified this phase

- `tsc --noEmit`: zero errors
- `next lint`: zero errors (two `react/no-unescaped-entities` violations
  fixed — literal `"` characters in JSX text)
- `next build`: **zero errors**, all 18 routes compile
  (`/dashboard/quick-replies` and the thread sidebar included)

## What's new in Phase 3

- **Messaging core**: `rooms` / `room_participants` / `messages` tables with a
  composite `(room_id, created_at)` index for pagination, non-recursive RLS
  via an `is_room_participant()` helper function (querying `room_participants`
  from inside its own RLS policy risks recursion — routing through a
  `SECURITY DEFINER` function is the standard-safe pattern), and a per-user
  send-rate limiter (30 messages / 10s) reusing the Phase 1 rate-limit
  infrastructure.
- **Realtime split**: Supabase Realtime (`postgres_changes`, RLS-respecting)
  carries actual message persistence and multi-tab/multi-device sync. Ably
  carries only ephemeral signals — presence (online/away/offline + last
  seen) and typing — deliberately kept off the database so they never
  pollute your message history or need cleanup jobs.
- **Ably token security**: `/api/realtime/ably-token` mints a capability-
  scoped token per request — subscribe-only on the shared presence channel,
  and publish+subscribe *only* on typing channels for rooms the requesting
  user is actually a participant in (computed server-side from
  `room_participants`, not trusted from the client). The full Ably API key
  never reaches the browser.
- **Read receipts**: `update_message_status` is forward-only
  (`sent → delivered → read`) and can only be called by the recipient, never
  the sender — enforced in the function body, not just in the UI.
- **Optimistic send**: messages appear instantly with a spinner via
  `useChatMessages`, reconciled against the real row once the insert
  confirms, with de-duplication against the Realtime echo of your own insert.

### Required before running Phase 3

```bash
npx supabase db push
```

Applies `supabase/migrations/0004_messaging_core.sql`. Also add `ABLY_API_KEY`
to `.env.local` — get it from the Ably dashboard under the app's API Keys tab
(the key needs publish, subscribe, and presence capabilities; the code in
`lib/ably/server.ts` never exposes it to the browser, only mints scoped
tokens from it).

### A real, upstream bug I found and worked around

`ably@2.26.0` and `2.27.0` (the two latest releases at the time of this
build) ship a **genuinely broken browser bundle** — both the default entry
and the modular (`ably/modular`) entry contain a `super(...args)` call
inside a nested `function` expression, which is invalid JavaScript outside a
class method body. It's not a bundler-configuration issue on this project's
side: Next.js's compiler correctly refuses to parse it. I bisected across
released versions and confirmed `2.24.0` is the last clean release before
the regression, and pinned `ably` to `2.24.0` exactly (no caret) in
`package.json` so a routine `npm install` doesn't silently reintroduce the
broken build. Worth checking Ably's changelog before bumping this dependency
in a later phase.

Also switched the client-side import from the default `ably` entry to the
`ably/modular` entry (`BaseRealtime` + `WebSocketTransport` + `FetchRequest`
+ `RealtimePresence` plugins) — this is Ably's own recommended path for
webpack/Next.js bundlers and keeps the client bundle smaller than the
default kitchen-sink build. The server-side token-minting client in
`lib/ably/server.ts` still uses the default `ably` import, which resolves to
the Node-optimized build via the package's `exports` map and isn't affected
by the browser-bundle bug.

## What's new in Phase 2

- **Theme engine**: CSS-variable-driven AMOLED Dark / Cyberpunk / Clean White
  themes (`app/globals.css`), a `ThemeProvider` + `useTheme()` hook
  (`components/theme/theme-provider.tsx`, `hooks/use-theme.ts`) that persists
  to `localStorage` and best-effort syncs to the user's profile, an
  anti-flash inline script in the root layout so the correct theme paints on
  the very first frame, and a Radix-based `ThemeSwapper` dropdown.
- **Real-time username validation**: `/api/auth/validate-username` checks
  format, a reserved-word list, and DB uniqueness — rate-limited
  independently of the signup limiter. `useUsernameAvailability()` debounces
  input by 300ms and cancels stale requests via `AbortController`. Step 4 of
  registration now shows a live spinner / green check / red X and disables
  submit until the name is confirmed available (the atomic uniqueness check
  in `claim_username` remains the final authority — this is UX, not the
  security boundary).
- **Profile system**: `/dashboard/profile` shows the locked username + email
  and lets the user edit their bio and avatar color via a Server Action
  (`app/dashboard/profile/actions.ts`) that calls the `update_profile_settings`
  Postgres function. That function is `SECURITY INVOKER`, and the migration
  also **revokes the blanket `UPDATE` grant on `profiles` and re-grants it
  column-by-column** (`bio`, `avatar_color`, `theme`, `status`,
  `last_seen_at` only) — so even a bug in the Server Action or the RPC can't
  become a path to overwriting `username`, `onboarding_step`, or any other
  locked field. This is on top of, not instead of, the existing RLS policy.

### Required before running Phase 2

Run the new migration:

```bash
npx supabase db push
```

This applies `supabase/migrations/0003_profile_settings.sql`.

### A dependency bug I found and fixed while building this

`@supabase/ssr` was pinned to `0.5.2` in Phase 1. That version imports its
types from a path (`@supabase/supabase-js/dist/module/lib/types`) that no
longer exists in current `@supabase/supabase-js` releases — the import
silently resolves to `any`, and every `.rpc()` and `.update()` call in the
codebase loses its type-checking as a result (you'd see errors like
`Argument of type '{...}' is not assignable to parameter of type 'never'`
scattered across otherwise-correct code). Fixed by bumping `@supabase/ssr`
to `^0.12.4`. Also bumped `next` from `14.2.21` to `14.2.35` — the former has
a disclosed security vulnerability. Both are reflected in `package.json`;
this project has been verified with a clean `tsc --noEmit`, a clean
`next lint`, and a successful `next build` (all 15 routes compile).

## Project structure

```
app/
  (auth)/register/page.tsx      Registration screen
  (auth)/login/page.tsx         Login screen
  api/auth/                     Route Handlers for each onboarding step
  api/profile/update-theme/     Theme sync endpoint
  api/realtime/ably-token/      Scoped Ably token minting
  api/notifications/            Push subscribe / unsubscribe / dispatch-message webhook
  api/cron/purge-expired-messages/  Fallback self-destruct cleanup (Vercel Cron / external scheduler)
  api/ai/respond/                Business Mode auto-reply dispatch webhook
  dashboard/layout.tsx          Establishes the Ably connection for /dashboard/*
  dashboard/page.tsx            Post-onboarding home
  dashboard/profile/            Profile view + edit screen (incl. AI Business Agent settings)
  dashboard/quick-replies/      Quick-reply shortcut management
  dashboard/chat/               Room list (stories tray, labels, filtering, new chat)
  dashboard/chat/[roomId]/      Individual chat window
  dashboard/stories/create/     Story creation portal
components/
  auth/                         Step components + flow container
  chat/                         ChatWindow, MessageBubble, MessageInput, TypingIndicator,
                                 PresenceDot, RoomListItem, RoomList, NewChatButton,
                                 MarkdownRenderer, MessageAttachment, ThreadSidebar,
                                 LabelPill, ManageLabelsButton, QuickReplyPopover,
                                 IncomingCallModal, VideoCallStage, CallControls,
                                 ReactionPicker, PollCard, PollComposerDialog,
                                 MediaLightbox, ReadReceiptModal, ForwardDialog,
                                 VoiceMessagePlayer, VoiceRecorderButton
  dashboard/                    StoriesTray, StoriesViewer, StoryComposer, UnreadBadgeUpdater
  notifications/                NotificationToggle (push subscribe UI)
  quick-replies/                QuickReplyManager (add/delete shortcuts)
  profile/                      Avatar, profile form, AiBusinessModeForm
  realtime/                     AblyProvider (connection lifecycle + presence)
  theme/                        ThemeProvider, ThemeSwapper, ThemeSync
  ui/                           Button, Input, Label, DropdownMenu, Sheet primitives
  pwa-registry.tsx              Deferred service worker registration
context/
  calling-context.tsx           Global call state machine + Ably signaling orchestration
hooks/
  use-theme.ts                  Theme read/write hook
  use-username-availability.ts  Debounced real-time username check
  use-chat-messages.ts          Paginated top-level history + live subscription + optimistic
                                 send + offline outbox integration
  use-thread-messages.ts        Paginated + live reply stream for one thread
  use-typing-indicator.ts       Throttled publish + 1500ms auto-clear
  use-presence.ts               Live online/away/offline map
  use-quick-replies.ts          Fetch + filter shortcuts for the composer popover
  use-labels.ts                 Fetch/create/delete this user's labels
  use-room-labels.ts            Fetch + optimistic toggle of room↔label tags
  use-attachment-upload.ts      Compress + upload a composer attachment
  use-stories.ts                Fetch/group active stories + Realtime updates
  use-network-status.ts         Online/offline detection + offline outbox with backoff retry
  use-push-subscription.ts      Browser PushSubscription lifecycle
  use-webrtc-call.ts            RTCPeerConnection mechanics: offer/answer/ICE/screen-share swap
  use-secret-chat.ts            Per-session ECDH handshake + encrypt/decrypt binding
  use-room-settings.ts          Mute/pin/archive fetch + optimistic toggle
  use-message-reactions.ts      Per-room reaction fetch + realtime + toggle
  use-viewport-width.ts         Shared resize listener for dynamic timestamps
  use-polls.ts                  Poll + vote data fetch, realtime sync, create/vote
  use-block-user.ts             Block list fetch + block/unblock
  use-forward-message.ts        Destination room list + safeguarded forward
  use-voice-recorder.ts         Opus recording + live waveform sampling
  use-unread-badge.ts           Cross-room unread count → document.title
lib/
  supabase/                     Browser / server / admin Supabase clients
  ably/                         Server REST client (token minting only)
  push/                         Server-side VAPID-configured Web Push sender
  ai/                           Server-only OpenAI/Groq Chat Completions client
  geolocation.ts                Server-only IP → country resolution
  registration-token.ts         Signed pre-session token
  reserved-usernames.ts         Reserved word list (mirrors SQL)
  themes.ts                     Theme constants + metadata
  chat-types.ts                 Shared chat/realtime/media/story/poll types
  call-types.ts                 Shared calling/signaling types
  webrtc-config.ts              STUN/TURN ICE server configuration
  crypto-e2ee.ts                Browser-native ECDH + AES-GCM (window.crypto.subtle only)
  media-compressor.ts           Canvas-based image resize + WebP re-encode
  tab-sync.ts                   BroadcastChannel cross-tab coordination
  export-conversation.ts        Markdown transcript builder + download trigger
  validations.ts                Zod schemas shared client + server
public/
  sw.js                         Hand-written service worker
  offline.html                  Offline navigation fallback shell
  manifest.webmanifest          PWA manifest
  icons/                        Full generated icon set (72–512px + maskable + badge)
  sounds/ringtone.wav            Synthesized incoming-call ringtone
vercel.json                     Optional Vercel Cron config for self-destruct cleanup
supabase/migrations/            SQL schema + RLS + rate limiting + profile settings +
                                 messaging + rich messaging + media & stories + push notifications +
                                 E2EE & self-destruct + AI Business Mode + room settings/reactions +
                                 polls & blocking + forwarding
```
