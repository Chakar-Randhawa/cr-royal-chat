"use client";

import { useRef, useState } from "react";
import { ALLOWED_REACTION_EMOJI, type ReactionEmoji, type ReactionSummary } from "@/hooks/use-message-reactions";
import { cn } from "@/lib/utils";

export function ReactionPicker({ onPick }: { onPick: (emoji: ReactionEmoji) => void }) {
  return (
    <div className="flex items-center gap-0.5 rounded-full border border-border bg-card px-1.5 py-1 shadow-lg">
      {ALLOWED_REACTION_EMOJI.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onPick(emoji)}
          className="rounded-full p-1 text-base leading-none transition-transform hover:scale-125"
          aria-label={`React with ${emoji}`}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

export function ReactionPillRow({
  reactions,
  onToggle,
  isOwn,
}: {
  reactions: ReactionSummary[];
  onToggle: (emoji: ReactionEmoji) => void;
  isOwn: boolean;
}) {
  if (reactions.length === 0) return null;

  return (
    <div className={cn("flex flex-wrap gap-1", isOwn ? "justify-end" : "justify-start")}>
      {reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          onClick={() => onToggle(r.emoji as ReactionEmoji)}
          className={cn(
            "flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs transition-colors",
            r.reactedBySelf
              ? "border-primary/50 bg-primary/15 text-primary"
              : "border-border bg-secondary text-muted-foreground hover:bg-secondary/70"
          )}
        >
          <span>{r.emoji}</span>
          <span>{r.count}</span>
        </button>
      ))}
    </div>
  );
}

/** Wraps a message bubble to add double-tap (touch) and hover-reveal
 * (pointer) reaction picker triggers without the bubble itself needing
 * to know anything about reactions. */
export function ReactionTrigger({
  children,
  onPick,
  align,
}: {
  children: React.ReactNode;
  onPick: (emoji: ReactionEmoji) => void;
  align: "start" | "end";
}) {
  const [showPicker, setShowPicker] = useState(false);
  const lastTapRef = useRef(0);

  function handleTouchEnd() {
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      setShowPicker((prev) => !prev);
    }
    lastTapRef.current = now;
  }

  return (
    <div
      className="group/reaction relative"
      onMouseEnter={() => setShowPicker(true)}
      onMouseLeave={() => setShowPicker(false)}
      onTouchEnd={handleTouchEnd}
    >
      {children}
      {showPicker && (
        <div
          className={cn(
            "absolute -top-11 z-20 animate-fade-in",
            align === "end" ? "right-0" : "left-0"
          )}
        >
          <ReactionPicker
            onPick={(emoji) => {
              onPick(emoji);
              setShowPicker(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
