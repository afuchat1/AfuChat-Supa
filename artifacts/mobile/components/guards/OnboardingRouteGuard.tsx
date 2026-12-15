import { useEffect } from "react";
import { usePathname } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { safeRouter } from "@/lib/navUtils";
import {
  getOnboardingGateAction,
  getOnboardingGateStatus,
} from "@/lib/onboardingState";
import { isKnownInternalRoutePattern, isPublicProfilePath } from "@/lib/routeCatalog";
import { LOGIN_ROUTE, currentRedirectTarget, loginRouteWithNext } from "@/lib/authRedirectTarget";

const ONBOARDING_ROUTE = "/onboarding";

// The only places a signed-in user may stand while profile setup is unfinished:
// the setup flow itself, plus the signed-out surfaces so they can leave.
const ALLOWED_WHILE_PENDING = [
  ONBOARDING_ROUTE,
  "/welcome",
  "/language-select",
  "/login",
  "/register",
  "/auth",
  "/reset-password",
  "/forgot-password",
  "/callback",
  "/oauth",
];

function isAllowedWhilePending(pathname: string): boolean {
  if (!pathname) return true;
  // The root handoff owns boot routing; index.tsx applies the same gate.
  if (pathname === "/" || pathname === "/index") return true;
  return ALLOWED_WHILE_PENDING.some(
    (allowed) => pathname === allowed || pathname.startsWith(`${allowed}/`),
  );
}

// Routes a signed-out visitor may open. Everything else is an account screen,
// so a direct visit (deep link, refresh, back/forward) is sent to sign-in
// instead of rendering a page with no identity behind it.
const PUBLIC_GUEST_ROUTES = [
  "/welcome",
  "/language-select",
  "/login",
  "/register",
  "/auth",
  "/reset-password",
  "/forgot-password",
  "/callback",
  "/oauth",
  "/discover",
  // AfuMusic is public listening: guests browse the catalog and are asked to
  // sign in only when they play a track. The app directory is public too, so a
  // guest can find it; sensitive apps stay behind the gate.
  "/app/afumusic",
  "/apps",
  "/post",
  "/p",
  "/article",
  "/video",
  "/share",
  "/join",
  "/about",
  "/terms",
  "/privacy",
  "/help",
  "/support",
  "/account-deletion",
  "/child-safety",
  "/profile-private",
  "/profile-not-found",
];

// Public content pages that search engines, AI agents and shared links open
// without an account. Creation and management screens stay behind the gate.
// `/channel/<id>` is listed because the sitemap publishes every public channel
// there: a guest gets the read-only public channel page, while the channel
// creation and management screens stay gated.
const PUBLIC_CONTENT_ROUTE_PATTERNS = [
  /^\/company\/(?!create$|manage$)[^/]+$/,
  /^\/contact\/[^/]+$/,
  /^\/id\/[^/]+$/,
  /^\/channel\/(?!create$|intro$|broadcast$)[^/]+$/,
];

function isPublicGuestRoute(pathname: string): boolean {
  if (!pathname) return true;
  // The root handoff owns boot routing; index.tsx applies its own gate.
  if (pathname === "/" || pathname === "/index") return true;
  if (
    PUBLIC_GUEST_ROUTES.some(
      (allowed) => pathname === allowed || pathname.startsWith(`${allowed}/`),
    )
  ) {
    return true;
  }
  // Profile pages, public channels and company pages are indexed public
  // content, so a visitor without a session still gets the real page.
  if (isPublicProfilePath(pathname)) return true;
  if (PUBLIC_CONTENT_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname))) return true;
  // Anything that is not a declared app route is the public profile fallback
  // ([handle].tsx) or the not-found screen, so shared profile links still open.
  return !isKnownInternalRoutePattern(pathname);
}

function isAuthRoute(pathname: string): boolean {
  if (!pathname) return true;
  return ALLOWED_WHILE_PENDING.some(
    (allowed) =>
      allowed !== ONBOARDING_ROUTE &&
      (pathname === allowed || pathname.startsWith(`${allowed}/`)),
  );
}

/**
 * Account-level route gate. Mounted once in the root layout so every entry
 * point — tabs, direct URLs, deep links, notifications — passes through it.
 *
 * While a signed-in account has not finished profile setup, any app route is
 * replaced with /onboarding. Without a live session the same account is sent
 * to sign-in, because setup cannot be saved unauthenticated — that is what
 * turned a stale local profile into an endless onboarding loop.
 *
 * The server profile is mirrored into durable device storage by AuthContext,
 * so the decision also survives a cold start without waiting for the network.
 */
export function OnboardingRouteGuard() {
  const { session, user, profile, loading, isAuthenticated, authSettled } =
    useAuth();
  const pathname = usePathname();
  const userId = user?.id ?? null;
  const signedIn = Boolean(userId || session?.user?.id);
  const status = getOnboardingGateStatus(
    userId,
    profile?.onboarding_completed,
    loading,
  );
  const action = getOnboardingGateAction(status, isAuthenticated);

  useEffect(() => {
    if (loading || !authSettled) return;

    // No session at all: a protected page is not rendered for a visitor who
    // has nothing to render it for — send them to sign-in instead.
    if (!signedIn) {
      if (isPublicGuestRoute(pathname)) return;
      // Remember the page so sign-in lands the visitor back on it.
      safeRouter.replace(loginRouteWithNext(currentRedirectTarget(pathname)));
      return;
    }

    // A session without its profile yet: wait for the account to resolve.
    if (!userId) return;
    if (action === "wait" || action === "allow") return;

    if (action === "onboarding") {
      if (isAllowedWhilePending(pathname)) return;
      safeRouter.replace(ONBOARDING_ROUTE);
      return;
    }

    if (isAuthRoute(pathname)) return;
    safeRouter.replace(LOGIN_ROUTE);
  }, [loading, authSettled, signedIn, userId, action, pathname]);

  return null;
}
