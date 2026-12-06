"use client";

import { useUnreadBadge } from "@/hooks/use-unread-badge";

export function UnreadBadgeUpdater({ selfUserId }: { selfUserId: string }) {
  useUnreadBadge(selfUserId);
  return null;
}
