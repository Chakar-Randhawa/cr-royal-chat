"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, MessagesSquare, Search, X } from "lucide-react";
import { RoomListItem, type RoomListItemData } from "@/components/chat/room-list-item";
import { LabelPill } from "@/components/chat/label-pill";
import { ManageLabelsButton } from "@/components/chat/manage-labels-button";
import { NewChatButton } from "@/components/chat/new-chat-button";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useLabels } from "@/hooks/use-labels";
import { useRoomLabels } from "@/hooks/use-room-labels";
import { useRoomSettings } from "@/hooks/use-room-settings";
import { subscribeTabSync } from "@/lib/tab-sync";

export function RoomList({ rooms, selfUserId }: { rooms: RoomListItemData[]; selfUserId: string }) {
  const { labels } = useLabels(selfUserId);
  const { roomLabels, toggleLabel } = useRoomLabels(selfUserId);
  const { getSettings, isLoading: settingsLoading, pinLimitError, toggleMute, togglePin, toggleArchive } =
    useRoomSettings(selfUserId);
  const [activeFilter, setActiveFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  // Rooms another tab has already marked read — overrides the
  // server-rendered isUnread flag without a re-fetch. Cleared per
  // session; a fresh server render on next full load will already
  // reflect the DB state correctly regardless.
  const [locallyReadRoomIds, setLocallyReadRoomIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    return subscribeTabSync((event) => {
      if (event.type === "room-read" || event.type === "notification-received") {
        setLocallyReadRoomIds((prev) => new Set(prev).add(event.roomId));
      }
    });
  }, []);

  const visibleRooms = useMemo(() => {
    let scoped = activeFilter
      ? rooms.filter((room) => (roomLabels[room.roomId] ?? []).includes(activeFilter))
      : rooms;

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      scoped = scoped.filter(
        (room) =>
          room.otherUser.username.toLowerCase().includes(q) ||
          (room.lastMessage?.content.toLowerCase().includes(q) ?? false)
      );
    }

    // Archived rooms stay hidden from the primary view UNLESS a new
    // message just arrived — an unread archived chat resurfaces
    // automatically rather than staying silently buried, matching
    // "archived chats ... instantly resurface if a new incoming
    // message hits that specific room".
    scoped = scoped.filter((room) => {
      const isArchived = getSettings(room.roomId).isArchived;
      if (!isArchived) return !showArchived;
      const hasUnreadSinceArchive = room.lastMessage?.isUnread && !locallyReadRoomIds.has(room.roomId);
      return showArchived || hasUnreadSinceArchive;
    });

    const withReadOverride = scoped.map((room) =>
      room.lastMessage?.isUnread && locallyReadRoomIds.has(room.roomId)
        ? { ...room, lastMessage: { ...room.lastMessage, isUnread: false } }
        : room
    );

    // Pinned rooms first (most-recently-pinned first among those),
    // then everything else in its existing (most-recent-message)
    // order.
    return [...withReadOverride].sort((a, b) => {
      const aPin = getSettings(a.roomId);
      const bPin = getSettings(b.roomId);
      if (aPin.isPinned && !bPin.isPinned) return -1;
      if (!aPin.isPinned && bPin.isPinned) return 1;
      if (aPin.isPinned && bPin.isPinned) {
        return (bPin.pinnedAt ?? "").localeCompare(aPin.pinnedAt ?? "");
      }
      return 0;
    });
  }, [rooms, roomLabels, activeFilter, locallyReadRoomIds, searchQuery, showArchived, getSettings]);

  const archivedCount = rooms.filter((r) => getSettings(r.roomId).isArchived).length;

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Chats</h1>
        <div className="flex items-center gap-2">
          <ManageLabelsButton selfUserId={selfUserId} />
          <NewChatButton />
        </div>
      </div>

      <div className="mb-4 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats or messages"
            className="pl-9 pr-9"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {archivedCount > 0 && (
          <Button
            type="button"
            variant={showArchived ? "default" : "outline"}
            size="sm"
            onClick={() => setShowArchived((v) => !v)}
            className="shrink-0 gap-1.5"
          >
            <Archive className="h-4 w-4" />
            <span className="hidden sm:inline">{showArchived ? "Showing archived" : "Archived"}</span>
            <span className="rounded-full bg-black/10 px-1.5 text-xs dark:bg-white/10">{archivedCount}</span>
          </Button>
        )}
      </div>

      {pinLimitError && <p className="mb-3 text-xs text-destructive">{pinLimitError}</p>}

      {labels.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          <LabelPill
            name="All"
            colorHex="#9CA3AF"
            active={activeFilter === null}
            onClick={() => setActiveFilter(null)}
            size="sm"
          />
          {labels.map((label) => (
            <LabelPill
              key={label.id}
              name={label.name}
              colorHex={label.colorHex}
              active={activeFilter === label.id}
              onClick={() => setActiveFilter(label.id === activeFilter ? null : label.id)}
              size="sm"
            />
          ))}
        </div>
      )}

      {visibleRooms.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border py-16 text-center">
          <MessagesSquare className="h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {searchQuery
              ? "No chats match your search."
              : showArchived
              ? "No archived chats."
              : rooms.length === 0
              ? "No conversations yet. Start one with the button above."
              : "No conversations with this label."}
          </p>
        </div>
      ) : (
        <div className="space-y-1">
          {visibleRooms.map((room) => (
            <RoomListItem
              key={room.roomId}
              data={room}
              allLabels={labels}
              attachedLabelIds={roomLabels[room.roomId] ?? []}
              onToggleLabel={(labelId) => void toggleLabel(room.roomId, labelId)}
              settings={settingsLoading ? undefined : getSettings(room.roomId)}
              onToggleMute={() => void toggleMute(room.roomId)}
              onTogglePin={() => void togglePin(room.roomId)}
              onToggleArchive={() => void toggleArchive(room.roomId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
