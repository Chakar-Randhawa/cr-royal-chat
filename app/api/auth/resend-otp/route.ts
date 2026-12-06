import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { extractClientIp } from "@/lib/geolocation";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email : null;

  if (!email) {
    return NextResponse.json({ error: "validation_error" }, { status: 400 });
  }

  const admin = createAdminSupabaseClient();
  const clientIp = extractClientIp(request.headers);

  const { data: withinLimit } = await admin.rpc("check_rate_limit", {
    p_bucket: "otp_resend",
    p_identifier: `${clientIp ?? "unknown"}:${email}`,
    p_max_attempts: 3,
    p_window: "10 minutes",
  });

  if (!withinLimit) {
    return NextResponse.json(
      { error: "rate_limited", message: "Please wait before requesting another code." },
      { status: 429 }
    );
  }

  const { error } = await admin.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false },
  });

  if (error) {
    return NextResponse.json({ error: "otp_send_failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
