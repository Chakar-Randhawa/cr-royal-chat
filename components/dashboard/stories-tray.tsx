"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Loader2 } from "lucide-react";
import { ProfileAvatar } from "@/components/profile/avatar";
import { StoriesViewer } from "@/components/dashboard/stories-viewer";
import { useStories } from "@/hooks/use-stories";
import { cn } from "@/lib/utils";

export function StoriesTray({ selfUserId }: { selfUserId: string }) {
  const { storyGroups, isLoading, markSeen } = useStories(selfUserId);
  const [openGroupIndex, setOpenGroupIndex] = useState<number | null>(null);

  const selfGroup = storyGroups.find((g) => g.userId === selfUserId);
  const otherGroups = storyGroups.filter((g) => g.userId !== selfUserId);

  if (isLoading) {
    return (
      <div className="mb-6 flex justify-center py-4">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <>
      <div className="mb-6 flex gap-4 overflow-x-auto pb-1">
        <Link href="/dashboard/stories/create" className="flex shrink-0 flex-col items-center gap-1.5">
          <div className="relative">
            <ProfileAvatar
              username={selfGroup ? "you" : "+"}
              color={selfGroup ? "#4B5563" : "#7C3AED"}
              size="md"
            />
            <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-background bg-primary">
              <Plus className="h-3 w-3 text-primary-foreground" />
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground">Your story</span>
        </Link>

        {selfGroup && (
          <button
            type="button"
            onClick={() => setOpenGroupIndex(storyGroups.indexOf(selfGroup))}
            className="flex shrink-0 flex-col items-center gap-1.5"
          >
            <StoryRing hasUnseen={false} username={selfGroup.username} avatarColor={selfGroup.avatarColor} />
            <span className="max-w-[64px] truncate text-[11px] text-muted-foreground">You</span>
          </button>
        )}

        {otherGroups.map((group) => (
          <button
            key={group.userId}
            type="button"
            onClick={() => setOpenGroupIndex(storyGroups.indexOf(group))}
            className="flex shrink-0 flex-col items-center gap-1.5"
          >
            <StoryRing hasUnseen={group.hasUnseen} username={group.username} avatarColor={group.avatarColor} />
            <span className="max-w-[64px] truncate text-[11px] text-muted-foreground">
              @{group.username}
            </span>
          </button>
        ))}
      </div>

      {openGroupIndex !== null && (
        <StoriesViewer
          groups={storyGroups}
          initialGroupIndex={openGroupIndex}
          onClose={() => setOpenGroupIndex(null)}
          onGroupViewed={markSeen}
        />
      )}
    </>
  );
}

function StoryRing({
  hasUnseen,
  username,
  avatarColor,
}: {
  hasUnseen: boolean;
  username: string;
  avatarColor: string;
}) {
  return (
    <div
      className={cn(
        "rounded-full p-[2px]",
        hasUnseen ? "bg-gradient-to-tr from-primary to-pink-500" : "bg-border"
      )}
    >
      <div className="rounded-full bg-background p-[2px]">
        <ProfileAvatar username={username} color={avatarColor} size="md" />
      </div>
    </div>
  );
}
