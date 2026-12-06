import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/server";

/**
 * Fallback cleanup path for self-destruct messages, independent of
 * pg_cron. Point an external scheduler at this route roughly once a
 * minute. If pg_cron is already running inside Postgres (the primary
 * path — see the migration), this route mostly finds nothing to do
 * and is a harmless no-op; it only matters on plans/self-hosted
 * setups where pg_cron isn't available.
 *
 * Accepts GET with an `Authorization: Bearer <CRON_SECRET>` header —
 * that's how Vercel Cron actually invokes scheduled routes (GET, not
 * POST, with that specific header format), which is what
 * vercel.json's crons entry for this path relies on. Also accepts
 * POST with an `x-cron-secret` header for schedulers that aren't
 * Vercel (a GitHub Actions cron job, cron-job.org, self-hosted
 * cron hitting curl, etc.) — same authorization check either way,
 * just matching whichever convention the caller uses.
 *
 * Not the source of the user-visible "message disappears instantly"
 * experience — that's client-side countdown + Ably broadcast (see
 * hooks/use-chat-messages.ts) and RLS already hiding expired rows
 * regardless of whether this route has run yet. This route is purely
 * about eventually freeing the storage.
 */
async function purge(request: NextRequest): Promise<NextResponse> {
  const configuredSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  const customHeader = request.headers.get("x-cron-secret");

  const providedSecret = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : customHeader;

  if (!configuredSecret || providedSecret !== configuredSecret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.rpc("purge_expired_messages");

  if (error) {
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, deleted: data ?? 0 }, { status: 200 });
}

export async function GET(request: NextRequest) {
  return purge(request);
}

export async function POST(request: NextRequest) {
  return purge(request);
}
