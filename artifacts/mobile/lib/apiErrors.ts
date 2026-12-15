/**
 * apiErrors.ts — one place that turns any API failure into a sentence a person
 * can act on.
 *
 * Three shapes reach the client and must never be shown raw:
 *  - AfuChat API gateway refusals:
 *      { "error": { "code": "invalid_token", "message": "Your session has expired. Sign in again." },
 *        "request_id": "…" }
 *  - Supabase REST/PostgREST errors: { message, code, details, hint }
 *  - Older edge functions: { error: "…" } or a bare string body.
 *
 * Reading `payload.error` directly is what produced "[object Object]" on screen;
 * route every one of these through here instead.
 *
 * This module holds no UI copy: callers pass a translated fallback (from `t()`)
 * so the message still respects the selected language.
 */

export type ApiErrorInfo = {
  code: string;
  message: string;
  requestId?: string;
};

function isText(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed === "{}" || trimmed === "[]" || trimmed === "[object Object]") {
    return false;
  }
  // An HTML error page is never a message worth showing.
  return !/^<[a-z!/]/i.test(trimmed);
}

/**
 * Messages a person should read, in the order they are trustworthy. A gateway
 * `message` is written for humans; `details`/`hint` are database asides and are
 * only used when nothing better exists.
 */
const MESSAGE_KEYS = ["message", "error_description", "details", "hint", "error"] as const;

function readMessage(value: unknown, depth = 0): string {
  if (depth > 4) return "";
  if (isText(value)) return value.trim();
  if (value instanceof Error && isText(value.message)) return value.message;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of MESSAGE_KEYS) {
      const found = readMessage(record[key], depth + 1);
      if (found) return found;
    }
  }
  return "";
}

/** Pull a readable message, machine code and request id out of any error payload. */
export function readApiError(payload: unknown, fallback: string): ApiErrorInfo {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  const nested = record?.error && typeof record.error === "object"
    ? (record.error as Record<string, unknown>)
    : null;

  const code =
    (typeof nested?.code === "string" && nested.code) ||
    (typeof record?.code === "string" && record.code) ||
    "";
  const requestId =
    (typeof record?.request_id === "string" && record.request_id) || undefined;

  return {
    code,
    message: readMessage(payload) || fallback,
    ...(requestId ? { requestId } : {}),
  };
}

/** Read a failed fetch Response and return a message safe to show. */
export async function messageFromResponse(response: Response, fallback: string): Promise<string> {
  try {
    const text = await response.text();
    if (!isText(text)) return fallback;
    const trimmed = text.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return readApiError(JSON.parse(trimmed), fallback).message;
      } catch {
        return fallback;
      }
    }
    // An HTML error page is never worth showing verbatim.
    return trimmed.startsWith("<") ? fallback : trimmed.slice(0, 300);
  } catch {
    return fallback;
  }
}

/** Best-effort readable message from anything a caller caught. */
export function messageFromError(error: unknown, fallback: string): string {
  return readMessage(error) || fallback;
}
