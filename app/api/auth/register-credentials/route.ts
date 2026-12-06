import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { credentialsSchema } from "@/lib/validations";
import { extractClientIp, resolveCountryFromIp } from "@/lib/geolocation";
import { signRegistrationToken } from "@/lib/registration-token";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = credentialsSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation_error", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { email, password, phoneNumber } = parsed.data;
  const clientIp = extractClientIp(request.headers);
  const admin = createAdminSupabaseClient();

  // App-level rate limit: max 5 signup attempts per IP per hour,
  // independent of Supabase Auth's own internal limits.
  const { data: withinLimit, error: rateLimitError } = await admin.rpc(
    "check_rate_limit",
    {
      p_bucket: "signup",
      p_identifier: clientIp ?? "unknown",
      p_max_attempts: 5,
      p_window: "1 hour",
    }
  );

  if (rateLimitError) {
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  if (!withinLimit) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many signup attempts. Try again later." },
      { status: 429 }
    );
  }

  const countryCode = await resolveCountryFromIp(clientIp);

  const { data: signUpData, error: signUpError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: false,
    phone: phoneNumber,
    phone_confirm: true, // phone is used for backend analytics only, not verified via SMS
  });

  if (signUpError || !signUpData.user) {
    const isDuplicate = signUpError?.message.toLowerCase().includes("already registered");
    return NextResponse.json(
      {
        error: isDuplicate ? "email_taken" : "signup_failed",
        message: signUpError?.message ?? "Could not create account",
      },
      { status: isDuplicate ? 409 : 500 }
    );
  }

  const { error: rpcError } = await admin.rpc("complete_registration_step1", {
    p_user_id: signUpData.user.id,
    p_phone_number: phoneNumber,
    p_display_email: email,
    p_country_code: countryCode,
    p_ip: clientIp,
  });

  if (rpcError) {
    // Roll back the orphaned auth user so retries don't collide with
    // "email already registered" on a half-created account.
    await admin.auth.admin.deleteUser(signUpData.user.id);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  // Trigger the Step 3 email OTP now that the account exists.
  const { error: otpError } = await admin.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false },
  });

  if (otpError) {
    return NextResponse.json(
      { error: "otp_send_failed", message: otpError.message },
      { status: 500 }
    );
  }

  const registrationToken = signRegistrationToken(signUpData.user.id);

  return NextResponse.json({ registrationToken, countryCode }, { status: 200 });
}
