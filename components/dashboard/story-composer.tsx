"use client";

import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { prepareFileForUpload } from "@/lib/media-compressor";
import { STORY_MAX_CAPTION_LENGTH } from "@/lib/chat-types";

type Stage = "idle" | "compressing" | "uploading" | "publishing" | "error";

export function StoryComposer({ selfUserId }: { selfUserId: string }) {
  const router = useRouter();
  const supabase = createClient();

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [stage, setStage] = useState<Stage>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleFileSelected(selected: File) {
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
    setErrorMessage(null);
  }

  function handleClearFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
  }

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files?.[0];
    if (selected) handleFileSelected(selected);
    e.target.value = "";
  }

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) handleFileSelected(dropped);
  }, []);

  async function handlePublish() {
    if (!file) return;
    setErrorMessage(null);

    setStage("compressing");
    let prepared;
    try {
      prepared = await prepareFileForUpload(file);
    } catch {
      setStage("error");
      setErrorMessage("Could not process that file.");
      return;
    }

    setStage("uploading");
    const path = `${selfUserId}/${crypto.randomUUID()}.${prepared.fileExtension}`;

    const { error: uploadError } = await supabase.storage
      .from("user-stories")
      .upload(path, prepared.blob, { contentType: prepared.mimeType, upsert: false });

    if (uploadError) {
      setStage("error");
      setErrorMessage("Upload failed. Please try again.");
      return;
    }

    const { data: publicUrlData } = supabase.storage.from("user-stories").getPublicUrl(path);

    setStage("publishing");
    const { error: insertError } = await supabase.from("stories").insert({
      user_id: selfUserId,
      media_url: publicUrlData.publicUrl,
      caption: caption.trim() || null,
      mime_type: prepared.mimeType,
    });

    if (insertError) {
      setStage("error");
      setErrorMessage("Could not publish your story. Please try again.");
      return;
    }

    router.push("/dashboard/chat");
    router.refresh();
  }

  const isBusy = stage === "compressing" || stage === "uploading" || stage === "publishing";

  if (!file || !previewUrl) {
    return (
      <div
        onDragEnter={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDragging(false);
        }}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed p-16 text-center transition-colors ${
          isDragging ? "border-primary bg-primary/5" : "border-border"
        }`}
      >
        <UploadCloud className="h-10 w-10 text-muted-foreground" />
        <div>
          <p className="text-sm font-medium">Drag a photo or video here</p>
          <p className="mt-1 text-xs text-muted-foreground">or choose a file from your device</p>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={handleInputChange}
        />
        <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} className="gap-2">
          <ImagePlus className="h-4 w-4" />
          Choose file
        </Button>
      </div>
    );
  }

  const isVideo = file.type.startsWith("video/");

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-2xl bg-black">
        {isVideo ? (
          <video src={previewUrl} className="max-h-[60vh] w-full object-contain" controls muted />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- local blob: preview
          <img src={previewUrl} alt="Story preview" className="max-h-[60vh] w-full object-contain" />
        )}

        {!isBusy && (
          <button
            type="button"
            onClick={handleClearFile}
            className="absolute right-3 top-3 rounded-full bg-black/60 p-1.5 text-white hover:bg-black/80"
            aria-label="Remove"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {isBusy && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60">
            <Loader2 className="h-6 w-6 animate-spin text-white" />
            <p className="text-xs text-white">
              {stage === "compressing" && "Compressing…"}
              {stage === "uploading" && "Uploading…"}
              {stage === "publishing" && "Publishing…"}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <textarea
          value={caption}
          onChange={(e) => setCaption(e.target.value.slice(0, STORY_MAX_CAPTION_LENGTH))}
          placeholder="Add a caption…"
          rows={2}
          disabled={isBusy}
          className="w-full resize-none rounded-lg border border-input bg-secondary px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        />
        <p className="text-right text-xs text-muted-foreground">
          {caption.length}/{STORY_MAX_CAPTION_LENGTH}
        </p>
      </div>

      {errorMessage && <p className="text-sm text-destructive">{errorMessage}</p>}

      <Button onClick={handlePublish} disabled={isBusy} className="w-full" size="lg">
        {isBusy ? "Publishing…" : "Share to your story"}
      </Button>
    </div>
  );
}
