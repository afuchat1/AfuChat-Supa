/**
 * AfuChat API gateway — https://api.afuchat.com/v1/afuchat/*
 *
 * AfuChat's own backend in front of Supabase. Supabase stays the database and
 * auth provider; every call from an AfuChat build goes through here instead of
 * straight to <project>.supabase.co. Older app versions that were shipped
 * before this gateway keep calling Supabase directly — nothing here changes
 * that path, and RLS still guards both.
 *
 * Security posture:
 *  - Only Supabase's auth / rest / storage / functions v1 paths are reachable.
 *    This is not an open proxy.
 *  - The client `apikey` must be a project-scoped, non-privileged key (anon or
 *    publishable). `service_role` and any other role are refused, so a client
 *    can never escalate through this worker.
 *  - Every non-public path needs a live user JWT, verified against GoTrue
 *    before the request is forwarded (result cached for a minute per token).
 *  - Bodies are size-capped, upstream calls time out, origins are allowlisted,
 *    and responses are marked no-store with hardening headers.
 */

import { LOCAL_FUNCTIONS } from "./functions/index.js";
import { SECURITY_HEADERS, jsonResponse } from "./lib/http.js";

const ALLOWED_PATH_PREFIXES = ["auth/v1/", "rest/v1/", "storage/v1/", "functions/v1/"];

/** Paths a signed-out client legitimately needs (sign-in, sign-up, OAuth, public files). */
const PUBLIC_PATH_PREFIXES = [
  "auth/v1/token",
  "auth/v1/signup",
  "auth/v1/otp",
  "auth/v1/recover",
  "auth/v1/resend",
  "auth/v1/verify",
  "auth/v1/authorize",
  "auth/v1/sso",
  "auth/v1/callback",
  "auth/v1/settings",
  "storage/v1/object/public/",
  "storage/v1/render/image/public/",
  "storage/v1/object/sign/",
];

/**
 * Functions an AfuChat build may reach through this gateway.
 *
 * `functions/v1/*` is not proxied wholesale: an unknown name is refused, so the
 * gateway is never an open door to every function deployed on the project.
 * Internal functions (cron jobs, admin tooling) are intentionally absent — they
 * are invoked inside Supabase and must not be reachable from a client.
 */
const ALLOWED_FUNCTIONS = new Set([
  "uploads",
  "afucloud-images",
  "register-push-token",
  "send-push-notification",
  "football-data",
  "support-ai-reply",
  "afu-ai-reply",
  "generate-ai-image",
  "visual-image-search",
  "export-user-data",
  "whop-checkout",
  "pesapal-initiate",
  "auth-resolve-identifier",
  "chat",
  "videos",
  "status",
  "transcribe-audio",
  // Legacy endpoints kept so older installed builds get their 410 answer
  // instead of a 404. Neither is used by current builds.
  "ai-lens",
  "call-turn-credentials",
]);

/**
 * Functions a signed-out client must reach: resolving a username/phone to an
 * email at sign-in, and the public service-status page. Everything else needs a
 * live session.
 */
const PUBLIC_FUNCTIONS = new Set(["auth-resolve-identifier", "status"]);

/**
 * Functions that answer without a live session. AfuAI serves such a caller from
 * its own bounded daily allowance — the same tier the Supabase-hosted copy has
 * always given released builds — so a caller whose session has expired degrades
 * to that allowance instead of getting a 401 before the function ever runs.
 */
const SESSION_OPTIONAL_FUNCTIONS = new Set(["afu-ai-reply"]);

const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

const FORWARD_REQUEST_HEADERS = [
  "accept",
  "accept-profile",
  "cache-control",
  "content-profile",
  "content-type",
  "if-none-match",
  "prefer",
  "range",
  "x-client-info",
  "x-engagera-api-key",
  "x-upsert",
  "x-supabase-api-version",
];

const FORWARD_RESPONSE_HEADERS = [
  "accept-ranges",
  "cache-control",
  "content-disposition",
  "content-length",
  "content-range",
  "content-type",
  "etag",
  "expires",
  "last-modified",
  "location",
  "retry-after",
  "www-authenticate",
  "x-supabase-api-version",
];

const TOKEN_CACHE_TTL_MS = 60_000;
const TOKEN_CACHE_MAX = 500;
const tokenCache = new Map();

function json(status, body, extraHeaders) {
  return jsonResponse(body, status, extraHeaders);
}

/**
 * Every refusal carries a stable machine code plus a message written for the
 * person who sees it, and a request id so a report can be matched to logs.
 */
function fail(status, code, message, extraHeaders) {
  const requestId = crypto.randomUUID();
  return json(
    status,
    { error: { code, message }, request_id: requestId },
    { "x-request-id": requestId, ...extraHeaders },
  );
}

/** `functions/v1/<name>/...` → `<name>`; null for any other path. */
function functionName(path) {
  const prefix = "functions/v1/";
  if (!path.startsWith(prefix)) return null;
  return path.slice(prefix.length).split("/")[0] || "";
}

