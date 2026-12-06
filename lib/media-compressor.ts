import { IMAGE_COMPRESSION_MAX_DIMENSION, IMAGE_COMPRESSION_QUALITY, MAX_ATTACHMENT_BYTES } from "@/lib/chat-types";

export interface PreparedUpload {
  blob: Blob;
  mimeType: string;
  width?: number;
  height?: number;
  fileExtension: string;
}

function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  if (width <= maxDimension && height <= maxDimension) {
    return { width, height };
  }
  const scale = maxDimension / Math.max(width, height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

async function compressImageFile(
  file: File,
  { maxDimension = IMAGE_COMPRESSION_MAX_DIMENSION, quality = IMAGE_COMPRESSION_QUALITY } = {}
): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);

  try {
    const { width, height } = computeTargetDimensions(bitmap.width, bitmap.height, maxDimension);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable in this browser.");
    }

    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/webp", quality);
    });

    if (!blob) {
      throw new Error("Canvas failed to encode the compressed image.");
    }

    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}

/**
 * Compresses images client-side before upload (resize to a lean max
 * dimension, re-encode as WebP) and passes everything else through
 * unchanged. GIFs and SVGs are deliberately excluded from compression
 * — re-encoding a GIF as WebP would silently drop animation frames,
 * and SVG is already a compact vector format with nothing to gain
 * from raster re-encoding.
 */
export async function prepareFileForUpload(file: File): Promise<PreparedUpload> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error("file_too_large");
  }

  const isCompressibleImage =
    file.type.startsWith("image/") && file.type !== "image/gif" && file.type !== "image/svg+xml";

  if (isCompressibleImage) {
    try {
      const { blob, width, height } = await compressImageFile(file);
      return { blob, mimeType: "image/webp", width, height, fileExtension: "webp" };
    } catch {
      // Compression can fail on corrupt files or formats the browser's
      // image decoder doesn't support (some HEIC variants, for
      // example) — fall through to an uncompressed passthrough rather
      // than blocking the upload entirely.
    }
  }

  const dotIndex = file.name.lastIndexOf(".");
  const fileExtension = dotIndex !== -1 ? file.name.slice(dotIndex + 1).toLowerCase() : "bin";

  return { blob: file, mimeType: file.type || "application/octet-stream", fileExtension };
}
