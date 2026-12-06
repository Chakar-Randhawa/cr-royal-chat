"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { InboundMessage } from "ably";
import { createClient } from "@/lib/supabase/client";
import {
  MESSAGE_PAGE_SIZE,
  typingChannelName,
  type ChatMessage,
  type MessageExpiringPayload,
  type MessageMedia,
  type MessageStatus,
} from "@/lib/chat-types";
import { broadcastTabSync } from "@/lib/tab-sync";
import { useAblyClient } from "@/components/realtime/ably-provider";
import {
  useNetworkStatus,
  registerRoomDispatcher,
  type EnqueueOptions,
  type QueuedMessage,
} from "@/hooks/use-network-status";
import type { Database } from "@/types/database.types";

type MessageRow = Database["public"]["Tables"]["messages"]["Row"];
type SupabaseClient = ReturnType<typeof createClient>;

function rowToChatMessage(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    roomId: row.room_id,
    senderId: row.sender_id,
    content: row.content,
    status: row.read_status,
    createdAt: row.created_at,
    parentId: row.parent_id,
    media: row.media_meta
      ? {
          url: row.media_meta.url,
          type: row.media_meta.type,
          size: row.media_meta.size,
          width: typeof row.media_meta.width === "number" ? row.media_meta.width : undefined,
          height: typeof row.media_meta.height === "number" ? row.media_meta.height : undefined,
          waveform: Array.isArray(row.media_meta.waveform) ? (row.media_meta.waveform as number[]) : undefined,
          durationSeconds:
            typeof row.media_meta.duration_seconds === "number" ? row.media_meta.duration_seconds : undefined,
        }
      : null,
    isEncrypted: row.is_encrypted,
    iv: row.iv,
    selfDestructSeconds: row.self_destruct_seconds,
    expiresAt: row.expires_at,
    isAiGenerated: row.is_ai_generated,
    pollId: row.poll_id,
    isForwarded: row.is_forwarded,
  };
}

/** Fetches reply counts for a batch of top-level message ids in one
 * query (grouped client-side — Supabase's JS client doesn't expose
 * GROUP BY directly, and this list is small: one page of messages). */
async function fetchReplyCounts(
  supabase: SupabaseClient,
  messageIds: string[]
): Promise<Record<string, number>> {
  if (messageIds.length === 0) return {};

  const { data, error } = await supabase
    .from("messages")
    .select("parent_id")
    .in("parent_id", messageIds);

  if (error || !data) return {};

  const counts: Record<string, number> = {};
  for (const row of data) {
    if (!row.parent_id) continue;
    counts[row.parent_id] = (counts[row.parent_id] ?? 0) + 1;
  }
  return counts;
}

export interface SendMessageOptions {
  media?: MessageMedia;
  encrypted?: { ciphertext: string; iv: string };
  selfDestructSeconds?: number;
  pollId?: string;
}

interface UseChatMessagesResult {
  messages: ChatMessage[];
  isLoadingInitial: boolean;
  isLoadingOlder: boolean;
  hasMore: boolean;
  isOnline: boolean;
  loadOlder: () => Promise<void>;
  sendMessage: (content: string, options?: SendMessageOptions) => Promise<void>;
  markDelivered: () => Promise<void>;
  markRead: () => Promise<void>;
  setDecryptedContent: (messageId: string, plaintext: string | null) => void;
}

