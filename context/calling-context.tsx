"use client";

import * as React from "react";
import type Ably from "ably";
import { useAblyClient } from "@/components/realtime/ably-provider";
import { useWebRtcCall, type ConnectionState } from "@/hooks/use-webrtc-call";
import { createClient } from "@/lib/supabase/client";
import {
  callChannelName,
  CALL_RING_TIMEOUT_MS,
  type ActiveCall,
  type CallMediaType,
  type CallPeerInfo,
  type CallSignal,
  type CallStatus,
} from "@/lib/call-types";

interface CallingContextValue {
  status: CallStatus;
  activeCall: ActiveCall | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  connectionState: ConnectionState;
  /** Set specifically when getUserMedia fails because the browser
   * blocked camera/mic access (denied permission, no device present,
   * or the device is in use by another app) — distinct from a generic
   * connection failure so the UI can show actionable guidance instead
   * of just "call failed". */
  permissionError: CallPermissionError | null;
  startCall: (roomId: string, peer: CallPeerInfo, mediaType: CallMediaType) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => void;
  hangUp: () => void;
  toggleMute: () => void;
  toggleVideo: () => void;
  toggleScreenShare: () => Promise<void>;
  clearPermissionError: () => void;
}

export type CallPermissionError = "denied" | "not_found" | "in_use" | "unknown";

function classifyMediaError(err: unknown): CallPermissionError {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") return "denied";
    if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") return "not_found";
    if (err.name === "NotReadableError" || err.name === "TrackStartError") return "in_use";
  }
  return "unknown";
}

const CallingContext = React.createContext<CallingContextValue | null>(null);

interface PendingOffer {
  callId: string;
  roomId: string;
  mediaType: CallMediaType;
  sdp: RTCSessionDescriptionInit;
  caller: CallPeerInfo;
}

