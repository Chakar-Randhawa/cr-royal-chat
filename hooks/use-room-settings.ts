"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export interface RoomSettings {
  isMuted: boolean;
  isPinned: boolean;
  isArchived: boolean;
  pinnedAt: string | null;
}

const DEFAULT_SETTINGS: RoomSettings = {
  isMuted: false,
  isPinned: false,
  isArchived: false,
  pinnedAt: null,
};

export function useRoomSettings(selfUserId: string) {
  const supabase = createClient();
  const [settings, setSettings] = useState<Record<string, RoomSettings>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [pinLimitError, setPinLimitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { data, error } = await supabase
        .from("room_settings")
        .select("room_id, is_muted, is_pinned, is_archived, pinned_at")
        .eq("user_id", selfUserId);

      if (cancelled) return;
      if (!error && data) {
        const map: Record<string, RoomSettings> = {};
        for (const row of data) {
          map[row.room_id] = {
            isMuted: row.is_muted,
            isPinned: row.is_pinned,
            isArchived: row.is_archived,
            pinnedAt: row.pinned_at,
          };
        }
        setSettings(map);
      }
      setIsLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [selfUserId, supabase]);

  useEffect(() => {
    const channel = supabase
      .channel(`room-settings:${selfUserId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "room_settings", filter: `user_id=eq.${selfUserId}` },
        (payload) => {
          if (payload.eventType === "DELETE") return;
          const row = payload.new as {
            room_id: string;
            is_muted: boolean;
            is_pinned: boolean;
            is_archived: boolean;
            pinned_at: string | null;
          };
          setSettings((prev) => ({
            ...prev,
            [row.room_id]: {
              isMuted: row.is_muted,
              isPinned: row.is_pinned,
              isArchived: row.is_archived,
              pinnedAt: row.pinned_at,
            },
          }));
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [selfUserId, supabase]);

  const getSettings = useCallback(
    (roomId: string): RoomSettings => settings[roomId] ?? DEFAULT_SETTINGS,
    [settings]
  );

  const updateSetting = useCallback(
    async (roomId: string, patch: Partial<Pick<RoomSettings, "isMuted" | "isPinned" | "isArchived">>) => {
      const current = settings[roomId] ?? DEFAULT_SETTINGS;
      const next = { ...current, ...patch };

      // Optimistic update
      setSettings((prev) => ({ ...prev, [roomId]: next }));
      setPinLimitError(null);

      const { error } = await supabase.from("room_settings").upsert(
        {
          room_id: roomId,
          user_id: selfUserId,
          is_muted: next.isMuted,
          is_pinned: next.isPinned,
          is_archived: next.isArchived,
        },
        { onConflict: "room_id,user_id" }
      );

      if (error) {
        // Revert on failure — the pin-limit trigger is the most likely
        // cause, so surface that specifically rather than a generic error.
        setSettings((prev) => ({ ...prev, [roomId]: current }));
        if (error.message.includes("pin_limit_reached")) {
          setPinLimitError("You can only pin up to 5 chats. Unpin one first.");
        }
      }
    },
    [settings, selfUserId, supabase]
  );

  return {
    getSettings,
    isLoading,
    pinLimitError,
    toggleMute: (roomId: string) => updateSetting(roomId, { isMuted: !getSettings(roomId).isMuted }),
    togglePin: (roomId: string) => updateSetting(roomId, { isPinned: !getSettings(roomId).isPinned }),
    toggleArchive: (roomId: string) => updateSetting(roomId, { isArchived: !getSettings(roomId).isArchived }),
  };
}
