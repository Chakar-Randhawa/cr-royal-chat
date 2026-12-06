"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { ArrowLeft, BarChart3, Download, Loader2, MoreVertical, Phone, ShieldCheck, ShieldOff, UploadCloud, Video, WifiOff } from "lucide-react";
import { useChatMessages } from "@/hooks/use-chat-messages";
import { useTypingIndicator } from "@/hooks/use-typing-indicator";
import { usePresence } from "@/hooks/use-presence";
import { useAttachmentUpload } from "@/hooks/use-attachment-upload";
import { useSecretChat } from "@/hooks/use-secret-chat";
import { useMessageReactions } from "@/hooks/use-message-reactions";
import { usePolls } from "@/hooks/use-polls";
import { useBlockUser } from "@/hooks/use-block-user";
import { useForwardMessage } from "@/hooks/use-forward-message";
import { useCalling } from "@/context/calling-context";
import { createClient } from "@/lib/supabase/client";
import { buildConversationMarkdown, downloadMarkdown, type ExportableMessage } from "@/lib/export-conversation";
import { MessageBubble } from "@/components/chat/message-bubble";
import { MessageInput } from "@/components/chat/message-input";
import { TypingIndicator } from "@/components/chat/typing-indicator";
import { PresenceDot, formatLastSeen } from "@/components/chat/presence-dot";
import { ProfileAvatar } from "@/components/profile/avatar";
import { ThreadSidebar } from "@/components/chat/thread-sidebar";
import { PollComposerDialog } from "@/components/chat/poll-composer-dialog";
import { ForwardDialog } from "@/components/chat/forward-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import type { ChatMessage, MessageMedia, PresenceStatus } from "@/lib/chat-types";
import type { VoiceRecording } from "@/hooks/use-voice-recorder";

interface ChatWindowProps {
  roomId: string;
  selfUserId: string;
  selfUsername: string;
  otherUser: {
    id: string;
    username: string;
    avatarColor: string;
    status: PresenceStatus;
    lastSeenAt: string;
  };
}

