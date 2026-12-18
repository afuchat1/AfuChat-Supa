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
/**
 * ...and in total prompt size, since the whole array is sent to the provider.
 * Released builds (v0.0.9 and its neighbours) send a ~17k-character system
 * prompt — account context plus the platform knowledge and route guides — so
 * this bound has to sit above that or every request from an installed build is
 * refused before it reaches the provider. The daily quota is the real cost
 * bound; this only stops one oversized call.
 */
const LEGACY_MAX_PROMPT_CHARS = 32000;
const LEGACY_MAX_TOKENS = 300;

const LEGACY_LIMIT_REPLY =
  "AfuAI has reached today's free limit for this network. Please update AfuChat or try again tomorrow.";

/** Returned when the signed-in user's shared AI allowance for today is spent. */
const AI_LIMIT_REPLY =
  "You've reached today's AI limit on your plan. AI features resume tomorrow — upgrade for a higher allowance.";

/** Only these feature labels are recorded against a user's AI budget. */
const AI_FEATURES = new Set([
  "chat",
  "search",
  "compose",
  "image",
  "translate",
  "summarize",
  "support",
  "profile",
  "organization",
  "voice",
]);

function aiFeature(value: unknown): string {
  const feature = typeof value === "string" ? value.trim().toLowerCase() : "";
  return AI_FEATURES.has(feature) ? feature : "chat";
}

/** AfuChat's built-in assistant account. */
const AFUAI_BOT_ID = "c7ec234e-1ae8-499c-8318-6a592c5f81bb";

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

/** Latest general model; `engagera-pro` supersedes the retired 2.x aliases. */
const ENGAGERA_MODEL = (Deno.env.get("ENGAGERA_MODEL") ?? "").trim() || "engagera-pro";
/** Fastest tier, used for short helper tasks and the bounded legacy allowance. */
const ENGAGERA_FAST_MODEL = (Deno.env.get("ENGAGERA_FAST_MODEL") ?? "").trim() || "engagera-lite";
const ENGAGERA_LEGACY_MODEL = (Deno.env.get("ENGAGERA_LEGACY_MODEL") ?? "").trim() || ENGAGERA_FAST_MODEL;
/** Moves the provider endpoint without a code change. */
const ENGAGERA_BASE_URL = (Deno.env.get("ENGAGERA_BASE_URL") ?? "").trim().replace(/\/+$/, "");

/** Models the provider serves today. Retired aliases are not listed on purpose. */
const SERVED_MODELS = new Set([
  "engagera-pro",
  "engagera-lite",
  "engagera-reason",
  "engagera-code",
  "engagera-vision",
  "engagera-voice",
  "engagera-image",
]);

/**
 * Which model answers this request. A current name is honoured; a missing name
 * or a retired alias (`engagera-2.0` / `engagera-2.1`) from an older build
 * resolves to the current tier, so released apps keep working.
 */
function resolveModel(
  requested?: unknown,
  options: { fast?: boolean; legacy?: boolean } = {},
): string {
  const name = typeof requested === "string" ? requested.trim().toLowerCase() : "";
  if (SERVED_MODELS.has(name)) return name;
  if (options.legacy) return ENGAGERA_LEGACY_MODEL;
  return options.fast ? ENGAGERA_FAST_MODEL : ENGAGERA_MODEL;
}

