/**
 * AfuChat AI chat (migrated from the Supabase function).
 *
 * Provider credentials stay in worker secrets; the mobile client sends only
 * the conversation payload and never receives a provider key.
 *
 * Auth has two tiers:
 *  - Signed-in callers (current builds) get the full tier. The gateway has
 *    already verified their session, so `ctx.session` is trusted as-is.
 *  - Calls that arrive without a session (only possible if routing ever
 *    changes; the gateway currently refuses them first) fall back to a small
 *    daily quota keyed by a hashed client address, so the paid provider
 *    quota stays bounded without breaking released apps.
 */

import { caller, rest, rpc, serviceKey, supabaseBase } from "../lib/supabase.js";

export const requires = ["ENGAGERA_API_KEY", "SUPABASE_SERVICE_ROLE_KEY"];

/** Anonymous (legacy build) requests allowed per client address per UTC day. */
const LEGACY_DAILY_LIMIT = 60;
/** Anonymous requests are also capped in size so one call stays cheap. */
const LEGACY_MAX_MESSAGES = 12;
/** ...and in total prompt size, since the whole array is sent to the provider. */
const LEGACY_MAX_PROMPT_CHARS = 12000;
const LEGACY_MAX_TOKENS = 300;

const LEGACY_LIMIT_REPLY =
  "AfuAI has reached today's free limit for this network. Please update AfuChat or try again tomorrow.";

/** AfuChat's built-in assistant account. */
const AFUAI_BOT_ID = "c7ec234e-1ae8-499c-8318-6a592c5f81bb";

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function clientAddress(request) {
  // Cloudflare's header is authoritative; otherwise take the last proxy-appended
  // hop so a caller cannot rotate a spoofed first entry to reset its quota.
  const cf = (request.headers.get("cf-connecting-ip") ?? "").trim();
  if (cf) return cf;
  const forwarded = (request.headers.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim());
  return forwarded.filter(Boolean).pop() || "unknown";
}

