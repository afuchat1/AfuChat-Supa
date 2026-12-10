/**
 * AfuChat AI chat edge function.
 *
 * Provider credentials stay in Supabase Edge Function secrets. The mobile
 * client sends only the conversation payload and never receives a provider key.
 * Only signed-in users may call it, so the paid provider quota cannot be
 * consumed by anonymous requests.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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

  // Require a real user session: this endpoint spends provider credits, so the
  // public anon key must not be enough to use it.
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const authorization = request.headers.get("Authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token || !supabaseUrl || !anonKey) {
    return json({ error: "Authorization required" }, 401);
  }
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData?.user) {
    return json({ error: "Invalid session" }, 401);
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
  if (messages.length > 40) {
    return json({ error: "Too many messages" }, 400);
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
  const maxTokens = Math.min(Math.floor(requestedMax), 2048);

  try {
    return json({ reply: await chatWithEngagera(messages, maxTokens, apiKey) });
  } catch (error) {
    console.error("[afu-ai-reply] Engagera chat failed", error);
    return json({ reply: "I'm having trouble connecting to AfuAI right now. Please try again in a moment." });
  }
});