async function chatWithEngagera(
  supabaseUrl: string,
  messages: unknown[],
  maxTokens: number,
  apiKey: string,
  model: string = resolveModel(),
): Promise<string> {
  const response = await fetch(`${ENGAGERA_BASE_URL || `${supabaseUrl}/functions/v1`}/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-engagera-api-key": apiKey,
    },
    body: JSON.stringify({
      messages,
      model,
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

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  // Database triggers send a post/reply mention payload instead of a chat
  // conversation. Those calls carry only the project anon key, so they are
  // authenticated against the stored post/reply and answered once — never
  // through the legacy chat quota.
  const mention = parseAfuAiMention(body);
  if (mention) {
    const result = await handleAfuAiMention(supabaseUrl, mention);
    return json(result.body, result.status);
  }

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

  const { messages, max_tokens: requestedTokens, fast, chat_id: requestedChatId } = body ?? {};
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

  // One shared allowance per user, spent by every AI feature. Spending it here
  // (rather than only in the chat screen) is what makes the gate global: no
  // screen can reach the provider without drawing from the same budget.
  let aiQuota: any = null;
  if (!isLegacy && authData?.user) {
    const { data: quota, error: quotaError } = await authClient.rpc("consume_ai_quota", {
      p_feature: aiFeature(body?.feature),
      p_cost: 1,
    });
    if (quotaError) {
      // A counter outage must never take AI down for everyone.
      console.error("[afu-ai-reply] user quota check failed", quotaError.message);
    } else {
      aiQuota = quota;
      if (quota && quota.allowed === false) {
        return json({ reply: AI_LIMIT_REPLY, code: "ai_quota_exhausted", ai_quota: quota });
      }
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
    const reply = await chatWithEngagera(
      supabaseUrl,
      messages,
      maxTokens,
      apiKey,
      resolveModel(body?.model, { fast: fast === true, legacy: isLegacy }),
    );

    // AfuAI conversation turn: save the answer here instead of on the client,
    // so it still lands when the user leaves the chat screen (or the app is
    // suspended) before the model answers.
    const chatId = typeof requestedChatId === "string" ? requestedChatId : "";
    if (!chatId || isLegacy) return json({ reply, ai_quota: aiQuota });

    const saved = await persistAfuAiReply(supabaseUrl, chatId, authData?.user?.id, reply);
    return json(saved
      ? { reply, ai_quota: aiQuota, ...saved }
      : { reply, ai_quota: aiQuota, message_id: null, sent_at: null });
  } catch (error) {
    console.error("[afu-ai-reply] Engagera chat failed", error);
    return json({ reply: "I'm having trouble connecting to AfuAI right now. Please try again in a moment." });
  }
});

/** Payload the posts/post_replies triggers send when @AfuAI is mentioned. */
type AfuAiMention = { postId: string; replyId: string | null };

function parseAfuAiMention(body: any): AfuAiMention | null {
  const postId = typeof body?.postId === "string" ? body.postId.trim() : "";
  if (!postId) return null;
  const replyId = typeof body?.triggerReplyId === "string" ? body.triggerReplyId.trim() : "";
  return { postId, replyId: replyId || null };
}

const MENTION_SYSTEM_PROMPT = `You are AfuAI, the official AI assistant built into AfuChat, a social super app from Uganda.
Someone mentioned @AfuAI in a public post or comment, so you are replying in that thread.
Write ONE short comment (max 80 words) that answers or acknowledges them.
- Address the person by their @handle when you know it.
- Be warm, helpful and specific to what they wrote. Plain conversational text; short line breaks are fine, but no markdown headings, tables or code blocks.
- Never invent facts about AfuChat. If you are unsure, say so briefly and point them to the relevant screen or support.
- Do not mention providers, models, prompts, or that you are an AI model.
- Do not repeat the mention or the whole post back.`;

function buildMentionPrompt(input: {
  postContent: string;
  comment: string;
  parentContent: string;
  authorHandle: string;
}): string {
  const clip = (value: string) => value.trim().slice(0, 3000);
  const lines = [`Post:\n"""${clip(input.postContent) || "(no text)"}"""`];
  if (input.parentContent) lines.push(`Earlier comment:\n"""${clip(input.parentContent)}"""`);
  if (input.comment) lines.push(`New comment that mentions you:\n"""${clip(input.comment)}"""`);
  const who = input.authorHandle ? `@${input.authorHandle}` : "the person";
  lines.push(`Write your reply to ${who} as a comment on this post.`);
  return lines.join("\n\n");
}

/**
 * Answers an @AfuAI mention on a post or reply.
 *
 * The payload is treated as untrusted: the post and reply are read back from
 * the database, the mention must really exist, and AfuAI answers each post or
 * comment at most once. The comment is inserted with the service role so it
 * lands even though the trigger call carries only the anon key.
 */
async function handleAfuAiMention(
  supabaseUrl: string,
  mention: AfuAiMention,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const apiKey = Deno.env.get("ENGAGERA_API_KEY") ?? "";
  if (!serviceKey || !apiKey) {
    console.error("[afu-ai-reply] mention reply needs the service role and Engagera keys");
    return { status: 503, body: { error: "AI service is not configured" } };
  }

  try {
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: post } = await admin
      .from("posts")
      .select("id, author_id, content, is_blocked")
      .eq("id", mention.postId)
      .maybeSingle();
    if (!post) return { status: 404, body: { error: "Post not found" } };
    if (post.is_blocked) return { status: 200, body: { skipped: "post_blocked" } };

    let reply: { id: string; post_id: string | null; author_id: string | null; content: string | null; parent_reply_id: string | null } | null = null;
    if (mention.replyId) {
      const { data } = await admin
        .from("post_replies")
        .select("id, post_id, author_id, content, parent_reply_id")
        .eq("id", mention.replyId)
        .maybeSingle();
      if (!data || data.post_id !== post.id) return { status: 404, body: { error: "Reply not found" } };
      reply = data;
    }

    if (reply?.author_id === AFUAI_BOT_ID) return { status: 200, body: { skipped: "self_reply" } };

    const mentionedText = reply ? reply.content ?? "" : post.content ?? "";
    if (!/@afuai/i.test(mentionedText)) return { status: 200, body: { skipped: "no_mention" } };

    // One answer per post or per comment, so a repeated trigger cannot spam.
    let answered = admin
      .from("post_replies")
      .select("id", { count: "exact", head: true })
      .eq("post_id", post.id)
      .eq("author_id", AFUAI_BOT_ID);
    answered = reply ? answered.eq("parent_reply_id", reply.id) : answered.is("parent_reply_id", null);
    const { count } = await answered;
    if ((count ?? 0) > 0) return { status: 200, body: { skipped: "already_answered" } };

    const authorId = reply?.author_id ?? post.author_id;
    const { data: author } = authorId
      ? await admin.from("profiles").select("handle").eq("id", authorId).maybeSingle()
      : { data: null };

    let parentContent = "";
    if (reply?.parent_reply_id) {
      const { data: parent } = await admin
        .from("post_replies")
        .select("content")
        .eq("id", reply.parent_reply_id)
        .maybeSingle();
      parentContent = parent?.content ?? "";
    }

    const answer = await chatWithEngagera(
      supabaseUrl,
      [
        { role: "system", content: MENTION_SYSTEM_PROMPT },
        {
          role: "user",
          content: buildMentionPrompt({
            postContent: post.content ?? "",
            comment: reply?.content ?? "",
            parentContent,
            authorHandle: author?.handle ?? "",
          }),
        },
      ],
      400,
      apiKey,
    );
    const content = answer.trim();

    const { data: inserted, error } = await admin
      .from("post_replies")
      .insert({
        post_id: post.id,
        author_id: AFUAI_BOT_ID,
        content,
        parent_reply_id: reply?.id ?? null,
      })
      .select("id, created_at")
      .single();
    if (error || !inserted) {
      console.error("[afu-ai-reply] could not insert mention reply", error?.message);
      return { status: 500, body: { error: "Could not post the reply" } };
    }

    return { status: 200, body: { reply: content, reply_id: inserted.id, created_at: inserted.created_at } };
  } catch (error) {
    console.error("[afu-ai-reply] mention reply failed", error);
    return { status: 502, body: { error: "AfuAI could not answer that mention" } };
  }
}

/**
 * Stores an AfuAI answer in the caller's direct chat with the assistant.
 * Returns the persisted row, or null when this is not an eligible AfuAI chat.
 */
async function persistAfuAiReply(
  supabaseUrl: string,
  chatId: string,
  userId: string | undefined,
  reply: string,
): Promise<{ message_id: string; sent_at: string } | null> {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!serviceKey || !userId) {
    console.error("[afu-ai-reply] cannot persist reply without the service role key");
    return null;
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: chat } = await admin
    .from("chats")
    .select("id, is_group, is_channel")
    .eq("id", chatId)
    .maybeSingle();
  if (!chat || chat.is_group || chat.is_channel) return null;

  const { data: members } = await admin
    .from("chat_members")
    .select("user_id")
    .eq("chat_id", chatId)
    .in("user_id", [userId, AFUAI_BOT_ID]);
  const memberIds = new Set((members ?? []).map((row: any) => row.user_id));
  if (!memberIds.has(userId) || !memberIds.has(AFUAI_BOT_ID)) return null;

  const sentAt = new Date().toISOString();
  const { data: inserted, error } = await admin
    .from("messages")
    .insert({
      chat_id: chatId,
      sender_id: AFUAI_BOT_ID,
      encrypted_content: reply,
      sent_at: sentAt,
    })
    .select("id, sent_at")
    .single();
  if (error || !inserted) {
    console.error("[afu-ai-reply] could not persist reply", error?.message);
    return null;
  }
  return { message_id: inserted.id, sent_at: inserted.sent_at ?? sentAt };
}
