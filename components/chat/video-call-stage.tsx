"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Loader2, MicOff, VideoOff } from "lucide-react";
import { ProfileAvatar } from "@/components/profile/avatar";
import { CallControls } from "@/components/chat/call-controls";
import { useCalling, type CallPermissionError } from "@/context/calling-context";
import { cn } from "@/lib/utils";

const PERMISSION_ERROR_COPY: Record<CallPermissionError, { title: string; body: string }> = {
  denied: {
    title: "Camera & microphone access blocked",
    body: "CR Royal Chat needs permission to use your camera and microphone for calls. Check your browser's site settings and allow access, then try again.",
  },
  not_found: {
    title: "No camera or microphone found",
    body: "We couldn't find a camera or microphone on this device. Connect one and try again, or start a voice-only call if your mic is working.",
  },
  in_use: {
    title: "Camera or microphone is in use",
    body: "Another app or browser tab appears to be using your camera or microphone. Close it and try again.",
  },
  unknown: {
    title: "Couldn't access camera or microphone",
    body: "Something went wrong starting the call. Please try again.",
  },
};

function useVideoStream(stream: MediaStream | null) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return ref;
}

function DraggablePip({ children }: { children: React.ReactNode }) {
  const [position, setPosition] = useState({ x: 16, y: 16 });
  const draggingRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    draggingRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: position.x,
      originY: position.y,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = draggingRef.current;
    if (!drag) return;

    const el = containerRef.current;
    const maxX = el ? window.innerWidth - el.offsetWidth - 16 : window.innerWidth;
    const maxY = el ? window.innerHeight - el.offsetHeight - 16 : window.innerHeight;

    const nextX = Math.min(Math.max(16, drag.originX + (e.clientX - drag.startX)), maxX);
    const nextY = Math.min(Math.max(16, drag.originY + (e.clientY - drag.startY)), maxY);
    setPosition({ x: nextX, y: nextY });
  }

  function handlePointerUp() {
    draggingRef.current = null;
  }

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{ left: position.x, top: position.y }}
      className="absolute z-10 h-32 w-24 cursor-grab touch-none overflow-hidden rounded-xl border-2 border-white/20 bg-black shadow-2xl active:cursor-grabbing sm:h-40 sm:w-28"
    >
      {children}
    </div>
  );
}

export function VideoCallStage() {
  const { status, activeCall, localStream, remoteStream, connectionState, permissionError, clearPermissionError } =
    useCalling();

  const localVideoRef = useVideoStream(localStream);
  const remoteVideoRef = useVideoStream(remoteStream);

  // A permission diagnostic takes priority and stays visible until the
  // user dismisses it or tries another call — independent of the
  // normal disconnected→idle auto-reset, which is too quick (1.5s) for
  // someone to actually read troubleshooting copy.
  if (permissionError && activeCall) {
    const copy = PERMISSION_ERROR_COPY[permissionError];
    const Icon = activeCall.mediaType === "video" ? VideoOff : MicOff;

    return (
      <div className="fixed inset-0 z-[65] flex flex-col items-center justify-center gap-4 bg-[#0a0a0a] px-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-destructive/15">
          <Icon className="h-7 w-7 text-destructive" />
        </div>
        <div className="max-w-sm">
          <h2 className="text-base font-semibold text-white">{copy.title}</h2>
          <p className="mt-2 text-sm text-white/60">{copy.body}</p>
        </div>
        <button
          type="button"
          onClick={clearPermissionError}
          className="mt-2 rounded-lg bg-white px-5 py-2 text-sm font-medium text-black transition-opacity hover:opacity-90"
        >
          Dismiss
        </button>
      </div>
    );
  }

  if (status !== "outgoing" && status !== "connected" && status !== "disconnected") return null;
  if (!activeCall) return null;

  const isVideoCall = activeCall.mediaType === "video";
  const isConnecting = status === "outgoing" || (status === "connected" && connectionState !== "connected");
  const hasRemoteVideo = isVideoCall && remoteStream && remoteStream.getVideoTracks().length > 0;
  const hasLocalVideo = isVideoCall && localStream && localStream.getVideoTracks().some((t) => t.enabled);

  return (
    <div className="fixed inset-0 z-[65] flex flex-col bg-[#0a0a0a]">
      <div className="relative flex-1 overflow-hidden">
        {hasRemoteVideo ? (
          <video ref={remoteVideoRef} autoPlay playsInline className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-4">
            <ProfileAvatar username={activeCall.peer.username} color={activeCall.peer.avatarColor} size="lg" />
            <div className="text-center">
              <p className="text-lg font-semibold text-white">@{activeCall.peer.username}</p>
              <p className="mt-1 text-sm text-white/60">
                {status === "outgoing" && "Calling…"}
                {status === "connected" && isConnecting && "Connecting…"}
                {status === "connected" && !isConnecting && !isVideoCall && "Voice call"}
                {status === "disconnected" && "Call ended"}
              </p>
            </div>
          </div>
        )}

        {isConnecting && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
            <Loader2 className="h-8 w-8 animate-spin text-white/80" />
          </div>
        )}

        {isVideoCall && hasLocalVideo && status !== "disconnected" && (
          <DraggablePip>
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={cn("h-full w-full object-cover", "-scale-x-100")}
            />
          </DraggablePip>
        )}
      </div>

      {status !== "disconnected" && (
        <div className="bg-gradient-to-t from-black/80 to-transparent">
          <CallControls />
        </div>
      )}
    </div>
  );
}
