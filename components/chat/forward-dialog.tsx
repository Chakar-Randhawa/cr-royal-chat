"use client";

import { useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Check, Forward, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProfileAvatar } from "@/components/profile/avatar";
import type { ForwardDestination } from "@/hooks/use-forward-message";
import { cn } from "@/lib/utils";

interface ForwardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: ForwardDestination[];
  isLoading: boolean;
  onForward: (destinationRoomIds: string[]) => Promise<void>;
}

export function ForwardDialog({ open, onOpenChange, destinations, isLoading, onForward }: ForwardDialogProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);

  function toggle(roomId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(roomId)) next.delete(roomId);
      else next.add(roomId);
      return next;
    });
  }

  async function handleForward() {
    setIsSubmitting(true);
    await onForward(Array.from(selected));
    setIsSubmitting(false);
    setSelected(new Set());
    onOpenChange(false);
  }

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setSelected(new Set());
        onOpenChange(next);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm animate-fade-in" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-6 shadow-2xl shadow-black/40 animate-fade-in">
          <div className="mb-4 flex items-center gap-2">
            <Forward className="h-4 w-4 text-primary" />
            <DialogPrimitive.Title className="text-sm font-semibold">Forward message</DialogPrimitive.Title>
          </div>

          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : destinations.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              You don&rsquo;t have any other chats to forward to yet.
            </p>
          ) : (
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {destinations.map((dest) => {
                const isSelected = selected.has(dest.roomId);
                return (
                  <button
                    key={dest.roomId}
                    type="button"
                    onClick={() => toggle(dest.roomId)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-secondary",
                      isSelected && "bg-secondary"
                    )}
                  >
                    <ProfileAvatar username={dest.username} color={dest.avatarColor} size="sm" />
                    <span className="flex-1 truncate text-sm">@{dest.username}</span>
                    {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-4 flex gap-2">
            <DialogPrimitive.Close asChild>
              <Button type="button" variant="outline" className="flex-1">
                Cancel
              </Button>
            </DialogPrimitive.Close>
            <Button
              type="button"
              className="flex-1"
              disabled={selected.size === 0 || isSubmitting}
              onClick={handleForward}
            >
              {isSubmitting ? "Forwarding…" : `Forward${selected.size > 0 ? ` (${selected.size})` : ""}`}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
