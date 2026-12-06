"use client";

import { useEffect, useState } from "react";
import type Ably from "ably";
import { useAblyClient } from "@/components/realtime/ably-provider";
import { PRESENCE_CHANNEL, type PresenceData, type PresenceStatus } from "@/lib/chat-types";

export interface PresenceEntry {
  status: PresenceStatus;
  lastSeenAt: string;
}

/**
 * Live presence for every currently-connected user, keyed by their
 * profile id (== Ably clientId). Users not present in this map simply
 * aren't connected right now — callers should fall back to the
 * DB-persisted profiles.status / last_seen_at for those.
 */
export function usePresence(): Record<string, PresenceEntry> {
  const { client } = useAblyClient();
  const [presence, setPresence] = useState<Record<string, PresenceEntry>>({});

  useEffect(() => {
    if (!client) return;

    const channel = client.channels.get(PRESENCE_CHANNEL);

    function applyMembers(members: Ably.PresenceMessage[]) {
      setPresence((prev) => {
        const next = { ...prev };
        for (const member of members) {
          if (!member.clientId) continue;
          const data = member.data as PresenceData;
          next[member.clientId] = { status: data.status, lastSeenAt: data.lastSeenAt };
        }
        return next;
      });
    }

    function removeMember(member: Ably.PresenceMessage) {
      if (!member.clientId) return;
      setPresence((prev) => {
        const next = { ...prev };
        delete next[member.clientId];
        return next;
      });
    }

    channel.presence.get().then(applyMembers).catch(() => {
      // Non-fatal: presence will still populate as "enter" events
      // arrive for anyone already connected.
    });

    channel.presence.subscribe("enter", (member) => applyMembers([member]));
    channel.presence.subscribe("update", (member) => applyMembers([member]));
    channel.presence.subscribe("leave", removeMember);

    return () => {
      channel.presence.unsubscribe();
    };
  }, [client]);

  return presence;
}
