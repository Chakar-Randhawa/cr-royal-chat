import { cn } from "@/lib/utils";
import type { PresenceStatus } from "@/lib/chat-types";

const STATUS_COLOR: Record<PresenceStatus, string> = {
  online: "bg-emerald-400",
  away: "bg-amber-400",
  offline: "bg-muted-foreground/40",
};

export function PresenceDot({ status }: { status: PresenceStatus }) {
  return (
    <span
      className={cn(
        "block h-2.5 w-2.5 rounded-full ring-2 ring-card",
        STATUS_COLOR[status]
      )}
      aria-label={status}
    />
  );
}

export function formatLastSeen(status: PresenceStatus, lastSeenAt: string): string {
  if (status === "online") return "Online";
  if (status === "away") return "Away";

  const diffMs = Date.now() - new Date(lastSeenAt).getTime();
  const diffMinutes = Math.floor(diffMs / 60_000);

  if (diffMinutes < 1) return "Last seen just now";
  if (diffMinutes < 60) return `Last seen ${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `Last seen ${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `Last seen ${diffDays}d ago`;
}
