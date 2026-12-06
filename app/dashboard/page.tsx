import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { RoomList } from "@/components/chat/room-list";
import { StoriesTray } from "@/components/dashboard/stories-tray";
import type { RoomListItemData } from "@/components/chat/room-list-item";

export default async function ChatListPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: participantRows } = await supabase
    .from("room_participants")
    .select("room_id")
    .eq("user_id", user.id);

  const roomIds = (participantRows ?? []).map((row) => row.room_id);

  let rooms: RoomListItemData[] = [];

  if (roomIds.length > 0) {
    const [{ data: otherParticipants }, { data: recentMessages }] = await Promise.all([
      supabase
        .from("room_participants")
        .select("room_id, profiles(id, username, avatar_color, status)")
        .in("room_id", roomIds)
        .neq("user_id", user.id),
      supabase
        .from("messages")
        .select("room_id, content, created_at, sender_id, read_status, media_meta, is_encrypted")
        .in("room_id", roomIds)
        .order("created_at", { ascending: false }),
    ]);

    const lastMessageByRoom = new Map<
      string,
      {
        content: string;
        createdAt: string;
        senderId: string;
        readStatus: string;
        hasMedia: boolean;
        isEncrypted: boolean;
      }
    >();
    for (const msg of recentMessages ?? []) {
      if (!lastMessageByRoom.has(msg.room_id)) {
        lastMessageByRoom.set(msg.room_id, {
          content: msg.content,
          createdAt: msg.created_at,
          senderId: msg.sender_id,
          readStatus: msg.read_status,
          hasMedia: msg.media_meta !== null,
          isEncrypted: msg.is_encrypted,
        });
      }
    }

    rooms = (otherParticipants ?? [])
      .filter((row) => row.profiles)
      .map((row) => {
        const profile = row.profiles as unknown as {
          id: string;
          username: string;
          avatar_color: string;
          status: "online" | "offline" | "away";
        };
        const last = lastMessageByRoom.get(row.room_id) ?? null;

        return {
          roomId: row.room_id,
          otherUser: {
            id: profile.id,
            username: profile.username,
            avatarColor: profile.avatar_color,
            status: profile.status,
          },
          lastMessage: last
            ? {
                content: last.isEncrypted
                  ? "🔒 Encrypted message"
                  : last.content || (last.hasMedia ? "📎 Attachment" : ""),
                createdAt: last.createdAt,
                isOwn: last.senderId === user.id,
                isUnread: last.senderId !== user.id && last.readStatus !== "read",
              }
            : null,
        } satisfies RoomListItemData;
      })
      .sort((a, b) => {
        const at = a.lastMessage?.createdAt ?? "";
        const bt = b.lastMessage?.createdAt ?? "";
        return bt.localeCompare(at);
      });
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

      <StoriesTray selfUserId={user.id} />

      <RoomList rooms={rooms} selfUserId={user.id} />
    </main>
  );
}
