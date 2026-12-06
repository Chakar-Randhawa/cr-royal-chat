"use client";

import type { ChatMessage } from "@/lib/chat-types";

function formatTimestamp(iso: string): string {
  return new Date(iso).toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export interface ExportableMessage extends ChatMessage {
  senderUsername: string;
}

/**
 * Builds a Markdown transcript. Encrypted messages are only ever
 * exportable if this client already decrypted them during the
 * current Secret Chat session (decryptedContent set) — a message from
 * a past session that never got decrypted is exported as an explicit
 * placeholder, never as raw ciphertext (which would be useless) and
 * never silently dropped (which would misrepresent the conversation's
 * completeness).
 */
export function buildConversationMarkdown(messages: ExportableMessage[], roomLabel: string): string {
  const lines: string[] = [
    `# Conversation with ${roomLabel}`,
    "",
    `Exported ${formatTimestamp(new Date().toISOString())}`,
    "",
  ];

  for (const message of messages) {
    const timestamp = formatTimestamp(message.createdAt);
    const sender = message.isAiGenerated ? `${message.senderUsername} (AI auto-reply)` : message.senderUsername;
    const forwardedTag = message.isForwarded ? " _(forwarded)_" : "";

    let body: string;
    if (message.isEncrypted) {
      body =
        message.decryptedContent !== undefined
          ? message.decryptedContent
          : "_[Encrypted message — not available outside its original Secret Chat session]_";
    } else if (message.pollId) {
      body = "_[Poll — open the app to view live results]_";
    } else if (message.media) {
      body = message.content
        ? `${message.content}\n\n[Attachment: ${message.media.url}]`
        : `[Attachment: ${message.media.url}]`;
    } else {
      body = message.content;
    }

    lines.push(`**${sender}** — ${timestamp}${forwardedTag}`, "", body, "");
  }

  return lines.join("\n");
}

export function downloadMarkdown(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
