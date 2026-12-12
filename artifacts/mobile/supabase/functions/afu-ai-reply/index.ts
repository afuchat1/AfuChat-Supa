/**
 * AfuChat AI chat edge function.
 *
 * Provider credentials stay in Supabase Edge Function secrets. The mobile
 * client sends only the conversation payload and never receives a provider key.
 *
 * Auth has two tiers:
 *  - Signed-in callers (current builds) get the full tier.
 *  - Older installed builds only ever send the public anon key, so they are
 *    served from a small daily quota keyed by a hashed client address. That
 *    keeps the paid provider quota bounded without breaking released apps.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/** Anonymous (legacy build) requests allowed per client address per UTC day. */
const LEGACY_DAILY_LIMIT = 60;
/** Anonymous requests are also capped in size so one call stays cheap. */
const LEGACY_MAX_MESSAGES = 12;
/** ...and in total prompt size, since the whole array is sent to the provider. */
const LEGACY_MAX_PROMPT_CHARS = 12000;
const LEGACY_MAX_TOKENS = 300;

const LEGACY_LIMIT_REPLY =
  "AfuAI has reached today's free limit for this network. Please update AfuChat or try again tomorrow.";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function clientAddress(request: Request): string {
  // Cloudflare's header is authoritative; otherwise take the last proxy-appended
  // hop so a caller cannot rotate a spoofed first entry to reset its quota.
  const cf = (request.headers.get("cf-connecting-ip") ?? "").trim();
  if (cf) return cf;
  const forwarded = (request.headers.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim());
  return forwarded.filter(Boolean).pop() || "unknown";
}

async function chatWithEngagera(messages: unknown[], maxTokens: number, apiKey: string): Promise<string> {
  const response = await fetch("https://rhnsjqqtdzlkvqazfcbg.supabase.co/functions/v1/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-engagera-api-key": apiKey,
    },
    body: JSON.stringify({
      messages,
      model: "engagera-2.1",
      max_tokens: maxTokens,
       stream: false,
    }),
  });
  if (!response.ok) throw new Error(`Engagera error: ${response.status}`);
  const data = await response.json();
  const text = data?.message?.content ?? data?.content ?? "";
  if (!text) throw new Error("Engagera returned empty content");
  return text;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const authorization = request.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";

  if (!supabaseUrl || !anonKey) {
    return json({ error: "AI service is not configured" }, 503);
  }
  if (!token) {
    return json({ error: "Authorization required" }, 401);
  }

  // The gateway already verified that the caller holds a valid project key, so
  // the only question here is whether it is a real user session. A resolved
  // user gets the full tier; the public anon key (or an expired session, which
  // older builds keep sending) falls back to the bounded legacy tier.
  let isLegacy = true;
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData } = await authClient.auth.getUser(token);
  if (authData?.user) isLegacy = false;

  if (isLegacy) {
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (serviceKey) {
      const adminClient = createClient(supabaseUrl, serviceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const clientHash = await sha256Hex(`${clientAddress(request)}:${anonKey}`);
      const { data: quota, error: quotaError } = await adminClient.rpc("consume_legacy_ai_quota", {
        p_client_hash: clientHash,
        p_limit: LEGACY_DAILY_LIMIT,
      });
      if (quotaError) {
        // Never break released builds because the counter is unavailable.
        console.error("[afu-ai-reply] legacy quota check failed", quotaError.message);
      } else if (!quota?.allowed) {
        return json({ reply: LEGACY_LIMIT_REPLY });
      }
    } else {
      console.error("[afu-ai-reply] SUPABASE_SERVICE_ROLE_KEY is not configured");
    }
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const { messages, max_tokens: requestedTokens, fast } = body ?? {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return json({ error: "messages array is required" }, 400);
  }
  // Bound the request so one caller cannot drain the shared provider quota.
  const messageLimit = isLegacy ? LEGACY_MAX_MESSAGES : 40;
  if (messages.length > messageLimit) {
    return json({ error: "Too many messages" }, 400);
  }
  // `max_tokens` only caps the reply, so legacy input is bounded separately.
  if (isLegacy) {
    const promptChars = messages.reduce((total: number, message: any) => {
      const content = message?.content;
      if (typeof content === "string") return total + content.length;
      return total + (content ? JSON.stringify(content).length : 0);
    }, 0);
    if (promptChars > LEGACY_MAX_PROMPT_CHARS) {
      return json({ error: "Prompt is too long" }, 400);
    }
  }

  const apiKey = Deno.env.get("ENGAGERA_API_KEY");
  if (!apiKey) {
    console.error("[afu-ai-reply] ENGAGERA_API_KEY is not configured");
    return json({ reply: "AI service is not configured. Please try again later." }, 503);
  }

  const requestedMax = typeof requestedTokens === "number" && requestedTokens > 0
    ? requestedTokens
    : fast ? 300 : 2048;
  // Never let the caller ask for an unbounded completion.
  const tokenCeiling = isLegacy ? LEGACY_MAX_TOKENS : 2048;
  const maxTokens = Math.min(Math.floor(requestedMax), tokenCeiling);

  try {
    return json({ reply: await chatWithEngagera(messages, maxTokens, apiKey) });
  } catch (error) {
    console.error("[afu-ai-reply] Engagera chat failed", error);
    return json({ reply: "I'm having trouble connecting to AfuAI right now. Please try again in a moment." });
  }
});
