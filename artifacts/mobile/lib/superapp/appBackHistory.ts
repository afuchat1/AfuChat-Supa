/**
 * Browser back inside a super app (web only).
 *
 * The mini apps switch screens with `router.setParams`, which rewrites the
 * current history entry instead of adding one. The browser's own back control
 * therefore had nothing to step through and left the whole app on the first
 * press, even when the user had moved through several screens inside it.
 *
 * A sentinel history entry keeps that press inside the app: it is popped
 * first, the app's own screen stack is walked, and the sentinel is re-armed.
 * Only when the app has no earlier screen does the press continue out of the
 * app.
 */
import { Platform } from "react-native";
import { backWithinApp } from "./appHistory";

const SENTINEL_STATE_KEY = "afuAppBackSentinel";

/** How many sentinel entries this session has left on the browser history. */
let sentinels = 0;
/** Set while the extra step that finally leaves the app is in flight. */
let leaving = false;

function pushSentinel(): void {
  if (sentinels > 0) return;
  const current = window.history.state;
  const state = current && typeof current === "object" ? { ...current } : {};
  window.history.pushState({ ...state, [SENTINEL_STATE_KEY]: true }, "", window.location.href);
  sentinels = 1;
}

function onPopState(): void {
  // The step that leaves the app is ours: let it through untouched.
  if (leaving) {
    leaving = false;
    return;
  }
  if (!sentinels) return;
  // This press consumed the sentinel; the app gets to answer it first.
  sentinels = 0;
  if (backWithinApp()) {
    pushSentinel();
    return;
  }
  leaving = true;
  window.history.back();
}

/** Called by the app shell while a mini app is open. */
export function armAppBackHistory(): void {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  window.addEventListener("popstate", onPopState);
}

/**
 * Called once the user has moved to a second screen inside the app: from then
 * on a browser back press belongs to the app instead of leaving it.
 */
export function armAppBackSentinel(): void {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  pushSentinel();
}

/** Called when the shell unmounts. The sentinel stays so back can return here. */
export function releaseAppBackHistory(): void {
  if (Platform.OS !== "web" || typeof window === "undefined") return;
  window.removeEventListener("popstate", onPopState);
  leaving = false;
}
