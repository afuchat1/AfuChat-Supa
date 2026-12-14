/**
 * Web Video Compression — AfuChat
 * ────────────────────────────────
 * Browser-side counterpart to the native hardware encoder. Browsers cannot run
 * AVFoundation/MediaCodec, so this records the video's own decoded stream
 * through MediaRecorder at a lower bitrate — resolution is preserved, only the
 * encoder bitrate drops (~50-70% smaller).
 *
 * Output is always MP4/H.264 so the file still plays in the native apps:
 * browsers without an MP4 recorder (e.g. Firefox) pass the original through
 * instead of producing a WebM that iOS cannot open.
 *
 * Every failure path returns the original file: compression never blocks a send.
 */

import { Platform } from "react-native";
import type { CompressionMeta } from "./videoCompression";

/** Files smaller than this are already fast to upload. */
const MIN_SOURCE_BYTES = 4 * 1024 * 1024;

/** Real-time recording is used, so cap the duration we are willing to encode. */
const MAX_SOURCE_SECONDS = 300;

/** Never encode above this bitrate, whatever the source size. */
const MAX_BITRATE = 3_000_000;

/** Never drop below this bitrate — the result must stay watchable. */
const MIN_BITRATE = 400_000;

function fmtBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function passthrough(
  uri: string,
  mime: string,
  originalBytes = 0,
): CompressionMeta {
  return {
    uri,
    mime,
    fileSizeBytes: originalBytes,
    originalSizeBytes: originalBytes,
    compressedIndicatorShown: false,
    fileSizeLabel: originalBytes > 0 ? fmtBytes(originalBytes) : "",
  };
}

/** MP4/H.264 recorder support — the only container every client can play. */
function pickRecorderMime(): string | null {
  const Recorder = (globalThis as any).MediaRecorder;
  if (!Recorder || typeof Recorder.isTypeSupported !== "function") return null;
  for (const candidate of [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4;codecs=avc1",
    "video/mp4",
  ]) {
    try {
      if (Recorder.isTypeSupported(candidate)) return candidate;
    } catch {}
  }
  return null;
}

function loadVideoElement(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const video: any = document.createElement("video");
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error("Video metadata timed out"))),
      15000,
    );
    video.preload = "auto";
    video.playsInline = true;
    video.onloadedmetadata = () => finish(() => resolve(video));
    video.onerror = () =>
      finish(() => reject(new Error("This browser cannot decode the video")));
    video.src = url;
  });
}

/**
 * MediaRecorder-produced WebM reports `duration: Infinity` until it is seeked
 * to the end; nudge it once so such files can still be compressed.
 */
async function resolveDuration(video: any): Promise<number> {
  const known = Number(video.duration);
  if (isFinite(known) && known > 0) return known;

  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.onseeked = null;
      resolve();
    };
    const timer = setTimeout(done, 4000);
    video.onseeked = done;
    try {
      video.currentTime = 1e101;
    } catch {
      done();
    }
  });

  const resolved = Number(video.duration);
  try {
    video.currentTime = 0;
  } catch {}
  return isFinite(resolved) && resolved > 0 ? resolved : 0;
}

