-- Follow-ups for the sign-in security pipeline
-- (20261229000000_session_device_management.sql and
-- 20261229000100_session_security_email_delivery.sql).
--
--   1. A device label is chosen by the client, so it is clamped before it
--      reaches an in-app notice or an alert email.
--   2. "Sign-in from a new address" is judged against the account's whole
--      sign-in history, not only the sessions that are still alive: revoking or
--      expiring every session used to make the next sign-in look like the
--      account's first one, which raised no alert.
--   3. A sign-in whose alert could not be written stays retryable instead of
--      being dropped silently.

ALTER TABLE public.login_security_events
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;

-- ── 1. clamp the client-supplied device label ───────────────────────────────
CREATE OR REPLACE FUNCTION public.register_device_session(
  p_device_name text,
  p_device_type text DEFAULT NULL,
  p_platform text DEFAULT NULL,
  p_device_model text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_session_id uuid := public.current_auth_session_id();
  v_ip text;
  v_user_agent text;
  v_row_id uuid;
BEGIN
  IF v_uid IS NULL OR v_session_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT s.ip::text, s.user_agent INTO v_ip, v_user_agent
  FROM auth.sessions s
  WHERE s.id = v_session_id AND s.user_id = v_uid;

  INSERT INTO public.device_sessions (
    user_id, auth_session_id, device_name, device_type, platform,
    device_model, user_agent, last_ip, last_seen, is_current
  )
  VALUES (
    v_uid, v_session_id, NULLIF(left(btrim(coalesce(p_device_name, '')), 60), ''),
    left(p_device_type, 20), left(p_platform, 20), left(p_device_model, 60),
    left(v_user_agent, 300), v_ip, now(), true
  )
  ON CONFLICT (auth_session_id) WHERE auth_session_id IS NOT NULL
  DO UPDATE SET
    device_name = COALESCE(EXCLUDED.device_name, public.device_sessions.device_name),
    device_type = COALESCE(EXCLUDED.device_type, public.device_sessions.device_type),
    platform = COALESCE(EXCLUDED.platform, public.device_sessions.platform),
    device_model = COALESCE(EXCLUDED.device_model, public.device_sessions.device_model),
    user_agent = COALESCE(EXCLUDED.user_agent, public.device_sessions.user_agent),
    last_ip = COALESCE(EXCLUDED.last_ip, public.device_sessions.last_ip),
    last_seen = now(),
    is_current = true,
    revoked_at = NULL
  RETURNING id INTO v_row_id;

  RETURN v_row_id;
END;
$$;

-- ── 2 + 3. durable sign-in history, retryable alerts ────────────────────────
CREATE OR REPLACE FUNCTION public.process_login_security_events()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_previous_signins integer;
  v_ip_is_new boolean;
  v_device text;
  v_alerted_recently boolean;
  v_processed integer := 0;
BEGIN
  FOR r IN
    SELECT *
    FROM public.login_security_events
    WHERE processed_at IS NULL
    ORDER BY created_at
    LIMIT 50
  LOOP
    -- One BEGIN…EXCEPTION block per event: the notice and the email outbox row
    -- commit together, so a retry never raises a second notice.
    BEGIN
      -- login_security_events keeps every sign-in this project has seen, while
      -- auth.sessions only holds the live ones. Comparing against the history
      -- is what makes a returning account on a new address still alert.
      SELECT count(*)::integer
      INTO v_previous_signins
      FROM public.login_security_events e
      WHERE e.user_id = r.user_id
        AND e.session_id <> r.session_id
        AND e.signed_in_at <= r.signed_in_at;

      SELECT NOT EXISTS (
        SELECT 1
        FROM public.login_security_events e
        WHERE e.user_id = r.user_id
          AND e.session_id <> r.session_id
          AND e.signed_in_at <= r.signed_in_at
          AND coalesce(e.ip_address, '') = coalesce(r.ip_address, '')
      )
      INTO v_ip_is_new;

      SELECT ds.device_name
      INTO v_device
      FROM public.device_sessions ds
      WHERE ds.auth_session_id = r.session_id;

      v_device := COALESCE(NULLIF(v_device, ''), public.describe_user_agent(r.user_agent));

      -- One alert per new address per day, however many sessions it opens.
      SELECT EXISTS (
        SELECT 1
        FROM public.security_email_events e
        WHERE e.user_id = r.user_id
          AND coalesce(e.ip_address, '') = coalesce(r.ip_address, '')
          AND e.created_at > now() - interval '1 day'
      )
      INTO v_alerted_recently;

      -- The first sign-in an account ever makes has nothing to compare with.
      IF v_previous_signins > 0
        AND v_ip_is_new
        AND NOT v_alerted_recently
        AND coalesce(r.ip_address, '') <> ''
      THEN
        PERFORM public.create_in_app_notification(
          r.user_id,
          'security',
          'New sign-in to your account',
          format(
            '%s signed in from a new IP address (%s). If this was not you, review your devices and sign it out.',
            v_device,
            r.ip_address
          ),
          'Review devices',
          '/device-security',
          NULL,
          jsonb_build_object(
            'session_id', r.session_id,
            'ip_address', r.ip_address,
            'device', v_device,
            'user_agent', r.user_agent
          )
        );

        INSERT INTO public.security_email_events (user_id, device_label, ip_address, user_agent, signed_in_at)
        VALUES (r.user_id, v_device, r.ip_address, r.user_agent, r.signed_in_at);

        UPDATE public.login_security_events SET notified = true WHERE id = r.id;
      END IF;

      UPDATE public.login_security_events SET processed_at = now() WHERE id = r.id;
      v_processed := v_processed + 1;
    EXCEPTION
      WHEN OTHERS THEN
        -- Leave the event pending so the next run retries it; after five
        -- failures stop, so one bad row cannot block the queue forever.
        UPDATE public.login_security_events
        SET attempts = attempts + 1,
            processed_at = CASE WHEN attempts + 1 >= 5 THEN now() ELSE NULL END
        WHERE id = r.id;
        RAISE WARNING 'process_login_security_events failed for %: %', r.id, SQLERRM;
    END;
  END LOOP;

  RETURN v_processed;
END;
$$;

REVOKE ALL ON FUNCTION public.register_device_session(text, text, text, text) FROM anon, public;
REVOKE ALL ON FUNCTION public.process_login_security_events() FROM anon, public, authenticated;
GRANT EXECUTE ON FUNCTION public.register_device_session(text, text, text, text) TO authenticated;
