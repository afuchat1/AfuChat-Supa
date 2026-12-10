/**
 * Pure helpers that pull cover art out of an audio file's tags:
 * ID3v2 APIC frames (MP3) and the `covr` atom (M4A/MP4).
 * Kept free of React Native / Expo imports so the parsing can be unit tested.
 */
export type ExtractedArtwork = {
  uri: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
};

const MAX_ARTWORK_BYTES = 8 * 1024 * 1024;
const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function decodeBase64(input: string): Uint8Array {
  const clean = input.replace(/[^A-Za-z0-9+/]/g, "");
  const byteLength = Math.floor((clean.length * 3) / 4);
  const bytes = new Uint8Array(byteLength);
  let byteIndex = 0;
  let buffer = 0;
  let bits = 0;
  for (let index = 0; index < clean.length; index++) {
    const value = BASE64_CHARS.indexOf(clean[index]);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[byteIndex++] = (buffer >> bits) & 0xff;
    }
  }
  return byteIndex === bytes.length ? bytes : bytes.subarray(0, byteIndex);
}

function encodeBase64(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const byte1 = bytes[index];
    const byte2 = index + 1 < bytes.length ? bytes[index + 1] : 0;
    const byte3 = index + 2 < bytes.length ? bytes[index + 2] : 0;
    const chunk = (byte1 << 16) | (byte2 << 8) | byte3;
    output += BASE64_CHARS[(chunk >> 18) & 63];
    output += BASE64_CHARS[(chunk >> 12) & 63];
    output += index + 1 < bytes.length ? BASE64_CHARS[(chunk >> 6) & 63] : "=";
    output += index + 2 < bytes.length ? BASE64_CHARS[chunk & 63] : "=";
  }
  return output;
}

function uint32(bytes: Uint8Array, offset: number) {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0
  );
}

function syncSafe(bytes: Uint8Array, offset: number) {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function ascii(bytes: Uint8Array, start: number, end: number) {
  let text = "";
  for (let index = start; index < end; index++) text += String.fromCharCode(bytes[index]);
  return text;
}

function sniffImageMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  return null;
}

function toArtwork(bytes: Uint8Array, declaredMime: string): ExtractedArtwork | null {
  if (!bytes.length || bytes.length > MAX_ARTWORK_BYTES) return null;
  const mime = sniffImageMime(bytes) || (declaredMime.startsWith("image/") ? declaredMime : "image/jpeg");
  if (mime !== "image/jpeg" && mime !== "image/png" && mime !== "image/webp") return null;
  const extension = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  return {
    uri: `data:${mime};base64,${encodeBase64(bytes)}`,
    fileName: `cover.${extension}`,
    mimeType: mime,
    fileSize: bytes.length,
  };
}

function parseApicFrame(bytes: Uint8Array, start: number, end: number): ExtractedArtwork | null {
  let cursor = start;
  if (cursor >= end) return null;
  const encoding = bytes[cursor++];

  let mimeEnd = cursor;
  while (mimeEnd < end && bytes[mimeEnd] !== 0) mimeEnd++;
  const declaredMime = ascii(bytes, cursor, mimeEnd);
  cursor = mimeEnd + 1;

  cursor += 1; // picture type

  if (encoding === 1 || encoding === 2) {
    while (cursor + 1 < end && !(bytes[cursor] === 0 && bytes[cursor + 1] === 0)) cursor += 2;
    cursor += 2;
  } else {
    while (cursor < end && bytes[cursor] !== 0) cursor++;
    cursor += 1;
  }

  if (cursor >= end) return null;
  return toArtwork(bytes.subarray(cursor, end), declaredMime);
}

function findId3Artwork(bytes: Uint8Array): ExtractedArtwork | null {
  if (bytes.length < 20 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) return null;
  const version = bytes[3];
  const flags = bytes[5];
  const tagEnd = Math.min(bytes.length, 10 + syncSafe(bytes, 6));
  let cursor = 10;

  if (flags & 0x40) {
    cursor += version >= 4 ? syncSafe(bytes, cursor) : uint32(bytes, cursor) + 4;
  }

  while (cursor + 10 <= tagEnd) {
    const frameId = ascii(bytes, cursor, cursor + 4);
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
    const frameSize = version >= 4 ? syncSafe(bytes, cursor + 4) : uint32(bytes, cursor + 4);
    if (!frameSize) break;
    const frameStart = cursor + 10;
    if (frameStart + frameSize > tagEnd) break;
    if (frameId === "APIC") return parseApicFrame(bytes, frameStart, frameStart + frameSize);
    cursor = frameStart + frameSize;
  }
  return null;
}

function findMp4Artwork(bytes: Uint8Array): ExtractedArtwork | null {
  for (let index = 0; index + 16 < bytes.length; index++) {
    if (
      bytes[index] !== 0x63 || bytes[index + 1] !== 0x6f ||
      bytes[index + 2] !== 0x76 || bytes[index + 3] !== 0x72
    ) continue;

    let cursor = index + 4;
    while (cursor + 8 <= bytes.length) {
      const atomSize = uint32(bytes, cursor);
      if (atomSize < 8 || cursor + atomSize > bytes.length) break;
      const atomType = ascii(bytes, cursor + 4, cursor + 8);
      if (atomType === "data") {
        const dataType = uint32(bytes, cursor + 8) & 0xffffff;
        const dataStart = cursor + 16;
        if (dataStart < cursor + atomSize) {
          const declared = dataType === 14 ? "image/png" : dataType === 27 ? "image/bmp" : "image/jpeg";
          const artwork = toArtwork(bytes.subarray(dataStart, cursor + atomSize), declared);
          if (artwork) return artwork;
        }
      }
      cursor += atomSize;
    }
  }
  return null;
}

export function findEmbeddedArtwork(bytes: Uint8Array): ExtractedArtwork | null {
  return findId3Artwork(bytes) || findMp4Artwork(bytes);
}
