import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ProfileForm } from "@/components/profile/profile-form";
import { AiBusinessModeForm } from "@/components/profile/ai-business-mode-form";
import { ThemeSwapper } from "@/components/theme/theme-swapper";
import { ThemeSync } from "@/components/theme/theme-sync";

export default async function ProfilePage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "username, display_email, bio, avatar_color, theme, onboarding_completed_at, ai_business_mode_enabled, ai_business_context"
    )
    .eq("id", user.id)
    .single();

  if (!profile) {
    redirect("/login");
  }

  if (!profile.onboarding_completed_at) {
    redirect("/register");
  }

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 py-10">
      <ThemeSync serverTheme={profile.theme} />

      <div className="mb-8 flex items-center justify-between">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Dashboard
        </Link>
        <ThemeSwapper />
      </div>

      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Your profile</h1>

      <div className="space-y-6">
        <ProfileForm
          username={profile.username}
          displayEmail={profile.display_email}
          initialBio={profile.bio}
          initialAvatarColor={profile.avatar_color}
        />

        <AiBusinessModeForm
          initialEnabled={profile.ai_business_mode_enabled}
          initialContext={profile.ai_business_context}
        />
      </div>
    </main>
  );
}
