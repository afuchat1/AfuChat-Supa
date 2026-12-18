import { APP_GROUPED_ROUTE_PATHS, APP_ROUTE_PATHS } from "./generatedRouteManifest";
import { isFullAppId } from "./superapp/appRouteIds";

const ROUTE_PATTERNS: readonly string[] = [
  ...APP_ROUTE_PATHS,
  ...APP_GROUPED_ROUTE_PATHS,
];

function pathFromHref(href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) return null;
  const queryOrHashIndex = trimmed.search(/[?#]/);
  const pathname = queryOrHashIndex < 0 ? trimmed : trimmed.slice(0, queryOrHashIndex);
  return pathname || null;
}

function decodeSegments(pathname: string): string[] | null {
  try {
    const cleanPath = pathname.replace(/\/+$/, "") || "/";
    if (cleanPath.includes("\\") || cleanPath.includes("//")) return null;
    const segments = cleanPath.split("/").filter(Boolean).map((segment) => decodeURIComponent(segment));
    if (segments.some((segment) => segment === "." || segment === ".." || segment.includes("/"))) return null;
    return segments;
  } catch {
    return null;
  }
}

function routePatternMatches(pattern: string, pathname: string): boolean {
  const patternSegments = decodeSegments(pattern);
  const pathSegments = decodeSegments(pathname);
  if (!patternSegments || !pathSegments) return false;

  let patternIndex = 0;
  let pathIndex = 0;
  while (patternIndex < patternSegments.length) {
    const patternSegment = patternSegments[patternIndex];
    if (/^\[\[\.\.\..+\]\]$/.test(patternSegment)) return true;
    if (/^\[\.\.\..+\]$/.test(patternSegment)) {
      return pathIndex < pathSegments.length;
    }
    if (pathIndex >= pathSegments.length) return false;
    if (!/^\[[^/]+\]$/.test(patternSegment) && patternSegment !== pathSegments[pathIndex]) return false;
    patternIndex += 1;
    pathIndex += 1;
  }
  return pathIndex === pathSegments.length;
}

function matchesAnyRoutePattern(pathname: string): boolean {
  return ROUTE_PATTERNS.some((pattern) => routePatternMatches(pattern, pathname));
}

/**
 * Includes unfilled route templates; intended for route-tree diagnostics only.
 */
export function isKnownInternalRoutePattern(href: string): boolean {
  const pathname = pathFromHref(href);
  if (!pathname || !matchesAnyRoutePattern(pathname)) return false;

  const appSegments = decodeSegments(pathname);
  if (appSegments?.[0] === "app" && appSegments[1] !== "[appId]" && !isFullAppId(appSegments[1] ?? "")) {
    return false;
  }
  return true;
}

/**
 * True only for an internal Expo Router route generated from app/.
 * Dynamic app routes also require a real app id, preventing invented mini-apps.
 */
export function isValidInternalRoute(href: string): boolean {
  if (typeof href !== "string") return false;
  const pathname = pathFromHref(href);
  if (!pathname || !isKnownInternalRoutePattern(href)) return false;
  const appSegments = decodeSegments(pathname);
  if (appSegments?.some((segment) => /^\[[^/]+\]$/.test(segment))) return false;

  // The single-segment profile fallback can match any word, but AfuAI should
  // only use it for explicit @handle links, never as a substitute for a
  // missing feature page such as /monetize or /shop.
  const hasStaticRouteMatch = [...APP_ROUTE_PATHS, ...APP_GROUPED_ROUTE_PATHS]
    .some((pattern) => !pattern.includes("[") && routePatternMatches(pattern, pathname));
  if (appSegments?.length === 1 && !hasStaticRouteMatch && !appSegments[0].startsWith("@")) return false;

  return true;
}

/**
 * True for a one-segment public profile address (`/@handle` or `/handle`).
 * The `[handle].tsx` fallback renders these for signed-out visitors, so they
 * stay open to search engines, AI agents and shared links.
 */
export function isPublicProfilePath(href: string): boolean {
  const pathname = pathFromHref(href);
  if (!pathname) return false;
  const segments = decodeSegments(pathname);
  if (!segments || segments.length !== 1) return false;
  const [segment] = segments;
  if (segment.startsWith("@")) return segment.length > 1;
  // A real top-level screen (`/chats`, `/wallet`, …) is not a profile.
  return ![...APP_ROUTE_PATHS, ...APP_GROUPED_ROUTE_PATHS].some(
    (pattern) => !pattern.includes("[") && routePatternMatches(pattern, pathname),
  );
}

export function getAppRouteIndex(): readonly string[] {
  return APP_ROUTE_PATHS;
}

/**
 * App section words that are not backed by a route file but must never be
 * resolved as a public username (mini-app names, legacy shortcuts, redirects).
 */
const NON_ROUTE_RESERVED_SEGMENTS: readonly string[] = [
  "404", "not-found", "logout", "lab", "games", "store", "cart", "orders",
  "product", "p", "saved-posts", "collections", "username-market",
  "digital-events", "events", "market", "jobs", "explore", "trending",
  "feed", "home", "download", "ref", "likes", "feedback", "index", "browser",
  "business",
];

function firstStaticSegment(pattern: string): string | null {
  const first = pattern
    .split("/")
    .filter(Boolean)
    .find((part) => !/^\([^)]+\)$/.test(part));
  if (!first || first.startsWith("[") || first.startsWith("+") || first.startsWith("_")) return null;
  return first;
}

// Derived from the generated manifest, so the reserved-word table can never
// drift from the file tree again.
const STATIC_TOP_LEVEL_SEGMENTS: ReadonlySet<string> = new Set(
  [...APP_ROUTE_PATHS, ...APP_GROUPED_ROUTE_PATHS]
    .map(firstStaticSegment)
    .filter((segment): segment is string => !!segment),
);

const RESERVED_ROUTE_SEGMENTS: ReadonlySet<string> = new Set([
  ...STATIC_TOP_LEVEL_SEGMENTS,
  ...NON_ROUTE_RESERVED_SEGMENTS,
]);

/** Every top-level route segment derived from the generated manifest. */
export function getTopLevelRouteSegments(): readonly string[] {
  return [...STATIC_TOP_LEVEL_SEGMENTS];
}

/** True when a path segment is an app section, never a user handle. */
export function isReservedRouteSegment(segment: string): boolean {
  return RESERVED_ROUTE_SEGMENTS.has(segment.toLowerCase());
}

/**
 * The path of an exact top-level screen (`/wallet`, `/chat`, …), or null when
 * the segment only exists as the parent of a dynamic route (`/chat/[id]`).
 */
export function getStaticRouteForSegment(segment: string): string | null {
  const path = `/${segment.toLowerCase()}`;
  return (APP_ROUTE_PATHS as readonly string[]).includes(path) ? path : null;
}
