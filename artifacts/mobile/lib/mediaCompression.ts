/**
 * Media Compression — AfuChat
 * ────────────────────────────
 * One pre-upload gate that shrinks media before it ever reaches R2.
 *
 * Technology per media type:
 *   Images (web + native) — re-encoded with expo-image-manipulator at
 *     IMAGE_QUALITY. Pixel dimensions are untouched (full resolution is kept);
 *     only the encoder quality and container change. Web outputs WebP (alpha
 *     preserved, ~70-90% smaller); native keeps PNG as PNG and everything else
 *     as JPEG (~60-80% smaller).
 *
 *   Videos — native uses react-native-compressor's hardware encoder
 *     (AVFoundation / MediaCodec); web records the decoded stream through
 *     MediaRecorder at a lower bitrate (webVideoCompression.ts). Both keep the
 *     source resolution and only reduce the encoder bitrate.
 *
 *   Audio / documents / archives — already compressed or already compressed by
 *     their own format (mp3, aac, zip, pdf); passed through untouched.
 *
 * Every failure path returns the original file: compression must never block a
 * send.
 */

import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";
import { compressVideoBeforeUpload } from "./videoCompression";

/** Encoder quality for re-encoded images (0-1). */
const IMAGE_QUALITY = 0.6;

/** Images below this size already upload fast; re-encoding saves little. */
const MIN_IMAGE_BYTES = 120 * 1024;

/** Formats that must not be re-encoded: animation, vector, icon. */
const SKIP_IMAGE_MIMES = new Set([
  "image/gif",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
};

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  gif: "image/gif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  "3gp": "video/3gpp",
};

export type PreparedUpload = {
  /** URI to upload (a re-encoded temp file when compressed). */
  uri: string;
  /** MIME of the file that will be uploaded. */
  mime: string;
  /** File extension matching `mime` when the container changed. */
  ext: string | null;
  /** Size of the source file in bytes (0 when unknown). */
  originalBytes: number;
  /** Size of the file to upload in bytes (0 when unknown). */
  finalBytes: number;
  /** True when `uri` is a re-encoded, smaller file. */
  didCompress: boolean;
};

