import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/server";
import { demographicsSchema } from "@/lib/validations";
import { verifyRegistrationToken } from "@/lib/registration-token";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = demographicsSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation_error", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const registrationToken = request.headers.get("x-registration-token");
  const userId = verifyRegistrationToken(registrationToken);

  if (!userId) {
    return NextResponse.json(
      { error: "invalid_or_expired_token" },
      { status: 401 }
    );
  }

  const admin = createAdminSupabaseClient();

  const { error } = await admin
    .schema("private")
    .from("user_security")
    .update({ date_of_birth: parsed.data.dateOfBirth })
    .eq("user_id", userId);

  if (error) {
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  await admin
    .from("profiles")
    .update({ onboarding_step: 2 })
    .eq("id", userId)
    .lt("onboarding_step", 2);

  return NextResponse.json({ ok: true }, { status: 200 });
}
