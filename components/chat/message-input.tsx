"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type ChangeEvent } from "react";
import { Loader2, Lock, Paperclip, Send, Timer, Unlock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { QuickReplyPopover } from "@/components/chat/quick-reply-popover";
import { VoiceRecorderButton } from "@/components/chat/voice-recorder-button";
import { useQuickReplies, filterQuickReplies, type QuickReply } from "@/hooks/use-quick-replies";
import type { PendingAttachment } from "@/hooks/use-attachment-upload";
import type { SecretChatStatus } from "@/hooks/use-secret-chat";
import type { VoiceRecording } from "@/hooks/use-voice-recorder";
import { SELF_DESTRUCT_OPTIONS_SECONDS, type MessageMedia } from "@/lib/chat-types";
import { cn } from "@/lib/utils";

interface SecretModeControl {
  status: SecretChatStatus;
  onToggle: () => void;
}

interface SelfDestructControl {
  seconds: number | null;
  onChange: (seconds: number | null) => void;
}

interface MessageInputProps {
  onSend: (content: string, media?: MessageMedia) => void;
  onTyping: () => void;
  disabled?: boolean;
  attachment?: PendingAttachment | null;
  onAttachFile?: (file: File) => void;
  onClearAttachment?: () => void;
  secretMode?: SecretModeControl;
  selfDestruct?: SelfDestructControl;
  onSendVoiceNote?: (recording: VoiceRecording) => void;
}

/** Detects a "/trigger" token at the very start of the composer's
 * current content (quick replies are a message-starting shortcut, not
 * an inline mid-sentence one — matches the Slack/Discord convention). */
function detectQuickReplyQuery(value: string): string | null {
  const match = value.match(/^\/([a-zA-Z0-9_-]*)$/);
  return match ? match[1] ?? "" : null;
}

function AttachmentPreview({
  attachment,
  onClear,
}: {
  attachment: PendingAttachment;
  onClear: () => void;
}) {
  const isImage = attachment.media?.type.startsWith("image/") ?? attachment.fileName.match(/\.(png|jpe?g|webp|gif)$/i);
  const isBusy = attachment.status === "compressing" || attachment.status === "uploading";

  return (
    <div className="mx-3 mb-2 flex items-center gap-2.5 rounded-lg border border-border bg-secondary px-2.5 py-2">
      <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-black/20">
        {isImage && (
          // eslint-disable-next-line @next/next/no-img-element -- local blob: preview URL, not a remote/Storage asset
          <img src={attachment.previewUrl} alt="" className="h-full w-full object-cover" />
        )}
        {isBusy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50">
            <Loader2 className="h-4 w-4 animate-spin text-white" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{attachment.fileName}</p>
        <p className="text-[11px] text-muted-foreground">
          {attachment.status === "compressing" && "Compressing…"}
          {attachment.status === "uploading" && "Uploading…"}
          {attachment.status === "ready" && "Ready to send"}
          {attachment.status === "error" && (
            <span className="text-destructive">{attachment.errorMessage}</span>
          )}
        </p>
      </div>
      <button
        type="button"
        onClick={onClear}
        className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-card hover:text-foreground"
        aria-label="Remove attachment"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function formatSelfDestructLabel(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${seconds / 60}m`;
  if (seconds < 86_400) return `${seconds / 3600}h`;
  return `${seconds / 86_400}d`;
}

export function MessageInput({
  onSend,
  onTyping,
  disabled,
  attachment,
  onAttachFile,
  onClearAttachment,
  secretMode,
  selfDestruct,
  onSendVoiceNote,
}: MessageInputProps) {
  const [value, setValue] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { quickReplies } = useQuickReplies();

  const quickReplyQuery = detectQuickReplyQuery(value);
  const matches = useMemo(
    () => (quickReplyQuery !== null ? filterQuickReplies(quickReplies, quickReplyQuery) : []),
    [quickReplyQuery, quickReplies]
  );
  const popoverOpen = quickReplyQuery !== null && matches.length > 0;

  const attachmentBlocksSend = attachment != null && attachment.status !== "ready" && attachment.status !== "error";

  function applyQuickReply(reply: QuickReply) {
    setValue(reply.responseText);
    setActiveIndex(0);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function handleSend() {
    const trimmed = value.trim();
    if (attachmentBlocksSend) return;
    if (!trimmed && !(attachment?.status === "ready" && attachment.media)) return;

    onSend(trimmed, attachment?.status === "ready" ? attachment.media ?? undefined : undefined);
    setValue("");
    setActiveIndex(0);
    onClearAttachment?.();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (popoverOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % matches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + matches.length) % matches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const chosen = matches[activeIndex];
        if (chosen) applyQuickReply(chosen);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setValue("");
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file && onAttachFile) onAttachFile(file);
    e.target.value = "";
  }

  return (
    <div className="border-t border-border bg-card pt-2">
      {popoverOpen && (
        <QuickReplyPopover matches={matches} activeIndex={activeIndex} onSelect={applyQuickReply} />
      )}

      {attachment && onClearAttachment && (
        <AttachmentPreview attachment={attachment} onClear={onClearAttachment} />
      )}

      {(secretMode?.status === "handshaking" || secretMode?.status === "failed") && (
        <div
          className={cn(
            "mx-3 mb-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs",
            secretMode.status === "handshaking"
              ? "bg-emerald-500/10 text-emerald-400"
              : "bg-destructive/10 text-destructive"
          )}
        >
          {secretMode.status === "handshaking" ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Establishing secure session…
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5" />
              Couldn&rsquo;t establish a secure session. Try disabling and re-enabling Secret Mode.
            </>
          )}
        </div>
      )}

      <div className="flex items-end gap-2 p-3 pt-0">
        {isRecordingVoice && onSendVoiceNote ? (
          <VoiceRecorderButton
            onRecorded={onSendVoiceNote}
            onRecordingStateChange={setIsRecordingVoice}
            disabled={disabled}
          />
        ) : (
          <>
            {onAttachFile && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={handleFileInputChange}
                  accept="image/*,video/*,application/pdf"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="default"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled}
                  aria-label="Attach file"
                  className="shrink-0 px-3"
                >
                  <Paperclip className="h-4 w-4" />
                </Button>
              </>
            )}

            {secretMode && (
              <Button
                type="button"
                variant="outline"
                size="default"
                onClick={secretMode.onToggle}
                disabled={disabled}
                aria-label={secretMode.status !== "inactive" ? "Disable Secret Mode" : "Enable Secret Mode"}
                title={secretMode.status !== "inactive" ? "Secret Mode on — end-to-end encrypted" : "Enable Secret Mode"}
                className={cn(
                  "shrink-0 px-3",
                  secretMode.status === "ready" && "border-emerald-400/50 bg-emerald-400/10 text-emerald-400"
                )}
              >
                {secretMode.status !== "inactive" ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
              </Button>
            )}

            {selfDestruct && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="default"
                    disabled={disabled}
                    aria-label="Self-destruct timer"
                    title={selfDestruct.seconds ? `Disappears ${formatSelfDestructLabel(selfDestruct.seconds)} after being read` : "Set a self-destruct timer"}
                    className={cn(
                      "shrink-0 gap-1 px-3",
                      selfDestruct.seconds && "border-primary/50 bg-primary/10 text-primary"
                    )}
                  >
                    <Timer className="h-4 w-4" />
                    {selfDestruct.seconds && (
                      <span className="text-xs">{formatSelfDestructLabel(selfDestruct.seconds)}</span>
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onSelect={() => selfDestruct.onChange(null)}>
                    Off
                  </DropdownMenuItem>
                  {SELF_DESTRUCT_OPTIONS_SECONDS.map((seconds) => (
                    <DropdownMenuItem key={seconds} onSelect={() => selfDestruct.onChange(seconds)}>
                      Disappear {formatSelfDestructLabel(seconds)} after read
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setActiveIndex(0);
                onTyping();
              }}
              onKeyDown={handleKeyDown}
              disabled={disabled}
              rows={1}
              placeholder={
                secretMode?.status === "ready"
                  ? "Encrypted message… (try /shortcut)"
                  : "Type a message… (try /shortcut)"
              }
              className="max-h-32 flex-1 resize-none rounded-lg border border-input bg-secondary px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />

            {onSendVoiceNote && !value.trim() && !attachment && (
              <VoiceRecorderButton
                onRecorded={onSendVoiceNote}
                onRecordingStateChange={setIsRecordingVoice}
                disabled={disabled}
              />
            )}

            <Button
              type="button"
              size="default"
              onClick={handleSend}
              disabled={disabled || attachmentBlocksSend || (!value.trim() && attachment?.status !== "ready")}
              aria-label="Send message"
              className={cn("shrink-0")}
            >
              <Send className="h-4 w-4" />
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