function extOf(uri: string): string {
  if (!uri) return "";
  if (uri.startsWith("data:")) return uri.match(/^data:([^/]+)\/([^;]+)/)?.[2] || "";
  return uri.split(/[?#]/)[0].split(".").pop()?.toLowerCase() || "";
}

function normalizeMime(uri: string, mime?: string): string {
  const clean = mime?.split(";")[0]?.trim().toLowerCase() || "";
  if (clean && clean !== "application/octet-stream") {
    return clean === "image/jpg" ? "image/jpeg" : clean;
  }
  const fromUri = uri.startsWith("data:")
    ? uri.match(/^data:([^;,]+)/)?.[1]?.toLowerCase()
    : MIME_BY_EXT[extOf(uri)];
  return fromUri || clean;
}

/** Byte size of a local URI on either platform (0 when it cannot be read). */
async function measureBytes(uri: string): Promise<number> {
  try {
    if (Platform.OS === "web") {
      const response = await fetch(uri);
      const blob = await response.blob();
      return blob.size || 0;
    }
    if (uri.startsWith("data:")) {
      const base64 = uri.split(",")[1] || "";
      return Math.floor((base64.length * 3) / 4);
    }
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists ? ((info as any).size ?? 0) : 0;
  } catch {
    return 0;
  }
}

function passthrough(
  uri: string,
  mime: string,
  originalBytes = 0,
): PreparedUpload {
  return {
    uri,
    mime,
    ext: null,
    originalBytes,
    finalBytes: originalBytes,
    didCompress: false,
  };
}

/**
 * Re-encode an image at full resolution.
 *
 * Web: WebP (keeps transparency, far smaller than JPEG at the same quality).
 * Native: PNG stays PNG (lossless, transparency), everything else becomes JPEG.
 */
async function reencodeImage(
  uri: string,
  mime: string,
): Promise<{ uri: string; mime: string }> {
  const preferred: ImageManipulator.SaveFormat =
    Platform.OS === "web"
      ? ImageManipulator.SaveFormat.WEBP
      : mime === "image/png"
        ? ImageManipulator.SaveFormat.PNG
        : ImageManipulator.SaveFormat.JPEG;

  try {
    const result = await ImageManipulator.manipulateAsync(uri, [], {
      compress: IMAGE_QUALITY,
      format: preferred,
    });
    return { uri: result.uri, mime: `image/${preferred}` };
  } catch (error) {
    // Some browsers cannot encode WebP through canvas — fall back to JPEG.
    if (preferred !== ImageManipulator.SaveFormat.WEBP) throw error;
    const result = await ImageManipulator.manipulateAsync(uri, [], {
      compress: IMAGE_QUALITY,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    return { uri: result.uri, mime: "image/jpeg" };
  }
}

/**
 * Compress a picked file before upload.
 *
 * Returns the original file untouched whenever compression is unsupported,
 * fails, or would make the file bigger.
 */
export async function compressForUpload(
  uri: string,
  mime?: string,
): Promise<PreparedUpload> {
  const sourceMime = normalizeMime(uri, mime);
  const fallbackMime = sourceMime || mime || "application/octet-stream";

  if (!uri) return passthrough(uri, fallbackMime);
  // Already-hosted media and remote URLs are never re-downloaded to re-encode.
  if (/^https?:/i.test(uri)) return passthrough(uri, fallbackMime);
  // Native cannot read blob: URIs; web blob: URIs are readable.
  if (Platform.OS !== "web" && uri.startsWith("blob:")) {
    return passthrough(uri, fallbackMime);
  }

  // ── Images ────────────────────────────────────────────────────────────────
  if (sourceMime.startsWith("image/")) {
    if (SKIP_IMAGE_MIMES.has(sourceMime)) return passthrough(uri, fallbackMime);

    const originalBytes = await measureBytes(uri);
    if (originalBytes > 0 && originalBytes < MIN_IMAGE_BYTES) {
      return passthrough(uri, fallbackMime, originalBytes);
    }

    try {
      const compressed = await reencodeImage(uri, sourceMime);
      const finalBytes = await measureBytes(compressed.uri);
      if (!finalBytes || (originalBytes > 0 && finalBytes >= originalBytes)) {
        return passthrough(uri, fallbackMime, originalBytes);
      }
      return {
        uri: compressed.uri,
        mime: compressed.mime,
        ext: EXT_BY_MIME[compressed.mime] ?? null,
        originalBytes,
        finalBytes,
        didCompress: true,
      };
    } catch (error: any) {
      console.warn("[MediaCompression] Image compression skipped:", error?.message || error);
      return passthrough(uri, fallbackMime, originalBytes);
    }
  }

  // ── Videos (native hardware encoder only) ─────────────────────────────────
  if (sourceMime.startsWith("video/")) {
    try {
      const meta = await compressVideoBeforeUpload(uri, sourceMime);
      const didCompress = meta.uri !== uri && meta.fileSizeBytes > 0;
      if (!didCompress) {
        return passthrough(uri, fallbackMime, meta.originalSizeBytes);
      }
      return {
        uri: meta.uri,
        mime: meta.mime,
        ext: EXT_BY_MIME[meta.mime] ?? null,
        originalBytes: meta.originalSizeBytes,
        finalBytes: meta.fileSizeBytes,
        didCompress: true,
      };
    } catch (error: any) {
      console.warn("[MediaCompression] Video compression skipped:", error?.message || error);
      return passthrough(uri, fallbackMime);
    }
  }

  // ── Audio, documents, archives ────────────────────────────────────────────
  return passthrough(uri, fallbackMime);
}

/**
 * Swap a storage key's extension to match the re-encoded container, so the
 * object name and its Content-Type never disagree.
 */
export function withCompressedExtension(
  filePath: string,
  ext: string | null,
): string {
  if (!ext) return filePath;
  const match = filePath.match(/^(.*)\.([a-z0-9]{1,12})$/i);
  if (!match) return `${filePath}.${ext}`;
  return `${match[1]}.${ext}`;
}
