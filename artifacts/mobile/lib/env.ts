/**
 * env.ts — single source of truth for all public runtime constants.
 *
 * Every value here comes from the build environment (`EXPO_PUBLIC_*`). Nothing
 * in this file may hold a literal key, token or backend host: the repository is
 * shared, and a committed value is a leaked value.
 *
 * Rules:
 *  - Never add secrets here (no keys, tokens, project URLs or provider keys).
 *  - Import from this file; never call process.env.EXPO_PUBLIC_* elsewhere.
 *  - A missing value is a configuration error for the build, not a fallback.
 */

const configuredAppEnvironment = (process.env.EXPO_PUBLIC_APP_ENV ?? "").trim();

export const APP_ENVIRONMENT: "development" | "preview" | "production" =
  configuredAppEnvironment === "development" || configuredAppEnvironment === "preview"
    ? configuredAppEnvironment
    : configuredAppEnvironment === "production"
      ? "production"
      : __DEV__
        ? "development"
        : "production";

/**
 * Base44 preview sandbox flag. The sandbox dev server exports this as
 * EXPO_PUBLIC_BASE44_PREVIEW_MODE=1; it is never set in production builds, so
 * the app keeps its mobile-only web gate everywhere else.
 */
export const BASE44_PREVIEW_MODE: boolean =
  (process.env.EXPO_PUBLIC_BASE44_PREVIEW_MODE ?? "").trim() === "1";

export const SUPABASE_URL: string = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim();

export const SUPABASE_ANON_KEY: string = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();

export const APP_DOMAIN: string =
  (process.env.EXPO_PUBLIC_DOMAIN ?? "").trim() || "afuchat.com";

export const APP_ORIGIN: string = `https://${APP_DOMAIN}`;

/**
 * AfuChat API gateway (Cloudflare Worker at api.afuchat.com/v1/afuchat).
 *
 * This build sends every Supabase call — auth, REST, storage and edge
 * functions — through our own backend, so Supabase is used purely as the
 * database and auth provider behind it. Builds shipped before the gateway
 * existed keep calling Supabase directly and are unaffected; setting
 * EXPO_PUBLIC_SUPABASE_DIRECT=1 opts a build back into that legacy path.
 */
const configuredApiBaseUrl = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").trim();

export const API_BASE_URL: string =
  (process.env.EXPO_PUBLIC_SUPABASE_DIRECT ?? "").trim() === "1"
    ? ""
    : configuredApiBaseUrl || "https://api.afuchat.com/v1/afuchat";

export const SUPABASE_EDGE_URL: string = `${API_BASE_URL || SUPABASE_URL}/functions/v1`;

// Google OAuth web client ID. This is public configuration and is also used
// by the native Google credential flow as its server/web audience.
export const GOOGLE_WEB_CLIENT_ID: string =
  (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "").trim() ||
  "148950951890-hejlh2vvpeb7tg7d8haj6om52pf86ig6.apps.googleusercontent.com";

/**
 * Engagera API key. Provider keys can carry quota or billing privileges even
 * when requests originate from a client app, so this must not be committed.
 */
export const ENGAGERA_API_KEY: string =
  (process.env.EXPO_PUBLIC_ENGAGERA_API_KEY ?? "").trim();

export const REVENUECAT_TEST_API_KEY: string =
  APP_ENVIRONMENT === "production"
    ? ""
    : (process.env.EXPO_PUBLIC_REVENUECAT_TEST_API_KEY ?? "").trim();

export const REVENUECAT_ANDROID_API_KEY: string =
  (process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY ?? "").trim();

export const REVENUECAT_IOS_API_KEY: string =
  (process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY ?? "").trim();

/**
 * Giphy public API key — used client-side for GIF search and trending.
 * Intentionally public: Giphy keys are designed to be embedded in client apps
 * (same security model as the Supabase anon key — rate-limiting is API-side).
 */
export const GIPHY_API_KEY: string =
  (process.env.EXPO_PUBLIC_GIPHY_API_KEY ?? "").trim();
