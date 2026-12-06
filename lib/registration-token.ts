import "server-only";
import crypto from "node:crypto";

const TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes to complete onboarding

function getSecret(): string {
  const secret = process.env.REGISTRATION_TOKEN_SECRET;
  if (!secret) {
    throw new Error("Missing REGISTRATION_TOKEN_SECRET environment variable.");
  }
  return secret;
}

interface TokenPayload {
  userId: string;
  exp: number;
}

/**
 * Signs a compact, HMAC-verified token binding a browser session to
 * the user id created in Step 1, so Steps 2 and 3 (which run before
 * the Supabase Auth session exists) can't be spoofed by a client
 * simply sending someone else's user id in the request body.
 */
export function signRegistrationToken(userId: string): string {
  const payload: TokenPayload = { userId, exp: Date.now() + TOKEN_TTL_MS };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(payloadB64)
    .digest("base64url");
  return `${payloadB64}.${signature}`;
}

export function verifyRegistrationToken(token: string | undefined | null): string | null {
  if (!token || !token.includes(".")) return null;

  const [payloadB64, signature] = token.split(".");
  if (!payloadB64 || !signature) return null;

  const expectedSignature = crypto
    .createHmac("sha256", getSecret())
    .update(payloadB64)
    .digest("base64url");

  const providedBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expectedSignature);

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf-8")
    ) as TokenPayload;

    if (payload.exp < Date.now()) return null;

    return payload.userId;
  } catch {
    return null;
  }
}
