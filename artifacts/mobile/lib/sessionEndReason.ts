import { storage } from "@/lib/storage";

/**
 * Why the app last ended a session on its own.
 *
 * A live session is never dropped without a concrete reason: it is only
 * cleared when the server refuses the stored credentials (expired or revoked
 * refresh token). The sign-in screen reads this and says which happened, so a
 * user is never silently logged out with no explanation.
 */
export type SessionEndReason = "expired" | "revoked";

const KEY = "afuchat.session_end_reason";

export function setSessionEndReason(reason: SessionEndReason): void {
  try {
    storage.setString(KEY, reason);
  } catch {
    // Storage being unavailable must never block the sign-out itself.
  }
}

/** Read the reason without consuming it. */
export function getSessionEndReason(): SessionEndReason | null {
  try {
    const value = storage.getString(KEY);
    return value === "expired" || value === "revoked" ? value : null;
  } catch {
    return null;
  }
}

/** Called when the user signs in or signs out deliberately. */
export function clearSessionEndReason(): void {
  try {
    storage.delete(KEY);
  } catch {
    // Nothing to clear.
  }
}
