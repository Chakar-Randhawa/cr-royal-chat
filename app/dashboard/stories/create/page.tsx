import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { StoryComposer } from "@/components/dashboard/story-composer";

export default async function CreateStoryPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <main className="mx-auto min-h-screen max-w-lg px-4 py-10">
      <div className="mb-6">
        <Link
          href="/dashboard/chat"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Chats
        </Link>
      </div>

      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Create a story</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        Visible to anyone on CR Royal Chat for 24 hours.
      </p>

      <StoryComposer selfUserId={user.id} />
    </main>
  );
}
