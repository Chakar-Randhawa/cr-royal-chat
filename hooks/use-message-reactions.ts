"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export const ALLOWED_REACTION_EMOJI = ["👍", "❤️", "😂", "😮", "😢", "🙏"] as const;
export type ReactionEmoji = (typeof ALLOWED_REACTION_EMOJI)[number];

export interface ReactionSummary {
  emoji: string;
  count: number;
  reactedBySelf: boolean;
}

type ReactionsByMessage = Record<string, { userId: string; emoji: string }[]>;

function summarize(
  raw: { userId: string; emoji: string }[] | undefined,
  selfUserId: string
): ReactionSummary[] {
  if (!raw || raw.length === 0) return [];
  const counts = new Map<string, { count: number; reactedBySelf: boolean }>();
  for (const r of raw) {
    const entry = counts.get(r.emoji) ?? { count: 0, reactedBySelf: false };
    entry.count += 1;
    if (r.userId === selfUserId) entry.reactedBySelf = true;
    counts.set(r.emoji, entry);
  }
  return Array.from(counts.entries()).map(([emoji, v]) => ({ emoji, ...v }));
}

export function useMessageReactions(roomId: string, selfUserId: string) {
  const supabase = createClient();
  const [reactionsByMessage, setReactionsByMessage] = useState<ReactionsByMessage>({});

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data, error } = await supabase
        .from("message_reactions")
        .select("message_id, user_id, emoji")
        .eq("room_id", roomId);

      if (cancelled || error || !data) return;

      const grouped: ReactionsByMessage = {};
      for (const row of data) {
        grouped[row.message_id] = [...(grouped[row.message_id] ?? []), { userId: row.user_id, emoji: row.emoji }];
      }
      setReactionsByMessage(grouped);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [roomId, supabase]);

  useEffect(() => {
    const channel = supabase
      .channel(`reactions:room:${roomId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "message_reactions", filter: `room_id=eq.${roomId}` },
        (payload) => {
          setReactionsByMessage((prev) => {
            const next = { ...prev };

            if (payload.eventType === "DELETE") {
              const old = payload.old as { message_id: string; user_id: string };
              next[old.message_id] = (next[old.message_id] ?? []).filter((r) => r.userId !== old.user_id);
              return next;
            }

            const row = payload.new as { message_id: string; user_id: string; emoji: string };
            const existing = (next[row.message_id] ?? []).filter((r) => r.userId !== row.user_id);
            next[row.message_id] = [...existing, { userId: row.user_id, emoji: row.emoji }];
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [roomId, supabase]);

  const getReactions = useCallback(
    (messageId: string): ReactionSummary[] => summarize(reactionsByMessage[messageId], selfUserId),
    [reactionsByMessage, selfUserId]
  );

  const toggleReaction = useCallback(
    async (messageId: string, emoji: ReactionEmoji) => {
      const existing = (reactionsByMessage[messageId] ?? []).find((r) => r.userId === selfUserId);

      if (existing && existing.emoji === emoji) {
        // Same emoji tapped again — remove it.
        await supabase.from("message_reactions").delete().eq("message_id", messageId).eq("user_id", selfUserId);
        return;
      }

      // Either no reaction yet, or switching to a different emoji —
      // upsert replaces in place thanks to the unique(message_id, user_id)
      // constraint.
      await supabase.from("message_reactions").upsert(
        { message_id: messageId, room_id: roomId, user_id: selfUserId, emoji },
        { onConflict: "message_id,user_id" }
      );
    },
    [reactionsByMessage, selfUserId, roomId, supabase]
  );

  return { getReactions, toggleReaction };
}
