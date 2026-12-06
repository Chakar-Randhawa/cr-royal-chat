import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient, createAdminSupabaseClient } from "@/lib/supabase/server";
import { usernameSchema } from "@/lib/validations";
import { isReservedUsername } from "@/lib/reserved-usernames";
import { extractClientIp } from "@/lib/geolocation";

export type UsernameCheckReason =
  | "available"
  | "invalid_format"
  | "reserved"
  | "taken"
  | "unauthenticated"
  | "rate_limited";

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get("username") ?? "";

  const parsed = usernameSchema.safeParse({ username });
  if (!parsed.success) {
    return NextResponse.json<{ available: boolean; reason: UsernameCheckReason }>(
      { available: false, reason: "invalid_format" },
      { status: 200 }
    );
  }

  if (isReservedUsername(parsed.data.username)) {
    return NextResponse.json<{ available: boolean; reason: UsernameCheckReason }>(
      { available: false, reason: "reserved" },
      { status: 200 }
    );
  }

  const admin = createAdminSupabaseClient();
  const clientIp = extractClientIp(request.headers);

  const { data: withinLimit } = await admin.rpc("check_rate_limit", {
    p_bucket: "username_check",
    p_identifier: clientIp ?? "unknown",
    p_max_attempts: 40,
    p_window: "1 minute",
  });

  if (!withinLimit) {
    return NextResponse.json<{ available: boolean; reason: UsernameCheckReason }>(
      { available: false, reason: "rate_limited" },
      { status: 429 }
    );
  }

  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json<{ available: boolean; reason: UsernameCheckReason }>(
      { available: false, reason: "unauthenticated" },
      { status: 401 }
    );
  }

  const { data: existing, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("username", parsed.data.username)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }

  const isOwnCurrentUsername = existing?.id === user.id;
  const available = !existing || isOwnCurrentUsername;

  return NextResponse.json<{ available: boolean; reason: UsernameCheckReason }>(
    { available, reason: available ? "available" : "taken" },
    { status: 200 }
  );
}
