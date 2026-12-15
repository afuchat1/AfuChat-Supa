/**
 * Football data proxy (migrated from the Supabase function).
 *
 * Forwards allowlisted actions to API-Football and keeps a shared response
 * cache in the `football_api_cache` table, so one user's fixture lookup serves
 * everyone for the TTL. When the provider fails or the key is missing, the last
 * saved payload is served stale with a warning instead of an error.
 */

import { rest, serviceKey } from "../lib/supabase.js";

export const requires = ["API_FOOTBALL_KEY"];

const API_BASE = "https://v3.football.api-sports.io";

const ALLOWED_ACTIONS = new Set([
  "live", "fixtures", "fixture", "events", "statistics", "lineups",
  "competitions", "searchCompetitions", "standings", "teams", "team",
  "teamFixtures", "searchTeams", "searchPlayers",
]);

/** Per-isolate request coalescing: one provider call per cache key at a time. */
const inflight = new Map();

function asPositiveInteger(value, name) {
  const text = String(value ?? "");
  if (!/^\d{1,10}$/.test(text) || Number(text) < 1) {
    throw new Error(`${name} must be a positive number.`);
  }
  return text;
}

function addText(url, params, key, maxLength = 100) {
  const value = params[key];
  if (typeof value !== "string" || !value.trim()) return;
  const cleaned = value.trim();
  if (cleaned.length > maxLength) throw new Error(`${key} is too long.`);
  url.searchParams.set(key, cleaned);
}

function addDate(url, params, key) {
  const value = params[key];
  if (value === undefined || value === null || value === "") return;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${key} must use YYYY-MM-DD format.`);
  }
  url.searchParams.set(key, value);
}

function addNumber(url, params, key, min, max) {
  const value = params[key];
  if (value === undefined || value === null || value === "") return;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${key} is invalid.`);
  }
  url.searchParams.set(key, String(number));
}

function buildProviderUrl(action, params) {
  let endpoint;
  switch (action) {
    case "live":
    case "fixtures":
    case "fixture":
    case "teamFixtures":
      endpoint = "fixtures";
      break;
    case "events":
      endpoint = "fixtures/events";
      break;
    case "statistics":
      endpoint = "fixtures/statistics";
      break;
    case "lineups":
      endpoint = "fixtures/lineups";
      break;
    case "competitions":
    case "searchCompetitions":
      endpoint = "leagues";
      break;
    case "standings":
      endpoint = "standings";
      break;
    case "teams":
    case "team":
    case "searchTeams":
      endpoint = "teams";
      break;
    case "searchPlayers":
      endpoint = "players";
      break;
    default:
      throw new Error("This football request is not supported.");
  }

  const url = new URL(`${API_BASE}/${endpoint}`);
  if (action === "live") {
    url.searchParams.set("live", "all");
  } else if (action === "fixture") {
    url.searchParams.set("id", asPositiveInteger(params.id, "id"));
  } else if (action === "events" || action === "statistics" || action === "lineups") {
    url.searchParams.set("fixture", asPositiveInteger(params.fixture, "fixture"));
  } else if (action === "competitions") {
    if (params.id !== undefined && params.id !== null && params.id !== "") {
      url.searchParams.set("id", asPositiveInteger(params.id, "id"));
    } else {
      url.searchParams.set("current", "true");
    }
  } else if (action === "searchCompetitions" || action === "searchTeams" || action === "searchPlayers") {
    if (typeof params.search !== "string" || !params.search.trim()) {
      throw new Error("Enter a search term.");
    }
    addText(url, params, "search", 80);
  } else if (action === "standings") {
    url.searchParams.set("league", asPositiveInteger(params.league, "league"));
    addNumber(url, params, "season", 1900, 2200);
  } else if (action === "team") {
    url.searchParams.set("id", asPositiveInteger(params.id, "id"));
  } else if (action === "teams") {
    addNumber(url, params, "league", 1, 999999);
    addNumber(url, params, "season", 1900, 2200);
  } else if (action === "teamFixtures") {
    url.searchParams.set("team", asPositiveInteger(params.team, "team"));
    const countKey = params.direction === "next" ? "next" : "last";
    addNumber(url, params, countKey, 1, 20);
  }

  if (action === "fixtures") {
    addDate(url, params, "date");
    addDate(url, params, "from");
    addDate(url, params, "to");
    addText(url, params, "timezone", 64);
    addNumber(url, params, "league", 1, 999999);
    addNumber(url, params, "season", 1900, 2200);
    addNumber(url, params, "team", 1, 999999);
    addText(url, params, "status", 8);
    addNumber(url, params, "last", 1, 20);
    addNumber(url, params, "next", 1, 20);
  }

  return url;
}

