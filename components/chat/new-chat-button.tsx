"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquarePlus, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient } from "@/lib/supabase/client";
import { useAblyClient } from "@/components/realtime/ably-provider";

export function NewChatButton() {
  const router = useRouter();
  const { refreshAuth } = useAblyClient();
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleStartChat(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = username.trim().replace(/^@/, "");
    if (!cleaned) return;

    setError(null);
    setIsSubmitting(true);

    const supabase = createClient();
    const { data: roomId, error: rpcError } = await supabase.rpc(
      "get_or_create_direct_room",
      { p_other_username: cleaned }
    );

    setIsSubmitting(false);

    if (rpcError || !roomId) {
      setError(
        rpcError?.message.includes("user_not_found")
          ? "No user with that username."
          : rpcError?.message.includes("cannot_message_self")
          ? "You can't start a chat with yourself."
          : "Could not start the chat. Please try again."
      );
      return;
    }

    await refreshAuth();
    setOpen(false);
    setUsername("");
    router.push(`/dashboard/chat/${roomId}`);
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <MessageSquarePlus className="h-4 w-4" />
          New chat
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 p-4">
        <form onSubmit={handleStartChat} className="space-y-3">
          <label htmlFor="new-chat-username" className="text-xs font-medium text-muted-foreground">
            Start a conversation
          </label>
          <Input
            id="new-chat-username"
            autoFocus
            placeholder="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <Button type="submit" size="sm" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Start chat"}
          </Button>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
