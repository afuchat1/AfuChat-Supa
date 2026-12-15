import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import type { Session } from "@supabase/supabase-js";
import { Platform } from "react-native";
import { SUPABASE_URL, SUPABASE_ANON_KEY, API_BASE_URL } from "./env";
import { reportNetworkResponse } from "./offlineStore";

export const supabaseUrl = SUPABASE_URL;
export const supabaseAnonKey = SUPABASE_ANON_KEY;

// Configuration is environment-supplied (see lib/env.ts). Fail with the fix in
// the message instead of an opaque SDK error, and never fall back to a literal.
if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    "AfuChat is not configured for this build: set EXPO_PUBLIC_SUPABASE_URL and " +
      "EXPO_PUBLIC_SUPABASE_ANON_KEY in the build environment.",
  );
}

// ─── Suppress expected Supabase refresh-token errors ────────────────────────
// When the app starts with a stale/revoked refresh token in storage, Supabase
// calls console.error with an AuthApiError before firing SIGNED_OUT via
// onAuthStateChange.  AuthContext already handles the SIGNED_OUT event
// gracefully (it restores the session from SecureStore without touching React
// state), so this console.error is purely noise.  We intercept and drop it
// here — at the earliest possible point before Expo Router's log middleware
// picks it up — rather than letting it appear as a red error to developers or
// get swallowed by crash reporters as a false positive.
//
// The filter is intentionally narrow: it only matches objects tagged with
// Supabase's own __isAuthError flag AND the specific refresh_token_not_found
// code.  All other errors are passed through unchanged.
if (typeof console !== "undefined" && typeof console.error === "function") {
  const _originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const first = args[0];
    if (
      first !== null &&
      first !== undefined &&
      typeof first === "object" &&
      (first as Record<string, unknown>).__isAuthError === true &&
      (
        (first as Record<string, unknown>).code === "refresh_token_not_found" ||
        String((first as Record<string, unknown>).message ?? "").toLowerCase().includes("refresh token not found")
      )
    ) {
      return;
    }
    // Also filter the string form that some Supabase versions log
    if (typeof first === "string" && first.toLowerCase().includes("refresh token not found")) {
      return;
    }
    _originalConsoleError(...args);
  };
}

const isWeb = Platform.OS === "web";
const isStaticRender = isWeb && typeof window === "undefined";

// Expo Router's static export evaluates the app in Node to generate HTML.
// Supabase Realtime only needs a WebSocket when a browser/native client
// subscribes, but its constructor still requires a WebSocket implementation
// during server evaluation. Keep static rendering offline while preserving the
// real browser/native transport.
class StaticRenderWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly readyState = StaticRenderWebSocket.CLOSED;
  onopen: (() => void) | null = null;
  onmessage: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;

  constructor(_url: string | URL, _protocols?: string | string[]) {}

  addEventListener(_type: string, _listener: (...args: unknown[]) => void) {}
  removeEventListener(_type: string, _listener: (...args: unknown[]) => void) {}
  send(_data: string) {}
  close() {}
}

const SUPABASE_REQUEST_TIMEOUT_MS = 45_000;
const RETRYABLE_READ_STATUSES = new Set([408, 425, 429, 502, 503, 504]);

// ─── AfuChat API gateway routing ────────────────────────────────────────────
// Every SDK call (auth, REST, storage, edge functions) is rewritten from
// <project>.supabase.co onto our own backend. Realtime keeps its direct
// WebSocket to Supabase, which is a transport the gateway does not proxy.
const GATEWAY_BASE = API_BASE_URL.replace(/\/+$/, "");
const SUPABASE_ORIGIN = new URL(supabaseUrl).origin;
const GATEWAY_PATH_PATTERN = /^\/(auth|rest|storage|functions)\/v1\//;

function toGatewayUrl(rawUrl: string): string | null {
  if (!GATEWAY_BASE || !rawUrl.startsWith(`${SUPABASE_ORIGIN}/`)) return null;
  const path = rawUrl.slice(SUPABASE_ORIGIN.length);
  return GATEWAY_PATH_PATTERN.test(path) ? `${GATEWAY_BASE}${path}` : null;
}

function routeThroughGateway(input: RequestInfo | URL): RequestInfo | URL {
  if (!GATEWAY_BASE) return input;
  try {
    if (typeof input === "string") return toGatewayUrl(input) ?? input;
    if (typeof URL !== "undefined" && input instanceof URL) return toGatewayUrl(input.toString()) ?? input;
    if (typeof Request !== "undefined" && input instanceof Request) {
      const next = toGatewayUrl(input.url);
      return next ? new Request(next, input) : input;
    }
  } catch {
    // A body that cannot be re-wrapped stays on the direct Supabase path.
  }
  return input;
}

