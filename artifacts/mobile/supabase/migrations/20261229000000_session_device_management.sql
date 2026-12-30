-- Session and device management for the shared Afu account.
--
-- Every Afu product signs in against this same Supabase project, so
-- `auth.sessions` is the one authoritative list of the devices currently signed
-- into an account. This migration makes that list usable from the app:
--
--   * a sign-in from any product is recorded (trigger on auth.sessions),
--   * a sign-in from an IP address the account has never used raises an in-app
--     security notification and queues an email with the IP, device and
--     approximate location,
--   * a user can list their signed-in devices and terminate one — or all of the
--     others — which deletes that auth session and therefore only ends that
--     device's session, never the caller's own.
--
-- Signing out of AfuChat stays local to the device (see AuthContext.signOut),
-- so it never ends another product's session. Revoking a device from the
-- signed-in list is the one deliberate exception: it ends that session wherever
-- it was created — including another Afu product — because it is the same
-- session on the same account.

-- ── device_sessions: bind a row to the auth session it describes ─────────────
-- The app already keeps a friendly device label here. Linking it to
-- auth.sessions.id lets the devices screen show real, revocable sessions.
ALTER TABLE public.device_sessions
  ADD COLUMN IF NOT EXISTS auth_session_id uuid,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS last_ip text,
  ADD COLUMN IF NOT EXISTS device_model text,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS device_sessions_auth_session_key
  ON public.device_sessions (auth_session_id)
  WHERE auth_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS device_sessions_user_idx
  ON public.device_sessions (user_id);

-- ── sign-in capture ─────────────────────────────────────────────────────────
-- The trigger only queues the raw sign-in; all heavier work (notification,
-- email, chat mirror) happens in the cron processor so a login can never be
-- slowed down or failed by security bookkeeping.
CREATE TABLE IF NOT EXISTS public.login_security_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  session_id uuid NOT NULL,
  ip_address text,
  user_agent text,
  signed_in_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  notified boolean NOT NULL DEFAULT false,
  CONSTRAINT login_security_events_session_key UNIQUE (session_id)
);

CREATE INDEX IF NOT EXISTS login_security_events_pending_idx
  ON public.login_security_events (created_at)
  WHERE processed_at IS NULL;

-- Outbox for the "new sign-in" email. A cron job hands each pending row to the
-- session-alert-email edge function, which sends it through Resend.
CREATE TABLE IF NOT EXISTS public.security_email_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  email text,
  device_label text,
  ip_address text,
  location text,
  user_agent text,
  signed_in_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS security_email_events_pending_idx
  ON public.security_email_events (created_at)
  WHERE status IN ('pending', 'failed');

ALTER TABLE public.login_security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_email_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.login_security_events FROM anon, authenticated;
REVOKE ALL ON TABLE public.security_email_events FROM anon, authenticated;

-- ── helpers ─────────────────────────────────────────────────────────────────

-- The auth session id of the caller, as carried in the access token.
CREATE OR REPLACE FUNCTION public.current_auth_session_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claims', true)::jsonb ->> 'session_id', '')::uuid;
$$;

