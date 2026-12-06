"use client";

import { BarChart3, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PollData } from "@/hooks/use-polls";

export function PollCard({ poll, onVote }: { poll: PollData; onVote: (optionIndex: number) => void }) {
  return (
    <div className="min-w-[240px] space-y-3 rounded-xl border border-white/10 bg-black/10 p-3">
      <div className="flex items-start gap-2">
        <BarChart3 className="mt-0.5 h-4 w-4 shrink-0 opacity-70" />
        <p className="text-sm font-medium leading-snug">{poll.question}</p>
      </div>

      <div className="space-y-1.5">
        {poll.options.map((option, index) => {
          const votes = poll.votesByOption[index] ?? 0;
          const pct = poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0;
          const isSelected = poll.selfVoteIndex === index;

          return (
            <button
              key={index}
              type="button"
              onClick={() => onVote(index)}
              className={cn(
                "relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                isSelected ? "border-primary/60" : "border-white/10 hover:border-white/25"
              )}
            >
              <div
                className={cn("absolute inset-y-0 left-0 transition-all", isSelected ? "bg-primary/25" : "bg-white/10")}
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  {isSelected && <Check className="h-3 w-3 shrink-0 text-primary" />}
                  {option}
                </span>
                <span className="shrink-0 opacity-70">{pct}%</span>
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-[11px] opacity-60">
        {poll.totalVotes} {poll.totalVotes === 1 ? "vote" : "votes"}
      </p>
    </div>
  );
}
