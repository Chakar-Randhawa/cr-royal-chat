"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Bot, Check, CheckCheck, Clock, Forward, Loader2, Lock, MessageSquare, ShieldAlert, Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { MessageAttachment } from "@/components/chat/message-attachment";
import { ReactionTrigger, ReactionPillRow } from "@/components/chat/reaction-picker";
import { PollCard } from "@/components/chat/poll-card";
import { ReadReceiptModal } from "@/components/chat/read-receipt-modal";
import { useIsNarrowViewport } from "@/hooks/use-viewport-width";
import type { ReactionEmoji, ReactionSummary } from "@/hooks/use-message-reactions";
import type { PollData } from "@/hooks/use-polls";
import type { ChatMessage } from "@/lib/chat-types";

/** Relative on narrow viewports (mobile — screen space is precious,
 * "3m ago" says more per pixel than a clock time does), exact on wide
 * ones (desktop — plenty of room, and an exact time is more useful
 * once you're not glancing at a phone). */
function useDynamicTimeFormatter() {
  const isNarrow = useIsNarrowViewport();

  return (iso: string): string => {
    if (!isNarrow) {
      return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }

    const diffMs = Date.now() - new Date(iso).getTime();
    const diffMinutes = Math.floor(diffMs / 60_000);
    if (diffMinutes < 1) return "now";
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    const diffHours = Math.floor(diffMinutes / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
  };
}

function formatCountdown(msRemaining: number): string {
  const totalSeconds = Math.max(0, Math.ceil(msRemaining / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function SelfDestructBadge({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const remaining = new Date(expiresAt).getTime() - now;

  return (
    <span className="flex items-center gap-0.5" title="This message will disappear">
      <Timer className="h-3 w-3" />
      {formatCountdown(remaining)}
    </span>
  );
}

function MessageStatusIcon({ message }: { message: ChatMessage }) {
  if (message.failedToSend) {
    return <AlertCircle className="h-3.5 w-3.5 text-destructive" />;
  }
  if (message.isQueuedOffline) {
    return <Clock className="h-3.5 w-3.5 opacity-70" />;
  }
  if (message.isOptimistic) {
    return <Loader2 className="h-3.5 w-3.5 animate-spin opacity-70" />;
  }
  if (message.status === "read") {
    return <CheckCheck className="h-3.5 w-3.5 text-sky-300" />;
  }
  if (message.status === "delivered") {
    return <CheckCheck className="h-3.5 w-3.5 opacity-70" />;
  }
  return <Check className="h-3.5 w-3.5 opacity-70" />;
}

function MessageBody({ message }: { message: ChatMessage }) {
  if (!message.isEncrypted) {
    return message.content ? <MarkdownRenderer content={message.content} /> : null;
  }

  if (message.decryptedContent !== undefined) {
    return <MarkdownRenderer content={message.decryptedContent} />;
  }

  if (message.decryptionFailed) {
    return (
      <p className="flex items-center gap-1.5 text-sm italic opacity-80">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        Can&rsquo;t decrypt — this message is from a different Secret Chat session
      </p>
    );
  }

  return (
    <p className="flex items-center gap-1.5 text-sm italic opacity-70">
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
      Decrypting…
    </p>
  );
}

interface MessageBubbleProps {
  message: ChatMessage;
  isOwn: boolean;
  /** Omit to hide the "Reply in thread" affordance entirely — used
   * inside the thread sidebar itself, where nested threads-of-threads
   * aren't supported. */
  onOpenThread?: (message: ChatMessage) => void;
  /** Omit to hide reactions entirely (used in contexts where reactions
   * aren't wired up yet, e.g. the thread sidebar in this sub-phase). */
  reactions?: ReactionSummary[];
  onToggleReaction?: (emoji: ReactionEmoji) => void;
  /** Present only when message.pollId is set — the poll's live data. */
  poll?: PollData;
  onVotePoll?: (optionIndex: number) => void;
  /** Enables the read-receipt modal on own messages' status ticks.
   * Omitted for Secret Chat messages (encrypted) and inside contexts
   * where it doesn't make sense (thread sidebar, in this sub-phase). */
  otherUser?: { username: string; avatarColor: string };
  /** Omit to hide the forward action — encrypted messages and polls
   * disable it automatically via canForward regardless. */
  onForward?: (message: ChatMessage) => void;
  canForward?: boolean;
}

export function MessageBubble({
  message,
  isOwn,
  onOpenThread,
  reactions,
  onToggleReaction,
  poll,
  onVotePoll,
  otherUser,
  onForward,
  canForward,
}: MessageBubbleProps) {
  const formatTime = useDynamicTimeFormatter();
  const [showReceipt, setShowReceipt] = useState(false);
  const canShowReceipt = isOwn && otherUser && !message.isEncrypted && !message.isOptimistic;

  const bubble = (
    <div
      className={cn(
        "overflow-hidden rounded-2xl shadow-sm",
        message.media || message.pollId ? "p-1.5" : "px-4 py-2.5",
        isOwn
          ? "rounded-br-sm bg-primary text-primary-foreground"
          : "rounded-bl-sm bg-secondary text-secondary-foreground",
        message.isEncrypted && "ring-1 ring-inset ring-emerald-400/30",
        message.failedToSend && "opacity-60"
      )}
    >
      {message.isForwarded && (
        <div
          className={cn(
            "mb-1 flex items-center gap-1 text-[10px] italic opacity-60",
            (message.media || message.pollId) && "px-2.5 pt-1"
          )}
        >
          <Forward className="h-3 w-3" />
          Forwarded
        </div>
      )}
      {message.media && (
        <div className={message.content ? "mb-1.5" : ""}>
          <MessageAttachment media={message.media} />
        </div>
      )}
      {message.pollId && poll && onVotePoll && <PollCard poll={poll} onVote={onVotePoll} />}
      {message.isAiGenerated && (
        <div
          className={cn(
            "mb-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide opacity-70",
            (message.media || message.pollId) && "px-2.5 pt-1"
          )}
        >
          <Bot className="h-3 w-3" />
          AI auto-reply
        </div>
      )}
      <div className={message.media || message.pollId ? "px-2.5 pb-1" : ""}>
        <MessageBody message={message} />
      </div>
      <div
        className={cn(
          "flex items-center gap-2 text-[10px]",
          message.media || message.pollId ? "px-2.5 pb-1" : "mt-1",
          isOwn ? "justify-end text-primary-foreground/70" : "text-muted-foreground"
        )}
      >
        {message.isEncrypted && (
          <span title="End-to-end encrypted">
            <Lock className="h-3 w-3" />
          </span>
        )}
        {message.expiresAt && <SelfDestructBadge expiresAt={message.expiresAt} />}
        <span>{formatTime(message.createdAt)}</span>
        {isOwn && (
          <button
            type="button"
            onClick={canShowReceipt ? () => setShowReceipt(true) : undefined}
            className={canShowReceipt ? "cursor-pointer" : "cursor-default"}
            aria-label={canShowReceipt ? "View message status" : undefined}
            disabled={!canShowReceipt}
          >
            <MessageStatusIcon message={message} />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className={cn("group flex", isOwn ? "justify-end" : "justify-start")}>
      <div className={cn("flex max-w-[75%] flex-col gap-1", isOwn ? "items-end" : "items-start")}>
        {onToggleReaction ? (
          <ReactionTrigger onPick={onToggleReaction} align={isOwn ? "end" : "start"}>
            {bubble}
          </ReactionTrigger>
        ) : (
          bubble
        )}

        {reactions && reactions.length > 0 && onToggleReaction && (
          <ReactionPillRow reactions={reactions} onToggle={onToggleReaction} isOwn={isOwn} />
        )}

        <div
          className={cn(
            "flex items-center gap-1 transition-opacity",
            message.replyCount && message.replyCount > 0
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100"
          )}
        >
          {onForward && canForward && (
            <button
              type="button"
              onClick={() => onForward(message)}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground"
              aria-label="Forward message"
            >
              <Forward className="h-3 w-3" />
              Forward
            </button>
          )}

          {onOpenThread && (
            <button
              type="button"
              onClick={() => onOpenThread(message)}
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <MessageSquare className="h-3 w-3" />
              {message.replyCount && message.replyCount > 0
                ? `${message.replyCount} ${message.replyCount === 1 ? "reply" : "replies"}`
                : "Reply in thread"}
            </button>
          )}
        </div>
      </div>
      {showReceipt && otherUser && (
        <ReadReceiptModal
          status={message.status}
          otherUsername={otherUser.username}
          otherAvatarColor={otherUser.avatarColor}
          onClose={() => setShowReceipt(false)}
        />
      )}
    </div>
  );
}
