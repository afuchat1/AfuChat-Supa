/**
 * support-ai-reply — Engagera-powered support ticket auto-responder
 * (migrated from the Supabase function).
 *
 * Called right after the user submits a support ticket and its first message.
 * Fetches the ticket + user messages, builds a category-aware system prompt,
 * asks Engagera for a draft reply, saves it as a `sender_type = "ai"` message
 * and sets `has_ai_draft = true` on the ticket.
 */

import { asString, readJson } from "../lib/http.js";
import { caller, rest, serviceKey, supabaseBase } from "../lib/supabase.js";

export const requires = ["ENGAGERA_API_KEY", "SUPABASE_SERVICE_ROLE_KEY"];

// ─── Category-aware hints for the system prompt ──────────────────────────────
const CATEGORY_HINTS = {
  account:     "The user has an account or login issue. Help them recover access, reset credentials, or explain account-related settings.",
  payments:    "The user has a payments or ACoins issue. Be clear about what you can verify and advise on refund timelines (7 days, case-by-case).",
  marketplace: "The user has an AfuMarket or order issue. Explain the escrow process and typical resolution steps.",
  messages:    "The user has a messaging issue. Troubleshoot connectivity, media sharing, or encryption concerns.",
  content:     "The user has a content, post, or story issue. Explain moderation policies or technical limitations.",
  safety:      "The user has a safety or privacy concern. Be empathetic and direct them to the correct escalation path.",
  technical:   "The user has a technical issue (crash, bug, or performance problem). Ask for device info if missing and explain next steps.",
  general:     "The user has a general question or feedback. Be friendly and informative.",
};

