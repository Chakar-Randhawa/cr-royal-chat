/**
 * End-to-end encryption for Secret Chats — window.crypto.subtle only,
 * no crypto library dependency.
 *
 * One deliberate, documented deviation from the original spec: X25519
 * is NOT implemented by SubtleCrypto in shipping browsers today (Chrome,
 * Firefox, and Safari all expose ECDH only for the NIST P-256/P-384/P-521
 * curves via crypto.subtle.generateKey — X25519 exists only behind
 * experimental flags in some engines). P-256 ECDH is the correct,
 * actually-interoperable choice for a browser-native implementation
 * with zero dependencies, and it provides the same security property
 * that matters here: a fresh, non-extractable ephemeral private key
 * per session that never leaves this module.
 *
 * Key lifecycle, matching "ephemeral" in the literal cryptographic
 * sense: a new ECDH keypair is generated every time a Secret Chat
 * session starts (each mount of the secret-mode hook performs a fresh
 * handshake with the other party). The private key is generated
 * non-extractable and is used exactly once, to derive a shared
 * AES-GCM key via ECDH — it is never exported, never serialized, and
 * is garbage-collected the moment the session ends. Messages
 * encrypted under a previous session's key are, by design, not
 * decryptable in a new session: that's forward secrecy actually
 * working, not a bug to work around. (A sessionStorage-based key
 * cache was considered and deliberately rejected — if one party
 * refreshes and the other doesn't, they'd derive mismatched keys from
 * an old cached secret vs. a fresh handshake, silently breaking
 * decryption in a way that's hard to diagnose. Correctness beats
 * refresh-convenience here.)
 */

const ECDH_CURVE = "P-256";
const AES_ALGO = "AES-GCM";
const AES_KEY_LENGTH = 256;
const IV_LENGTH_BYTES = 12;

export interface EphemeralKeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
}

export interface EncryptedPayload {
  ciphertext: string; // base64
  iv: string; // base64
}

function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return window.btoa(binary);
}

function base64ToBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Generates a fresh ECDH keypair for one Secret Chat session. The
 * private key is non-extractable — SubtleCrypto enforces this at the
 * platform level, so it cannot be exported, serialized, or leaked via
 * any code path in this module even by mistake.
 */
export async function generateEphemeralKeyPair(): Promise<EphemeralKeyPair> {
  const keyPair = await window.crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: ECDH_CURVE },
    false, // private key not extractable — non-negotiable
    ["deriveKey"]
  );
  return { publicKey: keyPair.publicKey, privateKey: keyPair.privateKey };
}

/** Public keys are safe to transmit in the clear over the Ably
 * signaling channel — that's the entire point of asymmetric exchange. */
export async function exportPublicKey(key: CryptoKey): Promise<string> {
  const raw = await window.crypto.subtle.exportKey("spki", key);
  return bufferToBase64(raw);
}

export async function importPeerPublicKey(base64: string): Promise<CryptoKey> {
  const raw = base64ToBuffer(base64);
  return window.crypto.subtle.importKey(
    "spki",
    raw,
    { name: "ECDH", namedCurve: ECDH_CURVE },
    true,
    []
  );
}

/**
 * Derives the shared AES-GCM key both parties will arrive at
 * independently — my private key + their public key produces the
 * identical result as their private key + my public key, without
 * either private key ever being transmitted.
 */
export async function deriveSharedKey(
  myPrivateKey: CryptoKey,
  peerPublicKey: CryptoKey
): Promise<CryptoKey> {
  return window.crypto.subtle.deriveKey(
    { name: "ECDH", public: peerPublicKey },
    myPrivateKey,
    { name: AES_ALGO, length: AES_KEY_LENGTH },
    true, // extractable — allows optional tab-scoped sessionStorage caching, see module doc
    ["encrypt", "decrypt"]
  );
}

export async function encryptMessage(key: CryptoKey, plaintext: string): Promise<EncryptedPayload> {
  const iv = window.crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  const encoded = new TextEncoder().encode(plaintext);

  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    { name: AES_ALGO, iv },
    key,
    encoded
  );

  return {
    ciphertext: bufferToBase64(ciphertextBuffer),
    iv: bufferToBase64(iv.buffer),
  };
}

export async function decryptMessage(key: CryptoKey, payload: EncryptedPayload): Promise<string> {
  const ciphertext = base64ToBuffer(payload.ciphertext);
  const iv = new Uint8Array(base64ToBuffer(payload.iv));

  const plaintextBuffer = await window.crypto.subtle.decrypt(
    { name: AES_ALGO, iv },
    key,
    ciphertext
  );

  return new TextDecoder().decode(plaintextBuffer);
}
