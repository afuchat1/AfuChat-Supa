/**
 * env.ts — single source of truth for all public runtime constants.
 *
 * Public runtime values may be read from environment variables. The Supabase
 * anon key is intentionally bundled because it is a public client key protected
 * by Supabase RLS; private service-role credentials must never be added here.
 *
 * Rules:
 *  - Never add secrets here (no service-role keys, private tokens, or provider keys).
 *  - Supabase URL + anon key are intentionally public (Supabase RLS guards data).
 *  - Import from this file; never call process.env.EXPO_PUBLIC_* elsewhere.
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

export const SUPABASE_URL: string =
  (process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").trim() ||
  "https://rhnsjqqtdzlkvqazfcbg.supabase.co";

export const SUPABASE_ANON_KEY: string = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJobnNqcXF0ZHpsa3ZxYXpmY2JnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjE2NzA4NjksImV4cCI6MjA3NzI0Njg2OX0.j8zuszO1K6Apjn-jRiVUyZeqe3Re424xyOho9qDl_oY";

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
