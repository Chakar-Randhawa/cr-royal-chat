import "server-only";

interface GeoJsResponse {
  country_code?: string;
  country?: string;
  ip?: string;
}

const GEOJS_ENDPOINT = "https://get.geojs.io/v1/ip/country.json";

/**
 * Resolves a country code (e.g. "PK", "GB", "AU") from a request IP
 * using GeoJS. Runs server-side only — the client never sees the
 * resolved country, only the resulting phone dial-code prefix.
 * Falls back to null on any failure so registration never blocks on
 * a third-party outage.
 */
export async function resolveCountryFromIp(ip: string | null): Promise<string | null> {
  if (!ip || ip === "127.0.0.1" || ip === "::1") {
    return null;
  }

  try {
    const url = `${GEOJS_ENDPOINT}?ip=${encodeURIComponent(ip)}`;
    const res = await fetch(url, {
      method: "GET",
      signal: AbortSignal.timeout(2500),
      headers: { Accept: "application/json" },
    });

    if (!res.ok) return null;

    const data = (await res.json()) as GeoJsResponse;
    return data.country_code ?? null;
  } catch {
    return null;
  }
}

/**
 * Extracts the caller's IP from standard proxy headers. Vercel and
 * most edge platforms populate x-forwarded-for; fall back to
 * x-real-ip for other hosts.
 */
export function extractClientIp(headers: Headers): string | null {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0]?.trim() ?? null;
  }
  return headers.get("x-real-ip");
}
