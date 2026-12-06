"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const profileSettingsSchema = z.object({
  bio: z
    .string()
    .max(160, "Bio must be 160 characters or fewer")
    .default(""),
  avatarColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Choose a valid color"),
});

export interface ProfileUpdateState {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Partial<Record<"bio" | "avatarColor", string[]>>;
}

export const initialProfileUpdateState: ProfileUpdateState = { status: "idle" };

export async function updateProfileSettings(
  _prevState: ProfileUpdateState,
  formData: FormData
): Promise<ProfileUpdateState> {
  const parsed = profileSettingsSchema.safeParse({
    bio: formData.get("bio") ?? "",
    avatarColor: formData.get("avatarColor"),
  });

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { status: "error", message: "Your session expired. Please log in again." };
  }

  // update_profile_settings is SECURITY INVOKER and column-grant
  // restricted (see 0003_profile_settings.sql) — username, email, and
  // onboarding fields are not reachable through this path even if
  // this Server Action were compromised.
  const { error } = await supabase.rpc("update_profile_settings", {
    p_bio: parsed.data.bio,
    p_avatar_color: parsed.data.avatarColor,
    p_theme: null,
  });

  if (error) {
    return { status: "error", message: "Could not save your changes. Please try again." };
  }

  revalidatePath("/dashboard/profile");
  return { status: "success", message: "Profile updated." };
}
