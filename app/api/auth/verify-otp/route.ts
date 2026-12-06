import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient, createAdminSupabaseClient } from "@/lib/supabase/server";
import { otpSchema } from "@/lib/validations";
import { verifyRegistrationToken } from "@/lib/registration-token";
import { extractClientIp } from "@/lib/geolocation";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = otpSchema.safeParse(body);

  if (!parsed.success || typeof body?.email !== "string") {
    return NextResponse.json(
      { error: "validation_error", details: parsed.success ? undefined : parsed.error.flatten() },
      { status: 400 }
    );
  }

  const registrationToken = request.headers.get("x-registration-token");
  const userId = verifyRegistrationToken(registrationToken);

  if (!userId) {
    return NextResponse.json({ error: "invalid_or_expired_token" }, { status: 401 });
  }

  const admin = createAdminSupabaseClient();
  const clientIp = extractClientIp(request.headers);

  // A 6-digit code is only 1,000,000 possibilities — without a limit
  // here, an attacker holding (or guessing) a valid registration
  // token could brute-force it well within the token's 30-minute
  // window. Keyed by the token's own user id, not just IP, so
  // multiple attackers behind the same NAT/VPN can't pool attempts
  // against a single account, and one attacker can't spread attempts
  // across IPs to dodge an IP-only limit either — both dimensions
  // have to independently clear the check.
  const [{ data: withinUserLimit }, { data: withinIpLimit }] = await Promise.all([
    admin.rpc("check_rate_limit", {
      p_bucket: "otp_verify_user",
      p_identifier: userId,
      p_max_attempts: 8,
      p_window: "10 minutes",
    }),
    admin.rpc("check_rate_limit", {
      p_bucket: "otp_verify_ip",
      p_identifier: clientIp ?? "unknown",
      p_max_attempts: 20,
      p_window: "10 minutes",
    }),
  ]);

  if (!withinUserLimit || !withinIpLimit) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many attempts. Please wait a few minutes and try again." },
      { status: 429 }
    );
  }

  // This client is cookie-bound: a successful verifyOtp call below
  // writes the resulting session into the response cookies directly,
  // which is exactly what Steps 4+ need to authenticate as this user.
  const supabase = createServerSupabaseClient();

  const { data, error } = await supabase.auth.verifyOtp({
    email: body.email,
    token: parsed.data.code,
    type: "email",
  });

  if (error || !data.user) {
    return NextResponse.json(
      { error: "invalid_otp", message: error?.message ?? "Verification failed" },
      { status: 400 }
    );
  }

  if (data.user.id !== userId) {
    // The verified email doesn't match the account this registration
    // token was issued for — reject rather than silently trusting it.
    return NextResponse.json({ error: "account_mismatch" }, { status: 403 });
  }

  await admin
    .from("profiles")
    .update({ onboarding_step: 3 })
    .eq("id", userId)
    .lt("onboarding_step", 3);

  return NextResponse.json({ ok: true }, { status: 200 });
}
