/**
 * Deterministic AfuAI action intent.
 *
 * The model is asked to emit [EXEC:...] tags, but it does not always do it: a
 * plain "send 200 ACoin to @someone" sometimes comes back as instructions
 * instead of an action. This parser turns an explicit request into exactly the
 * action that tag would produce, so AfuAI always shows its confirmation card
 * instead of describing steps the user has to perform.
 *
 * Only explicit requests match. Questions ("how do I send ACoin?", "who should
 * I follow?") return null and stay plain guidance.
 */
export type AfuAiActionIntent = { actionType: string; params: Record<string, any> };

const HANDLE = "([a-z0-9](?:[a-z0-9._]{0,28}[a-z0-9])?)";
const HOW_TO_RE = /\b(how (?:do|can|does|to)|where (?:do|can|is)|steps to|guide to|explain|what is|what's)\b/i;
const FOLLOW_LIST_RE = /\b(?:follow|following)\b[\s\S]*\b(?:who|whom|most|count|list|suggest|recommend|should)\b/i;

/** Words that sit where a handle would but are never one. */
const NON_HANDLES = new Set([
  "me", "my", "him", "her", "them", "they", "you", "us", "the", "a", "an",
  "account", "wallet", "balance", "coins", "coin", "acoins", "acoin", "nexa",
  "premium", "standard", "pro", "platinum", "gold", "silver", "chat", "afupay",
  "send", "transfer", "gift", "tip", "give", "pay", "buy", "follow", "unfollow",
  "subscribe", "upgrade", "people", "someone", "somebody", "users", "accounts",
]);

function asHandle(raw: string): string | null {
  const candidate = raw.toLowerCase();
  return NON_HANDLES.has(candidate) ? null : candidate;
}

function amountIn(text: string): number | null {
  // First standalone integer that is not part of a handle, price or word.
  const match = text.match(/(?:^|[^\w@.$])(\d{1,7})(?![\w])/);
  if (!match) return null;
  const value = parseInt(match[1], 10);
  return value > 0 ? value : null;
}

/** @handle anywhere, else the first usable name after "to". */
function transferHandle(text: string): string | null {
  const at = text.match(new RegExp(`@${HANDLE}`, "i"));
  if (at) {
    const handle = asHandle(at[1]);
    if (handle) return handle;
  }
  const afterTo = new RegExp(`\\bto\\s+@?${HANDLE}`, "gi");
  let match: RegExpExecArray | null;
  while ((match = afterTo.exec(text))) {
    const handle = asHandle(match[1]);
    if (handle) return handle;
  }
  return null;
}

/** The name right after follow/unfollow. */
function followHandle(text: string): string | null {
  const match = text.match(new RegExp(`\\b(?:unfollow|follow)\\s+@?${HANDLE}`, "i"));
  return match ? asHandle(match[1]) : null;
}

export function parseAfuAiActionIntent(text: string): AfuAiActionIntent | null {
  const raw = String(text || "").trim();
  if (!raw || raw.length > 280) return null;
  const lower = raw.toLowerCase();
  if (HOW_TO_RE.test(lower)) return null;

  const followTarget = followHandle(raw);
  if (followTarget && /\bunfollow\b/.test(lower)) {
    return { actionType: "unfollow", params: { handle: followTarget } };
  }
  if (followTarget && /\b(?:follow|start following)\b/.test(lower) && !FOLLOW_LIST_RE.test(lower)) {
    return { actionType: "follow", params: { handle: followTarget } };
  }

  const tier = lower.match(/\b(?:subscribe|upgrade)\b[\s\S]*\b(standard|silver|pro|gold|platinum)\b/);
  if (tier) {
    const plan = tier[1] === "silver" ? "standard" : tier[1] === "gold" ? "pro" : tier[1];
    return { actionType: "subscribe", params: { tier: plan } };
  }

  const wantsSend = /\b(?:send|transfer|gift|tip)\b/.test(lower);
  const actionType = /\bnexa\b/.test(lower)
    ? "send_nexa"
    : /\b(?:acoins?|coins?)\b/.test(lower)
      ? "send_acoin"
      : null;
  if (wantsSend && actionType) {
    const handle = transferHandle(raw);
    if (handle) {
      const amount = amountIn(raw);
      return { actionType, params: amount ? { handle, amount } : { handle } };
    }
  }

  return null;
}
