import "server-only";
import webpush from "web-push";

let configured = false;

function ensureConfigured() {
  if (configured) return;

  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;

  if (!publicKey || !privateKey || !subject) {
    throw new Error(
      "Missing VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, or VAPID_SUBJECT environment variables."
    );
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
}

export interface PushPayload {
  title: string;
  body: string;
  roomId?: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  authKey: string;
}

export type PushSendResult =
  | { status: "sent" }
  | { status: "expired" } // subscription is gone (410/404) — caller should delete it
  | { status: "error"; message: string };

/**
 * Sends a single Web Push notification. Distinguishes an expired/
 * revoked subscription (410 Gone or 404 Not Found from the push
 * service) from any other failure, since the former means the caller
 * should clean up that subscription row rather than retry it.
 */
export async function sendPushNotification(
  subscription: PushSubscriptionRecord,
  payload: PushPayload
): Promise<PushSendResult> {
  ensureConfigured();

  try {
    await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.authKey },
      },
      JSON.stringify(payload)
    );
    return { status: "sent" };
  } catch (err) {
    const statusCode =
      err && typeof err === "object" && "statusCode" in err
        ? (err as { statusCode: number }).statusCode
        : undefined;

    if (statusCode === 404 || statusCode === 410) {
      return { status: "expired" };
    }

    return {
      status: "error",
      message: err instanceof Error ? err.message : "Unknown push error",
    };
  }
}