async function digestKey(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `afufootball:v1:${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function defaultTtlSeconds(action, providerDailyLimit) {
  if (action === "live") return providerDailyLimit > 1000 ? 120 : 1800;
  if (action === "events" || action === "statistics" || action === "lineups" || action === "fixture") return 900;
  if (action === "standings" || action === "teamFixtures" || action === "fixtures") return 1800;
  return 21600;
}

function hasProviderError(errors) {
  if (!errors) return false;
  if (Array.isArray(errors)) return errors.length > 0;
  return typeof errors === "object" && Object.keys(errors).length > 0;
}

/** Read the shared cache with the service key; a failed read means "no cache". */
async function readCache(env, cacheKey) {
  try {
    const response = await rest(env, "football_api_cache", {
      search: `?select=payload,fetched_at,expires_at&cache_key=eq.${encodeURIComponent(cacheKey)}&limit=1`,
    });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  } catch {
    return null;
  }
}

async function writeCache(env, cacheKey, payload, fetchedAt, expiresAt) {
  try {
    const response = await rest(env, "football_api_cache", {
      method: "POST",
      search: "?on_conflict=cache_key",
      headers: { prefer: "resolution=merge-duplicates" },
      body: { cache_key: cacheKey, payload, fetched_at: fetchedAt, expires_at: expiresAt },
    });
    return response.ok ? null : "error";
  } catch {
    return "error";
  }
}

function stalePayload(cached, warning) {
  return {
    ok: true,
    response: cached.payload?.response ?? [],
    results: cached.payload?.results ?? 0,
    cachedAt: cached.fetched_at,
    stale: true,
    source: "shared-cache",
    warning,
  };
}

export async function handle(request, env, ctx) {
  try {
    return await execute(request, env, ctx);
  } catch {
    return ctx.json({ ok: false, message: "Football data could not be loaded." }, 500);
  }
}

async function execute(request, env, ctx) {
  if (request.method !== "POST") return ctx.json({ ok: false, message: "POST is required." }, 405);
  if (!env.SUPABASE_URL || !serviceKey(env)) {
    return ctx.json({ ok: false, code: "SERVER_NOT_CONFIGURED", message: "Football data is not configured yet." }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return ctx.json({ ok: false, message: "A valid JSON request is required." }, 400);
  }

  const action = body?.action;
  if (!ALLOWED_ACTIONS.has(action)) {
    return ctx.json({ ok: false, message: "This football request is not supported." }, 400);
  }
  if (!body.params || typeof body.params !== "object" || Array.isArray(body.params)) {
    return ctx.json({ ok: false, message: "Request parameters must be an object." }, 400);
  }
  const params = body.params;

  let providerUrl;
  try {
    providerUrl = buildProviderUrl(action, params);
  } catch (error) {
    return ctx.json({ ok: false, message: error instanceof Error ? error.message : "Invalid request." }, 400);
  }

  const canonical = JSON.stringify({
    action,
    params: Object.fromEntries(
      Object.entries(params).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)),
    ),
  });
  const cacheKey = await digestKey(canonical);

  const cached = await readCache(env, cacheKey);
  const now = Date.now();
  const cachedIsFresh = cached && new Date(cached.expires_at).getTime() > now;
  if (cachedIsFresh) {
    return ctx.json({
      ok: true,
      response: cached.payload?.response ?? [],
      results: cached.payload?.results ?? 0,
      cachedAt: cached.fetched_at,
      stale: false,
      source: "shared-cache",
    });
  }

  const apiKey = env.API_FOOTBALL_KEY || "";
  if (!apiKey) {
    if (cached) {
      return ctx.json(
        stalePayload(cached, "Showing saved football data while the provider key is being configured."),
        200,
      );
    }
    return ctx.json(
      { ok: false, code: "FOOTBALL_PROVIDER_NOT_CONFIGURED", message: "Football data is not connected yet." },
      503,
    );
  }

  const pending = inflight.get(cacheKey);
  if (pending) {
    const result = await pending;
    return ctx.json(result.body, result.status);
  }

  const work = (async () => {
    try {
      const providerResponse = await fetch(providerUrl, {
        method: "GET",
        headers: { "x-apisports-key": apiKey },
        signal: AbortSignal.timeout(12000),
      });
      const payload = await providerResponse.json();
      if (!providerResponse.ok || hasProviderError(payload?.errors)) {
        const providerMessage = typeof payload?.message === "string"
          ? payload.message
          : "The football data provider could not complete this request.";
        if (cached) return { body: stalePayload(cached, providerMessage), status: 200 };
        const limited = providerResponse.status === 429;
        return {
          body: {
            ok: false,
            code: limited ? "PROVIDER_LIMIT" : "PROVIDER_ERROR",
            message: limited
              ? "Football data is temporarily rate-limited. Please try again later."
              : "Football data is temporarily unavailable.",
          },
          status: limited ? 429 : 502,
        };
      }

      const fetchedAt = new Date().toISOString();
      const dailyLimit = Number(providerResponse.headers.get("x-ratelimit-requests-limit") ?? 0);
      const ttlSeconds = defaultTtlSeconds(action, dailyLimit);
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      const cacheError = await writeCache(env, cacheKey, payload, fetchedAt, expiresAt);

      return {
        body: {
          ok: true,
          response: Array.isArray(payload?.response) ? payload.response : [],
          results: Number(payload?.results ?? payload?.response?.length ?? 0),
          cachedAt: fetchedAt,
          stale: false,
          source: "provider",
          ...(cacheError ? { warning: "Football loaded, but the shared cache could not be updated." } : {}),
        },
        status: 200,
      };
    } catch {
      if (cached) {
        return {
          body: stalePayload(cached, "The provider could not be reached. Showing the most recently saved data."),
          status: 200,
        };
      }
      return {
        body: {
          ok: false,
          code: "PROVIDER_UNAVAILABLE",
          message: "Football data is temporarily unavailable. Check your connection and try again.",
        },
        status: 502,
      };
    } finally {
      inflight.delete(cacheKey);
    }
  })();

  inflight.set(cacheKey, work);
  const result = await work;
  return ctx.json(result.body, result.status);
}
