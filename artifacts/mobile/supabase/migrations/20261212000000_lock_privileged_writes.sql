-- Lock privileged profile columns and subscription rows against direct
-- client-role writes.
--
-- The profiles UPDATE policy is "own row", so an authenticated caller could
-- rewrite any column of their own row through PostgREST: verification badges,
-- ban/warning state, follower counters, grade, platinum expiry, earnings and
-- (still open, tracked separately) the acoin/xp balances. The app never writes
-- these columns from the client — every trusted writer is a SECURITY DEFINER
-- function or a service-role edge function — so a client write to them is
-- always an attack, not a feature.
--
-- user_subscriptions had the same problem: "own row" INSERT/UPDATE let any
-- signed-in user grant themselves a paid plan without paying. Purchases now go
-- through purchase_subscription(), which charges the plan price atomically.

-- ── profiles: revert privileged columns on direct client writes ──────────────
-- SECURITY INVOKER on purpose: current_user must stay the role of the outer
-- statement. For a direct API write that is 'authenticated'/'anon'; inside a
-- SECURITY DEFINER function (the trusted path) it is the function owner.
CREATE OR REPLACE FUNCTION public.guard_privileged_profile_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  NEW.is_verified                 := OLD.is_verified;
  NEW.verification_source         := OLD.verification_source;
  NEW.is_organization_verified    := OLD.is_organization_verified;
  NEW.is_support_staff            := OLD.is_support_staff;
  NEW.staff_digital_id            := OLD.staff_digital_id;
  NEW.is_banned                   := OLD.is_banned;
  NEW.banned_at                   := OLD.banned_at;
  NEW.banned_by                   := OLD.banned_by;
  NEW.ban_reason                  := OLD.ban_reason;
  NEW.is_warned                   := OLD.is_warned;
  NEW.warned_at                   := OLD.warned_at;
  NEW.warned_by                   := OLD.warned_by;
  NEW.warning_reason              := OLD.warning_reason;
  NEW.follower_count              := OLD.follower_count;
  NEW.following_count             := OLD.following_count;
  NEW.current_grade               := OLD.current_grade;
  NEW.platinum_until              := OLD.platinum_until;
  NEW.affiliate_earnings          := OLD.affiliate_earnings;
  NEW.missed_earnings_total       := OLD.missed_earnings_total;
  NEW.is_affiliate                := OLD.is_affiliate;
  NEW.profile_completion_rewarded := OLD.profile_completion_rewarded;
  NEW.login_streak                := OLD.login_streak;
  NEW.last_login_date             := OLD.last_login_date;
  NEW.account_deleted             := OLD.account_deleted;
  NEW.withdrawal_network          := OLD.withdrawal_network;
  NEW.withdrawal_phone            := OLD.withdrawal_phone;
  NEW.created_at                  := OLD.created_at;
  NEW.id                          := OLD.id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_privileged_profile_columns_trigger ON public.profiles;
CREATE TRIGGER guard_privileged_profile_columns_trigger
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_privileged_profile_columns();

-- ── user_subscriptions: writes only through trusted code ─────────────────────
DROP POLICY IF EXISTS "Users can create their own subscriptions" ON public.user_subscriptions;
DROP POLICY IF EXISTS "Users can update own subscriptions" ON public.user_subscriptions;

REVOKE INSERT, UPDATE, DELETE ON public.user_subscriptions FROM anon, authenticated;

-- ── purchase_subscription: charge and activate in one transaction ────────────
-- p_replace_active keeps the existing "switch plan" behaviour, where an active
-- plan is replaced immediately.
DROP FUNCTION IF EXISTS public.purchase_subscription(uuid);

CREATE OR REPLACE FUNCTION public.purchase_subscription(
  p_plan_id        uuid,
  p_replace_active boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user_id    uuid := auth.uid();
  v_plan       record;
  v_acoin      integer;
  v_new_acoin  integer;
  v_expires_at timestamptz;
  v_active     public.user_subscriptions%rowtype;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Authentication required');
  END IF;

  SELECT id, acoin_price, duration_days, grants_verification
    INTO v_plan
    FROM public.subscription_plans
   WHERE id = p_plan_id
     AND is_active = true;

  IF v_plan.id IS NULL OR v_plan.acoin_price IS NULL OR v_plan.acoin_price < 0 THEN
    RETURN jsonb_build_object('success', false, 'message', 'Invalid subscription plan');
  END IF;

  SELECT *
    INTO v_active
    FROM public.user_subscriptions
   WHERE user_id = v_user_id
     AND is_active = true
     AND expires_at > now()
   LIMIT 1;

  IF v_active.user_id IS NOT NULL AND NOT p_replace_active THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'You already have an active subscription. Please wait until it expires or cancel it first.',
      'expires_at', v_active.expires_at
    );
  END IF;

  SELECT acoin INTO v_acoin FROM public.profiles WHERE id = v_user_id FOR UPDATE;

  IF v_acoin IS NULL THEN
    RETURN jsonb_build_object('success', false, 'message', 'Profile not found');
  END IF;

  IF v_acoin < v_plan.acoin_price THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Insufficient ACoin balance',
      'required', v_plan.acoin_price,
      'current', v_acoin
    );
  END IF;

  v_expires_at := now() + (v_plan.duration_days || ' days')::interval;

  UPDATE public.profiles
     SET acoin = acoin - v_plan.acoin_price
   WHERE id = v_user_id
  RETURNING acoin INTO v_new_acoin;

  INSERT INTO public.user_subscriptions (user_id, plan_id, started_at, expires_at, is_active, acoin_paid)
  VALUES (v_user_id, p_plan_id, now(), v_expires_at, true, v_plan.acoin_price)
  ON CONFLICT (user_id) DO UPDATE
    SET plan_id     = EXCLUDED.plan_id,
        started_at  = now(),
        expires_at  = EXCLUDED.expires_at,
        is_active   = true,
        acoin_paid  = EXCLUDED.acoin_paid;

  IF v_plan.grants_verification THEN
    UPDATE public.profiles
       SET is_verified = true,
           verification_source = 'premium'
     WHERE id = v_user_id
       AND (verification_source IS NULL OR verification_source <> 'manual');
  END IF;

  INSERT INTO public.acoin_transactions (user_id, amount, transaction_type, metadata)
  VALUES (
    v_user_id,
    -v_plan.acoin_price,
    CASE WHEN v_active.user_id IS NOT NULL THEN 'subscription_switch' ELSE 'subscription' END,
    jsonb_build_object('plan_id', p_plan_id, 'expires_at', v_expires_at)
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Subscription purchased successfully!',
    'expires_at', v_expires_at,
    'new_acoin_balance', v_new_acoin,
    'verified', v_plan.grants_verification
  );
END;
$$;

REVOKE ALL ON FUNCTION public.purchase_subscription(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purchase_subscription(uuid, boolean) TO authenticated, service_role;
