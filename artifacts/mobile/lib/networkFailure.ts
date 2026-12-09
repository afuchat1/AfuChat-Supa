const NETWORK_FAILURE_MESSAGE =
  /\b(network request failed|network error|networkerror|failed to fetch|fetch failed|load failed|socket hang up|connection reset|connection refused|connection timed out|request timed out|timed out|timeout|offline|no internet|internet connection)\b|net::err_|econnreset|econnrefused|enetunreach|ehostunreach|eai_again|etimedout/i;

const RECOVERABLE_HTTP_STATUSES = new Set([408, 425, 429, 502, 503, 504]);
const NETWORK_UNAVAILABLE_HTTP_STATUSES = new Set([408, 425, 502, 503, 504]);
const NESTED_ERROR_KEYS = ["cause", "reason", "error", "originalError"] as const;

function inspectFailure(
  value: unknown,
  depth: number,
  seen: Set<object>,
): { recoverable: boolean; networkUnavailable: boolean } {
  if (depth > 4 || value == null) {
    return { recoverable: false, networkUnavailable: false };
  }

  if (typeof value === "string") {
    const matchesNetworkFailure = NETWORK_FAILURE_MESSAGE.test(value);
    return {
      recoverable: matchesNetworkFailure,
      networkUnavailable: matchesNetworkFailure,
    };
  }

  if (typeof value !== "object") {
    return { recoverable: false, networkUnavailable: false };
  }

  if (seen.has(value)) return { recoverable: false, networkUnavailable: false };
  seen.add(value);

  const error = value as Record<string, unknown>;
  const name = typeof error.name === "string" ? error.name : "";
  if (name === "AbortError") {
    return { recoverable: true, networkUnavailable: false };
  }
  if (name === "TimeoutError") {
    return { recoverable: true, networkUnavailable: true };
  }

  const status = Number(error.status ?? (error.response as Record<string, unknown> | undefined)?.status);
  if (status === 0 || RECOVERABLE_HTTP_STATUSES.has(status) || status >= 500 && status < 600) {
    return {
      recoverable: true,
      networkUnavailable: status === 0 || NETWORK_UNAVAILABLE_HTTP_STATUSES.has(status),
    };
  }

  if (typeof error.message === "string" && NETWORK_FAILURE_MESSAGE.test(error.message)) {
    return { recoverable: true, networkUnavailable: true };
  }

  for (const key of NESTED_ERROR_KEYS) {
    const nested = inspectFailure(error[key], depth + 1, seen);
    if (nested.recoverable) return nested;
  }

  return { recoverable: false, networkUnavailable: false };
}

/** True for transport failures, cancelled requests, and transient HTTP failures. */
export function isRecoverableRequestFailure(error: unknown): boolean {
  return inspectFailure(error, 0, new Set()).recoverable;
}

/** True when the failure is evidence that the app's server connection was lost. */
export function shouldMarkNetworkUnavailable(error: unknown): boolean {
  return inspectFailure(error, 0, new Set()).networkUnavailable;
}
