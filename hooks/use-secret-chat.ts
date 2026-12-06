"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAblyClient } from "@/components/realtime/ably-provider";
import { typingChannelName, type SecretKeyAnnouncePayload } from "@/lib/chat-types";
import {
  decryptMessage,
  deriveSharedKey,
  encryptMessage,
  exportPublicKey,
  generateEphemeralKeyPair,
  importPeerPublicKey,
  type EncryptedPayload,
} from "@/lib/crypto-e2ee";

export type SecretChatStatus = "inactive" | "handshaking" | "ready" | "failed";

interface UseSecretChatResult {
  status: SecretChatStatus;
  enable: () => void;
  disable: () => void;
  encryptForSend: (plaintext: string) => Promise<EncryptedPayload | null>;
  decrypt: (payload: EncryptedPayload) => Promise<string | null>;
}

/**
 * One ECDH handshake per activation, scoped to this hook instance —
 * see lib/crypto-e2ee.ts for why this is deliberately not cached
 * across page refreshes. Rides the room's existing typing channel
 * rather than a dedicated one, since the capability grant for it is
 * already in place for every room member.
 */
export function useSecretChat(roomId: string, selfUserId: string): UseSecretChatResult {
  const { client } = useAblyClient();
  const [status, setStatus] = useState<SecretChatStatus>("inactive");
  const sharedKeyRef = useRef<CryptoKey | null>(null);
  const privateKeyRef = useRef<CryptoKey | null>(null);

  const enable = useCallback(() => {
    setStatus("handshaking");
  }, []);

  const disable = useCallback(() => {
    setStatus("inactive");
    sharedKeyRef.current = null;
    privateKeyRef.current = null;
  }, []);

  useEffect(() => {
    if (status !== "handshaking" || !client) return;

    let cancelled = false;
    const channel = client.channels.get(typingChannelName(roomId));

    async function beginHandshake() {
      try {
        const { publicKey, privateKey } = await generateEphemeralKeyPair();
        privateKeyRef.current = privateKey;

        const exportedPublicKey = await exportPublicKey(publicKey);

        channel.subscribe("secret-key-announce", async (message) => {
          if (cancelled) return;
          const payload = message.data as SecretKeyAnnouncePayload;
          if (payload.senderId === selfUserId) return; // ignore our own echoed announce
          if (!privateKeyRef.current) return;

          try {
            const peerPublicKey = await importPeerPublicKey(payload.publicKey);
            const sharedKey = await deriveSharedKey(privateKeyRef.current, peerPublicKey);
            if (cancelled) return;
            sharedKeyRef.current = sharedKey;
            setStatus("ready");
          } catch {
            if (!cancelled) setStatus("failed");
          }
        });

        const announcePayload: SecretKeyAnnouncePayload = {
          senderId: selfUserId,
          publicKey: exportedPublicKey,
        };
        await channel.publish("secret-key-announce", announcePayload);
      } catch {
        if (!cancelled) setStatus("failed");
      }
    }

    void beginHandshake();

    return () => {
      cancelled = true;
      channel.unsubscribe("secret-key-announce");
    };
  }, [status, client, roomId, selfUserId]);

  const encryptForSend = useCallback(async (plaintext: string): Promise<EncryptedPayload | null> => {
    if (!sharedKeyRef.current) return null;
    return encryptMessage(sharedKeyRef.current, plaintext);
  }, []);

  const decrypt = useCallback(async (payload: EncryptedPayload): Promise<string | null> => {
    if (!sharedKeyRef.current) return null;
    try {
      return await decryptMessage(sharedKeyRef.current, payload);
    } catch {
      return null;
    }
  }, []);

  return { status, enable, disable, encryptForSend, decrypt };
}
