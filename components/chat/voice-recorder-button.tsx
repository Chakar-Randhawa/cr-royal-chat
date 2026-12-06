"use client";

import { useEffect } from "react";
import { Mic, Send, Trash2 } from "lucide-react";
import { useVoiceRecorder, type VoiceRecording } from "@/hooks/use-voice-recorder";
import { cn } from "@/lib/utils";

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function VoiceRecorderButton({
  onRecorded,
  onRecordingStateChange,
  disabled,
}: {
  onRecorded: (recording: VoiceRecording) => void;
  onRecordingStateChange?: (isRecording: boolean) => void;
  disabled?: boolean;
}) {
  const { status, elapsedSeconds, liveLevel, startRecording, stopRecording, cancelRecording } = useVoiceRecorder();

  useEffect(() => {
    onRecordingStateChange?.(status === "recording");
  }, [status, onRecordingStateChange]);

  if (status === "recording") {
    return (
      <div className="flex flex-1 items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span
            className="absolute inline-flex h-full w-full animate-ping rounded-full bg-destructive opacity-75"
            style={{ animationDuration: "1.2s" }}
          />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-destructive" />
        </span>
        <span className="text-xs font-medium tabular-nums text-destructive">
          {formatElapsed(elapsedSeconds)}
        </span>
        <div className="flex flex-1 items-center gap-0.5">
          {Array.from({ length: 16 }).map((_, i) => (
            <span
              key={i}
              className={cn("w-full rounded-full bg-destructive/50 transition-all duration-150")}
              style={{ height: `${8 + liveLevel * 18 * (0.5 + Math.sin(i) * 0.5)}px` }}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={cancelRecording}
          className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-destructive"
          aria-label="Cancel recording"
        >
          <Trash2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={async () => {
            const recording = await stopRecording();
            if (recording) onRecorded(recording);
          }}
          className="shrink-0 rounded-full bg-primary p-1.5 text-primary-foreground"
          aria-label="Send voice message"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void startRecording()}
      disabled={disabled}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-input bg-secondary text-foreground transition-colors hover:bg-secondary/70 disabled:opacity-50"
      aria-label="Record a voice message"
    >
      <Mic className="h-4 w-4" />
    </button>
  );
}
