/**
 * navigationGuard.ts
 *
 * Wraps the expo-router `router` singleton so every call to
 * router.push / router.replace / router.navigate / router.back across the
 * entire app is deduplicated — repeated actions are dropped, the route already
 * in front is not pushed again, and previously visited routes are reused from
 * the stack. It also applies the chat history policy: opening a conversation
 * replaces the page it was opened from, and leaving an open conversation for a
 * page outside chats replaces the conversation, so neither stays in history.
 *
 * Expo Router rebuilds the singleton's methods while the app boots, so the
 * patch is installed from the root layout after mount (`installNavigationGuard`)
 * as well as at import time. Both runs are idempotent.
 */
import { router } from "expo-router";
import { getCachedUserId } from "@/lib/offlineStore";
import {
  NavigationRouteGate,
  routeIdentityFromHref,
  routeIdentityFromLocation,
  routeScreenIdentityFromHref,
  routeScreenIdentityFromLocation,
  shouldReplaceChatHistory,
} from "./navigationDedupe";
import { performBackNavigation } from "./backNavigation";

const DUPLICATE_WINDOW_MS = 250;
const DUPLICATE_ROUTE_WINDOW_MS = 5_000;
const routeGate = new NavigationRouteGate(DUPLICATE_ROUTE_WINDOW_MS);

let _lastActionKey = "";
let _lastActionAt = 0;
let _lastClockValue = 0;

function monotonicNow(): number {
  const perfNow = globalThis.performance?.now;
  const current = typeof perfNow === "function" ? perfNow.call(globalThis.performance) : Date.now();
  _lastClockValue = Math.max(_lastClockValue, current);
  return _lastClockValue;
}

function acquire(actionKey: string): boolean {
  const now = monotonicNow();
  if (
    actionKey === _lastActionKey &&
    now - _lastActionAt < DUPLICATE_WINDOW_MS
  ) {
    return false;
  }
  _lastActionKey = actionKey;
  _lastActionAt = now;
  return true;
}

/** Call this to manually release early (e.g. after a back press). */
export function release(): void {
  _lastActionKey = "";
  _lastActionAt = 0;
}

/** Keep imperative navigation aware of the focused Expo Router location. */
export function updateCurrentRoute(
  pathname: string,
  params: Record<string, unknown>,
): void {
  routeGate.updateCurrentRoute(
    routeIdentityFromLocation(pathname, params),
    routeScreenIdentityFromLocation(pathname),
  );
}

function routeDecision(
  kind: "push" | "replace" | "navigate",
  args: unknown[],
): { skip: boolean; reuseVisitedRoute: boolean } {
  return routeGate.decide(
    kind,
    routeIdentityFromHref(args[0]),
    routeScreenIdentityFromHref(args[0]),
    monotonicNow(),
  );
}

function keyFor(kind: "push" | "replace" | "navigate" | "back", args: unknown[] = []): string {
  try {
    return `${kind}:${JSON.stringify(args)}`;
  } catch {
    // Navigation params should be serializable, but never let an unusual
    // object prevent the navigation call from reaching Expo Router.
    return kind;
  }
}

function runWithMountRetry(action: () => void, attempt = 0): void {
  try {
    action();
  } catch (e: any) {
    const message = String(e?.message ?? e);
    if (!message.includes("mounting") || attempt >= 8) {
      // Navigation can race with auth restoration, deep-link handling, or a
      // screen unmount. Never turn that race into a production app crash.
      // The caller can still retry from the next user action.
      if (__DEV__) console.warn("[navigation] ignored route transition error", e);
      return;
    }
    // Expo Router can receive a notification/deep-link action before the root
    // navigator finishes mounting. Retry that known race instead of dropping
    // the navigation or surfacing a native-looking red screen.
    setTimeout(() => runWithMountRetry(action, attempt + 1), 60);
  }
}

/** Marks a wrapped router method so a re-install never wraps it twice. */
const PATCH_FLAG = "__navigationGuardPatched";

function markPatched<F extends (...args: any[]) => void>(fn: F): F {
  (fn as any)[PATCH_FLAG] = true;
  return fn;
}

function replacesCurrentScreen(href: unknown): boolean {
  return shouldReplaceChatHistory(
    routeScreenIdentityFromHref(href),
    routeGate.getCurrentScreenIdentity(),
  );
}

/**
 * Install the guard on the expo-router singleton. Safe to call repeatedly:
 * Expo Router re-creates its methods during startup, so the root layout calls
 * this after mount and the marker keeps an already-wrapped method untouched.
 */
export function installNavigationGuard(): void {
  const target = router as any;
  if (!target || typeof target.push !== "function") return;
  if (target.push[PATCH_FLAG]) return;

  const _origPush = target.push.bind(target);
  const _origReplace = target.replace.bind(target);
  const _origBack = target.back.bind(target);
  const _origNavigate = target.navigate.bind(target);
  const _origCanGoBack = target.canGoBack.bind(target);

  target.push = markPatched((...args: Parameters<typeof router.push>) => {
    if (!acquire(keyFor("push", args))) return;
    const decision = routeDecision("push", args);
    if (decision.skip) return;
    // Opening a conversation replaces the page it was opened from, and leaving
    // a conversation for a page outside chats replaces the conversation, so
    // the previous route stops existing and Back never returns to it.
    const replacesCurrent = replacesCurrentScreen(args[0]);
    runWithMountRetry(() => {
      if (replacesCurrent) _origReplace(...args);
      else if (decision.reuseVisitedRoute) _origNavigate(args[0], args[1]);
      else _origPush(...args);
    });
  });

  target.replace = markPatched((...args: Parameters<typeof router.replace>) => {
    if (!acquire(keyFor("replace", args))) return;
    if (routeDecision("replace", args).skip) return;
    runWithMountRetry(() => _origReplace(...args));
  });

  target.back = markPatched(() => {
    if (!acquire(keyFor("back"))) return;
    runWithMountRetry(() => {
      // Keep the fallback consistent with the user's current local identity:
      // guests return to Feed, while authenticated users return to Chats.
      const fallbackRoute = getCachedUserId()
        ? "/(tabs)/chats"
        : "/(tabs)/discover";
      performBackNavigation({
        canGoBack: _origCanGoBack,
        back: _origBack,
        replace: (href) => _origReplace(href as any),
      }, fallbackRoute);
    });
  });

  target.navigate = markPatched((...args: Parameters<typeof router.navigate>) => {
    if (!acquire(keyFor("navigate", args))) return;
    if (routeDecision("navigate", args).skip) return;
    // The desktop sidebar navigates with `navigate`; it must follow the same
    // history policy so an open chat is erased when another page is opened.
    const replacesCurrent = replacesCurrentScreen(args[0]);
    runWithMountRetry(() => {
      if (replacesCurrent) _origReplace(...args);
      else _origNavigate(...args);
    });
  });
}

installNavigationGuard();
