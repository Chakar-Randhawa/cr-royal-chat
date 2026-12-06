"use client";

import { useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { prepareFileForUpload } from "@/lib/media-compressor";
import type { MessageMedia } from "@/lib/chat-types";

export type AttachmentStatus = "compressing" | "uploading" | "ready" | "error";

export interface PendingAttachment {
  previewUrl: string;
  fileName: string;
  status: AttachmentStatus;
  errorMessage: string | null;
  media: MessageMedia | null;
}

interface UseAttachmentUploadResult {
  attachment: PendingAttachment | null;
  startUpload: (file: File) => Promise<void>;
  clearAttachment: () => void;
}

export function useAttachmentUpload(selfUserId: string): UseAttachmentUploadResult {
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const supabase = createClient();

  const clearAttachment = useCallback(() => {
    setAttachment((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const startUpload = useCallback(
    async (file: File) => {
      const previewUrl = URL.createObjectURL(file);
      setAttachment({
        previewUrl,
        fileName: file.name,
        status: "compressing",
        errorMessage: null,
        media: null,
      });

      let prepared;
      try {
        prepared = await prepareFileForUpload(file);
      } catch (err) {
        setAttachment((prev) =>
          prev
            ? {
                ...prev,
                status: "error",
                errorMessage:
                  err instanceof Error && err.message === "file_too_large"
                    ? "File is too large (15MB max)."
                    : "Could not process that file.",
              }
            : prev
        );
        return;
      }

      setAttachment((prev) => (prev ? { ...prev, status: "uploading" } : prev));

      const path = `${selfUserId}/${crypto.randomUUID()}.${prepared.fileExtension}`;

      const { error: uploadError } = await supabase.storage
        .from("chat-attachments")
        .upload(path, prepared.blob, { contentType: prepared.mimeType, upsert: false });

      if (uploadError) {
        setAttachment((prev) =>
          prev ? { ...prev, status: "error", errorMessage: "Upload failed. Please try again." } : prev
        );
        return;
      }

      const { data: publicUrlData } = supabase.storage.from("chat-attachments").getPublicUrl(path);

      const media: MessageMedia = {
        url: publicUrlData.publicUrl,
        type: prepared.mimeType,
        size: prepared.blob.size,
        width: prepared.width,
        height: prepared.height,
      };

      setAttachment((prev) => (prev ? { ...prev, status: "ready", media } : prev));
    },
    [selfUserId, supabase]
  );

  return { attachment, startUpload, clearAttachment };
}