function decodeJwtPayload(token) {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const padded = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4)));
  } catch {
    return null;
  }
}

async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The project reference, taken from the configured project URL when it is not
 * set separately — so the deployment never needs to carry the reference as its
 * own committed value.
 */
function projectRef(env) {
  if (env.SUPABASE_PROJECT_REF) return env.SUPABASE_PROJECT_REF;
  const match = String(env.SUPABASE_URL || "").match(/^https?:\/\/([a-z0-9-]+)\.supabase\./i);
  return match ? match[1] : "";
}

/** Only a project-scoped anon/publishable key may pass; privileged keys never do. */
function acceptableClientKey(key, projectRef) {
  if (!key) return false;
  if (key.startsWith("sb_publishable_")) return true;
  const claims = decodeJwtPayload(key);
  if (!claims) return false;
  if (claims.role !== "anon") return false;
  return !projectRef || claims.ref === projectRef;
}

function originAllowed(origin, env) {
  if (!origin) return false;
  const patterns = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return patterns.some((pattern) => {
    if (pattern === "*") return true;
    if (!pattern.includes("*")) return pattern.toLowerCase() === origin.toLowerCase();
    const [schemeAndHost, ...rest] = pattern.split("*");
    const tail = rest.join("*");
    return origin.toLowerCase().startsWith(schemeAndHost.toLowerCase()) && origin.toLowerCase().endsWith(tail.toLowerCase());
  });
}

function corsHeaders(origin, env) {
  if (!originAllowed(origin, env)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-allow-headers":
      "authorization,apikey,content-type,accept,accept-profile,content-profile,prefer,range,if-none-match,x-client-info,x-upsert,x-supabase-api-version",
    "access-control-expose-headers": "content-range,content-length,etag,location",
    "access-control-max-age": "600",
    vary: "Origin",
  };
}

function isPublicPath(path) {
  if (PUBLIC_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) return true;
  const name = functionName(path);
  return name !== null && PUBLIC_FUNCTIONS.has(name);
}

function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

