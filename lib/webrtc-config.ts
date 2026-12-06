/**
 * ICE server list for RTCPeerConnection. STUN-only works for the
 * common case (both peers behind simple/full-cone NATs), but fails
 * for symmetric NAT — common on carrier-grade mobile networks — where
 * a relay (TURN) is the only thing that actually connects the call.
 * TURN credentials are configured via environment variables so any
 * free-tier provider (Metered, Twilio, self-hosted coturn) can be
 * dropped in without a code change; with none configured, calls still
 * work for the STUN-only case and simply won't traverse symmetric NAT.
 */
export function getIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ];

  const turnUrl = process.env.NEXT_PUBLIC_TURN_SERVER_URL;
  const turnUsername = process.env.NEXT_PUBLIC_TURN_SERVER_USERNAME;
  const turnCredential = process.env.NEXT_PUBLIC_TURN_SERVER_CREDENTIAL;

  if (turnUrl && turnUsername && turnCredential) {
    servers.push({
      urls: turnUrl.split(",").map((url) => url.trim()),
      username: turnUsername,
      credential: turnCredential,
    });
  }

  return servers;
}

export function getRtcConfig(): RTCConfiguration {
  return {
    iceServers: getIceServers(),
    iceCandidatePoolSize: 4,
  };
}