export function useChatMessages(roomId: string, selfUserId: string): UseChatMessagesResult {
  const supabase = createClient();
  const { isOnline, queueMessage } = useNetworkStatus();
  const { client: ablyClient } = useAblyClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const oldestCursorRef = useRef<string | null>(null);
  const expiryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  function scheduleLocalExpiry(messageId: string, expiresAtIso: string) {
    const timers = expiryTimersRef.current;
    const existing = timers.get(messageId);
    if (existing) clearTimeout(existing);

    const delay = new Date(expiresAtIso).getTime() - Date.now();
    const timer = setTimeout(
      () => {
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
        timers.delete(messageId);
      },
      Math.max(0, delay)
    );
    timers.set(messageId, timer);
  }

  // Initial load — top-level messages only; thread replies are loaded
  // separately by useThreadMessages when a thread is opened.
  useEffect(() => {
    let cancelled = false;
    setIsLoadingInitial(true);
    setMessages([]);
    setHasMore(true);
    oldestCursorRef.current = null;

    async function loadInitial() {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("room_id", roomId)
        .is("parent_id", null)
        .order("created_at", { ascending: false })
        .limit(MESSAGE_PAGE_SIZE);

      if (cancelled) return;

      if (error || !data) {
        setIsLoadingInitial(false);
        return;
      }

      const ordered = [...data].reverse().map(rowToChatMessage);
      const counts = await fetchReplyCounts(supabase, ordered.map((m) => m.id));
      if (cancelled) return;

      const withCounts = ordered.map((m) => ({ ...m, replyCount: counts[m.id] ?? 0 }));
      setMessages(withCounts);

      // RLS already hides fully-expired rows, but a message can be
      // *armed* (expires_at set, in the future) and still show up in
      // this initial page — pick up its countdown immediately rather
      // than waiting for a live UPDATE that may never come if it was
      // armed before this tab connected.
      for (const m of withCounts) {
        if (m.expiresAt) scheduleLocalExpiry(m.id, m.expiresAt);
      }

      oldestCursorRef.current = data.length > 0 ? data[data.length - 1]!.created_at : null;
      setHasMore(data.length === MESSAGE_PAGE_SIZE);
      setIsLoadingInitial(false);
    }

    void loadInitial();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Clear all pending expiry timers on unmount/room change.
  useEffect(() => {
    const timers = expiryTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, [roomId]);

  // Live subscription: new top-level messages, status/expiry updates,
  // reply-count increments, and physical deletion once the cleanup
  // sweep (or RLS becoming false) removes an expired row.
  useEffect(() => {
    const channel = supabase
      .channel(`messages:room:${roomId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `room_id=eq.${roomId}` },
        (payload) => {
          const incoming = rowToChatMessage(payload.new as MessageRow);

          if (incoming.parentId) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === incoming.parentId ? { ...m, replyCount: (m.replyCount ?? 0) + 1 } : m
              )
            );
            return;
          }

          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            const optimisticIndex = prev.findIndex(
              (m) => m.isOptimistic && m.senderId === incoming.senderId && m.content === incoming.content
            );
            if (optimisticIndex !== -1) {
              const next = [...prev];
              // Preserve the sender's own already-decrypted plaintext
              // (they typed it — no need to wait on the async
              // decrypt round trip they'd otherwise redo on their
              // own echoed message).
              next[optimisticIndex] = {
                ...incoming,
                replyCount: 0,
                decryptedContent: prev[optimisticIndex]?.decryptedContent,
              };
              return next;
            }
            return [...prev, { ...incoming, replyCount: 0 }];
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "messages", filter: `room_id=eq.${roomId}` },
        (payload) => {
          const updated = payload.new as MessageRow;
          // Merge rather than replace — preserves locally-tracked
          // fields (replyCount, decryptedContent) that don't exist on
          // the DB row.
          setMessages((prev) =>
            prev.map((m) =>
              m.id === updated.id
                ? { ...m, status: updated.read_status, expiresAt: updated.expires_at }
                : m
            )
          );
          if (updated.expires_at) {
            scheduleLocalExpiry(updated.id, updated.expires_at);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "messages", filter: `room_id=eq.${roomId}` },
        (payload) => {
          const deletedId = (payload.old as Partial<MessageRow>).id;
          if (!deletedId) return;
          setMessages((prev) => prev.filter((m) => m.id !== deletedId));
          const timer = expiryTimersRef.current.get(deletedId);
          if (timer) {
            clearTimeout(timer);
            expiryTimersRef.current.delete(deletedId);
          }
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Cross-client instant sync for self-destruct countdowns: rides the
  // room's typing channel (already-granted capability) so every open
  // tab — sender's and recipient's alike — starts the same countdown
  // the moment the message is read, without waiting for the Postgres
  // Realtime UPDATE event to round-trip.
  useEffect(() => {
    if (!ablyClient) return;
    const channel = ablyClient.channels.get(typingChannelName(roomId));

    function handleExpiring(message: InboundMessage) {
      const { messageId, expiresAt } = message.data as MessageExpiringPayload;
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, expiresAt } : m))
      );
      scheduleLocalExpiry(messageId, expiresAt);
    }

    channel.subscribe("message-expiring", handleExpiring);
    return () => {
      channel.unsubscribe("message-expiring", handleExpiring);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ablyClient, roomId]);

  // Offline outbox dispatcher: while this room's ChatWindow is
  // mounted, it's the one responsible for actually retrying any
  // queued sends for this room — on reconnect, on registration (in
  // case messages were queued before this mount), and via the
  // exponential-backoff timers use-network-status.ts owns internally.
  useEffect(() => {
    async function dispatch(item: QueuedMessage): Promise<boolean> {
      const { data, error } = await supabase
        .from("messages")
        .insert({
          room_id: item.roomId,
          sender_id: selfUserId,
          content: item.encrypted ? item.encrypted.ciphertext : item.content,
          parent_id: null,
          is_encrypted: Boolean(item.encrypted),
          iv: item.encrypted?.iv ?? null,
          self_destruct_seconds: item.selfDestructSeconds ?? null,
          media_meta: item.media
            ? {
                url: item.media.url,
                type: item.media.type,
                size: item.media.size,
                width: item.media.width,
                height: item.media.height,
              }
            : null,
        })
        .select()
        .single();

      if (error || !data) return false;

      const confirmed = { ...rowToChatMessage(data), replyCount: 0 };
      setMessages((prev) => {
        const next = prev.map((m) =>
          m.queueId === item.queueId
            ? { ...confirmed, decryptedContent: m.decryptedContent }
            : m
        );
        const seen = new Set<string>();
        return next.filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
      });
      return true;
    }

    function handleGiveUp(item: QueuedMessage) {
      setMessages((prev) =>
        prev.map((m) =>
          m.queueId === item.queueId
            ? { ...m, isOptimistic: false, isQueuedOffline: false, failedToSend: true }
            : m
        )
      );
    }

    return registerRoomDispatcher(roomId, dispatch, handleGiveUp);
  }, [roomId, selfUserId, supabase]);

  const loadOlder = useCallback(async () => {
    if (!hasMore || isLoadingOlder || !oldestCursorRef.current) return;
    setIsLoadingOlder(true);

    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("room_id", roomId)
      .is("parent_id", null)
      .lt("created_at", oldestCursorRef.current)
      .order("created_at", { ascending: false })
      .limit(MESSAGE_PAGE_SIZE);

    if (!error && data) {
      const olderBatch = [...data].reverse().map(rowToChatMessage);
      const counts = await fetchReplyCounts(supabase, olderBatch.map((m) => m.id));
      const withCounts = olderBatch.map((m) => ({ ...m, replyCount: counts[m.id] ?? 0 }));
      setMessages((prev) => [...withCounts, ...prev]);
      for (const m of withCounts) {
        if (m.expiresAt) scheduleLocalExpiry(m.id, m.expiresAt);
      }
      oldestCursorRef.current = data.length > 0 ? data[data.length - 1]!.created_at : oldestCursorRef.current;
      setHasMore(data.length === MESSAGE_PAGE_SIZE);
    }

    setIsLoadingOlder(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, isLoadingOlder, roomId, supabase]);

  const sendMessage = useCallback(
    async (content: string, options?: SendMessageOptions) => {
      const trimmed = content.trim();
      const { media, encrypted, selfDestructSeconds, pollId } = options ?? {};
      if (!trimmed && !media && !pollId) return;

      const optimisticId = `optimistic-${crypto.randomUUID()}`;
      const storedContent = encrypted ? encrypted.ciphertext : trimmed;
      const enqueueOptions: EnqueueOptions = { media, encrypted, selfDestructSeconds };

      // Offline at send time: skip the network attempt entirely and go
      // straight to the outbox — queueMessage below immediately tries
      // a dispatch anyway if a registered dispatcher exists and the
      // browser is online, so this only actually queues when needed.
      // (Polls are not queued offline — creating one already requires
      // a round trip to insert the poll row itself before this is
      // even called, so there's nothing meaningful to queue here.)
      if (typeof navigator !== "undefined" && !navigator.onLine && !pollId) {
        const queued = queueMessage(roomId, storedContent, enqueueOptions);
        const queuedMessage: ChatMessage = {
          id: optimisticId,
          roomId,
          senderId: selfUserId,
          content: storedContent,
          decryptedContent: encrypted ? trimmed : undefined,
          status: "sent",
          createdAt: new Date().toISOString(),
          parentId: null,
          media: media ?? null,
          isEncrypted: Boolean(encrypted),
          iv: encrypted?.iv ?? null,
          selfDestructSeconds: selfDestructSeconds ?? null,
          expiresAt: null,
          isAiGenerated: false,
          pollId: null,
          isForwarded: false,
          replyCount: 0,
          optimisticId,
          isOptimistic: true,
          isQueuedOffline: true,
          queueId: queued.queueId,
        };
        setMessages((prev) => [...prev, queuedMessage]);
        return;
      }

      const optimisticMessage: ChatMessage = {
        id: optimisticId,
        roomId,
        senderId: selfUserId,
        content: storedContent,
        decryptedContent: encrypted ? trimmed : undefined,
        status: "sent",
        createdAt: new Date().toISOString(),
        parentId: null,
        media: media ?? null,
        isEncrypted: Boolean(encrypted),
        iv: encrypted?.iv ?? null,
        selfDestructSeconds: selfDestructSeconds ?? null,
        expiresAt: null,
        isAiGenerated: false,
        pollId: pollId ?? null,
        isForwarded: false,
        replyCount: 0,
        optimisticId,
        isOptimistic: true,
      };

      setMessages((prev) => [...prev, optimisticMessage]);

      const { data, error } = await supabase
        .from("messages")
        .insert({
          room_id: roomId,
          sender_id: selfUserId,
          content: storedContent,
          parent_id: null,
          is_encrypted: Boolean(encrypted),
          iv: encrypted?.iv ?? null,
          self_destruct_seconds: selfDestructSeconds ?? null,
          poll_id: pollId ?? null,
          media_meta: media
            ? { url: media.url, type: media.type, size: media.size, width: media.width, height: media.height }
            : null,
        })
        .select()
        .single();

      if (error || !data) {
        // A network hiccup while navigator.onLine was (incorrectly, or
        // momentarily) true — hand off to the same outbox offline sends
        // use, rather than marking this permanently failed. The outbox
        // gives up after MAX_ATTEMPTS and flips isQueuedOffline to
        // failedToSend at that point (see the dispatcher registration
        // effect above).
        const queued = queueMessage(roomId, storedContent, enqueueOptions);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === optimisticId
              ? { ...m, isOptimistic: false, isQueuedOffline: true, queueId: queued.queueId }
              : m
          )
        );
        return;
      }

      const confirmed = { ...rowToChatMessage(data), replyCount: 0, decryptedContent: encrypted ? trimmed : undefined };
      setMessages((prev) => {
        const next = prev.map((m) => (m.id === optimisticId ? confirmed : m));
        const seen = new Set<string>();
        return next.filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
      });
    },
    [roomId, selfUserId, supabase, queueMessage]
  );

  const setStatusLocally = useCallback((status: MessageStatus) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.senderId !== selfUserId && !m.isOptimistic ? { ...m, status } : m
      )
    );
  }, [selfUserId]);

  const markDelivered = useCallback(async () => {
    const { error } = await supabase.rpc("update_message_status", {
      p_room_id: roomId,
      p_status: "delivered",
    });
    if (!error) setStatusLocally("delivered");
  }, [roomId, supabase, setStatusLocally]);

  const markRead = useCallback(async () => {
    const { error } = await supabase.rpc("update_message_status", {
      p_room_id: roomId,
      p_status: "read",
    });
    if (error) return;

    setStatusLocally("read");
    broadcastTabSync({ type: "room-read", roomId });

    // The RPC just armed expires_at (server-side, using the DB's own
    // now()) for any unread self-destruct messages in this room. This
    // client doesn't know the server's exact now() at that instant, so
    // it approximates using its own clock — fine for the *countdown
    // UI's* timing, since the actual authoritative expiry that RLS and
    // the cleanup sweep enforce already happened server-side with the
    // real timestamp. Broadcasting here just makes every open tab's
    // countdown start together instead of drifting by however long
    // each tab's own Postgres Realtime UPDATE event takes to arrive.
    setMessages((prev) => {
      const armed: { id: string; expiresAt: string }[] = [];

      const next = prev.map((m) => {
        if (
          m.senderId !== selfUserId &&
          !m.isOptimistic &&
          m.selfDestructSeconds &&
          !m.expiresAt
        ) {
          const expiresAt = new Date(Date.now() + m.selfDestructSeconds * 1000).toISOString();
          armed.push({ id: m.id, expiresAt });
          return { ...m, expiresAt };
        }
        return m;
      });

      for (const { id, expiresAt } of armed) {
        scheduleLocalExpiry(id, expiresAt);
        if (ablyClient) {
          const channel = ablyClient.channels.get(typingChannelName(roomId));
          const payload: MessageExpiringPayload = { messageId: id, expiresAt };
          void channel.publish("message-expiring", payload);
        }
      }

      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, supabase, setStatusLocally, selfUserId, ablyClient]);

  const setDecryptedContent = useCallback((messageId: string, plaintext: string | null) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId
          ? { ...m, decryptedContent: plaintext ?? undefined, decryptionFailed: plaintext === null }
          : m
      )
    );
  }, []);

  return {
    messages,
    isLoadingInitial,
    isLoadingOlder,
    hasMore,
    isOnline,
    loadOlder,
    sendMessage,
    markDelivered,
    markRead,
    setDecryptedContent,
  };
}
