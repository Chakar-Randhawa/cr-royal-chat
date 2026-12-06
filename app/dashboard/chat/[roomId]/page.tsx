import { notFound, redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ChatWindow } from "@/components/chat/chat-window";

export default async function ChatRoomPage({
  params,
}: {
  params: { roomId: string };
}) {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: selfProfile } = await supabase
    .from("profiles")
    .select("username")
    .eq("id", user.id)
    .single();

  if (!selfProfile) {
    redirect("/login");
  }

  const { data: participants, error } = await supabase
    .from("room_participants")
    .select("user_id, profiles(id, username, avatar_color, status, last_seen_at)")
    .eq("room_id", params.roomId);

  // RLS already scopes this to rooms the user belongs to — an empty
  // or errored result means either the room doesn't exist or they
  // aren't a participant. Either way, 404 rather than leaking which.
  if (error || !participants || participants.length === 0) {
    notFound();
  }

  const isParticipant = participants.some((p) => p.user_id === user.id);
  if (!isParticipant) {
    notFound();
  }

  const otherRow = participants.find((p) => p.user_id !== user.id);
  if (!otherRow?.profiles) {
    notFound();
  }

  const otherProfile = otherRow.profiles as unknown as {
    id: string;
    username: string;
    avatar_color: string;
    status: "online" | "offline" | "away";
    last_seen_at: string;
  };

  return (
    <ChatWindow
      roomId={params.roomId}
      selfUserId={user.id}
      selfUsername={selfProfile.username}
      otherUser={{
        id: otherProfile.id,
        username: otherProfile.username,
        avatarColor: otherProfile.avatar_color,
        status: otherProfile.status,
        lastSeenAt: otherProfile.last_seen_at,
      }}
    />
  );
}