-- Turn a raw user agent into something a person can read. The app's own device
-- label wins when it has registered one.
CREATE OR REPLACE FUNCTION public.describe_user_agent(p_user_agent text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_user_agent IS NULL OR btrim(p_user_agent) = '' THEN 'Unknown device'
    WHEN p_user_agent ILIKE '%okhttp%' THEN 'AfuChat mobile app'
    WHEN p_user_agent ILIKE '%expo%' THEN 'AfuChat app'
    WHEN p_user_agent ILIKE '%iphone%' THEN 'iPhone'
    WHEN p_user_agent ILIKE '%ipad%' THEN 'iPad'
    WHEN p_user_agent ILIKE '%android%' THEN 'Android device'
    WHEN p_user_agent ILIKE '%windows%' THEN 'Windows browser'
    WHEN p_user_agent ILIKE '%macintosh%' OR p_user_agent ILIKE '%mac os%' THEN 'Mac browser'
    WHEN p_user_agent ILIKE '%linux%' THEN 'Linux browser'
    WHEN p_user_agent ILIKE '%mozilla%' OR p_user_agent ILIKE '%safari%' OR p_user_agent ILIKE '%chrome%' THEN 'Web browser'
    ELSE 'Unknown device'
  END;
$$;

CREATE OR REPLACE FUNCTION public.capture_auth_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.login_security_events (user_id, session_id, ip_address, user_agent, signed_in_at)
  VALUES (NEW.user_id, NEW.id, NEW.ip::text, NEW.user_agent, NEW.created_at)
  ON CONFLICT (session_id) DO NOTHING;
  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    -- Security bookkeeping must never block a sign-in.
    RAISE WARNING 'capture_auth_session failed for session %: %', NEW.id, SQLERRM;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS afuchat_capture_auth_session ON auth.sessions;
CREATE TRIGGER afuchat_capture_auth_session
  AFTER INSERT ON auth.sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.capture_auth_session();

-- ── processor: new IP detection, in-app notice, email outbox ────────────────
CREATE OR REPLACE FUNCTION public.process_login_security_events()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_previous_sessions integer;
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
    BEGIN
      SELECT count(*)::integer
      INTO v_previous_sessions
      FROM auth.sessions s
      WHERE s.user_id = r.user_id
        AND s.created_at < r.signed_in_at;

      SELECT NOT EXISTS (
        SELECT 1
        FROM auth.sessions s
        WHERE s.user_id = r.user_id
          AND s.created_at < r.signed_in_at
          AND coalesce(s.ip::text, '') = coalesce(r.ip_address, '')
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
      IF v_previous_sessions > 0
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
        UPDATE public.login_security_events SET processed_at = now() WHERE id = r.id;
        RAISE WARNING 'process_login_security_events failed for %: %', r.id, SQLERRM;
    END;
  END LOOP;

  RETURN v_processed;
END;
$$;

-- ── device registry ─────────────────────────────────────────────────────────
-- Called by the app after sign-in so the session carries a friendly name.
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
    v_uid, v_session_id, NULLIF(btrim(coalesce(p_device_name, '')), ''),
    p_device_type, p_platform, p_device_model, v_user_agent, v_ip, now(), true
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

-- The account's signed-in devices, straight from auth.sessions.
CREATE OR REPLACE FUNCTION public.list_device_sessions()
RETURNS TABLE (
  id uuid,
  device_name text,
  device_type text,
  platform text,
  ip_address text,
  user_agent text,
  location text,
  last_seen timestamptz,
  created_at timestamptz,
  is_current boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_current uuid := public.current_auth_session_id();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    COALESCE(
      NULLIF(ds.device_name, ''),
      public.describe_user_agent(s.user_agent)
    ) AS device_name,
    COALESCE(ds.device_type, 'Phone') AS device_type,
    COALESCE(
      ds.platform,
      CASE
        WHEN s.user_agent ILIKE '%okhttp%' OR s.user_agent ILIKE '%android%' THEN 'android'
        WHEN s.user_agent ILIKE '%iphone%' OR s.user_agent ILIKE '%ipad%' THEN 'ios'
        ELSE 'web'
      END
    ) AS platform,
    s.ip::text AS ip_address,
    s.user_agent,
    ds.location,
    s.updated_at AS last_seen,
    s.created_at,
    (s.id = v_current) AS is_current
  FROM auth.sessions s
  LEFT JOIN public.device_sessions ds
    ON ds.auth_session_id = s.id AND ds.user_id = s.user_id
  WHERE s.user_id = v_uid
  ORDER BY (s.id = v_current) DESC, s.updated_at DESC;
END;
$$;

-- Terminate one device. Deleting the auth session revokes its refresh token;
-- the caller's own session is never a valid target.
CREATE OR REPLACE FUNCTION public.revoke_device_session(p_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_current uuid := public.current_auth_session_id();
  v_deleted integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_session_id IS NULL OR p_session_id = v_current THEN
    RAISE EXCEPTION 'You cannot terminate the device you are signed in on';
  END IF;

  DELETE FROM auth.sessions
  WHERE id = p_session_id AND user_id = v_uid;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  UPDATE public.device_sessions
  SET revoked_at = now(), is_current = false
  WHERE auth_session_id = p_session_id AND user_id = v_uid;

  RETURN v_deleted > 0;
END;
$$;

-- Terminate every other device, keeping the caller signed in.
CREATE OR REPLACE FUNCTION public.revoke_other_device_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_current uuid := public.current_auth_session_id();
  v_deleted integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  DELETE FROM auth.sessions
  WHERE user_id = v_uid
    AND id <> COALESCE(v_current, '00000000-0000-0000-0000-000000000000'::uuid);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  UPDATE public.device_sessions
  SET revoked_at = now(), is_current = false
  WHERE user_id = v_uid
    AND auth_session_id IS DISTINCT FROM v_current;

  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.current_auth_session_id() FROM anon, public;
REVOKE ALL ON FUNCTION public.describe_user_agent(text) FROM anon, public;
REVOKE ALL ON FUNCTION public.capture_auth_session() FROM anon, public;
REVOKE ALL ON FUNCTION public.process_login_security_events() FROM anon, public, authenticated;
REVOKE ALL ON FUNCTION public.register_device_session(text, text, text, text) FROM anon, public;
REVOKE ALL ON FUNCTION public.list_device_sessions() FROM anon, public;
REVOKE ALL ON FUNCTION public.revoke_device_session(uuid) FROM anon, public;
REVOKE ALL ON FUNCTION public.revoke_other_device_sessions() FROM anon, public;

GRANT EXECUTE ON FUNCTION public.current_auth_session_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.describe_user_agent(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_device_session(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_device_sessions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_device_session(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_other_device_sessions() TO authenticated;

-- ── scheduled work ──────────────────────────────────────────────────────────
-- 1. Detect new-IP sign-ins and raise the in-app notice / email outbox row.
SELECT cron.unschedule('session-security-alerts')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'session-security-alerts');

SELECT cron.schedule(
  'session-security-alerts',
  '* * * * *',
  $$SELECT public.process_login_security_events()$$
);

-- 2. Deliver queued sign-in emails through the session-alert-email function.
SELECT cron.unschedule('session-security-emails')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'session-security-emails');

SELECT cron.schedule(
  'session-security-emails',
  '* * * * *',
  $CRON$
    SELECT net.http_post(
      url := 'https://rhnsjqqtdzlkvqazfcbg.supabase.co/functions/v1/session-alert-email',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body := jsonb_build_object('eventId', e.id)
    )
    FROM public.security_email_events e
    WHERE e.status IN ('pending', 'failed')
      AND e.attempts < 5
      AND (e.last_attempt_at IS NULL OR e.last_attempt_at < now() - interval '2 minutes')
    ORDER BY e.created_at
    LIMIT 25;
  $CRON$
);

NOTIFY pgrst, 'reload schema';
