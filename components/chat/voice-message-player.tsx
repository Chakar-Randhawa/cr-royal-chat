"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MessageMedia } from "@/lib/chat-types";

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function VoiceMessagePlayer({ media }: { media: MessageMedia }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  const waveform = media.waveform ?? [];
  const duration = media.durationSeconds ?? 0;
  const progress = duration > 0 ? currentTime / duration : 0;

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    function handleTimeUpdate() {
      if (audio) setCurrentTime(audio.currentTime);
    }
    function handleEnded() {
      setIsPlaying(false);
      setCurrentTime(0);
    }

    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("ended", handleEnded);
    return () => {
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("ended", handleEnded);
    };
  }, []);

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
    } else {
      void audio.play();
    }
    setIsPlaying(!isPlaying);
  }

  function handleSeek(index: number) {
    const audio = audioRef.current;
    if (!audio || duration === 0) return;
    const targetTime = (index / waveform.length) * duration;
    audio.currentTime = targetTime;
    setCurrentTime(targetTime);
  }

  return (
    <div className="flex items-center gap-2.5 py-1">
      <audio ref={audioRef} src={media.url} preload="metadata" />
      <button
        type="button"
        onClick={togglePlay}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/20"
        aria-label={isPlaying ? "Pause voice message" : "Play voice message"}
      >
        {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
      </button>

      <div className="flex flex-1 items-center gap-[2px]">
        {waveform.map((peak, i) => {
          const played = i / waveform.length < progress;
          return (
            <button
              key={i}
              type="button"
              onClick={() => handleSeek(i)}
              className={cn("w-full rounded-full transition-colors", played ? "bg-current" : "bg-current/30")}
              style={{ height: `${Math.max(15, peak * 100)}%`, minHeight: 3 }}
              aria-label={`Seek to ${Math.round((i / waveform.length) * 100)}%`}
            />
          );
        })}
      </div>

      <span className="shrink-0 text-[10px] tabular-nums opacity-70">
        {formatDuration(isPlaying || currentTime > 0 ? currentTime : duration)}
      </span>
    </div>
  );
}
