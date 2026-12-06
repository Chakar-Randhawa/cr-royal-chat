"use client";

import { Phone, PhoneOff, Video } from "lucide-react";
import { ProfileAvatar } from "@/components/profile/avatar";
import { useCalling } from "@/context/calling-context";

export function IncomingCallModal() {
  const { status, activeCall, acceptCall, declineCall } = useCalling();

  if (status !== "incoming" || !activeCall) return null;

  const isVideo = activeCall.mediaType === "video";

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm animate-fade-in">
      <div className="flex flex-col items-center gap-6 rounded-3xl border border-border bg-card px-10 py-12 shadow-2xl shadow-black/50">
        <div className="relative flex h-28 w-28 items-center justify-center">
          {/* Ripple rings */}
          <span className="absolute inset-0 animate-ping rounded-full bg-primary/30 [animation-duration:1.8s]" />
          <span className="absolute inset-2 animate-ping rounded-full bg-primary/20 [animation-delay:0.3s] [animation-duration:1.8s]" />
          <div className="relative">
            <ProfileAvatar username={activeCall.peer.username} color={activeCall.peer.avatarColor} size="lg" />
          </div>
        </div>

        <div className="text-center">
          <p className="text-lg font-semibold">@{activeCall.peer.username}</p>
          <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
            {isVideo ? <Video className="h-3.5 w-3.5" /> : <Phone className="h-3.5 w-3.5" />}
            Incoming {isVideo ? "video" : "voice"} call…
          </p>
        </div>

        <div className="flex items-center gap-8">
          <button
            type="button"
            onClick={declineCall}
            className="flex flex-col items-center gap-2"
            aria-label="Decline call"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-destructive text-white shadow-lg transition-transform hover:scale-105 active:scale-95">
              <PhoneOff className="h-6 w-6" />
            </span>
            <span className="text-xs text-muted-foreground">Decline</span>
          </button>

          <button
            type="button"
            onClick={() => void acceptCall()}
            className="flex flex-col items-center gap-2"
            aria-label="Accept call"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg transition-transform hover:scale-105 active:scale-95">
              {isVideo ? <Video className="h-6 w-6" /> : <Phone className="h-6 w-6" />}
            </span>
            <span className="text-xs text-muted-foreground">Accept</span>
          </button>
        </div>
      </div>
    </div>
  );
}