/** Record the element's decoded stream at the given bitrate. */
function recordStream(
  video: any,
  stream: any,
  mimeType: string,
  bitsPerSecond: number,
  durationSeconds: number,
  allowMutedPlayback: boolean,
  onProgress?: (status: string) => void,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const Recorder = (globalThis as any).MediaRecorder;
    const chunks: BlobPart[] = [];
    let recorder: any;
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      video.onended = null;
      video.ontimeupdate = null;
      video.onerror = null;
      fn();
    };

    const watchdog = setTimeout(
      () => {
        try {
          recorder?.stop();
        } catch {}
        finish(() => reject(new Error("Compression timed out")));
      },
      durationSeconds * 1000 * 1.6 + 20000,
    );

    try {
      recorder = new Recorder(stream, {
        mimeType,
        videoBitsPerSecond: bitsPerSecond,
        audioBitsPerSecond: 128000,
      });
    } catch (error) {
      finish(() => reject(error));
      return;
    }

    recorder.ondataavailable = (event: any) => {
      if (event?.data?.size) chunks.push(event.data);
    };
    recorder.onerror = (event: any) =>
      finish(() => reject(event?.error || new Error("Recorder failed")));
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType.split(";")[0] });
      if (!blob.size) {
        finish(() => reject(new Error("Recorder produced no data")));
        return;
      }
      finish(() => resolve(blob));
    };

    video.onended = () => {
      try {
        recorder.stop();
      } catch {}
    };
    video.ontimeupdate = () => {
      const duration = video.duration || durationSeconds;
      if (!duration) return;
      const pct = Math.min(99, Math.round((video.currentTime / duration) * 100));
      onProgress?.(`Compressing… ${pct}%`);
    };

    // Browsers block unmuted playback without user activation. Fall back to a
    // muted pass only when the clip carries no audio, so a recording never
    // comes out silent.
    const startPlayback = async () => {
      try {
        await video.play();
      } catch (error) {
        if (!allowMutedPlayback) throw error;
        video.muted = true;
        await video.play();
      }
    };

    try {
      recorder.start(1000);
      video.currentTime = 0;
      startPlayback().catch((error: any) => {
        try {
          recorder.stop();
        } catch {}
        finish(() => reject(error));
      });
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

/**
 * Compress a picked video in the browser.
 *
 * Returns the original file whenever the browser cannot record MP4, the video
 * is too short/too long, playback is blocked, or the result is not smaller.
 */
export async function compressVideoInBrowser(
  uri: string,
  mime?: string,
  onProgress?: (status: string) => void,
): Promise<CompressionMeta> {
  const resolvedMime = mime || "video/mp4";

  if (Platform.OS !== "web" || !uri) return passthrough(uri, resolvedMime);
  if (typeof document === "undefined") return passthrough(uri, resolvedMime);

  const mimeType = pickRecorderMime();
  if (!mimeType) return passthrough(uri, resolvedMime);

  let sourceUrl: string | null = null;
  let video: any = null;
  let stream: any = null;

  try {
    const sourceBlob = await (await fetch(uri)).blob();
    if (!sourceBlob.size || sourceBlob.size < MIN_SOURCE_BYTES) {
      return passthrough(uri, resolvedMime, sourceBlob.size);
    }

    sourceUrl = URL.createObjectURL(sourceBlob);
    video = await loadVideoElement(sourceUrl);

    const duration = await resolveDuration(video);
    if (!duration || duration > MAX_SOURCE_SECONDS) {
      return passthrough(uri, resolvedMime, sourceBlob.size);
    }
    if (typeof video.captureStream !== "function") {
      return passthrough(uri, resolvedMime, sourceBlob.size);
    }

    stream = video.captureStream();
    if (!stream?.getVideoTracks?.().length) {
      return passthrough(uri, resolvedMime, sourceBlob.size);
    }

    // Keep the source resolution; only the encoder bitrate is reduced.
    const width = Number(video.videoWidth) || 0;
    const height = Number(video.videoHeight) || 0;
    const sourceBps = (sourceBlob.size * 8) / duration;
    const resolutionCap = Math.min(
      MAX_BITRATE,
      Math.max(MIN_BITRATE, Math.round(width * height * 30 * 0.055)),
    );
    const bitsPerSecond = Math.max(
      MIN_BITRATE,
      Math.min(Math.round(sourceBps * 0.6), resolutionCap),
    );

    // A muted pass is only safe when there is no audio track to lose.
    const hasAudio = (stream.getAudioTracks?.().length || 0) > 0;
    video.muted = false;
    const compressed = await recordStream(
      video,
      stream,
      mimeType,
      bitsPerSecond,
      duration,
      !hasAudio,
      onProgress,
    );

    if (!compressed.size || compressed.size >= sourceBlob.size) {
      return passthrough(uri, resolvedMime, sourceBlob.size);
    }

    return {
      uri: URL.createObjectURL(compressed),
      mime: "video/mp4",
      fileSizeBytes: compressed.size,
      originalSizeBytes: sourceBlob.size,
      compressedIndicatorShown: true,
      fileSizeLabel: `${fmtBytes(sourceBlob.size)} → ${fmtBytes(compressed.size)}`,
    };
  } catch (error: any) {
    console.warn(
      "[MediaCompression] Web video compression skipped:",
      error?.message || error,
    );
    return passthrough(uri, resolvedMime);
  } finally {
    try {
      stream?.getTracks?.().forEach((track: any) => track.stop());
    } catch {}
    if (video) {
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch {}
    }
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  }
}
