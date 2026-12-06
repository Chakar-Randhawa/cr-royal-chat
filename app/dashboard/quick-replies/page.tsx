import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { QuickReplyManager } from "@/components/quick-replies/quick-reply-manager";

export default async function QuickRepliesPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 py-10">
      <div className="mb-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Dashboard
        </Link>
      </div>

      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Quick replies</h1>
      <p className="mb-6 text-sm text-muted-foreground">
        Type &ldquo;/&rdquo; followed by a shortcut in any chat to insert the matching response.
      </p>

      <QuickReplyManager selfUserId={user.id} />
    </main>
  );
}
