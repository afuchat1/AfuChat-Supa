import AsyncStorage from "@react-native-async-storage/async-storage";

export type DailyFeatureKey = "stories_create" | "ai_actions";
export type Tier = "free" | "silver" | "gold" | "platinum";

export const TIER_DAILY_LIMITS: Record<DailyFeatureKey, Record<Tier, number>> = {
  stories_create: { free: 1, silver: 5, gold: 15, platinum: Infinity },
  // One shared AI allowance. Every AI feature — AfuAI chat, search assist,
  // compose helpers, image generation — draws from this same counter, so a
  // user who runs out of AI allowance is out everywhere, not just in chat.
  // Must stay in step with public.ai_daily_limit() in the database.
  ai_actions: { free: 10, silver: Infinity, gold: 200, platinum: Infinity },
};

export const TIER_GROUP_LIMITS: Record<Tier, number> = {
  free: 1,
  silver: 3,
  gold: 10,
  platinum: Infinity,
};

export const TIER_CHANNEL_LIMITS: Record<Tier, number> = {
  free: 1,
  silver: 3,
  gold: 10,
  platinum: Infinity,
};

function todayKey(feature: DailyFeatureKey): string {
  const d = new Date().toISOString().slice(0, 10);
  return `fu_${feature}_${d}`;
}

export async function getDailyUsage(
  feature: DailyFeatureKey,
  tier: Tier = "free"
): Promise<{ count: number; limit: number; remaining: number; allowed: boolean }> {
  const limit = TIER_DAILY_LIMITS[feature][tier] ?? TIER_DAILY_LIMITS[feature]["free"];
  if (!isFinite(limit)) {
    return { count: 0, limit: Infinity, remaining: Infinity, allowed: true };
  }
  try {
    const raw = await AsyncStorage.getItem(todayKey(feature));
    const count = raw ? parseInt(raw, 10) : 0;
    return {
      count,
      limit,
      remaining: Math.max(0, limit - count),
      allowed: count < limit,
    };
  } catch {
    return { count: 0, limit, remaining: limit, allowed: true };
  }
}

export async function recordDailyUsage(feature: DailyFeatureKey): Promise<void> {
  try {
    const key = todayKey(feature);
    const raw = await AsyncStorage.getItem(key);
    const count = raw ? parseInt(raw, 10) : 0;
    await AsyncStorage.setItem(key, String(count + 1));
  } catch {}
}

// ─── Shared AI budget ────────────────────────────────────────────────────────
// The local mirror of the user's daily AI allowance. It is what screens check
// before showing an AI affordance, so the UI never offers something the server
// will refuse. The server (public.consume_ai_quota) is authoritative; its count
// is mirrored back with syncAiBudget() after every AI response.

export type AiBudget = {
  used: number;
  limit: number;
  remaining: number;
  allowed: boolean;
  tier: Tier;
};

/** Remaining AI actions for today, without spending one. */
export async function getAiBudget(tier: Tier = "free"): Promise<AiBudget> {
  const usage = await getDailyUsage("ai_actions", tier);
  return {
    used: usage.count,
    limit: usage.limit,
    remaining: usage.remaining,
    allowed: usage.allowed,
    tier,
  };
}

/** Spends one AI action locally and returns the updated budget. */
export async function consumeAiBudget(tier: Tier = "free"): Promise<AiBudget> {
  const before = await getAiBudget(tier);
  if (!before.allowed) return before;
  await recordDailyUsage("ai_actions");
  return {
    ...before,
    used: before.used + 1,
    remaining: Math.max(0, before.remaining - 1),
  };
}

/**
 * Mirrors the server's authoritative count. Only ever moves the local mirror
 * up, so a stale device cannot show more remaining allowance than the server
 * will actually grant.
 */
export async function syncAiBudget(used: number): Promise<void> {
  if (!Number.isFinite(used) || used < 0) return;
  try {
    const key = todayKey("ai_actions");
    const raw = await AsyncStorage.getItem(key);
    const local = raw ? parseInt(raw, 10) : 0;
    if (used > local) await AsyncStorage.setItem(key, String(used));
  } catch {}
}
