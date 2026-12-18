/**
 * publicRoutes — the `/route` names that may appear in user content.
 *
 * A user can type `/settings` in a post, a message or a bio. Only static pages
 * that are safe to name in public content are recognised: parameterised routes
 * (anything needing an id or a token) and the pages below are never matched,
 * suggested or linked.
 */
import { APP_ROUTE_PATHS } from "./generatedRouteManifest";

export type PublicRoute = { path: string; label: string };

/** Pages that must never be surfaced: sign-in, recovery, security, private data. */
const SENSITIVE_PATHS = new Set<string>([
  "/login",
  "/register",
  "/reset-password",
  "/update-password",
  "/onboarding",
  "/welcome",
  "/payment-return",
  "/profile/edit",
  "/profile-not-found",
  "/profile-private",
  "/phone-contacts",
  "/qr-scanner",
  "/user-discovery",
  "/followers",
  "/watch-history",
  "/my-posts",
  "/file-manager",
  "/device-security",
  "/digital-id",
  "/wallet/request",
  "/wallet/scan",
  "/shop/cart",
  "/shop/apply",
  "/shop/manage",
  "/shop/my-orders",
  "/channel/broadcast",
  "/channel/create",
  "/channel/intro",
  "/group/create",
  "/company/create",
  "/company/manage",
  "/moments/create",
  "/moments/create-article",
  "/moments/create-duet",
  "/moments/create-video",
  "/stories/camera",
  "/stories/create",
  "/language-select",
  "/settings/blocked",
  "/settings/danger-zone",
  "/settings/manage-account",
  "/settings/not-interested",
  "/settings/oauth-providers",
  "/settings/offline-videos",
  "/settings/privacy",
  "/settings/privacy-account",
  "/settings/privacy-data",
  "/settings/privacy-download",
  "/settings/privacy-interactions",
  "/settings/privacy-messages",
  "/settings/privacy-restricted",
  "/settings/privacy-visibility",
  "/settings/security",
  "/settings/two-factor",
  "/settings/verification",
  "/settings/verification-review",
]);

/** Every static, non-sensitive page, labelled with its own route text. */
export const PUBLIC_ROUTES: readonly PublicRoute[] = APP_ROUTE_PATHS
  .filter((path) => path !== "/" && !path.includes("[") && !SENSITIVE_PATHS.has(path))
  .map((path) => ({ path, label: path.slice(1) }));

/**
 * The pages worth offering while typing `/` — the handful a writer is most
 * likely to mean, not every page of the platform.
 */
const IMPORTANT_PATHS = [
  "/chats",
  "/discover",
  "/moments",
  "/wallet",
  "/shop",
  "/apps",
  "/premium",
  "/ai",
  "/settings",
];

export const IMPORTANT_ROUTES: readonly PublicRoute[] = IMPORTANT_PATHS
  .filter((path) => PUBLIC_ROUTES.some((route) => route.path === path))
  .map((path) => ({ path, label: path.slice(1) }));

const BY_PATH = new Map(PUBLIC_ROUTES.map((route) => [route.path, route]));

/** The public route a typed `/path` token refers to, or null when it is not ours. */
export function findPublicRoute(token: string): PublicRoute | null {
  const clean = token.trim().replace(/\/+$/, "").toLowerCase();
  if (!clean.startsWith("/")) return null;
  return BY_PATH.get(clean) ?? null;
}

/** The important pages whose name contains `query`, best match first — used while typing `/`. */
export function searchPublicRoutes(query: string, limit = 6): PublicRoute[] {
  const needle = query.toLowerCase().replace(/^\//, "");
  if (!needle) return [];
  const starts = IMPORTANT_ROUTES.filter((route) => route.label.startsWith(needle));
  const contains = IMPORTANT_ROUTES.filter(
    (route) => !route.label.startsWith(needle) && route.label.includes(needle),
  );
  return [...starts, ...contains].slice(0, limit);
}

/** The `/route` token still being typed at the end of a draft, if any. */
export function activeRouteQuery(text: string): string | null {
  const match = /(?:^|[\s(])\/([a-z0-9\-/]{0,40})$/i.exec(text);
  return match ? match[1] : null;
}
