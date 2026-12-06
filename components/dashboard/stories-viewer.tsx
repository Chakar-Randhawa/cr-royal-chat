"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { ProfileAvatar } from "@/components/profile/avatar";
import { STORY_DURATION_MS } from "@/lib/chat-types";
import type { StoryGroup } from "@/lib/chat-types";
import { cn } from "@/lib/utils";

interface StoriesViewerProps {
  groups: StoryGroup[];
  initialGroupIndex: number;
  onClose: () => void;
  onGroupViewed: (userId: string) => void;
}

export function StoriesViewer({ groups, initialGroupIndex, onClose, onGroupViewed }: StoriesViewerProps) {
  const [groupIndex, setGroupIndex] = useState(initialGroupIndex);
  const [storyIndex, setStoryIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const elapsedBeforePauseRef = useRef<number>(0);

  const group = groups[groupIndex];
  const story = group?.stories[storyIndex];

  useEffect(() => {
    if (group) onGroupViewed(group.userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIndex]);

  function goToNextStory() {
    if (!group) return;
    if (storyIndex < group.stories.length - 1) {
      setStoryIndex((i) => i + 1);
    } else if (groupIndex < groups.length - 1) {
      setGroupIndex((i) => i + 1);
      setStoryIndex(0);
    } else {
      onClose();
    }
  }

  function goToPreviousStory() {
    if (storyIndex > 0) {
      setStoryIndex((i) => i - 1);
    } else if (groupIndex > 0) {
      const previousGroup = groups[groupIndex - 1];
      setGroupIndex((i) => i - 1);
      setStoryIndex((previousGroup?.stories.length ?? 1) - 1);
    }
  }

  // Progress + auto-advance timer, restarts on every story change.
  useEffect(() => {
    setProgress(0);
    elapsedBeforePauseRef.current = 0;
    startTimeRef.current = performance.now();

    function tick(now: number) {
      if (isPaused) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      const elapsed = elapsedBeforePauseRef.current + (now - startTimeRef.current);
      const pct = Math.min(1, elapsed / STORY_DURATION_MS);
      setProgress(pct);

      if (pct >= 1) {
        goToNextStory();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIndex, storyIndex]);

  useEffect(() => {
    if (isPaused) {
      elapsedBeforePauseRef.current += performance.now() - startTimeRef.current;
    } else {
      startTimeRef.current = performance.now();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPaused]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") goToNextStory();
      if (e.key === "ArrowLeft") goToPreviousStory();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupIndex, storyIndex]);

  if (!group || !story) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black">
      <div className="relative flex h-full w-full max-w-md flex-col">
        {/* Progress segments */}
        <div className="flex gap-1 px-3 pt-3">
          {group.stories.map((_, i) => (
            <div key={i} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
              <div
                className="h-full bg-white"
                style={{
                  width: i < storyIndex ? "100%" : i === storyIndex ? `${progress * 100}%` : "0%",
                  transition: i === storyIndex ? "none" : undefined,
                }}
              />
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2.5 px-3 py-3">
          <ProfileAvatar username={group.username} color={group.avatarColor} size="sm" />
          <span className="text-sm font-medium text-white">@{group.username}</span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded-full p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          className="relative flex-1 select-none"
          onMouseDown={() => setIsPaused(true)}
          onMouseUp={() => setIsPaused(false)}
          onTouchStart={() => setIsPaused(true)}
          onTouchEnd={() => setIsPaused(false)}
        >
          {story.mimeType.startsWith("video/") ? (
            <video
              key={story.id}
              src={story.mediaUrl}
              className="h-full w-full object-contain"
              autoPlay
              muted
              playsInline
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- remote Supabase Storage URL, deployment-specific host
            <img
              key={story.id}
              src={story.mediaUrl}
              alt={story.caption ?? "Story"}
              className="h-full w-full object-contain"
            />
          )}

          {/* Tap zones for navigation */}
          <button
            type="button"
            onClick={goToPreviousStory}
            className="absolute inset-y-0 left-0 w-1/3"
            aria-label="Previous story"
          />
          <button
            type="button"
            onClick={goToNextStory}
            className="absolute inset-y-0 right-0 w-1/3"
            aria-label="Next story"
          />

          {story.caption && (
            <p
              className={cn(
                "absolute bottom-6 left-0 right-0 px-6 text-center text-sm text-white",
                "[text-shadow:0_1px_4px_rgba(0,0,0,0.8)]"
              )}
            >
              {story.caption}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
