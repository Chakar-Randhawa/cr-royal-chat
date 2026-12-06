"use client";

import { Mic, MicOff, MonitorUp, MonitorX, Phone, Video, VideoOff } from "lucide-react";
import { useCalling } from "@/context/calling-context";
import { cn } from "@/lib/utils";

function ControlButton({
  onClick,
  active,
  destructive,
  label,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  destructive?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "flex h-12 w-12 items-center justify-center rounded-full shadow-lg transition-transform hover:scale-105 active:scale-95",
        destructive
          ? "bg-destructive text-white"
          : active
          ? "bg-white text-black"
          : "bg-white/15 text-white backdrop-blur hover:bg-white/25"
      )}
    >
      {children}
    </button>
  );
}

export function CallControls() {
  const { activeCall, isMuted, isVideoEnabled, isScreenSharing, toggleMute, toggleVideo, toggleScreenShare, hangUp } =
    useCalling();

  const isVideoCall = activeCall?.mediaType === "video";

  return (
    <div className="flex items-center justify-center gap-4 px-6 py-6">
      <ControlButton onClick={toggleMute} active={isMuted} label={isMuted ? "Unmute" : "Mute"}>
        {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
      </ControlButton>

      {isVideoCall && (
        <ControlButton
          onClick={toggleVideo}
          active={!isVideoEnabled}
          label={isVideoEnabled ? "Turn off camera" : "Turn on camera"}
        >
          {isVideoEnabled ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
        </ControlButton>
      )}

      <ControlButton
        onClick={() => void toggleScreenShare()}
        active={isScreenSharing}
        label={isScreenSharing ? "Stop sharing" : "Share screen"}
      >
        {isScreenSharing ? <MonitorX className="h-5 w-5" /> : <MonitorUp className="h-5 w-5" />}
      </ControlButton>

      <ControlButton onClick={hangUp} destructive label="End call">
        <Phone className="h-5 w-5 rotate-[135deg]" />
      </ControlButton>
    </div>
  );
}