export function ChatWindow({ roomId, selfUserId, selfUsername, otherUser }: ChatWindowProps) {
  const {
    messages,
    isLoadingInitial,
    isLoadingOlder,
    hasMore,
    isOnline,
    loadOlder,
    sendMessage,
    markDelivered,
    markRead,
    setDecryptedContent,
  } = useChatMessages(roomId, selfUserId);

  const { typingUsernames, notifyTyping } = useTypingIndicator(roomId, selfUserId, selfUsername);
  const presence = usePresence();
  const { attachment, startUpload, clearAttachment } = useAttachmentUpload(selfUserId);
  const { status: callStatus, startCall } = useCalling();
  const secretChat = useSecretChat(roomId, selfUserId);
  const { getReactions, toggleReaction } = useMessageReactions(roomId, selfUserId);
  const { polls, loadPoll, createPoll, vote } = usePolls(roomId, selfUserId);
  const { isBlocked, block, unblock } = useBlockUser(selfUserId, otherUser.id);
  const { destinations, isLoading: destinationsLoading, canForward, forwardMessage } = useForwardMessage(
    selfUserId,
    roomId
  );
  const [selfDestructSeconds, setSelfDestructSeconds] = useState<number | null>(null);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);
  const [forwardTarget, setForwardTarget] = useState<ChatMessage | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const livePresence = presence[otherUser.id];
  const displayStatus = livePresence?.status ?? otherUser.status;
  const displayLastSeen = livePresence?.lastSeenAt ?? otherUser.lastSeenAt;

  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const previousMessageCount = useRef(0);
  const dragCounterRef = useRef(0);
  const [openThreadMessage, setOpenThreadMessage] = useState<ChatMessage | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Mark anything unread as delivered the moment this window mounts.
  useEffect(() => {
    void markDelivered();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Mark as read whenever the tab is focused and messages arrive
  // while focused — mirrors "double ticks turn blue while you're
  // looking at the conversation".
  useEffect(() => {
    function markIfFocused() {
      if (document.hasFocus()) void markRead();
    }
    markIfFocused();
    window.addEventListener("focus", markIfFocused);
    document.addEventListener("visibilitychange", markIfFocused);
    return () => {
      window.removeEventListener("focus", markIfFocused);
      document.removeEventListener("visibilitychange", markIfFocused);
    };
  }, [markRead, messages.length]);

  // Decrypt any Secret Chat messages that arrive once the session key
  // is ready. Runs whenever the message list changes or a handshake
  // completes — messages that already have decryptedContent (or a
  // recorded decryptionFailed) are skipped, so this settles quickly
  // rather than re-decrypting on every render.
  useEffect(() => {
    if (secretChat.status !== "ready") return;

    const pending = messages.filter(
      (m) => m.isEncrypted && m.decryptedContent === undefined && !m.decryptionFailed && m.iv
    );
    if (pending.length === 0) return;

    let cancelled = false;
    void (async () => {
      for (const message of pending) {
        if (cancelled) return;
        const plaintext = await secretChat.decrypt({ ciphertext: message.content, iv: message.iv! });
        if (!cancelled) setDecryptedContent(message.id, plaintext);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [messages, secretChat, setDecryptedContent]);

  // Load poll data for any message that carries one and isn't already loaded.
  useEffect(() => {
    for (const message of messages) {
      if (message.pollId && !polls[message.pollId]) {
        void loadPoll(message.pollId);
      }
    }
  }, [messages, polls, loadPoll]);

  // Auto-scroll to bottom on new messages, but only if the user was
  // already near the bottom (don't yank them down mid-scrollback).
  useEffect(() => {
    const grew = messages.length > previousMessageCount.current;
    previousMessageCount.current = messages.length;
    if (!grew) return;

    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 300) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el || isLoadingOlder || !hasMore) return;
    if (el.scrollTop < 120) {
      const previousHeight = el.scrollHeight;
      void loadOlder().then(() => {
        requestAnimationFrame(() => {
          if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight - previousHeight;
          }
        });
      });
    }
  }

  const handleSecretModeToggle = useCallback(() => {
    if (secretChat.status === "inactive" || secretChat.status === "failed") {
      secretChat.enable();
    } else {
      secretChat.disable();
    }
  }, [secretChat]);

  const handleSend = useCallback(
    async (content: string, media?: MessageMedia) => {
      if (secretChat.status === "ready" && content.trim()) {
        const encrypted = await secretChat.encryptForSend(content.trim());
        if (encrypted) {
          await sendMessage(content, { media, encrypted, selfDestructSeconds: selfDestructSeconds ?? undefined });
          return;
        }
        // Encryption failed unexpectedly (key vanished mid-session) —
        // fail closed rather than silently sending as plaintext in a
        // conversation the user believes is encrypted.
        return;
      }
      await sendMessage(content, { media, selfDestructSeconds: selfDestructSeconds ?? undefined });
    },
    [secretChat, sendMessage, selfDestructSeconds]
  );

  const handleDragEnter = useCallback((e: DragEvent) => {
    e.preventDefault();
    if (!e.dataTransfer.types.includes("Files")) return;
    dragCounterRef.current += 1;
    setIsDraggingFile(true);
  }, []);

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault();
    dragCounterRef.current -= 1;
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
    }
  }, []);

  const handleDragOver = useCallback((e: DragEvent) => {
    e.preventDefault();
  }, []);

  const handleDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      dragCounterRef.current = 0;
      setIsDraggingFile(false);
      const file = e.dataTransfer.files?.[0];
      if (file) void startUpload(file);
    },
    [startUpload]
  );

  const handleCreatePoll = useCallback(
    async (question: string, options: string[]) => {
      const pollId = await createPoll(question, options);
      if (!pollId) return;
      // A poll is carried by a message the same way an attachment is —
      // insert a message whose only payload is the poll reference.
      await sendMessage("", { pollId });
    },
    [createPoll, sendMessage]
  );

  const handleVoiceNote = useCallback(
    async (recording: VoiceRecording) => {
      const supabase = createClient();
      const extension = recording.mimeType.includes("ogg") ? "ogg" : "webm";
      const path = `${selfUserId}/${crypto.randomUUID()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("chat-attachments")
        .upload(path, recording.blob, { contentType: recording.mimeType, upsert: false });

      if (uploadError) return;

      const { data: publicUrlData } = supabase.storage.from("chat-attachments").getPublicUrl(path);

      await sendMessage("", {
        media: {
          url: publicUrlData.publicUrl,
          type: recording.mimeType,
          size: recording.blob.size,
          waveform: recording.waveform,
          durationSeconds: recording.durationSeconds,
        },
      });
    },
    [selfUserId, sendMessage]
  );

  const handleForward = useCallback(
    async (destinationRoomIds: string[]) => {
      if (!forwardTarget) return;
      await forwardMessage(forwardTarget, destinationRoomIds);
      setForwardTarget(null);
    },
    [forwardTarget, forwardMessage]
  );

  const handleExport = useCallback(async () => {
    setIsExporting(true);
    const supabase = createClient();

    const { data } = await supabase
      .from("messages")
      .select("*")
      .eq("room_id", roomId)
      .is("parent_id", null)
      .order("created_at", { ascending: true });

    setIsExporting(false);
    if (!data) return;

    const exportable: ExportableMessage[] = data.map((row) => ({
      id: row.id,
      roomId: row.room_id,
      senderId: row.sender_id,
      content: row.content,
      status: row.read_status,
      createdAt: row.created_at,
      parentId: row.parent_id,
      media: row.media_meta
        ? {
            url: row.media_meta.url,
            type: row.media_meta.type,
            size: row.media_meta.size,
          }
        : null,
      isEncrypted: row.is_encrypted,
      iv: row.iv,
      selfDestructSeconds: row.self_destruct_seconds,
      expiresAt: row.expires_at,
      isAiGenerated: row.is_ai_generated,
      pollId: row.poll_id,
      isForwarded: row.is_forwarded,
      // Reuse this session's already-decrypted plaintext where
      // available (matches what's currently on screen); a message
      // encrypted under a session this client never had the key for
      // stays unreadable, exactly as it should.
      decryptedContent: messages.find((m) => m.id === row.id)?.decryptedContent,
      senderUsername: row.sender_id === selfUserId ? selfUsername : otherUser.username,
    }));

    const markdown = buildConversationMarkdown(exportable, otherUser.username);
    downloadMarkdown(`cr-royal-chat-${otherUser.username}-${Date.now()}.md`, markdown);
  }, [roomId, messages, selfUserId, selfUsername, otherUser.username]);

  return (
    <div
      className="relative flex h-screen flex-col"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {isDraggingFile && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background/90 backdrop-blur-sm animate-fade-in">
          <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-dashed border-primary">
            <UploadCloud className="h-9 w-9 text-primary" />
          </div>
          <p className="text-sm font-medium">Drop to send</p>
        </div>
      )}

      <header className="flex items-center gap-3 border-b border-border bg-card px-4 py-3">
        <Link
          href="/dashboard/chat"
          className="text-muted-foreground hover:text-foreground md:hidden"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="relative">
          <ProfileAvatar username={otherUser.username} color={otherUser.avatarColor} size="sm" />
          <span className="absolute -bottom-0.5 -right-0.5">
            <PresenceDot status={displayStatus} />
          </span>
        </div>
        <div>
          <div className="flex items-center gap-1.5 text-sm font-semibold">
            @{otherUser.username}
            {secretChat.status === "ready" && (
              <span title="Secret Chat — end-to-end encrypted">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground">
            {formatLastSeen(displayStatus, displayLastSeen)}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={callStatus !== "idle" || isBlocked}
            onClick={() =>
              void startCall(
                roomId,
                { userId: otherUser.id, username: otherUser.username, avatarColor: otherUser.avatarColor },
                "audio"
              )
            }
            aria-label="Start voice call"
            className="h-9 w-9 p-0"
          >
            <Phone className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={callStatus !== "idle" || isBlocked}
            onClick={() =>
              void startCall(
                roomId,
                { userId: otherUser.id, username: otherUser.username, avatarColor: otherUser.avatarColor },
                "video"
              )
            }
            aria-label="Start video call"
            className="h-9 w-9 p-0"
          >
            <Video className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBlocked}
            onClick={() => setPollDialogOpen(true)}
            aria-label="Create a poll"
            className="h-9 w-9 p-0"
          >
            <BarChart3 className="h-4 w-4" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm" aria-label="More options" className="h-9 w-9 p-0">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => void handleExport()} disabled={isExporting}>
                <Download className="mr-2 h-4 w-4" />
                {isExporting ? "Exporting…" : "Export conversation"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void (isBlocked ? unblock() : block())}>
                {isBlocked ? (
                  <>
                    <ShieldCheck className="mr-2 h-4 w-4" /> Unblock @{otherUser.username}
                  </>
                ) : (
                  <>
                    <ShieldOff className="mr-2 h-4 w-4" /> Block @{otherUser.username}
                  </>
                )}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {isBlocked && (
        <div className="flex items-center justify-center gap-2 bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
          <ShieldOff className="h-3.5 w-3.5" />
          You&rsquo;ve blocked @{otherUser.username}. Unblock to send messages or call.
        </div>
      )}

      {!isOnline && (
        <div className="flex items-center justify-center gap-2 bg-amber-500/10 px-4 py-1.5 text-xs text-amber-500">
          <WifiOff className="h-3.5 w-3.5" />
          You&rsquo;re offline — messages will send automatically when you&rsquo;re back.
        </div>
      )}

      <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 py-4">
        {isLoadingInitial ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-2">
            {isLoadingOlder && (
              <div className="flex justify-center py-2">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            )}
            {messages.length === 0 && (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Say hello to @{otherUser.username} 👋
              </p>
            )}
            {messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                isOwn={message.senderId === selfUserId}
                onOpenThread={setOpenThreadMessage}
                reactions={getReactions(message.id)}
                onToggleReaction={(emoji) => void toggleReaction(message.id, emoji)}
                poll={message.pollId ? polls[message.pollId] : undefined}
                onVotePoll={message.pollId ? (index) => void vote(message.pollId!, index) : undefined}
                otherUser={{ username: otherUser.username, avatarColor: otherUser.avatarColor }}
                onForward={setForwardTarget}
                canForward={canForward(message)}
              />
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <TypingIndicator usernames={typingUsernames} />

      <MessageInput
        onSend={(content, media) => void handleSend(content, media)}
        onTyping={notifyTyping}
        disabled={isBlocked}
        attachment={attachment}
        onAttachFile={(file) => void startUpload(file)}
        onClearAttachment={clearAttachment}
        secretMode={{ status: secretChat.status, onToggle: handleSecretModeToggle }}
        selfDestruct={{ seconds: selfDestructSeconds, onChange: setSelfDestructSeconds }}
        onSendVoiceNote={(recording) => void handleVoiceNote(recording)}
      />

      <PollComposerDialog open={pollDialogOpen} onOpenChange={setPollDialogOpen} onCreate={handleCreatePoll} />

      <ForwardDialog
        open={forwardTarget !== null}
        onOpenChange={(open) => !open && setForwardTarget(null)}
        destinations={destinations}
        isLoading={destinationsLoading}
        onForward={handleForward}
      />

      <ThreadSidebar
        roomId={roomId}
        selfUserId={selfUserId}
        rootMessage={openThreadMessage}
        onClose={() => setOpenThreadMessage(null)}
      />
    </div>
  );
}
