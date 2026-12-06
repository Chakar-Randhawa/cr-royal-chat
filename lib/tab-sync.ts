"use client";

const CHANNEL_NAME = "cr-royal-tab-sync";

export type TabSyncEvent =
  | { type: "theme-change"; theme: string }
  | { type: "room-read"; roomId: string }
  | { type: "notification-received"; roomId: string; title: string; body: string };

type TabSyncListener = (event: TabSyncEvent) => void;

/**
 * Thin wrapper around BroadcastChannel — feature-detected so it no-ops
 * cleanly on browsers without support (Safari < 15.4) rather than
 * throwing. When a mutation already happened in one tab (theme
 * changed, a room was marked read, a push notification arrived), every
 * other open tab hears about it directly and updates local state —
 * no re-fetch, no redundant RPC call, no polling.
 */
function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return null;
  }
  return new BroadcastChannel(CHANNEL_NAME);
}

export function broadcastTabSync(event: TabSyncEvent): void {
  const channel = getChannel();
  if (!channel) return;
  channel.postMessage(event);
  channel.close();
}

/**
 * Subscribes to cross-tab events. Returns an unsubscribe function —
 * always call it on unmount, since each call opens its own
 * BroadcastChannel connection.
 */
export function subscribeTabSync(listener: TabSyncListener): () => void {
  const channel = getChannel();
  if (!channel) return () => {};

  function handleMessage(event: MessageEvent<TabSyncEvent>) {
    listener(event.data);
  }

  channel.addEventListener("message", handleMessage);
  return () => {
    channel.removeEventListener("message", handleMessage);
    channel.close();
  };
}
