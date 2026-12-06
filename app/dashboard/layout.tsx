import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AblyProvider } from "@/components/realtime/ably-provider";
import { CallingProvider } from "@/context/calling-context";
import { IncomingCallModal } from "@/components/chat/incoming-call-modal";
import { VideoCallStage } from "@/components/chat/video-call-stage";
import { UnreadBadgeUpdater } from "@/components/dashboard/unread-badge-updater";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <AblyProvider userId={user.id}>
      <CallingProvider selfUserId={user.id}>
        {children}
        <IncomingCallModal />
        <VideoCallStage />
        <UnreadBadgeUpdater selfUserId={user.id} />
      </CallingProvider>
    </AblyProvider>
  );
}
