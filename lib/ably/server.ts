import "server-only";
import Ably from "ably";

let restClient: Ably.Rest | null = null;

/**
 * Singleton Ably REST client for token minting. The full API key lives
 * only here, server-side — the browser only ever receives short-lived,
 * capability-scoped TokenRequests from /api/realtime/ably-token.
 */
export function getAblyRestClient(): Ably.Rest {
  if (restClient) return restClient;

  const apiKey = process.env.ABLY_API_KEY;
  if (!apiKey) {
    throw new Error("Missing ABLY_API_KEY environment variable.");
  }

  restClient = new Ably.Rest({ key: apiKey });
  return restClient;
}
