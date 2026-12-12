-- Legacy AI compatibility.
--
-- Older AfuChat builds authenticate AI calls with the public anon key, so the
-- hardened afu-ai-reply endpoint cannot demand a user session from them without
-- breaking every installed build. Instead, anonymous callers are served from a
-- small daily quota keyed by a hashed client address: installed apps keep
-- working, while the paid provider quota stays bounded. Signed-in callers keep
-- the full tier and never touch this table.

CREATE TABLE IF NOT EXISTS public.legacy_ai_usage (
  client_hash     text NOT NULL,
  usage_date      date NOT NULL DEFAULT ((now() AT TIME ZONE 'utc')::date),
  request_count   integer NOT NULL DEFAULT 0,
  last_request_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_hash, usage_date)
);

ALTER TABLE public.legacy_ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.legacy_ai_usage FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.legacy_ai_usage IS
  'Daily AI request counters for anonymous callers on older app builds. Server-side only; clients cannot read or write it.';

CREATE OR REPLACE FUNCTION public.consume_legacy_ai_quota(
  p_client_hash text,
  p_limit       integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_used integer;
BEGIN
  IF p_client_hash IS NULL OR length(p_client_hash) < 16 OR p_limit IS NULL OR p_limit <= 0 THEN
    RETURN jsonb_build_object('allowed', false, 'used', 0, 'limit', COALESCE(p_limit, 0));
  END IF;

  -- Keep the counter table tiny; it only needs the current window.
  DELETE FROM public.legacy_ai_usage
  WHERE usage_date < ((now() AT TIME ZONE 'utc')::date - 14);

  INSERT INTO public.legacy_ai_usage (client_hash, request_count)
  VALUES (p_client_hash, 1)
  ON CONFLICT (client_hash, usage_date) DO UPDATE
    SET request_count   = public.legacy_ai_usage.request_count + 1,
        last_request_at = now()
    WHERE public.legacy_ai_usage.request_count < p_limit
  RETURNING request_count INTO v_used;

  IF v_used IS NULL THEN
    SELECT request_count INTO v_used
    FROM public.legacy_ai_usage
    WHERE client_hash = p_client_hash
      AND usage_date = (now() AT TIME ZONE 'utc')::date;
    RETURN jsonb_build_object('allowed', false, 'used', COALESCE(v_used, p_limit), 'limit', p_limit);
  END IF;

  RETURN jsonb_build_object('allowed', true, 'used', v_used, 'limit', p_limit);
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_legacy_ai_quota(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_legacy_ai_quota(text, integer) TO service_role;
