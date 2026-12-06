"use client";

import { useCallback, useRef, useState } from "react";
import { getRtcConfig } from "@/lib/webrtc-config";
import type { CallMediaType } from "@/lib/call-types";

export type ConnectionState = RTCPeerConnectionState;

interface UseWebRtcCallOptions {
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onConnectionStateChange?: (state: ConnectionState) => void;
}

interface UseWebRtcCallResult {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  connectionState: ConnectionState;
  startLocalMedia: (mediaType: CallMediaType) => Promise<MediaStream>;
  createOffer: (mediaType: CallMediaType) => Promise<RTCSessionDescriptionInit>;
  createAnswer: (remoteSdp: RTCSessionDescriptionInit) => Promise<RTCSessionDescriptionInit>;
  applyAnswer: (remoteSdp: RTCSessionDescriptionInit) => Promise<void>;
  addRemoteIceCandidate: (candidate: RTCIceCandidateInit) => Promise<void>;
  toggleMute: () => void;
  toggleVideo: () => void;
  startScreenShare: () => Promise<void>;
  stopScreenShare: () => Promise<void>;
  cleanup: () => void;
}

/**
 * Owns exactly one RTCPeerConnection's lifecycle at a time. Signaling
 * transport (how an offer/answer/candidate actually reaches the other
 * peer) is intentionally not this hook's concern — it only produces
 * and consumes SDP/ICE payloads via plain return values and the
 * onIceCandidate callback, leaving the caller (CallingContext) to
 * relay them over Ably.
 */
export function useWebRtcCall({
  onIceCandidate,
  onConnectionStateChange,
}: UseWebRtcCallOptions): UseWebRtcCallResult {
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const pendingRemoteCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoEnabled, setIsVideoEnabled] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>("new");

  function ensurePeerConnectionImpl(): RTCPeerConnection {
    if (pcRef.current) return pcRef.current;

    const pc = new RTCPeerConnection(getRtcConfig());

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        onIceCandidate(event.candidate.toJSON());
      }
    };

    pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (stream) setRemoteStream(stream);
    };

    pc.onconnectionstatechange = () => {
      setConnectionState(pc.connectionState);
      onConnectionStateChange?.(pc.connectionState);
    };

    pcRef.current = pc;
    return pc;
  }

  // Stable identity across renders (deps only change if the caller's
  // own callbacks change) so every useCallback below can safely list
  // it as a dependency without re-creating on every render.
  const ensurePeerConnection = useCallback(
    ensurePeerConnectionImpl,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onIceCandidate, onConnectionStateChange]
  );

  const startLocalMedia = useCallback(async (mediaType: CallMediaType): Promise<MediaStream> => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: mediaType === "video" ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });

    localStreamRef.current = stream;
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) cameraTrackRef.current = videoTrack;
    setLocalStream(stream);
    setIsVideoEnabled(mediaType === "video");

    const pc = ensurePeerConnection();
    for (const track of stream.getTracks()) {
      pc.addTrack(track, stream);
    }

    return stream;
  }, [ensurePeerConnection]);

  const createOffer = useCallback(async (mediaType: CallMediaType): Promise<RTCSessionDescriptionInit> => {
    await startLocalMedia(mediaType);
    const pc = ensurePeerConnection();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    return offer;
  }, [startLocalMedia, ensurePeerConnection]);

  const createAnswer = useCallback(
    async (remoteSdp: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit> => {
      const pc = ensurePeerConnection();
      await pc.setRemoteDescription(new RTCSessionDescription(remoteSdp));

      for (const candidate of pendingRemoteCandidatesRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
      pendingRemoteCandidatesRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      return answer;
    },
    [ensurePeerConnection]
  );

  const applyAnswer = useCallback(async (remoteSdp: RTCSessionDescriptionInit): Promise<void> => {
    const pc = ensurePeerConnection();
    await pc.setRemoteDescription(new RTCSessionDescription(remoteSdp));

    for (const candidate of pendingRemoteCandidatesRef.current) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate));
    }
    pendingRemoteCandidatesRef.current = [];
  }, [ensurePeerConnection]);

  const addRemoteIceCandidate = useCallback(async (candidate: RTCIceCandidateInit): Promise<void> => {
    const pc = pcRef.current;
    // A candidate can legitimately arrive before the remote SDP has
    // been applied (offer/answer and ICE candidates race over the
    // network independently) — queue it and flush once the remote
    // description is set, rather than dropping or erroring.
    if (!pc || !pc.remoteDescription) {
      pendingRemoteCandidatesRef.current.push(candidate);
      return;
    }
    await pc.addIceCandidate(new RTCIceCandidate(candidate));
  }, []);

  const toggleMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !isMuted;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setIsMuted(nextMuted);
  }, [isMuted]);

  const toggleVideo = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextEnabled = !isVideoEnabled;
    for (const track of stream.getVideoTracks()) {
      track.enabled = nextEnabled;
    }
    setIsVideoEnabled(nextEnabled);
  }, [isVideoEnabled]);

  const startScreenShare = useCallback(async (): Promise<void> => {
    const pc = pcRef.current;
    if (!pc) return;

    const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    const screenTrack = screenStream.getVideoTracks()[0];
    if (!screenTrack) return;

    screenStreamRef.current = screenStream;

    // Swap the outbound video track on the existing sender in place —
    // this is a renegotiation-free operation, so the audio track (a
    // separate sender entirely) is never touched and the call never
    // drops or re-establishes.
    const videoSender = pc.getSenders().find((sender) => sender.track?.kind === "video");
    if (videoSender) {
      await videoSender.replaceTrack(screenTrack);
    }

    // The local self-view should reflect what's actually being sent.
    setLocalStream((prev) => {
      if (!prev) return prev;
      const next = new MediaStream(prev.getAudioTracks());
      next.addTrack(screenTrack);
      return next;
    });

    setIsScreenSharing(true);

    // The browser's native "Stop sharing" control (or the OS picker
    // being dismissed) ends the track directly — listen for that so
    // the UI and outbound stream fall back to the camera automatically.
    screenTrack.addEventListener("ended", () => {
      void stopScreenShare();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopScreenShare = useCallback(async (): Promise<void> => {
    const pc = pcRef.current;
    const cameraTrack = cameraTrackRef.current;

    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;

    if (pc && cameraTrack) {
      const videoSender = pc.getSenders().find((sender) => sender.track?.kind === "video");
      if (videoSender) {
        await videoSender.replaceTrack(cameraTrack);
      }
    }

    setLocalStream((prev) => {
      if (!prev || !cameraTrack) return prev;
      const next = new MediaStream(prev.getAudioTracks());
      next.addTrack(cameraTrack);
      return next;
    });

    setIsScreenSharing(false);
  }, []);

  const cleanup = useCallback(() => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    screenStreamRef.current = null;
    cameraTrackRef.current = null;
    pendingRemoteCandidatesRef.current = [];

    pcRef.current?.close();
    pcRef.current = null;

    setLocalStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsVideoEnabled(true);
    setIsScreenSharing(false);
    setConnectionState("new");
  }, []);

  return {
    localStream,
    remoteStream,
    isMuted,
    isVideoEnabled,
    isScreenSharing,
    connectionState,
    startLocalMedia,
    createOffer,
    createAnswer,
    applyAnswer,
    addRemoteIceCandidate,
    toggleMute,
    toggleVideo,
    startScreenShare,
    stopScreenShare,
    cleanup,
  };
}