async function fetchOnceWithTimeout(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, SUPABASE_REQUEST_TIMEOUT_MS);
  const requestSignal = typeof Request !== "undefined" && input instanceof Request
    ? input.signal
    : undefined;
  const callerSignal = init?.signal ?? requestSignal;
  const abortFromCaller = () => controller.abort();
  if (callerSignal?.aborted) controller.abort();
  callerSignal?.addEventListener("abort", abortFromCaller, { once: true });
  try {
    const response = await fetch(input, {
      ...init,
      signal: controller.signal,
    });
    reportNetworkResponse(response.status < 500);
    return response;
  } catch (error) {
    if (!callerSignal?.aborted || timedOut) reportNetworkResponse(false);
    throw error;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener("abort", abortFromCaller);
  }
}

function getCallerSignal(input: RequestInfo | URL, init?: RequestInit): AbortSignal | undefined {
  const requestSignal = typeof Request !== "undefined" && input instanceof Request
    ? input.signal
    : undefined;
  return init?.signal ?? requestSignal;
}

function abortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("The request was aborted.", "AbortError");
  }
  const error = new Error("The request was aborted.");
  error.name = "AbortError";
  return error;
}

function waitForRetry(delayMs: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const finish = (shouldRetry: boolean) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", handleAbort);
      resolve(shouldRetry);
    };
    const handleAbort = () => finish(false);
    const timer = setTimeout(() => finish(true), delayMs);
    signal?.addEventListener("abort", handleAbort, { once: true });
  });
}

function retryDelay(response?: Response): number {
  const retryAfter = response?.headers.get("Retry-After");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(3_000, seconds * 1_000);
    }
  }
  return 800;
}

export const fetchWithTimeout: typeof fetch = async (input, init) => {
  const target = routeThroughGateway(input);
  const method = String(init?.method ?? (target as any)?.method ?? "GET").toUpperCase();
  const callerSignal = getCallerSignal(input, init);
  const canRetry = method === "GET" && !callerSignal?.aborted;
  const maxAttempts = canRetry ? 2 : 1;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await fetchOnceWithTimeout(target, init);
      if (
        canRetry &&
        attempt + 1 < maxAttempts &&
        RETRYABLE_READ_STATUSES.has(response.status) &&
        !callerSignal?.aborted
      ) {
        const delayMs = retryDelay(response);
        try { await response.body?.cancel(); } catch {}
        if (!await waitForRetry(delayMs, callerSignal)) throw abortError();
        continue;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (!canRetry || attempt + 1 >= maxAttempts || callerSignal?.aborted) {
        throw error;
      }
      if (!await waitForRetry(800, callerSignal)) throw abortError();
    }
  }

  throw lastError;
};

// AsyncStorage is the correct durable store for native builds. On web, use the
// browser's localStorage directly so Supabase can persist the PKCE verifier and
// restore the session after the OAuth provider redirects back to the site.
const webStorage = {
  getItem: async (key: string) =>
    typeof window !== "undefined" ? window.localStorage.getItem(key) : null,
  setItem: async (key: string, value: string) => {
    if (typeof window !== "undefined") window.localStorage.setItem(key, value);
  },
  removeItem: async (key: string) => {
    if (typeof window !== "undefined") window.localStorage.removeItem(key);
  },
};

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: isWeb ? webStorage : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: isWeb,
    flowType: "pkce",
  },
  global: {
    fetch: fetchWithTimeout,
  },
  realtime: {
    heartbeatIntervalMs: 15_000,
    reconnectAfterMs: (tries: number) => Math.min(500 * tries, 5_000),
    ...(isStaticRender ? { transport: StaticRenderWebSocket as any } : {}),
  },
});

let sessionRecovery: Promise<Session | null> | null = null;

/**
 * Re-establish the signed-in session after a restart.
 *
 * A refresh token rotates every time it is redeemed, so the copy kept in the
 * app's account list can be one rotation behind the one supabase-js persisted.
 * Presenting that stale copy to GoTrue answers `400 refresh_token_already_used`
 * and the user is signed out. Ask the SDK for its own session first, and only
 * fall back to the stored token when the SDK has none — re-reading once in case
 * the fallback lost a race with the SDK's automatic refresh.
 *
 * Concurrent callers share one attempt, so the app never redeems the same token
 * twice.
 */
export function ensureLiveSession(preferredRefreshToken?: string | null): Promise<Session | null> {
  if (sessionRecovery) return sessionRecovery;

  sessionRecovery = (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (data.session) return data.session;

      if (!preferredRefreshToken) return null;

      const { data: refreshed } = await supabase.auth.refreshSession({
        refresh_token: preferredRefreshToken,
      });
      if (refreshed.session) return refreshed.session;

      const { data: retried } = await supabase.auth.getSession();
      return retried.session ?? null;
    } catch {
      return null;
    } finally {
      sessionRecovery = null;
    }
  })();

  return sessionRecovery;
}

/**
 * Return the current non-expired Supabase session for background services.
 * Cached AfuChat identity is intentionally not accepted as authentication.
 */
export async function getLiveSupabaseSession() {
  try {
    const { data, error } = await supabase.auth.getSession();
    const session = data?.session;
    if (error || !session?.user?.id || !session.access_token) return null;
    if (
      typeof session.expires_at === "number" &&
      session.expires_at * 1000 <= Date.now()
    ) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}
