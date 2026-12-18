/**
 * Engagera provider access for functions that run inside the gateway worker.
 *
 * The provider is reached through this project's own `chat` edge function, so
 * no provider host is committed. `ENGAGERA_BASE_URL` moves that endpoint
 * without a code change, and the model names live here so a new release is a
 * configuration change rather than a deploy of every call site.
 */

import { supabaseBase } from "./supabase.js";

/**
 * Latest general model. `engagera-pro` is Engagera's current default and
 * supersedes the `engagera-2.0` / `engagera-2.1` aliases.
 */
export const LATEST_MODEL = "engagera-pro";

/** Fastest tier, used for short helper tasks and the bounded legacy allowance. */
export const FAST_MODEL = "engagera-lite";

/**
 * Models the provider serves today. The retired aliases are deliberately not
 * listed: a request that names one resolves to the current model instead.
 */
const SERVED_MODELS = new Set([
  "engagera-pro",
  "engagera-lite",
  "engagera-reason",
  "engagera-code",
  "engagera-vision",
  "engagera-voice",
  "engagera-image",
]);

/** Base URL of the Engagera chat endpoint. */
export function engageraBase(env) {
  const configured = String(env.ENGAGERA_BASE_URL || "").trim().replace(/\/+$/, "");
  return configured || `${supabaseBase(env)}/functions/v1`;
}

/**
 * Which model answers this request.
 *
 * A current model name from the caller is honoured. Anything else — a missing
 * name, or a retired alias such as `engagera-2.1` that older installed builds
 * still send — resolves to the current tier, so released apps keep working and
 * move to the latest model on their own.
 */
export function resolveModel(env, requested, { fast = false, legacy = false } = {}) {
  const name = typeof requested === "string" ? requested.trim().toLowerCase() : "";
  if (SERVED_MODELS.has(name)) return name;

  const configured = (key) => String(env[key] || "").trim();
  if (legacy) return configured("ENGAGERA_LEGACY_MODEL") || FAST_MODEL;
  return fast
    ? configured("ENGAGERA_FAST_MODEL") || FAST_MODEL
    : configured("ENGAGERA_MODEL") || LATEST_MODEL;
}

/**
 * One chat completion. Returns the assistant text, or throws so the caller can
 * fall back to the Supabase-hosted implementation of the same function.
 */
export async function chat(env, { messages, model, maxTokens, apiKey, bearer, timeoutMs = 25000 }) {
  const headers = {
    "Content-Type": "application/json",
    "x-engagera-api-key": apiKey,
  };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(`${engageraBase(env)}/chat`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages, model, max_tokens: maxTokens, stream: false }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) throw new Error(`Engagera error: ${response.status}`);
  const data = await response.json().catch(() => null);
  const text = data?.message?.content ?? data?.content ?? "";
  if (typeof text !== "string" || !text.trim()) throw new Error("Engagera returned empty content");
  return text;
}
