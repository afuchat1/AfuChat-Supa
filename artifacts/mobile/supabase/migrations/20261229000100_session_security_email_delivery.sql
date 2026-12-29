-- Sign-in email delivery from the database.
--
-- The project is at its edge-function limit, so the queued sign-in emails are
-- sent by pg_cron/pg_net straight to Resend instead of a new edge function.
-- The Resend key lives in Supabase Vault (never in a table or in git) and is
-- copied there by `public.store_security_email_key`, which only the service
-- role may call.
--
-- This replaces the `session-security-emails` job from
-- 20261229000000_session_device_management.sql, which pointed at a function
-- that could not be deployed.

ALTER TABLE public.security_email_events
  ADD COLUMN IF NOT EXISTS request_id bigint;

CREATE INDEX IF NOT EXISTS security_email_events_sending_idx
  ON public.security_email_events (request_id)
  WHERE status = 'sending';

-- ── Resend key in Vault ─────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.store_security_email_key(p_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_id uuid;
  v_key text := btrim(coalesce(p_key, ''));
BEGIN
  IF length(v_key) < 10 THEN
    RAISE EXCEPTION 'A Resend API key is required';
  END IF;

  SELECT id INTO v_id FROM vault.secrets WHERE name = 'security_email_resend_key';
  IF v_id IS NULL THEN
    PERFORM vault.create_secret(v_key, 'security_email_resend_key', 'Resend key for AfuChat sign-in security emails');
  ELSE
    PERFORM vault.update_secret(v_id, v_key);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.security_email_key()
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, vault
AS $$
  SELECT decrypted_secret
  FROM vault.decrypted_secrets
  WHERE name = 'security_email_resend_key'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.store_security_email_key(text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.security_email_key() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.store_security_email_key(text) TO service_role;

-- ── email body ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.security_email_html(
  p_device text,
  p_ip text,
  p_when timestamptz,
  p_user_agent text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  WITH escaped AS (
    SELECT
      replace(replace(replace(coalesce(p_device, 'Unknown device'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') AS device,
      replace(replace(replace(coalesce(p_ip, 'Unknown'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') AS ip,
      replace(replace(replace(coalesce(p_user_agent, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;') AS ua
  )
  SELECT format(
    '<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;color:#111827;">' ||
    '<h2 style="margin:0 0 8px;font-size:20px;">New sign-in to your AfuChat account</h2>' ||
    '<p style="margin:0 0 16px;color:#374151;">A device signed in to your account from an IP address it has not used before.</p>' ||
    '<table style="border-collapse:collapse;font-size:14px;margin-bottom:20px;">' ||
      '<tr><td style="padding:6px 12px 6px 0;color:#6b7280;">Device</td><td style="padding:6px 0;color:#111827;font-weight:600;">%s</td></tr>' ||
      '<tr><td style="padding:6px 12px 6px 0;color:#6b7280;">IP address</td><td style="padding:6px 0;color:#111827;font-weight:600;">%s</td></tr>' ||
      '<tr><td style="padding:6px 12px 6px 0;color:#6b7280;">Time</td><td style="padding:6px 0;color:#111827;font-weight:600;">%s</td></tr>' ||
      '<tr><td style="padding:6px 12px 6px 0;color:#6b7280;">App / browser</td><td style="padding:6px 0;color:#111827;font-weight:600;">%s</td></tr>' ||
    '</table>' ||
    '<p style="margin:0 0 16px;"><a href="https://afuchat.com/device-security" ' ||
      'style="display:inline-block;background:#0A84FF;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-weight:600;">' ||
      'Review your signed-in devices</a></p>' ||
    '<p style="margin:0 0 8px;color:#374151;">If this was you, nothing else is needed. If you do not recognise this sign-in, ' ||
      'open the link above and terminate that device, then change your password.</p>' ||
    '<p style="margin:16px 0 0;color:#9ca3af;font-size:12px;">Signing in to any Afu product with this account keeps your other sessions signed in.</p>' ||
    '</div>',
    escaped.device,
    escaped.ip,
    to_char(p_when AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI "UTC"'),
    escaped.ua
  )
  FROM escaped;
$$;

-- ── delivery ────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.send_pending_security_emails()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_key text;
  v_email text;
  v_request_id bigint;
  v_sent integer := 0;
BEGIN
  v_key := public.security_email_key();
  IF v_key IS NULL THEN
    RETURN 0; -- email delivery is not configured yet
  END IF;

  -- A request whose response never arrived is retried rather than stuck.
  UPDATE public.security_email_events
  SET status = 'failed', last_error = 'delivery_timeout'
  WHERE status = 'sending'
    AND last_attempt_at < now() - interval '10 minutes';

  FOR r IN
    SELECT e.*
    FROM public.security_email_events e
    WHERE e.status IN ('pending', 'failed')
      AND e.attempts < 5
      AND (e.last_attempt_at IS NULL OR e.last_attempt_at < now() - interval '2 minutes')
    ORDER BY e.created_at
    LIMIT 25
  LOOP
    SELECT u.email INTO v_email FROM auth.users u WHERE u.id = r.user_id;
    CONTINUE WHEN v_email IS NULL OR btrim(v_email) = '';

    v_request_id := net.http_post(
      url := 'https://api.resend.com/emails',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_key
      ),
      body := jsonb_build_object(
        'from', 'AfuChat Security <security@afuchat.com>',
        'to', jsonb_build_array(v_email),
        'subject', 'New sign-in to your AfuChat account',
        'html', public.security_email_html(r.device_label, r.ip_address, r.signed_in_at, r.user_agent)
      ),
      timeout_milliseconds := 10000
    );

    UPDATE public.security_email_events
    SET status = 'sending',
        request_id = v_request_id,
        attempts = attempts + 1,
        last_attempt_at = now(),
        email = v_email
    WHERE id = r.id;

    v_sent := v_sent + 1;
  END LOOP;

  RETURN v_sent;
END;
$$;

CREATE OR REPLACE FUNCTION public.reconcile_security_emails()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated integer;
BEGIN
  WITH responses AS (
    SELECT r.id, r.status_code, left(coalesce(r.content, ''), 300) AS content
    FROM net._http_response r
  )
  UPDATE public.security_email_events e
  SET status = CASE WHEN responses.status_code BETWEEN 200 AND 299 THEN 'sent' ELSE 'failed' END,
      sent_at = CASE WHEN responses.status_code BETWEEN 200 AND 299 THEN now() ELSE NULL END,
      last_error = CASE
        WHEN responses.status_code BETWEEN 200 AND 299 THEN NULL
        ELSE 'resend_' || responses.status_code || ': ' || responses.content
      END
  FROM responses
  WHERE e.status = 'sending'
    AND e.request_id = responses.id;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

-- One job runs the whole pipeline: new-IP detection, email dispatch, reconcile.
CREATE OR REPLACE FUNCTION public.run_session_security_jobs()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.process_login_security_events();
  PERFORM public.send_pending_security_emails();
  PERFORM public.reconcile_security_emails();
END;
$$;

REVOKE ALL ON FUNCTION public.security_email_html(text, text, timestamptz, text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_pending_security_emails() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.reconcile_security_emails() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.run_session_security_jobs() FROM public, anon, authenticated;

SELECT cron.unschedule('session-security-emails')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'session-security-emails');

SELECT cron.unschedule('session-security-alerts')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'session-security-alerts');

SELECT cron.unschedule('session-security-jobs')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'session-security-jobs');

SELECT cron.schedule('session-security-jobs', '* * * * *',
  $$SELECT public.run_session_security_jobs()$$);

NOTIFY pgrst, 'reload schema';
