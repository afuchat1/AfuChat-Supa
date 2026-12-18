export type BackNavigationAdapter = {
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: string) => void;
};

/**
 * A screen stack that should be walked before the router's own history — the
 * super apps register one here while they are open, so a back control moves
 * between the app's screens instead of closing the app.
 */
let appBackHandler: (() => boolean) | null = null;

export function setAppBackHandler(handler: (() => boolean) | null): void {
  appBackHandler = handler;
}

/**
 * Run the common back behavior used by app back controls:
 * return through the existing stack, otherwise replace with a supplied
 * screen-specific destination. Without an explicit destination, defer to the
 * router's global back handler so it can select the app-wide fallback.
 */
export function performBackNavigation(
  navigation: BackNavigationAdapter,
  fallback?: string,
): void {
  // Inside a super app, back walks the app's own screens first and only
  // leaves the app once there is no earlier screen inside it.
  if (appBackHandler?.()) return;

  if (navigation.canGoBack()) {
    navigation.back();
    return;
  }

  if (fallback) {
    navigation.replace(fallback);
    return;
  }

  navigation.back();
}
