/**
 * chunkLoadRecovery.ts
 *
 * A web deployment replaces the previous build's hashed JS chunks, so a client
 * still running an older build can request a chunk that no longer exists.
 * Cloudflare Pages answers such a request with its SPA fallback
 * (`index.html`, HTTP 200, `text/html`), which Metro then tries to evaluate as
 * JavaScript and reports as `AsyncRequireError`.
 *
 * That is a stale asset, not a code fault: reloading the document picks up the
 * current build. The reload is attempted at most once per
 * RELOAD_MIN_INTERVAL_MS so a genuinely broken build cannot trap the app in a
 * reload loop.
 */

const RELOAD_GUARD_KEY = "afuchat:chunk_reload_at";

export const RELOAD_MIN_INTERVAL_MS = 30_000;

const CHUNK_FAILURE_PATTERNS = [
  /loading module .* failed/i, // Metro AsyncRequireError
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /loading chunk \d+ failed/i, // webpack
  /chunkloaderror/i,
];

/** True only in a browser document (never in the native runtime or Expo Go). */
export function isWebRuntime(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

/** Detects a failed fetch/eval of a lazily loaded code chunk. */
export function isChunkLoadFailure(error: unknown): boolean {
  if (!error) return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === "AsyncRequireError" || name === "ChunkLoadError") return true;
  const text = typeof message === "string" ? message : String(error);
  return CHUNK_FAILURE_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Reloads the document to pick up the current build.
 *
 * Returns true when a reload was started, and false when recovery does not
 * apply: native runtime, unavailable session storage, or a reload that already
 * happened moments ago.
 */
export function recoverFromChunkLoadFailure(now: number = Date.now()): boolean {
  if (!isWebRuntime()) return false;

  let storage: Storage | null = null;
  try {
    storage = window.sessionStorage;
  } catch {
    // Storage can be blocked; fall through to the crash screen instead.
    return false;
  }
  if (!storage) return false;

  try {
    const lastReload = Number(storage.getItem(RELOAD_GUARD_KEY) ?? "0");
    if (Number.isFinite(lastReload) && lastReload > 0 && now - lastReload < RELOAD_MIN_INTERVAL_MS) {
      return false;
    }
    storage.setItem(RELOAD_GUARD_KEY, String(now));
  } catch {
    return false;
  }

  window.location.reload();
  return true;
}
