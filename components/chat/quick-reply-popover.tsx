import { Zap } from "lucide-react";
import type { QuickReply } from "@/hooks/use-quick-replies";
import { cn } from "@/lib/utils";

interface QuickReplyPopoverProps {
  matches: QuickReply[];
  activeIndex: number;
  onSelect: (reply: QuickReply) => void;
}

export function QuickReplyPopover({ matches, activeIndex, onSelect }: QuickReplyPopoverProps) {
  if (matches.length === 0) return null;

  return (
    <div className="mx-3 mb-1 overflow-hidden rounded-lg border border-border bg-card shadow-2xl shadow-black/40 animate-fade-in">
      <div className="flex items-center gap-1.5 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
        <Zap className="h-3 w-3" />
        Quick replies
      </div>
      <ul>
        {matches.map((reply, index) => (
          <li key={reply.id}>
            <button
              type="button"
              onMouseDown={(e) => {
                // onMouseDown (not onClick) fires before the textarea
                // blurs, so the selection doesn't get cancelled by
                // focus loss ordering.
                e.preventDefault();
                onSelect(reply);
              }}
              className={cn(
                "flex w-full items-start gap-2 px-3 py-2 text-left text-sm transition-colors",
                index === activeIndex ? "bg-secondary" : "hover:bg-secondary/60"
              )}
            >
              <span className="shrink-0 rounded bg-primary/20 px-1.5 py-0.5 font-mono text-xs text-primary">
                /{reply.shortcutTrigger}
              </span>
              <span className="truncate text-muted-foreground">{reply.responseText}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
