import * as FileSystem from "expo-file-system/legacy";
import { Platform } from "react-native";

import { decodeBase64, findEmbeddedArtwork, type ExtractedArtwork } from "./musicArtworkParser";

export type { ExtractedArtwork } from "./musicArtworkParser";

/**
 * Reads cover art embedded in an audio file (ID3v2 APIC for MP3, `covr` atom
 * for M4A/MP4) so a published track gets its artwork without a manual pick.
 */
type ArtworkSource = {
  uri: string;
  fileSize?: number | null;
  /** Web document picker exposes the picked File object. */
  file?: unknown;
};

const HEAD_BYTES = 4 * 1024 * 1024;
const TAIL_BYTES = 4 * 1024 * 1024;

async function readChunk(source: ArtworkSource, position: number, length: number): Promise<Uint8Array | null> {
  try {
    if (Platform.OS === "web") {
      const file = source.file as { slice?: (start: number, end: number) => Blob } | undefined;
      if (file && typeof file.slice === "function") {
        const slice = file.slice(position, position + length);
        return new Uint8Array(await slice.arrayBuffer());
      }
      const response = await fetch(source.uri);
      const blob = await response.blob();
      return new Uint8Array(await blob.slice(position, position + length).arrayBuffer());
    }
    const base64 = await FileSystem.readAsStringAsync(source.uri, {
      encoding: "base64",
      position,
      length,
    });
    return decodeBase64(base64);
  } catch {
    return null;
  }
}

export async function extractEmbeddedArtwork(source: ArtworkSource): Promise<ExtractedArtwork | null> {
  const head = await readChunk(source, 0, HEAD_BYTES);
  if (!head || head.length < 16) return null;

  const fromHead = findEmbeddedArtwork(head);
  if (fromHead) return fromHead;

  const fileSize = Number(source.fileSize ?? 0);
  if (fileSize <= HEAD_BYTES) return null;

  // M4A files often keep their `moov` atom (and artwork) at the end.
  const tail = await readChunk(source, Math.max(0, fileSize - TAIL_BYTES), TAIL_BYTES);
  if (!tail) return null;
  return findEmbeddedArtwork(tail);
}
