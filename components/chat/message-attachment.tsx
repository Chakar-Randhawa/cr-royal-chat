"use client";

import { useState } from "react";
import { FileText, Download, Play } from "lucide-react";
import { MediaLightbox } from "@/components/chat/media-lightbox";
import { VoiceMessagePlayer } from "@/components/chat/voice-message-player";
import type { MessageMedia } from "@/lib/chat-types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MessageAttachment({ media }: { media: MessageMedia }) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const isImage = media.type.startsWith("image/");
  const isVideo = media.type.startsWith("video/");
  const isAudio = media.type.startsWith("audio/");

  if (isAudio) {
    return <VoiceMessagePlayer media={media} />;
  }

  if (isImage || isVideo) {
    return (
      <>
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="group relative block w-full overflow-hidden rounded-lg"
          aria-label="Open in full screen"
        >
          {isImage ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote Supabase Storage URLs vary per-deployment; next/image would require listing every project's storage host in advance
            <img
              src={media.url}
              alt="Attachment"
              width={media.width}
              height={media.height}
              className="max-h-72 w-full rounded-lg object-cover"
              loading="lazy"
            />
          ) : (
            <div className="relative flex max-h-72 w-full items-center justify-center rounded-lg bg-black/40">
              <video src={media.url} className="max-h-72 w-full rounded-lg object-cover" muted preload="metadata" />
              <span className="absolute inset-0 flex items-center justify-center bg-black/20 transition-colors group-hover:bg-black/30">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90">
                  <Play className="ml-0.5 h-5 w-5 fill-black text-black" />
                </span>
              </span>
            </div>
          )}
        </button>
        {lightboxOpen && <MediaLightbox media={media} onClose={() => setLightboxOpen(false)} />}
      </>
    );
  }

  return (
    <a
      href={media.url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 transition-colors hover:bg-black/30"
    >
      <FileText className="h-5 w-5 shrink-0 opacity-80" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">Attachment</p>
        <p className="text-[10px] opacity-70">{formatBytes(media.size)}</p>
      </div>
      <Download className="h-4 w-4 shrink-0 opacity-70" />
    </a>
  );
}
