-- Unified AI usage budget.
--
-- Every AI feature — AfuAI chat, search assist, compose helpers, image
-- generation — draws from ONE per-user daily allowance, so a user who runs out
-- of AI allowance is out everywhere, not just in the chat screen. The
-- allowance follows the active subscription tier: the platform never keeps
-- paying for AI on a user's behalf once their tier allowance is spent.
--
-- The counter is keyed by the authenticated user, never by the platform or a
-- client address, so usage is always attributed to a real account.

CREATE TABLE IF NOT EXISTS public.ai_usage (
  user_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date      date NOT NULL DEFAULT ((now() AT TIME ZONE 'utc')::date),
  request_count   integer NOT NULL DEFAULT 0,
  last_feature    text,
  last_request_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date)
);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_usage FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.ai_usage IS
  'Daily AI action counters per user. Shared by every AI feature. Server-side only; clients read it through get_ai_quota().';

-- Tier allowances. Must stay in step with TIER_DAILY_LIMITS in
-- artifacts/mobile/lib/featureUsage.ts.
CREATE OR REPLACE FUNCTION public.ai_daily_limit(p_tier text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE lower(coalesce(nullif(p_tier, ''), 'free'))
    WHEN 'silver'   THEN 1000000
    WHEN 'gold'     THEN 200
    WHEN 'platinum' THEN 1000000
    ELSE 10
  END;
$function$;

REVOKE ALL ON FUNCTION public.ai_daily_limit(text) FROM PUBLIC, anon, authenticated;

-- Resolves the caller's active plan tier. An expired or missing subscription
-- is the free tier, matching getActivePlanTier() on the client.
CREATE OR REPLACE FUNCTION public.ai_current_tier(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT coalesce(
    (
      SELECT lower(sp.tier)
      FROM public.user_subscriptions us
      JOIN public.subscription_plans sp ON sp.id = us.plan_id
      WHERE us.user_id = p_user_id
        AND us.is_active = true
        AND us.expires_at > now()
      ORDER BY us.created_at DESC
      LIMIT 1
    ),
    'free'
  );
$function$;

REVOKE ALL ON FUNCTION public.ai_current_tier(uuid) FROM PUBLIC, anon, authenticated;

-- Consumes one AI action from the caller's shared daily budget.
-- Returns the state every client and edge function reports to the user.
CREATE OR REPLACE FUNCTION public.consume_ai_quota(
  p_feature text DEFAULT 'chat',
  p_cost    integer DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user  uuid := auth.uid();
  v_tier  text;
  v_limit integer;
  v_used  integer;
  v_cost  integer := greatest(1, least(coalesce(p_cost, 1), 10));
  v_today date := (now() AT TIME ZONE 'utc')::date;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false, 'reason', 'auth_required',
      'used', 0, 'limit', 0, 'remaining', 0, 'tier', 'free'
    );
  END IF;

  v_tier  := public.ai_current_tier(v_user);
  v_limit := public.ai_daily_limit(v_tier);

  -- Only the current window matters; keep the counter table tiny.
  DELETE FROM public.ai_usage WHERE usage_date < (v_today - 14);

  INSERT INTO public.ai_usage (user_id, request_count, last_feature)
  VALUES (v_user, v_cost, nullif(left(coalesce(p_feature, ''), 40), ''))
  ON CONFLICT (user_id, usage_date) DO UPDATE
    SET request_count   = public.ai_usage.request_count + v_cost,
        last_feature    = excluded.last_feature,
        last_request_at = now()
    WHERE public.ai_usage.request_count + v_cost <= v_limit
  RETURNING request_count INTO v_used;

  IF v_used IS NULL THEN
    SELECT request_count INTO v_used
    FROM public.ai_usage
    WHERE user_id = v_user AND usage_date = v_today;

    RETURN jsonb_build_object(
      'allowed', false, 'reason', 'limit_reached',
      'used', coalesce(v_used, v_limit), 'limit', v_limit, 'remaining', 0, 'tier', v_tier
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', true, 'used', v_used, 'limit', v_limit,
    'remaining', greatest(0, v_limit - v_used), 'tier', v_tier
  );
END;
$function$;

-- Read-only view of the caller's budget, for showing remaining usage without
-- spending anything.
CREATE OR REPLACE FUNCTION public.get_ai_quota()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_user  uuid := auth.uid();
  v_tier  text;
  v_limit integer;
  v_used  integer := 0;
BEGIN
  IF v_user IS NULL THEN
    RETURN jsonb_build_object(
      'allowed', false, 'reason', 'auth_required',
      'used', 0, 'limit', 0, 'remaining', 0, 'tier', 'free'
    );
  END IF;

  v_tier  := public.ai_current_tier(v_user);
  v_limit := public.ai_daily_limit(v_tier);

  SELECT request_count INTO v_used
  FROM public.ai_usage
  WHERE user_id = v_user AND usage_date = (now() AT TIME ZONE 'utc')::date;

  v_used := coalesce(v_used, 0);

  RETURN jsonb_build_object(
    'allowed', v_used < v_limit, 'used', v_used, 'limit', v_limit,
    'remaining', greatest(0, v_limit - v_used), 'tier', v_tier
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_ai_quota(text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_ai_quota() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(text, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_ai_quota() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
