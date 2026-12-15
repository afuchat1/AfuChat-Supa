import { isKnownInternalRoutePattern } from "./routeCatalog";

/**
 * Sign-in return targets.
 *
 * A signed-out visitor who opens an account screen is sent to sign-in with the
 * page they asked for in `next`. After a successful sign-in the login screen
 * sends them back to that page instead of dropping them on the app home.
 *
 * `next` is always re-validated here, so it can never become an open redirect
 * and never points back at sign-in or into the profile-setup flow.
 */
export const LOGIN_ROUTE = "/(auth)/login";

// Destinations that would bounce straight back to sign-in or into onboarding.
const NON_RETURNABLE = [
  "/login",
  "/register",
  "/auth",
  "/reset-password",
  "/forgot-password",
  "/callback",
  "/oauth",
  "/onboarding",
  "/welcome",
  "/language-select",
];

function isReturnable(pathname: string): boolean {
  if (!pathname || pathname === "/" || pathname === "/index") return false;
  return !NON_RETURNABLE.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

/**
 * Accept only an in-app path that the router can open, keeping its query so a
 * deep link such as `/chat/123?tab=media` lands exactly where it pointed.
 */
export function normalizeRedirectTarget(value: unknown): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return null;
  const target = raw.trim();
  if (!target.startsWith("/") || target.startsWith("//") || target.includes("\\")) return null;
  const pathname = target.split(/[?#]/)[0];
  if (!isReturnable(pathname)) return null;
  if (!isKnownInternalRoutePattern(pathname)) return null;
  return target;
}

/** The page the visitor is standing on, as a return target. */
export function currentRedirectTarget(pathname: string): string | null {
  const search =
    typeof globalThis.location?.search === "string" ? globalThis.location.search : "";
  return normalizeRedirectTarget(`${pathname || "/"}${search}`);
}

/** Sign-in URL that remembers where the visitor was headed. */
export function loginRouteWithNext(target: string | null | undefined): string {
  const next = normalizeRedirectTarget(target);
  return next ? `${LOGIN_ROUTE}?next=${encodeURIComponent(next)}` : LOGIN_ROUTE;
}