export function CallingProvider({
  selfUserId,
  children,
}: {
  selfUserId: string;
  children: React.ReactNode;
}) {
  const { client: ablyClient } = useAblyClient();
  const supabase = createClient();

  const [status, setStatus] = React.useState<CallStatus>("idle");
  const [activeCall, setActiveCall] = React.useState<ActiveCall | null>(null);
  const [pendingOffer, setPendingOffer] = React.useState<PendingOffer | null>(null);
  const [permissionError, setPermissionError] = React.useState<CallPermissionError | null>(null);

  const channelsRef = React.useRef<Map<string, Ably.RealtimeChannel>>(new Map());
  const ringTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const disconnectResetRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const ringtoneRef = React.useRef<HTMLAudioElement | null>(null);
  const activeCallRef = React.useRef<ActiveCall | null>(null);
  const statusRef = React.useRef<CallStatus>("idle");

  React.useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);
  React.useEffect(() => {
    statusRef.current = status;
  }, [status]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const audio = new Audio("/sounds/ringtone.wav");
    audio.loop = true;
    ringtoneRef.current = audio;
    return () => {
      audio.pause();
    };
  }, []);

  function playRingtone() {
    void ringtoneRef.current?.play().catch(() => {
      // Autoplay can be blocked until the user has interacted with the
      // page at least once — the visible incoming-call modal is the
      // fallback signal in that case, so a blocked ringtone is not a
      // functional failure, just a quieter one.
    });
  }

  function stopRingtone() {
    const audio = ringtoneRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
  }

  function clearRingTimeout() {
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
  }

  const webrtc = useWebRtcCall({
    onIceCandidate: (candidate) => {
      const call = activeCallRef.current;
      if (!call) return;
      publishSignal(call.roomId, {
        type: "ice-candidate",
        callId: call.callId,
        roomId: call.roomId,
        senderId: selfUserId,
        candidate,
      });
    },
    onConnectionStateChange: (state) => {
      if (state === "failed" || state === "closed") {
        endCallLocally("failed");
      }
    },
  });

  function publishSignal(roomId: string, signal: CallSignal) {
    const channel = channelsRef.current.get(roomId);
    if (!channel) return;
    void channel.publish(signal.type, signal);
  }

  function resetToIdleSoon() {
    disconnectResetRef.current = setTimeout(() => {
      setStatus("idle");
      setActiveCall(null);
      disconnectResetRef.current = null;
    }, 1500);
  }

  function endCallLocally(reason: "declined" | "timeout" | "ended" | "busy" | "failed") {
    clearRingTimeout();
    stopRingtone();
    webrtc.cleanup();
    setPendingOffer(null);

    if (statusRef.current === "idle") return;

    setStatus("disconnected");
    resetToIdleSoon();
    void reason; // surfaced via UI copy in the modal/stage components, not logged server-side
  }

  // ---------------------------------------------------------------
  // Signal handling — one handler shared by every subscribed room
  // channel, since the payload always carries its own roomId/callId.
  // ---------------------------------------------------------------
  function handleSignal(signal: CallSignal) {
    switch (signal.type) {
      case "call-offer": {
        if (statusRef.current !== "idle") {
          // Already on a call elsewhere — auto-decline as busy rather
          // than silently dropping the offer, so the caller's UI
          // reflects what actually happened.
          publishSignal(signal.roomId, {
            type: "call-hangup",
            callId: signal.callId,
            roomId: signal.roomId,
            reason: "busy",
          });
          return;
        }

        setPendingOffer({
          callId: signal.callId,
          roomId: signal.roomId,
          mediaType: signal.mediaType,
          sdp: { type: "offer", sdp: signal.sdp },
          caller: signal.caller,
        });
        setActiveCall({
          callId: signal.callId,
          roomId: signal.roomId,
          peer: signal.caller,
          mediaType: signal.mediaType,
          isInitiator: false,
        });
        setStatus("incoming");
        playRingtone();

        clearRingTimeout();
        ringTimeoutRef.current = setTimeout(() => {
          publishSignal(signal.roomId, {
            type: "call-hangup",
            callId: signal.callId,
            roomId: signal.roomId,
            reason: "timeout",
          });
          endCallLocally("timeout");
        }, CALL_RING_TIMEOUT_MS);
        return;
      }

      case "call-answer": {
        const call = activeCallRef.current;
        if (!call || call.callId !== signal.callId) return;
        void webrtc.applyAnswer({ type: "answer", sdp: signal.sdp }).then(() => {
          setStatus("connected");
        });
        return;
      }

      case "ice-candidate": {
        if (signal.senderId === selfUserId) return;
        const call = activeCallRef.current;
        if (!call || call.callId !== signal.callId) return;
        void webrtc.addRemoteIceCandidate(signal.candidate);
        return;
      }

      case "call-hangup": {
        const call = activeCallRef.current;
        if (!call || call.callId !== signal.callId) return;
        endCallLocally(signal.reason);
        return;
      }
    }
  }

  // ---------------------------------------------------------------
  // Subscribe to every room's call channel — a call can arrive from
  // anywhere in the app, not just an open ChatWindow, so this lives
  // at the provider level rather than per-room.
  // ---------------------------------------------------------------
  React.useEffect(() => {
    if (!ablyClient) return;
    let cancelled = false;
    // Captured once — channelsRef.current is the same Map instance for
    // this provider's whole lifetime (mutated in place, never
    // reassigned), so capturing it here and using it in cleanup below
    // is safe and is what lets ESLint verify it directly rather than
    // trusting a read of the ref performed inside the cleanup closure.
    const channels = channelsRef.current;

    async function subscribeToRoom(roomId: string) {
      if (channels.has(roomId)) return;
      const channel = ablyClient!.channels.get(callChannelName(roomId));
      channel.subscribe((message) => {
        handleSignal(message.data as CallSignal);
      });
      channels.set(roomId, channel);
    }

    async function loadRoomsAndSubscribe() {
      const { data } = await supabase.from("room_participants").select("room_id").eq("user_id", selfUserId);
      if (cancelled || !data) return;
      for (const row of data) {
        void subscribeToRoom(row.room_id);
      }
    }

    void loadRoomsAndSubscribe();

    // New rooms created after mount (e.g. starting a fresh chat)
    // still need call-channel coverage immediately, not after a
    // full page reload.
    const roomsChannel = supabase
      .channel("calling:room-membership")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "room_participants", filter: `user_id=eq.${selfUserId}` },
        (payload) => {
          void subscribeToRoom((payload.new as { room_id: string }).room_id);
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabase.removeChannel(roomsChannel);
      for (const channel of channels.values()) {
        channel.unsubscribe();
      }
      channels.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ablyClient, selfUserId]);

  React.useEffect(() => {
    return () => {
      clearRingTimeout();
      if (disconnectResetRef.current) clearTimeout(disconnectResetRef.current);
    };
  }, []);

  const startCall = React.useCallback(
    async (roomId: string, peer: CallPeerInfo, mediaType: CallMediaType) => {
      if (statusRef.current !== "idle") return;

      setPermissionError(null);
      const callId = crypto.randomUUID();
      setActiveCall({ callId, roomId, peer, mediaType, isInitiator: true });
      setStatus("outgoing");

      try {
        const offer = await webrtc.createOffer(mediaType);
        const { data: selfProfile } = await supabase
          .from("profiles")
          .select("username, avatar_color")
          .eq("id", selfUserId)
          .single();

        publishSignal(roomId, {
          type: "call-offer",
          callId,
          roomId,
          mediaType,
          sdp: offer.sdp ?? "",
          caller: {
            userId: selfUserId,
            username: selfProfile?.username ?? "Unknown",
            avatarColor: selfProfile?.avatar_color ?? "#7C3AED",
          },
        });

        clearRingTimeout();
        ringTimeoutRef.current = setTimeout(() => {
          publishSignal(roomId, { type: "call-hangup", callId, roomId, reason: "timeout" });
          endCallLocally("timeout");
        }, CALL_RING_TIMEOUT_MS);
      } catch (err) {
        setPermissionError(classifyMediaError(err));
        endCallLocally("failed");
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selfUserId, webrtc]
  );

  const acceptCall = React.useCallback(async () => {
    const offer = pendingOffer;
    if (!offer) return;

    clearRingTimeout();
    stopRingtone();
    setPendingOffer(null);
    setPermissionError(null);

    try {
      await webrtc.startLocalMedia(offer.mediaType);
      const answer = await webrtc.createAnswer(offer.sdp);
      publishSignal(offer.roomId, {
        type: "call-answer",
        callId: offer.callId,
        roomId: offer.roomId,
        sdp: answer.sdp ?? "",
      });
      setStatus("connected");
    } catch (err) {
      setPermissionError(classifyMediaError(err));
      publishSignal(offer.roomId, {
        type: "call-hangup",
        callId: offer.callId,
        roomId: offer.roomId,
        reason: "failed",
      });
      endCallLocally("failed");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOffer, webrtc]);

  const declineCall = React.useCallback(() => {
    const offer = pendingOffer;
    if (!offer) return;
    publishSignal(offer.roomId, {
      type: "call-hangup",
      callId: offer.callId,
      roomId: offer.roomId,
      reason: "declined",
    });
    endCallLocally("declined");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingOffer]);

  const hangUp = React.useCallback(() => {
    const call = activeCallRef.current;
    if (!call) return;
    publishSignal(call.roomId, {
      type: "call-hangup",
      callId: call.callId,
      roomId: call.roomId,
      reason: "ended",
    });
    endCallLocally("ended");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleScreenShare = React.useCallback(async () => {
    if (webrtc.isScreenSharing) {
      await webrtc.stopScreenShare();
    } else {
      await webrtc.startScreenShare();
    }
  }, [webrtc]);

  const value: CallingContextValue = {
    status,
    activeCall,
    localStream: webrtc.localStream,
    remoteStream: webrtc.remoteStream,
    isMuted: webrtc.isMuted,
    isVideoEnabled: webrtc.isVideoEnabled,
    isScreenSharing: webrtc.isScreenSharing,
    connectionState: webrtc.connectionState,
    permissionError,
    startCall,
    acceptCall,
    declineCall,
    hangUp,
    toggleMute: webrtc.toggleMute,
    toggleVideo: webrtc.toggleVideo,
    toggleScreenShare,
    clearPermissionError: () => setPermissionError(null),
  };

  return <CallingContext.Provider value={value}>{children}</CallingContext.Provider>;
}

export function useCalling(): CallingContextValue {
  const ctx = React.useContext(CallingContext);
  if (!ctx) {
    throw new Error("useCalling must be used within a CallingProvider");
  }
  return ctx;
}
