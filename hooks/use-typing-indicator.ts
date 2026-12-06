"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { InboundMessage } from "ably";
import { useAblyClient } from "@/components/realtime/ably-provider";
import {
  TYPING_AUTO_CLEAR_MS,
  TYPING_PUBLISH_THROTTLE_MS,
  typingChannelName,
  type TypingEventPayload,
} from "@/lib/chat-types";

interface UseTypingIndicatorResult {
  /** Usernames of other participants currently typing in this room. */
  typingUsernames: string[];
  /** Call on every input change — internally throttled and debounced. */
  notifyTyping: () => void;
}

export function useTypingIndicator(
  roomId: string,
  selfUserId: string,
  selfUsername: string
): UseTypingIndicatorResult {
  const { client } = useAblyClient();
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const clearTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastPublishRef = useRef(0);

  useEffect(() => {
    if (!client) return;

    const channel = client.channels.get(typingChannelName(roomId));

    function handleTyping(message: InboundMessage) {
      const { userId, username } = message.data as TypingEventPayload;
      if (userId === selfUserId) return;

      setTypingUsers((prev) => ({ ...prev, [userId]: username }));

      const existingTimer = clearTimersRef.current[userId];
      if (existingTimer) clearTimeout(existingTimer);

      clearTimersRef.current[userId] = setTimeout(() => {
        setTypingUsers((prev) => {
          const next = { ...prev };
          delete next[userId];
          return next;
        });
        delete clearTimersRef.current[userId];
      }, TYPING_AUTO_CLEAR_MS);
    }

    channel.subscribe("typing", handleTyping);

    return () => {
      channel.unsubscribe("typing", handleTyping);
      Object.values(clearTimersRef.current).forEach(clearTimeout);
      clearTimersRef.current = {};
      setTypingUsers({});
    };
  }, [client, roomId, selfUserId]);

  const notifyTyping = useCallback(() => {
    if (!client) return;

    const now = Date.now();
    if (now - lastPublishRef.current < TYPING_PUBLISH_THROTTLE_MS) return;
    lastPublishRef.current = now;

    const channel = client.channels.get(typingChannelName(roomId));
    const payload: TypingEventPayload = { userId: selfUserId, username: selfUsername };
    void channel.publish("typing", payload);
  }, [client, roomId, selfUserId, selfUsername]);

  return { typingUsernames: Object.values(typingUsers), notifyTyping };
}
