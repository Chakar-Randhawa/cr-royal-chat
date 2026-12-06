export type CallMediaType = "audio" | "video";

export type CallStatus = "idle" | "outgoing" | "incoming" | "connected" | "disconnected";

export function callChannelName(roomId: string): string {
  return `call:${roomId}`;
}

export const CALL_RING_TIMEOUT_MS = 30_000;

export interface CallPeerInfo {
  userId: string;
  username: string;
  avatarColor: string;
}

export type CallSignal =
  | {
      type: "call-offer";
      callId: string;
      roomId: string;
      mediaType: CallMediaType;
      sdp: string;
      caller: CallPeerInfo;
    }
  | {
      type: "call-answer";
      callId: string;
      roomId: string;
      sdp: string;
    }
  | {
      type: "ice-candidate";
      callId: string;
      roomId: string;
      senderId: string;
      candidate: RTCIceCandidateInit;
    }
  | {
      type: "call-hangup";
      callId: string;
      roomId: string;
      reason: "declined" | "timeout" | "ended" | "busy" | "failed";
    };

export interface ActiveCall {
  callId: string;
  roomId: string;
  peer: CallPeerInfo;
  mediaType: CallMediaType;
  isInitiator: boolean;
}