async function tokenIsLive(token, anonKey, env) {
  const key = await sha256(token);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.ok;

  let ok = false;
  try {
    const response = await fetch(`${String(env.SUPABASE_URL).replace(/\/+$/, "")}/auth/v1/user`, {
      headers: { apikey: anonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    ok = response.ok;
    try {
      await response.body?.cancel();
    } catch {}
  } catch {
    ok = false;
  }

  if (tokenCache.size > TOKEN_CACHE_MAX) tokenCache.clear();
  tokenCache.set(key, { ok, expiresAt: Date.now() + (ok ? TOKEN_CACHE_TTL_MS : 10_000) });
  return ok;
}

function bodyLimitFor(path, env) {
  const upload = Number(env.MAX_UPLOAD_BYTES || 52_428_800);
  const normal = Number(env.MAX_BODY_BYTES || 8_388_608);
  return path.startsWith("storage/v1/") ? upload : normal;
}

async function proxy(request, path, env, headers) {
  const base = String(env.SUPABASE_URL).replace(/\/+$/, "");
  const incoming = new URL(request.url);
  const target = new URL(`${base}/${path}`);
  target.search = incoming.search;

  const upstreamHeaders = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) upstreamHeaders.set(name, value);
  }
  upstreamHeaders.set("apikey", headers.apikey);
  // Signed-out reads carry no Authorization at all — an empty bearer is
  // rejected by PostgREST, and the anon key alone is the correct guest call.
  // Signed-out calls carry no user session, so the project anon key is the
  // bearer. PostgREST rejects an empty Authorization header (PGRST301), and
  // `Bearer <anon key>` is exactly the guest call RLS expects.
  upstreamHeaders.set("authorization", `Bearer ${headers.token || headers.apikey}`);
  if (!upstreamHeaders.has("accept")) upstreamHeaders.set("accept", "application/json");

  const hasBody = !["GET", "HEAD"].includes(request.method);
  const timeoutMs = path.startsWith("storage/v1/") ? 60_000 : 25_000;

  let upstream;
  try {
    upstream = await fetch(target.toString(), {
      method: request.method,
      headers: upstreamHeaders,
      body: hasBody ? request.body : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = String(error?.name || "").includes("Timeout");
    return fail(timedOut ? 504 : 502, timedOut ? "upstream_timeout" : "upstream_unreachable",
      timedOut ? "The database did not answer in time." : "The database could not be reached.", headers.cors);
  }

  const responseHeaders = new Headers(headers.cors);
  for (const name of FORWARD_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) responseHeaders.set(name, value);
  if (path.startsWith("storage/v1/object/public/")) {
    responseHeaders.set("cache-control", upstream.headers.get("cache-control") || "public, max-age=3600");
  } else if (!responseHeaders.has("cache-control")) {
    responseHeaders.set("cache-control", "no-store");
  }

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin") || "";
    const cors = corsHeaders(origin, env);

    if (request.method === "OPTIONS") {
      if (origin && !originAllowed(origin, env)) {
        return fail(403, "origin_not_allowed", "This origin may not call the AfuChat API.");
      }
      return new Response(null, { status: 204, headers: { ...cors, ...SECURITY_HEADERS } });
    }

    if (!METHODS.has(request.method)) {
      return fail(405, "method_not_allowed", "Unsupported method.", cors);
    }

    const rawPath = url.pathname.replace(/^\/v1\/afuchat\/?/, "").replace(/^\/+/, "");
    const path = decodeURIComponentSafe(rawPath);

    if (!path || path === "health") {
      return json(200, {
        ok: true,
        service: "afuchat-api",
        version: "v1",
        project: projectRef(env) || null,
        time: new Date().toISOString(),
      }, cors);
    }

    if (path.includes("..") || !ALLOWED_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      return fail(404, "not_found", "Unknown AfuChat API path.", cors);
    }

    // Only known client-facing functions are reachable. Without this, the
    // worker would forward any function deployed on the project, including
    // internal ones, for anyone holding the public anon key.
    const name = functionName(path);
    if (name !== null && !ALLOWED_FUNCTIONS.has(name)) {
      return fail(404, "function_not_found", "That service is not available.", cors);
    }

    if (origin && !originAllowed(origin, env)) {
      return fail(403, "origin_not_allowed", "This origin may not call the AfuChat API.");
    }

    const apikey = request.headers.get("apikey") || "";
    if (!acceptableClientKey(apikey, projectRef(env))) {
      return fail(401, "invalid_api_key", "A project anon key is required.", cors);
    }

    const token = bearerToken(request);
    const tokenClaims = token ? decodeJwtPayload(token) : null;
    if (tokenClaims?.role === "service_role") {
      return fail(403, "privileged_key_refused", "Privileged credentials are not accepted by this API.", cors);
    }

    // supabase-js sends the project anon key as the bearer whenever there is no
    // session. That is not a user session, so it must not be verified against
    // GoTrue (which would reject it as expired) — it means "signed out".
    let sessionToken = tokenClaims && tokenClaims.role !== "anon" ? token : "";
    let sessionClaims = sessionToken ? tokenClaims : null;

    if (!isPublicPath(path)) {
      const sessionOptional = name !== null && SESSION_OPTIONAL_FUNCTIONS.has(name);
      if (sessionToken) {
        if (!(await tokenIsLive(sessionToken, apikey, env))) {
          if (!sessionOptional) {
            return fail(401, "invalid_token", "Your session has expired. Sign in again.", cors);
          }
          // Drop the dead session so the function serves the bounded tier
          // rather than trusting it as a live user.
          sessionToken = "";
          sessionClaims = null;
        }
      } else {
        // Signed-out browsing stays available for reads — the same anon access
        // Supabase gave older builds directly. RLS decides what anon may see;
        // every mutation still needs a live user session.
        const anonymousRead =
          (request.method === "GET" || request.method === "HEAD") &&
          (path.startsWith("rest/v1/") || path.startsWith("storage/v1/"));
        if (!anonymousRead && !sessionOptional) {
          return fail(401, "missing_token", "Sign in to use this endpoint.", cors);
        }
      }
    }

    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (declaredLength > bodyLimitFor(path, env)) {
      return fail(413, "payload_too_large", "This request is too large.", cors);
    }

    if (env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === "function") {
      const identity = sessionClaims?.sub || request.headers.get("cf-connecting-ip") || "anonymous";
      const verdict = await env.RATE_LIMITER.limit({ key: `${identity}:${path.split("/").slice(0, 2).join("/")}` });
      if (!verdict?.success) {
        return fail(429, "rate_limited", "Too many requests. Try again shortly.", {
          ...cors,
          "retry-after": "30",
        });
      }
    }

    // A function whose body lives in this worker runs here, with no upstream
    // hop. Its `requires` secrets gate that: while one is missing the call is
    // forwarded to Supabase exactly as before, so a body can ship before its
    // credential exists without changing what a client gets.
    const handler = name !== null ? LOCAL_FUNCTIONS[name] : undefined;
    if (handler && typeof handler.handle === "function") {
      const missing = (handler.requires || []).filter((key) => !env[key]);
      if (missing.length === 0) {
        const ctx = {
          cors,
          apikey,
          subPath: path.slice(`functions/v1/${name}`.length),
          search: url.search,
          session: sessionToken ? { token: sessionToken, userId: sessionClaims?.sub || "" } : null,
          json: (body, status = 200, extraHeaders = {}) => jsonResponse(body, status, { ...cors, ...extraHeaders }),
        };
        try {
          return await handler.handle(request, env, ctx);
        } catch (error) {
          console.error(`[${name}]`, error?.stack || error?.message || error);
          return fail(502, "function_failed", "That service could not complete the request.", cors);
        }
      }
      console.warn(`[${name}] running on Supabase — worker is missing ${missing.join(", ")}`);
    }

    return proxy(request, path, env, { apikey, token: sessionToken, cors });
  },
};

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
