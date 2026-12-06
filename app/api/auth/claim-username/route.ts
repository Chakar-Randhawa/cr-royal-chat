import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { usernameSchema } from "@/lib/validations";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = usernameSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation_error", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { error } = await supabase.rpc("claim_username", {
    p_username: parsed.data.username,
  });

  if (error) {
    const isTaken = error.message.includes("username_taken");
    return NextResponse.json(
      { error: isTaken ? "username_taken" : "internal_error" },
      { status: isTaken ? 409 : 500 }
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
