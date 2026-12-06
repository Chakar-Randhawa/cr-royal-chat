"use client";

import { Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { MessageBubble } from "@/components/chat/message-bubble";
import { MessageInput } from "@/components/chat/message-input";
import { useThreadMessages } from "@/hooks/use-thread-messages";
import type { ChatMessage } from "@/lib/chat-types";

interface ThreadSidebarProps {
  roomId: string;
  selfUserId: string;
  rootMessage: ChatMessage | null;
  onClose: () => void;
}

export function ThreadSidebar({ roomId, selfUserId, rootMessage, onClose }: ThreadSidebarProps) {
  return (
    <Sheet open={rootMessage !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="p-0">
        {rootMessage && (
          <ThreadSidebarBody roomId={roomId} selfUserId={selfUserId} rootMessage={rootMessage} />
        )}
      </SheetContent>
    </Sheet>
  );
}

function ThreadSidebarBody({
  roomId,
  selfUserId,
  rootMessage,
}: {
  roomId: string;
  selfUserId: string;
  rootMessage: ChatMessage;
}) {
  const { replies, isLoading, sendReply } = useThreadMessages(roomId, rootMessage.id, selfUserId);

  return (
    <div className="flex h-full flex-col">
      <SheetHeader>
        <SheetTitle>Thread</SheetTitle>
      </SheetHeader>

      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4">
        {/* The root message, pinned at the top, not part of the
            scrolling reply list. */}
        <div className="border-b border-border pb-4">
          <MessageBubble message={rootMessage} isOwn={rootMessage.senderId === selfUserId} />
        </div>

        {isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : replies.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            No replies yet — start the thread.
          </p>
        ) : (
          replies.map((reply) => (
            <MessageBubble
              key={reply.id}
              message={reply}
              isOwn={reply.senderId === selfUserId}
            />
          ))
        )}
      </div>

      <MessageInput onSend={(content) => void sendReply(content)} onTyping={() => {}} />
    </div>
  );
}
