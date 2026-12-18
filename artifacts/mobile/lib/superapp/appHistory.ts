import type { FullAppId } from "./appRouteIds";

/**
 * Navigation history for one super app.
 *
 * Every app screen lives behind the single /app/[appId] route and switches
 * between its sections with router.setParams / router.replace, so the router
 * itself keeps no history inside an app. Without this stack the first press of
 * a back control leaves the app entirely, even though the user moved through
 * several screens inside it.
 *
 * The app shell records each in-app destination here and the back controls
 * walk this stack first; only when there is no earlier in-app screen do they
 * leave the app.
 */
const MAX_HISTORY = 20;

const history: Partial<Record<FullAppId, string[]>> = {};
let activeAppId: FullAppId | null = null;
let navigateTo: ((href: string) => void) | null = null;

export function appRouteHref(appId: FullAppId, section?: string | null): string {
  return section ? `/app/${appId}?section=${encodeURIComponent(section)}` : `/app/${appId}`;
}

/** Called by the app shell while it is mounted for `appId`. */
export function activateApp(appId: FullAppId, navigate: (href: string) => void): void {
  // A fresh entry into the app starts at its home screen, so a deep link such
  // as /app/afumarket?section=cart can still step back to Browse before the
  // app itself is closed.
  if (activeAppId !== appId) history[appId] = [appRouteHref(appId)];
  activeAppId = appId;
  navigateTo = navigate;
}

/** Called when the shell unmounts or switches to another app. */
export function deactivateApp(appId: FullAppId): void {
  if (activeAppId !== appId) return;
  activeAppId = null;
  navigateTo = null;
  delete history[appId];
}

export function recordAppRoute(appId: FullAppId, href: string): void {
  const stack = history[appId] ?? (history[appId] = []);
  const previousIndex = stack.lastIndexOf(href);
  if (previousIndex >= 0) {
    // The user returned to a screen the app already visited, so the history
    // moves back to it instead of growing a second copy.
    stack.length = previousIndex + 1;
    return;
  }
  stack.push(href);
  if (stack.length > MAX_HISTORY) stack.shift();
}

/**
 * True while the active app has a screen behind the current one, so the
 * browser's back control has somewhere to go inside the app.
 */
export function appHasEarlierScreen(): boolean {
  if (!activeAppId) return false;
  const stack = history[activeAppId];
  return !!stack && stack.length > 1;
}

/**
 * Go to the previous screen inside the active app.
 * Returns false when the user is not inside an app, or the app has no earlier
 * screen — the caller then leaves the app.
 */
export function backWithinApp(): boolean {
  if (!activeAppId || !navigateTo) return false;
  const stack = history[activeAppId];
  if (!stack || stack.length < 2) return false;
  stack.pop();
  const previous = stack[stack.length - 1];
  if (!previous) return false;
  navigateTo(previous);
  return true;
}
