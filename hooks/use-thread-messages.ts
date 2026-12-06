"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ChatMessage, MessageMedia } from "@/lib/chat-types";
import type { Database } from "@/types/database.types";

type MessageRow = Database["public"]["Tables"]["messages"]["Row"];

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

interface UseThreadMessagesResult {
  replies: ChatMessage[];
  isLoading: boolean;
  sendReply: (content: string, media?: MessageMedia) => Promise<void>;
}

export function useThreadMessages(
  roomId: string,
  parentMessageId: string,
  selfUserId: string
): UseThreadMessagesResult {
  const supabase = createClient();
  const [replies, setReplies] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setReplies([]);

    async function loadReplies() {
      const { data, error } = await supabase
        .from("messages")
        .select("*")
        .eq("parent_id", parentMessageId)
        .order("created_at", { ascending: true });

      if (cancelled) return;
      if (!error && data) {
        setReplies(data.map(rowToChatMessage));
      }
      setIsLoading(false);
    }

    void loadReplies();

    return () => {
      cancelled = true;
    };
  }, [parentMessageId, supabase]);

  useEffect(() => {
    const channel = supabase
      .channel(`thread:${parentMessageId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `parent_id=eq.${parentMessageId}`,
        },
        (payload) => {
          const incoming = rowToChatMessage(payload.new as MessageRow);
          setReplies((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            const optimisticIndex = prev.findIndex(
              (m) => m.isOptimistic && m.senderId === incoming.senderId && m.content === incoming.content
            );
            if (optimisticIndex !== -1) {
              const next = [...prev];
              next[optimisticIndex] = incoming;
              return next;
            }
            return [...prev, incoming];
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [parentMessageId, supabase]);

  const sendReply = useCallback(
    async (content: string, media?: MessageMedia) => {
      const trimmed = content.trim();
      if (!trimmed && !media) return;

      const optimisticId = `optimistic-${crypto.randomUUID()}`;
      const optimisticMessage: ChatMessage = {
        id: optimisticId,
        roomId,
        senderId: selfUserId,
        content: trimmed,
        status: "sent",
        createdAt: new Date().toISOString(),
        parentId: parentMessageId,
        media: media ?? null,
        isEncrypted: false,
        iv: null,
        selfDestructSeconds: null,
        expiresAt: null,
        isAiGenerated: false,
        pollId: null,
        isForwarded: false,
        optimisticId,
        isOptimistic: true,
      };

      setReplies((prev) => [...prev, optimisticMessage]);

      const { data, error } = await supabase
        .from("messages")
        .insert({
          room_id: roomId,
          sender_id: selfUserId,
          content: trimmed,
          parent_id: parentMessageId,
          media_meta: media
            ? { url: media.url, type: media.type, size: media.size, width: media.width, height: media.height }
            : null,
        })
        .select()
        .single();

      if (error || !data) {
        setReplies((prev) =>
          prev.map((m) =>
            m.id === optimisticId ? { ...m, isOptimistic: false, failedToSend: true } : m
          )
        );
        return;
      }

      const confirmed = rowToChatMessage(data);
      setReplies((prev) => {
        const next = prev.map((m) => (m.id === optimisticId ? confirmed : m));
        const seen = new Set<string>();
        return next.filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
      });
    },
    [roomId, parentMessageId, selfUserId, supabase]
  );

  return { replies, isLoading, sendReply };
}
