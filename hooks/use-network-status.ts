"use client";

import { useCallback, useEffect, useState } from "react";
import type { MessageMedia } from "@/lib/chat-types";

export interface QueuedMessage {
  queueId: string;
  roomId: string;
  content: string;
  media?: MessageMedia;
  encrypted?: { ciphertext: string; iv: string };
  selfDestructSeconds?: number;
  attempts: number;
  createdAt: string;
}

type Dispatcher = (item: QueuedMessage) => Promise<boolean>;

const OUTBOX_STORAGE_KEY = "cr-royal-outbox";
const MAX_ATTEMPTS = 6;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;

// ---------------------------------------------------------------------
// Module-level singleton state. Deliberately outside React — the
// outbox must survive across every ChatWindow mount/unmount as the
// user navigates between rooms, and there is exactly one outbox for
// the whole app, not one per component instance.
// ---------------------------------------------------------------------
let queue: QueuedMessage[] = [];
const dispatchers = new Map<string, Dispatcher>();
const giveUpHandlers = new Map<string, (item: QueuedMessage) => void>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const subscribers = new Set<(queue: QueuedMessage[]) => void>();

function loadQueueFromStorage() {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(OUTBOX_STORAGE_KEY);
    queue = raw ? (JSON.parse(raw) as QueuedMessage[]) : [];
  } catch {
    queue = [];
  }
}

function persistQueue() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Storage can be full or unavailable (private browsing) — the
    // in-memory queue still works for the current session either way.
  }
  for (const notify of subscribers) notify(queue);
}

function backoffDelay(attempts: number): number {
  return Math.min(BASE_BACKOFF_MS * 2 ** attempts, MAX_BACKOFF_MS);
}

function clearRetryTimer(queueId: string) {
  const timer = retryTimers.get(queueId);
  if (timer) {
    clearTimeout(timer);
    retryTimers.delete(queueId);
  }
}

async function attemptDispatch(item: QueuedMessage) {
  const dispatcher = dispatchers.get(item.roomId);
  if (!dispatcher) return; // No mounted chat window for this room right now — wait for one.

  const succeeded = await dispatcher(item).catch(() => false);

  if (succeeded) {
    queue = queue.filter((q) => q.queueId !== item.queueId);
    clearRetryTimer(item.queueId);
    persistQueue();
    return;
  }

  if (item.attempts + 1 >= MAX_ATTEMPTS) {
    // Give up silently rather than retrying forever — the message
    // stays visible as "failed" via the optimistic UI state in
    // useChatMessages, which the caller is responsible for setting.
    queue = queue.filter((q) => q.queueId !== item.queueId);
    clearRetryTimer(item.queueId);
    persistQueue();
    giveUpHandlers.get(item.roomId)?.(item);
    return;
  }

  const updated = { ...item, attempts: item.attempts + 1 };
  queue = queue.map((q) => (q.queueId === item.queueId ? updated : q));
  persistQueue();

  const delay = backoffDelay(updated.attempts);
  const timer = setTimeout(() => {
    void attemptDispatch(updated);
  }, delay);
  retryTimers.set(item.queueId, timer);
}

function flushQueue() {
  for (const item of queue) {
    clearRetryTimer(item.queueId);
    void attemptDispatch(item);
  }
}

export interface EnqueueOptions {
  media?: MessageMedia;
  encrypted?: { ciphertext: string; iv: string };
  selfDestructSeconds?: number;
}

function enqueueMessage(roomId: string, content: string, options?: EnqueueOptions): QueuedMessage {
  const item: QueuedMessage = {
    queueId: crypto.randomUUID(),
    roomId,
    content,
    media: options?.media,
    encrypted: options?.encrypted,
    selfDestructSeconds: options?.selfDestructSeconds,
    attempts: 0,
    createdAt: new Date().toISOString(),
  };
  queue = [...queue, item];
  persistQueue();

  // Already back online with a live dispatcher for this room? Try
  // immediately instead of waiting for the next reconnect event.
  if (typeof navigator !== "undefined" && navigator.onLine) {
    void attemptDispatch(item);
  }

  return item;
}

/**
 * Registers the function that actually sends a message for a given
 * room — called by useChatMessages while its ChatWindow is mounted.
 * Unregister on unmount via the returned cleanup function.
 */
export function registerRoomDispatcher(
  roomId: string,
  dispatcher: Dispatcher,
  onGiveUp?: (item: QueuedMessage) => void
): () => void {
  dispatchers.set(roomId, dispatcher);
  if (onGiveUp) giveUpHandlers.set(roomId, onGiveUp);

  // A dispatcher just became available — immediately try anything
  // already queued for this room rather than waiting for reconnect.
  const pendingForRoom = queue.filter((q) => q.roomId === roomId);
  for (const item of pendingForRoom) {
    void attemptDispatch(item);
  }

  return () => {
    if (dispatchers.get(roomId) === dispatcher) {
      dispatchers.delete(roomId);
    }
    if (onGiveUp && giveUpHandlers.get(roomId) === onGiveUp) {
      giveUpHandlers.delete(roomId);
    }
  };
}

export function getQueuedMessagesForRoom(roomId: string): QueuedMessage[] {
  return queue.filter((q) => q.roomId === roomId);
}

interface UseNetworkStatusResult {
  isOnline: boolean;
  queueMessage: (roomId: string, content: string, options?: EnqueueOptions) => QueuedMessage;
  queuedForRoom: (roomId: string) => QueuedMessage[];
}

/**
 * Tracks online/offline transitions and owns the offline message
 * outbox's lifecycle: messages queued while offline (via
 * queueMessage) are automatically retried — immediately if a
 * dispatcher is already registered for that room, and with
 * exponential backoff (1s, 2s, 4s, 8s, 16s, 30s-capped) on failure —
 * the moment the browser reports connectivity again.
 */
export function useNetworkStatus(): UseNetworkStatusResult {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [, forceRerender] = useState(0);

  useEffect(() => {
    loadQueueFromStorage();
    forceRerender((n) => n + 1);

    function handleOnline() {
      setIsOnline(true);
      flushQueue();
    }
    function handleOffline() {
      setIsOnline(false);
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const unsubscribe = (() => {
      const listener = () => forceRerender((n) => n + 1);
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    })();

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubscribe();
    };
  }, []);

  const queueMessage = useCallback(
    (roomId: string, content: string, options?: EnqueueOptions) => enqueueMessage(roomId, content, options),
    []
  );

  const queuedForRoom = useCallback((roomId: string) => getQueuedMessagesForRoom(roomId), []);

  return { isOnline, queueMessage, queuedForRoom };
}
