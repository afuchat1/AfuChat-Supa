-- Security audit hardening: close request paths an authenticated (or anon)
-- caller could use to act on data they do not own.
--
-- Each statement is written so it is safe to re-run.

-- ── search_private.search_documents ──────────────────────────────────────────
-- The only table in that schema without row level security. The schema is
-- revoked from client roles today, but RLS is the backstop if a grant is ever
-- added.
DO $$ BEGIN
  IF to_regclass('search_private.search_documents') IS NOT NULL THEN
    ALTER TABLE search_private.search_documents ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

-- ── xp_activity_log ──────────────────────────────────────────────────────────
-- The open INSERT policy (no TO clause, so it covered anon) let anyone append
-- forged XP history for any user. Every writer is a SECURITY DEFINER function
-- or a server-side job, which bypasses RLS.
DROP POLICY IF EXISTS "System inserts xp log" ON public.xp_activity_log;

-- ── handle_referral_reward ───────────────────────────────────────────────────
-- The invitee id was caller-supplied and never compared with the session, so a
-- user could claim a referral reward for any other account and permanently
-- consume that account's one-time referral slot.
CREATE OR REPLACE FUNCTION public.handle_referral_reward(
  p_referrer_handle text,
  p_referred_id     uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_referrer_id  uuid;
  v_xp_reward    int := 2000;
BEGIN
  -- 0. The invitee may only claim a referral for their own account. Trusted
  --    server code (service role) has no session and is still allowed.
  IF auth.uid() IS NOT NULL AND p_referred_id IS DISTINCT FROM auth.uid() THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_invitee');
  END IF;

  -- 1. Find referrer by handle (case-insensitive)
  SELECT id INTO v_referrer_id
  FROM public.profiles
  WHERE lower(handle) = lower(trim(p_referrer_handle))
  LIMIT 1;

  IF v_referrer_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'referrer_not_found');
  END IF;

  -- 2. Prevent self-referral
  IF v_referrer_id = p_referred_id THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'self_referral');
  END IF;

  -- 3. Each user may only be referred once
  IF EXISTS (
    SELECT 1 FROM public.referrals WHERE referred_id = p_referred_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_referred');
  END IF;

  -- 4. Record the referral
  INSERT INTO public.referrals (referrer_id, referred_id, reward_given)
  VALUES (v_referrer_id, p_referred_id, true);

  -- 5. Award XP to the referrer (Nexa is stored in profiles.xp)
  UPDATE public.profiles
  SET xp = COALESCE(xp, 0) + v_xp_reward
  WHERE id = v_referrer_id;

  -- 6. Log the XP event for the referrer
  INSERT INTO public.xp_activity_log (user_id, activity_type, xp_amount, metadata)
  VALUES (
    v_referrer_id,
    'referral',
    v_xp_reward,
    jsonb_build_object('referred_id', p_referred_id)
  );

  RETURN jsonb_build_object(
    'ok',         true,
    'referrer_id', v_referrer_id,
    'xp_awarded',  v_xp_reward
  );
END;
$$;

REVOKE ALL ON FUNCTION public.handle_referral_reward(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_referral_reward(text, uuid) TO authenticated, service_role;

-- ── admin_* moderation RPCs ──────────────────────────────────────────────────
-- These mutate other accounts, bans and withdrawals. "authenticated" is not
-- "admin", and the client app never calls them, so only trusted server code
-- may execute them.
REVOKE ALL ON FUNCTION public.admin_ban_user(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ban_user(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.admin_process_withdrawal(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_process_withdrawal(uuid, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.admin_remove_warning(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_remove_warning(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.admin_unban_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_unban_user(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.admin_warn_user(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_warn_user(uuid, text) TO service_role;

-- ── crash_logs ───────────────────────────────────────────────────────────────
-- Inserts stay open so a crash before the session resolves is still reported,
-- but the row can no longer be attributed to another user and the payload is
-- bounded.
DROP POLICY IF EXISTS "crash_logs_insert_anon" ON public.crash_logs;
CREATE POLICY "crash_logs_insert_anon"
  ON public.crash_logs FOR INSERT
  WITH CHECK (
    (user_id IS NULL OR user_id = auth.uid())
    AND char_length(coalesce(error_message, '')) <= 4000
    AND char_length(coalesce(stack_trace, '')) <= 10000
    AND char_length(coalesce(component_stack, '')) <= 10000
  );
