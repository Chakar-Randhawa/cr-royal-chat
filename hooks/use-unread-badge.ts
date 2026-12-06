"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const BASE_TITLE = "CR Royal Chat";

interface UseUnreadBadgeResult {
  totalUnread: number;
}

/**
 * Sums unread messages across every room the user belongs to and
 * reflects it in the document title ("(3) CR Royal Chat"), the same
 * way a desktop email client would. Muted rooms are deliberately
 * excluded from the count — muting a chat should also mute its
 * contribution to the badge, not just its notification sound.
 */
export function useUnreadBadge(selfUserId: string): UseUnreadBadgeResult {
  const supabase = createClient();
  const [totalUnread, setTotalUnread] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function computeUnread() {
      const [{ data: rooms }, { data: mutedSettings }] = await Promise.all([
        supabase.from("room_participants").select("room_id").eq("user_id", selfUserId),
        supabase
          .from("room_settings")
          .select("room_id")
          .eq("user_id", selfUserId)
          .eq("is_muted", true),
      ]);

      if (cancelled || !rooms || rooms.length === 0) {
        if (!cancelled) setTotalUnread(0);
        return;
      }

      const mutedRoomIds = new Set((mutedSettings ?? []).map((r) => r.room_id));
      const activeRoomIds = rooms.map((r) => r.room_id).filter((id) => !mutedRoomIds.has(id));

      if (activeRoomIds.length === 0) {
        if (!cancelled) setTotalUnread(0);
        return;
      }

      const { count } = await supabase
        .from("messages")
        .select("id", { count: "exact", head: true })
        .in("room_id", activeRoomIds)
        .neq("sender_id", selfUserId)
        .neq("read_status", "read");

      if (!cancelled) setTotalUnread(count ?? 0);
    }

    void computeUnread();

    // Recompute on any message or room-settings change — cheap enough
    // (a single count query) to just re-run rather than trying to
    // patch the number incrementally from realtime payloads.
    const channel = supabase
      .channel(`unread-badge:${selfUserId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
        void computeUnread();
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "room_settings", filter: `user_id=eq.${selfUserId}` },
        () => void computeUnread()
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(channel);
    };
  }, [selfUserId, supabase]);

  useEffect(() => {
    document.title = totalUnread > 0 ? `(${totalUnread}) ${BASE_TITLE}` : BASE_TITLE;
    return () => {
      document.title = BASE_TITLE;
    };
  }, [totalUnread]);

  return { totalUnread };
}
