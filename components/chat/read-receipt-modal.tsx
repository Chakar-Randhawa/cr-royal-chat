"use client";

import { Check, CheckCheck } from "lucide-react";
import { ProfileAvatar } from "@/components/profile/avatar";
import type { MessageStatus } from "@/lib/chat-types";

const STATUS_COPY: Record<MessageStatus, string> = {
  sent: "Sent — not yet delivered",
  delivered: "Delivered — not yet read",
  read: "Read",
};

export function ReadReceiptModal({
  status,
  otherUsername,
  otherAvatarColor,
  onClose,
}: {
  status: MessageStatus;
  otherUsername: string;
  otherAvatarColor: string;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-72 rounded-xl border border-border bg-card p-4 shadow-2xl shadow-black/40"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Message status
        </h3>
        <div className="flex items-center gap-3">
          <ProfileAvatar username={otherUsername} color={otherAvatarColor} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">@{otherUsername}</p>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              {status === "read" ? (
                <CheckCheck className="h-3 w-3 text-sky-400" />
              ) : status === "delivered" ? (
                <CheckCheck className="h-3 w-3" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              {STATUS_COPY[status]}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