const TICKET_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function handle(request, env, ctx) {
  try {
    if (request.method !== "POST") return ctx.json({ error: "Method not allowed" }, 405);

    // ── 1. Auth check ────────────────────────────────────────────────────────
    // The gateway has already validated the caller's session against GoTrue.
    const session = caller(ctx);
    if (!session.userId) return ctx.json({ error: "Unauthorized" }, 401);

    if (!supabaseBase(env) || !serviceKey(env)) {
      console.error("[support-ai-reply] Supabase function secrets are incomplete");
      return ctx.json({ error: "Support service is not configured" }, 500);
    }
    if (!env.ENGAGERA_API_KEY) {
      console.error("[support-ai-reply] ENGAGERA_API_KEY secret not set");
      return ctx.json({ error: "AI service not configured" }, 500);
    }

    const body = await readJson(request);
    if (body === null) return ctx.json({ error: "Invalid JSON body" }, 400);

    const ticketId = asString(body?.ticket_id);
    if (!TICKET_ID_RE.test(ticketId)) {
      return ctx.json({ error: "A valid ticket_id is required" }, 400);
    }

    // ── 2. Fetch the caller-owned ticket + messages ──────────────────────────
    const ticketRes = await rest(env, "support_tickets", {
      search: `?select=id,user_id,subject,category,priority,has_ai_draft&id=eq.${ticketId}`,
    });
    if (!ticketRes.ok) {
      const detail = await ticketRes.text().catch(() => "");
      console.error("[support-ai-reply] Ticket lookup failed:", detail.slice(0, 300));
      return ctx.json({ error: "Could not load support ticket" }, 500);
    }
    const ticketRows = await ticketRes.json().catch(() => []);
    const ticket = Array.isArray(ticketRows) && ticketRows.length ? ticketRows[0] : null;

    if (!ticket) return ctx.json({ error: "Ticket not found" }, 404);
    if (ticket.user_id !== session.userId) {
      return ctx.json({ error: "You cannot request an AI reply for this ticket" }, 403);
    }

    const messagesRes = await rest(env, "support_messages", {
      search:
        "?select=sender_type,message&ticket_id=eq." +
        ticketId +
        "&is_internal=eq.false&order=created_at.asc",
    });
    if (!messagesRes.ok) {
      const detail = await messagesRes.text().catch(() => "");
      console.error("[support-ai-reply] Message lookup failed:", detail.slice(0, 300));
      return ctx.json({ error: "Could not load ticket messages" }, 500);
    }
    const messages = (await messagesRes.json().catch(() => [])) ?? [];

    // Skip if AI already drafted a reply (idempotency guard)
    if (ticket.has_ai_draft) return ctx.json({ ok: true, skipped: true });

    // Recover safely if the AI message was saved but the flag update failed.
    if (messages.some((message) => message.sender_type === "ai")) {
      const repairRes = await rest(env, "support_tickets", {
        method: "PATCH",
        search: `?id=eq.${ticketId}`,
        headers: { prefer: "return=minimal" },
        body: { has_ai_draft: true },
      });
      if (!repairRes.ok) {
        console.error("[support-ai-reply] Could not repair AI draft flag:", repairRes.status);
        return ctx.json({ error: "AI reply exists but ticket status could not be updated" }, 500);
      }
      return ctx.json({ ok: true, skipped: true });
    }

    // Build the user conversation for context
    const userMessages = messages.filter((m) => m.sender_type === "user");
    if (!userMessages.length) {
      return ctx.json({ error: "No user messages yet" }, 422);
    }

    // ── 3. Build AI prompt ───────────────────────────────────────────────────
    const categoryHint = CATEGORY_HINTS[ticket.category ?? "general"] ?? CATEGORY_HINTS.general;
    const isPriority   = ticket.priority === "urgent" || ticket.priority === "high";

    const systemPrompt = `You are a helpful, professional customer support agent for AfuChat — a mobile social and messaging platform.

${categoryHint}

Guidelines:
- Be warm, concise, and solution-focused. Keep replies under 200 words unless more detail is clearly needed.
- If you can resolve the issue immediately, do so with clear steps.
- If you need more information, ask ONE specific clarifying question.
- If the issue requires a human agent, acknowledge the problem, set expectations (human follow-up within 2–4 hours), and provide any self-help steps the user can take now.
- Never make up specific order IDs, amounts, or account details you cannot verify.
- Sign off as "AfuChat Support AI" — never claim to be human.
${isPriority ? "- This ticket is marked as high/urgent priority. Acknowledge the urgency and reassure the user their issue is escalated." : ""}

Ticket subject: "${ticket.subject}"
Category: ${ticket.category ?? "general"}`;

    // Pass the conversation thread so AI has full context
    const engMessages = [
      { role: "system", content: systemPrompt },
      ...userMessages.map((m) => ({ role: "user", content: m.message })),
    ];

    // ── 4. Call Engagera ─────────────────────────────────────────────────────
    // The Engagera edge function lives on the same Supabase project, so the
    // call must carry Authorization: Bearer <anon-key> or it returns 401.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45_000);
    let engRes;
    try {
      engRes = await fetch(`${supabaseBase(env)}/functions/v1/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${ctx.apikey}`,
          "x-engagera-api-key": env.ENGAGERA_API_KEY,
        },
        body: JSON.stringify({
          messages: engMessages,
          model: "engagera-pro",
          stream: false,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!engRes.ok) {
      console.error("[support-ai-reply] Engagera request failed with status:", engRes.status);
      return ctx.json({ error: "AI service unavailable" }, 502);
    }

    const engData = await engRes.json().catch(() => null);
    if (engData === null) {
      console.error("[support-ai-reply] Engagera returned invalid JSON");
      return ctx.json({ error: "AI returned an invalid response" }, 502);
    }
    const rawReply = engData?.message?.content ?? engData?.content ?? "";
    const aiReply = typeof rawReply === "string" ? rawReply.trim() : "";

    if (!aiReply) {
      console.error("[support-ai-reply] Empty AI response");
      return ctx.json({ error: "AI returned empty response" }, 502);
    }

    // ── 5. Insert AI reply + mark ticket ────────────────────────────────────
    const insertRes = await rest(env, "support_messages", {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: {
        ticket_id: ticketId,
        sender_id: null,
        sender_type: "ai",
        message: aiReply,
        is_internal: false,
      },
    });
    if (!insertRes.ok) {
      console.error("[support-ai-reply] AI reply insert failed:", insertRes.status);
      return ctx.json({ error: "Could not save AI reply" }, 500);
    }

    const updateRes = await rest(env, "support_tickets", {
      method: "PATCH",
      search: `?id=eq.${ticketId}`,
      headers: { prefer: "return=minimal" },
      body: { has_ai_draft: true },
    });
    if (!updateRes.ok) {
      console.error("[support-ai-reply] AI draft flag update failed:", updateRes.status);
      return ctx.json({ error: "AI reply was saved but ticket status could not be updated" }, 500);
    }

    return ctx.json({ ok: true, reply: aiReply });
  } catch (err) {
    console.error("[support-ai-reply] Unhandled error:", err);
    return ctx.json({ error: "Internal server error" }, 500);
  }
}
