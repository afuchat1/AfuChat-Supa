-- Public channels were readable by signed-in users only: the anonymous role had
-- no SELECT privilege, so logged-out visitors, search-engine crawlers and AI
-- agents received "permission denied for table channels". The RLS policy
-- "Anyone can read public channels" already restricts reads to is_public = true,
-- so granting the same column set to anon exposes only public channels and
-- still hides owner_id.
DO $$
DECLARE
  channel_columns text;
BEGIN
  SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position)
    INTO channel_columns
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'channels'
    AND column_name <> 'owner_id';

  EXECUTE format('GRANT SELECT (%s) ON public.channels TO anon', channel_columns);
END;
$$;
