"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ChatMessage } from "@/lib/chat-types";

export interface ForwardDestination {
  roomId: string;
  username: string;
  avatarColor: string;
}

export function useForwardMessage(selfUserId: string, excludeRoomId: string) {
  const supabase = createClient();
  const [destinations, setDestinations] = useState<ForwardDestination[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data: ownRooms } = await supabase
        .from("room_participants")
        .select("room_id")
        .eq("user_id", selfUserId);

      const roomIds = (ownRooms ?? []).map((r) => r.room_id).filter((id) => id !== excludeRoomId);
      if (cancelled || roomIds.length === 0) {
        if (!cancelled) setIsLoading(false);
        return;
      }

      const { data: otherParticipants } = await supabase
        .from("room_participants")
        .select("room_id, profiles(username, avatar_color)")
        .in("room_id", roomIds)
        .neq("user_id", selfUserId);

      if (cancelled) return;

      setDestinations(
        (otherParticipants ?? [])
          .filter((row) => row.profiles)
          .map((row) => {
            const profile = row.profiles as unknown as { username: string; avatar_color: string };
            return { roomId: row.room_id, username: profile.username, avatarColor: profile.avatar_color };
          })
      );
      setIsLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [selfUserId, excludeRoomId, supabase]);

  /**
   * Context safeguards: encrypted (Secret Chat) messages and polls
   * are never forwardable. Encrypted content is unreadable outside
   * the session that produced it — forwarding the ciphertext would
   * just paste an undecryptable blob into a room with a different (or
   * no) session key. Polls are tied to their originating room via a
   * foreign key and a vote ledger scoped to that room; "forwarding" a
   * poll would need to create a whole new poll, which is a distinct
   * feature (recreating a poll), not a forward of the same one.
   */
  const canForward = useCallback((message: ChatMessage): boolean => {
    return !message.isEncrypted && !message.pollId && !message.isOptimistic;
  }, []);

  const forwardMessage = useCallback(
    async (message: ChatMessage, destinationRoomIds: string[]): Promise<number> => {
      if (!canForward(message)) return 0;

      const rows = destinationRoomIds.map((roomId) => ({
        room_id: roomId,
        sender_id: selfUserId,
        content: message.content,
        media_meta: message.media
          ? {
              url: message.media.url,
              type: message.media.type,
              size: message.media.size,
              width: message.media.width,
              height: message.media.height,
              waveform: message.media.waveform,
              duration_seconds: message.media.durationSeconds,
            }
          : null,
        is_forwarded: true,
      }));

      const { data, error } = await supabase.from("messages").insert(rows).select("id");
      if (error) return 0;
      return data?.length ?? 0;
    },
    [selfUserId, supabase, canForward]
  );

  return { destinations, isLoading, canForward, forwardMessage };
}
