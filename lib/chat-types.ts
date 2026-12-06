export const PRESENCE_CHANNEL = "presence:global";

export function typingChannelName(roomId: string): string {
  return `typing:${roomId}`;
}

export type PresenceStatus = "online" | "away" | "offline";

export interface PresenceData {
  status: PresenceStatus;
  lastSeenAt: string;
}

export type MessageStatus = "sent" | "delivered" | "read";

export interface MessageMedia {
  url: string;
  type: string;
  size: number;
  width?: number;
  height?: number;
  blurHashStub?: string;
  waveform?: number[];
  durationSeconds?: number;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  content: string;
  status: MessageStatus;
  createdAt: string;
  parentId: string | null;
  media: MessageMedia | null;
  /** Count of replies in this message's thread — only populated for
   * top-level messages, undefined means "not yet counted", 0 means
   * "counted and empty". */
  replyCount?: number;
  /** Present only for messages this client created before the insert
   * round-trip confirmed — lets the UI render an optimistic bubble
   * with a "sending" spinner, then reconcile once the real row
   * arrives over Realtime. */
  optimisticId?: string;
  isOptimistic?: boolean;
  failedToSend?: boolean;
  /** Set while this message is sitting in the offline outbox, waiting
   * for a network reconnect or a retry backoff window to elapse. */
  isQueuedOffline?: boolean;
  queueId?: string;
  /** Secret Chat (E2EE) fields. `content` holds base64 ciphertext and
   * `iv` the base64 initialization vector when isEncrypted is true —
   * decryptedContent is filled in client-side once the shared session
   * key successfully decrypts it (see hooks/use-secret-chat.ts). A
   * message that fails to decrypt (wrong/missing session key) keeps
   * decryptedContent undefined and the UI shows a locked placeholder
   * rather than raw ciphertext or a crash. */
  isEncrypted: boolean;
  iv: string | null;
  decryptedContent?: string;
  decryptionFailed?: boolean;
  /** Self-destruct: null means the message never expires. A positive
   * value is the countdown length in seconds, armed only once the
   * recipient actually reads the message (see the DB function
   * update_message_status) — expiresAt stays null until then. */
  selfDestructSeconds: number | null;
  expiresAt: string | null;
  isAiGenerated: boolean;
  pollId: string | null;
  isForwarded: boolean;
}

export interface StoryItem {
  id: string;
  userId: string;
  mediaUrl: string;
  caption: string | null;
  mimeType: string;
  createdAt: string;
  expiresAt: string;
}

export interface StoryGroup {
  userId: string;
  username: string;
  avatarColor: string;
  stories: StoryItem[];
  hasUnseen: boolean;
}

export const STORY_DURATION_MS = 5000;
export const STORY_MAX_CAPTION_LENGTH = 200;

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15MB pre-compression cap
export const IMAGE_COMPRESSION_MAX_DIMENSION = 1600;
export const IMAGE_COMPRESSION_QUALITY = 0.82;

export interface TypingEventPayload {
  userId: string;
  username: string;
}

export const TYPING_AUTO_CLEAR_MS = 1500;
export const TYPING_PUBLISH_THROTTLE_MS = 1200;
export const MESSAGE_PAGE_SIZE = 50;

// ---------------------------------------------------------------------
// Secret Chat (E2EE) key exchange + self-destruct broadcast events.
// Both ride the existing per-room typing channel (typingChannelName)
// rather than a new Ably channel — the capability grant a user
// already holds for typing indicators covers these too, so no
// additional token-scoping is needed.
// ---------------------------------------------------------------------
export interface SecretKeyAnnouncePayload {
  senderId: string;
  publicKey: string; // base64 SPKI
}

export interface MessageExpiringPayload {
  messageId: string;
  expiresAt: string;
}

export const SELF_DESTRUCT_OPTIONS_SECONDS = [10, 60, 3600, 86_400, 604_800] as const;
export type SelfDestructSeconds = (typeof SELF_DESTRUCT_OPTIONS_SECONDS)[number];

export const MAX_POLL_OPTIONS = 5;
export const MIN_POLL_OPTIONS = 2;

export const MAX_VOICE_NOTE_SECONDS = 300; // 5 minutes
export const VOICE_WAVEFORM_SAMPLE_COUNT = 40;
