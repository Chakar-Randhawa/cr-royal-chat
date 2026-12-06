import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isThemeName } from "@/lib/themes";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const theme = typeof body?.theme === "string" ? body.theme : null;

  if (!isThemeName(theme)) {
    return NextResponse.json({ error: "invalid_theme" }, { status: 400 });
  }

  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Not an error: theme works fully client-side via localStorage.
  // Server sync is a nice-to-have for logged-in, onboarded users only.
  if (!user) {
    return NextResponse.json({ synced: false }, { status: 200 });
  }

  const { error } = await supabase.rpc("update_profile_settings", {
    p_bio: null,
    p_avatar_color: null,
    p_theme: theme,
  });

  if (error) {
    return NextResponse.json({ synced: false }, { status: 200 });
  }

  return NextResponse.json({ synced: true }, { status: 200 });
}