async function chatWithEngagera(env, messages, maxTokens, apiKey) {
  const response = await fetch(`${supabaseBase(env)}/functions/v1/chat`, {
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

export async function handle(request, env, ctx) {
  if (request.method !== "POST") return ctx.json({ error: "Method not allowed" }, 405);

  if (!env.SUPABASE_URL || !ctx.apikey) {
    return ctx.json({ error: "AI service is not configured" }, 503);
  }

  // The gateway already verified the caller holds a valid project key, and for
  // this endpoint a live session, so `ctx.session` needs no re-checking here.
  // A missing session is the bounded legacy tier.
  const session = caller(ctx);
  const isLegacy = !session.token;

  if (isLegacy) {
    const service = serviceKey(env);
    if (service) {
      const clientHash = await sha256Hex(`${clientAddress(request)}:${ctx.apikey}`);
      const quotaResponse = await rpc(env, "consume_legacy_ai_quota", {
        p_client_hash: clientHash,
        p_limit: LEGACY_DAILY_LIMIT,
      });
      if (!quotaResponse.ok) {
        // Never break released builds because the counter is unavailable.
        const detail = await quotaResponse.text().catch(() => "");
        console.error("[afu-ai-reply] legacy quota check failed", detail.slice(0, 300));
      } else {
        const quota = await quotaResponse.json().catch(() => null);
        if (!quota?.allowed) {
          return ctx.json({ reply: LEGACY_LIMIT_REPLY });
        }
      }
    } else {
      console.error("[afu-ai-reply] SUPABASE_SERVICE_ROLE_KEY is not configured");
    }
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return ctx.json({ error: "Invalid JSON body" }, 400);
  }

  const { messages, max_tokens: requestedTokens, fast, chat_id: requestedChatId } = body ?? {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return ctx.json({ error: "messages array is required" }, 400);
  }
  // Bound the request so one caller cannot drain the shared provider quota.
  const messageLimit = isLegacy ? LEGACY_MAX_MESSAGES : 40;
  if (messages.length > messageLimit) {
    return ctx.json({ error: "Too many messages" }, 400);
  }
  // `max_tokens` only caps the reply, so legacy input is bounded separately.
  if (isLegacy) {
    const promptChars = messages.reduce((total, message) => {
      const content = message?.content;
      if (typeof content === "string") return total + content.length;
      return total + (content ? JSON.stringify(content).length : 0);
    }, 0);
    if (promptChars > LEGACY_MAX_PROMPT_CHARS) {
      return ctx.json({ error: "Prompt is too long" }, 400);
    }
  }

  const apiKey = env.ENGAGERA_API_KEY;
  if (!apiKey) {
    console.error("[afu-ai-reply] ENGAGERA_API_KEY is not configured");
    return ctx.json({ reply: "AI service is not configured. Please try again later." }, 503);
  }

  const requestedMax = typeof requestedTokens === "number" && requestedTokens > 0
    ? requestedTokens
    : fast ? 300 : 2048;
  // Never let the caller ask for an unbounded completion.
  const tokenCeiling = isLegacy ? LEGACY_MAX_TOKENS : 2048;
  const maxTokens = Math.min(Math.floor(requestedMax), tokenCeiling);

  try {
    const reply = await chatWithEngagera(env, messages, maxTokens, apiKey);

    // AfuAI conversation turn: save the answer here instead of on the client,
    // so it still lands when the user leaves the chat screen (or the app is
    // suspended) before the model answers.
    const chatId = typeof requestedChatId === "string" ? requestedChatId : "";
    if (!chatId || isLegacy) return ctx.json({ reply });

    const saved = await persistAfuAiReply(env, chatId, session.userId, reply);
    return ctx.json(saved ? { reply, ...saved } : { reply, message_id: null, sent_at: null });
  } catch (error) {
    console.error("[afu-ai-reply] Engagera chat failed", error);
    return ctx.json({ reply: "I'm having trouble connecting to AfuAI right now. Please try again in a moment." });
  }
}

/**
 * Stores an AfuAI answer in the caller's direct chat with the assistant.
 * Returns the persisted row, or null when this is not an eligible AfuAI chat.
 */
async function persistAfuAiReply(env, chatId, userId, reply) {
  const service = serviceKey(env);
  if (!service || !userId) {
    console.error("[afu-ai-reply] cannot persist reply without the service role key");
    return null;
  }

  try {
    const chatResponse = await rest(env, "chats", {
      search: `?select=id,is_group,is_channel&id=eq.${encodeURIComponent(chatId)}`,
    });
    const chatRows = chatResponse.ok ? await chatResponse.json().catch(() => null) : null;
    const chat = Array.isArray(chatRows) ? chatRows[0] : null;
    if (!chat || chat.is_group || chat.is_channel) return null;

    const membersResponse = await rest(env, "chat_members", {
      search:
        `?select=user_id&chat_id=eq.${encodeURIComponent(chatId)}` +
        `&user_id=in.(${encodeURIComponent(`"${userId}","${AFUAI_BOT_ID}"`)})`,
    });
    const memberRows = membersResponse.ok ? await membersResponse.json().catch(() => null) : null;
    const memberIds = new Set((Array.isArray(memberRows) ? memberRows : []).map((row) => row.user_id));
    if (!memberIds.has(userId) || !memberIds.has(AFUAI_BOT_ID)) return null;

    const sentAt = new Date().toISOString();
    const insertResponse = await rest(env, "messages", {
      method: "POST",
      headers: { accept: "application/vnd.pgrst.object+json", prefer: "return=representation" },
      search: "?select=id,sent_at",
      body: {
        chat_id: chatId,
        sender_id: AFUAI_BOT_ID,
        encrypted_content: reply,
        sent_at: sentAt,
      },
    });
    const inserted = insertResponse.ok ? await insertResponse.json().catch(() => null) : null;
    if (!inserted) {
      console.error("[afu-ai-reply] could not persist reply", insertResponse.status);
      return null;
    }
    return { message_id: inserted.id, sent_at: inserted.sent_at ?? sentAt };
  } catch (error) {
    console.error("[afu-ai-reply] could not persist reply", error?.message);
    return null;
  }
}
