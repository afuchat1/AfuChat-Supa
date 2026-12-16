import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { getActivePlanTier } from "@/lib/creatorEntitlements";
import { getAiBudget, syncAiBudget, type AiBudget, type Tier } from "@/lib/featureUsage";
import { supabase } from "@/lib/supabase";

/**
 * Reads the signed-in user's shared daily AI allowance.
 *
 * The single source of truth stays `lib/featureUsage.ts` (local mirror) plus
 * the server counter mirrored back by `syncAiBudget()` after every AI
 * response. This hook only reads that state — it never counts anything on
 * its own.
 *
 * Returns:
 *  - `budget`: the current AiBudget, or null until the first read resolves.
 *  - `refresh`: re-reads the mirror. Call it after an `AiQuotaError` (the
 *    server has already mirrored its authoritative count by then) and after
 *    any tier change.
 *  - `noticeVisible`: true when the allowance is nearly gone or exhausted and
 *    the `AiQuotaNotice` should be rendered (never for unlimited plans).
 */
export function useAiQuota(): {
  budget: AiBudget | null;
  refresh: () => Promise<void>;
  noticeVisible: boolean;
} {
  const { user, subscription } = useAuth();
  const [budget, setBudget] = useState<AiBudget | null>(null);

  // Same tier resolution the chat and search screens use.
  const tier = getActivePlanTier(subscription) as Tier;

  const refresh = useCallback(async () => {
    if (!user) {
      setBudget(null);
      return;
    }
    try {
      // Seed the mirror from the server's own counter first, so a fresh device
      // never shows a full allowance the server will refuse.
      const { data } = await supabase.rpc("get_ai_quota");
      const used = (data as { used?: number } | null)?.used;
      if (used != null) await syncAiBudget(Number(used));
    } catch {
      // Offline or the RPC is unavailable: fall back to the local mirror.
    }
    try {
      setBudget(await getAiBudget(tier));
    } catch {
      // Keep the last known budget; the server stays authoritative.
    }
  }, [user, tier]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const unlimited = budget != null && !Number.isFinite(budget.limit);
  const nearLimit =
    budget != null &&
    Number.isFinite(budget.limit) &&
    budget.remaining > 0 &&
    budget.remaining <= Math.max(1, Math.ceil(budget.limit * 0.2));
  const exhausted =
    budget != null && Number.isFinite(budget.limit) && budget.remaining <= 0;

  return { budget, refresh, noticeVisible: !unlimited && (nearLimit || exhausted) };
}
