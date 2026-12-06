"use client";

import * as React from "react";
import { BaseRealtime, WebSocketTransport, FetchRequest, RealtimePresence } from "ably/modular";
import type { RealtimeClient, ErrorInfo } from "ably";
import { createClient } from "@/lib/supabase/client";
import { PRESENCE_CHANNEL, type PresenceData, type PresenceStatus } from "@/lib/chat-types";

interface AblyContextValue {
  client: RealtimeClient | null;
  selfStatus: PresenceStatus;
  /** Forces a fresh token fetch — call after creating a new room so
   * the typing-channel capability (computed server-side from current
   * room membership) picks up the room immediately instead of
   * waiting for the token's natural 1-hour renewal. */
  refreshAuth: () => Promise<void>;
}

const AblyContext = React.createContext<AblyContextValue>({
  client: null,
  selfStatus: "offline",
  refreshAuth: async () => {},
});

const AWAY_AFTER_MS = 60_000; // idle this long (tab hidden) → "away"

function persistPresence(status: PresenceStatus) {
  const supabase = createClient();
  // Fire-and-forget: the DB copy is a fallback for offline "last
  // seen" display, not the live signal — Ably presence is the source
  // of truth while connected.
  void supabase.rpc("update_presence_status", { p_status: status });
}

export function AblyProvider({
  userId,
  children,
}: {
  userId: string;
  children: React.ReactNode;
}) {
  const [client, setClient] = React.useState<RealtimeClient | null>(null);
  const [selfStatus, setSelfStatus] = React.useState<PresenceStatus>("offline");
  const awayTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    const realtime: RealtimeClient = new BaseRealtime({
      authCallback: async (_params, callback) => {
        try {
          const res = await fetch("/api/realtime/ably-token", { method: "POST" });
          if (!res.ok) throw new Error("Failed to fetch Ably token");
          const tokenRequest = await res.json();
          callback(null, tokenRequest);
        } catch (err) {
          callback(err as ErrorInfo, null);
        }
      },
      clientId: userId,
      plugins: { WebSocketTransport, FetchRequest, RealtimePresence },
    });

    setClient(realtime);

    const presenceChannel = realtime.channels.get(PRESENCE_CHANNEL);

    async function enterOnline() {
      const data: PresenceData = { status: "online", lastSeenAt: new Date().toISOString() };
      await presenceChannel.presence.enter(data);
      setSelfStatus("online");
      persistPresence("online");
    }

    realtime.connection.on("connected", () => {
      void enterOnline();
    });

    function clearAwayTimer() {
      if (awayTimerRef.current) {
        clearTimeout(awayTimerRef.current);
        awayTimerRef.current = null;
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        clearAwayTimer();
        awayTimerRef.current = setTimeout(async () => {
          const data: PresenceData = {
            status: "away",
            lastSeenAt: new Date().toISOString(),
          };
          await presenceChannel.presence.update(data);
          setSelfStatus("away");
          persistPresence("away");
        }, AWAY_AFTER_MS);
      } else {
        clearAwayTimer();
        void enterOnline();
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);

    function handlePageHide() {
      persistPresence("offline");
      // navigator.sendBeacon can't carry our auth cookies to a JSON
      // POST reliably across browsers, and the fetch here is racing
      // page teardown — Ably's own presence timeout (~15s after the
      // socket drops) is the real backstop for marking this device
      // offline to other connected clients.
      void presenceChannel.presence.leave();
    }

    window.addEventListener("pagehide", handlePageHide);

    return () => {
      clearAwayTimer();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      void presenceChannel.presence.leave();
      realtime.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const value = React.useMemo(
    () => ({
      client,
      selfStatus,
      refreshAuth: async () => {
        if (client) await client.auth.authorize();
      },
    }),
    [client, selfStatus]
  );

  return <AblyContext.Provider value={value}>{children}</AblyContext.Provider>;
}

export function useAblyClient(): AblyContextValue {
  return React.useContext(AblyContext);
}
