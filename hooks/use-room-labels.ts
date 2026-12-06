"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function useRoomLabels(selfUserId: string) {
  const [roomLabels, setRoomLabels] = useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const supabase = createClient();

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data, error } = await supabase
        .from("room_labels")
        .select("room_id, label_id")
        .eq("user_id", selfUserId);

      if (cancelled) return;
      if (!error && data) {
        const map: Record<string, string[]> = {};
        for (const row of data) {
          map[row.room_id] = [...(map[row.room_id] ?? []), row.label_id];
        }
        setRoomLabels(map);
      }
      setIsLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [selfUserId, supabase]);

  const toggleLabel = useCallback(
    async (roomId: string, labelId: string) => {
      const isAttached = (roomLabels[roomId] ?? []).includes(labelId);

      // Optimistic update
      setRoomLabels((prev) => {
        const current = prev[roomId] ?? [];
        return {
          ...prev,
          [roomId]: isAttached ? current.filter((id) => id !== labelId) : [...current, labelId],
        };
      });

      if (isAttached) {
        const { error } = await supabase
          .from("room_labels")
          .delete()
          .eq("room_id", roomId)
          .eq("label_id", labelId)
          .eq("user_id", selfUserId);

        if (error) {
          // Revert on failure
          setRoomLabels((prev) => ({
            ...prev,
            [roomId]: [...(prev[roomId] ?? []), labelId],
          }));
        }
      } else {
        const { error } = await supabase
          .from("room_labels")
          .insert({ room_id: roomId, label_id: labelId, user_id: selfUserId });

        if (error) {
          setRoomLabels((prev) => ({
            ...prev,
            [roomId]: (prev[roomId] ?? []).filter((id) => id !== labelId),
          }));
        }
      }
    },
    [roomLabels, selfUserId, supabase]
  );

  return { roomLabels, isLoading, toggleLabel };
}
