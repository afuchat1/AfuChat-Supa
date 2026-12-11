-- Legacy upload compatibility.
--
-- Older AfuChat builds authenticate uploads with the public anon key instead of
-- a user session, so the hardened uploads endpoint cannot demand a session from
-- them without breaking every installed build. Anonymous callers are served
-- from a small daily quota keyed by a hashed client address: installed apps
-- keep uploading, while storage cost and abuse stay bounded. Signed-in callers
-- keep the full tier and never touch this table.

CREATE TABLE IF NOT EXISTS public.legacy_upload_usage (
  client_hash    text NOT NULL,
  usage_date     date NOT NULL DEFAULT ((now() AT TIME ZONE 'utc')::date),
  upload_count   integer NOT NULL DEFAULT 0,
  bytes_used     bigint NOT NULL DEFAULT 0,
  last_upload_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_hash, usage_date)
);

ALTER TABLE public.legacy_upload_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.legacy_upload_usage FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.legacy_upload_usage IS
  'Daily upload counters for anonymous callers on older app builds. Server-side only; clients cannot read or write it.';

CREATE OR REPLACE FUNCTION public.consume_legacy_upload_quota(
  p_client_hash text,
  p_bytes       bigint DEFAULT 0,
  p_limit       integer DEFAULT 60,
  p_byte_limit  bigint DEFAULT 524288000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_count integer;
  v_bytes bigint;
  v_add   bigint := GREATEST(COALESCE(p_bytes, 0), 0);
BEGIN
  IF p_client_hash IS NULL OR length(p_client_hash) < 16
     OR p_limit IS NULL OR p_limit <= 0 OR p_byte_limit IS NULL OR p_byte_limit <= 0 THEN
    RETURN jsonb_build_object(
      'allowed', false, 'used', 0, 'limit', COALESCE(p_limit, 0),
      'bytes_used', 0, 'byte_limit', COALESCE(p_byte_limit, 0)
    );
  END IF;

  -- Keep the counter table tiny; it only needs the current window.
  DELETE FROM public.legacy_upload_usage
  WHERE usage_date < ((now() AT TIME ZONE 'utc')::date - 14);

  INSERT INTO public.legacy_upload_usage (client_hash, upload_count, bytes_used)
  VALUES (p_client_hash, 1, v_add)
  ON CONFLICT (client_hash, usage_date) DO UPDATE
    SET upload_count   = public.legacy_upload_usage.upload_count + 1,
        bytes_used     = public.legacy_upload_usage.bytes_used + v_add,
        last_upload_at = now()
    WHERE public.legacy_upload_usage.upload_count < p_limit
      AND public.legacy_upload_usage.bytes_used + v_add <= p_byte_limit
  RETURNING upload_count, bytes_used INTO v_count, v_bytes;

  IF v_count IS NULL THEN
    SELECT upload_count, bytes_used INTO v_count, v_bytes
    FROM public.legacy_upload_usage
    WHERE client_hash = p_client_hash
      AND usage_date = (now() AT TIME ZONE 'utc')::date;
    RETURN jsonb_build_object(
      'allowed', false, 'used', COALESCE(v_count, p_limit), 'limit', p_limit,
      'bytes_used', COALESCE(v_bytes, 0), 'byte_limit', p_byte_limit
    );
  END IF;

  RETURN jsonb_build_object(
    'allowed', true, 'used', v_count, 'limit', p_limit,
    'bytes_used', v_bytes, 'byte_limit', p_byte_limit
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_legacy_upload_quota(text, bigint, integer, bigint)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_legacy_upload_quota(text, bigint, integer, bigint)
  TO service_role;
