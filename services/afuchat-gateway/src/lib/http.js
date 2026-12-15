/**
 * Shared HTTP helpers for functions that run inside the gateway worker.
 *
 * Every response a handler returns carries the same hardening headers as the
 * proxy path, so a migrated function and a proxied one look identical to a
 * client.
 */

export const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-afuchat-api": "v1",
};

export function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

/** Request body as JSON, or null when it is missing or not JSON. */
export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** Trimmed string, or "" for anything that is not a non-empty string. */
export function asString(value) {
  return typeof value === "string" ? value.trim() : "";
}
