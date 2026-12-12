-- Owned usernames are first-class search terms.
--
-- owned_usernames is the registry of every handle an account owns: the current
-- primary handle plus purchased/reserved aliases. Until now only profiles.handle
-- reached the search index, so an alias such as @legend resolved when typed as a
-- URL but was invisible to AfuSearch, autocomplete and AfuAI.
--
-- This migration:
--   1. indexes every owned alias into the owner's profile search document,
--   2. keeps that document current when ownership is claimed, transferred or
--      released,
--   3. matches owned aliases in search_profiles() and
--      get_search_profile_suggestions(), ranking exact alias matches first,
--   4. adds get_public_profile_by_username(), the exact resolver AfuAI uses to
--      read only publicly visible profile data for a username (primary or alias).

-- ─── 1. Index owned aliases in the profile search document ───────────────────

CREATE OR REPLACE FUNCTION search_private.refresh_public_search_document(
  p_table_name text,
  p_row jsonb,
  p_delete boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, search_private
AS $$
DECLARE
  v_id uuid := nullif(p_row->>'id', '')::uuid;
  v_type text;
  v_title text := '';
  v_body text := '';
  v_created_at timestamptz := coalesce(nullif(p_row->>'created_at', '')::timestamptz, now());
  v_popularity double precision := 0;
  v_is_verified boolean := false;
  v_is_public boolean := true;
BEGIN
  IF v_id IS NULL THEN
    RETURN;
  END IF;

  IF p_table_name = 'posts' THEN
    IF p_delete THEN
      DELETE FROM search_private.search_documents
      WHERE source_id = v_id AND source_type IN ('post', 'video');
      RETURN;
    END IF;
    DELETE FROM search_private.search_documents
    WHERE source_id = v_id AND source_type IN ('post', 'video');

    v_is_public := coalesce(p_row->>'visibility' = 'public', false)
      AND coalesce((p_row->>'is_blocked')::boolean, false) = false;
    IF coalesce(p_row->>'post_type', 'post') = 'video' THEN
      v_type := 'video';
      v_is_public := v_is_public AND nullif(p_row->>'video_url', '') IS NOT NULL;
      v_title := coalesce(nullif(p_row->>'audio_name', ''), nullif(p_row->>'article_title', ''), 'Video');
      v_body := concat_ws(' ', p_row->>'content', p_row->>'audio_name');
    ELSE
      v_type := 'post';
      v_title := coalesce(nullif(p_row->>'article_title', ''), nullif(left(p_row->>'content', 140), ''), 'Post');
      v_body := concat_ws(' ', p_row->>'content', p_row->>'article_title', p_row->>'article_body');
    END IF;
    v_popularity := coalesce(nullif(p_row->>'view_count', '')::double precision, 0);
  ELSE
    CASE p_table_name
      WHEN 'profiles' THEN
        v_type := 'profile';
        v_title := coalesce(nullif(p_row->>'display_name', ''), nullif(p_row->>'handle', ''), 'Profile');
        v_body := concat_ws(
          ' ',
          p_row->>'handle',
          CASE WHEN coalesce((p_row->>'show_bio_publicly')::boolean, true) THEN p_row->>'bio' END,
          -- Every owned alias is searchable and resolves to this owner.
          (
            SELECT string_agg(lower(owned.handle), ' ' ORDER BY lower(owned.handle))
            FROM public.owned_usernames AS owned
            WHERE owned.owner_id = v_id
          )
        );
        v_is_public := coalesce((p_row->>'is_private')::boolean, true) = false
          AND coalesce((p_row->>'hide_from_search')::boolean, false) = false
          AND coalesce((p_row->>'account_deleted')::boolean, false) = false
          AND coalesce((p_row->>'is_banned')::boolean, false) = false;
        v_is_verified := coalesce((p_row->>'is_verified')::boolean, false)
          OR coalesce((p_row->>'is_organization_verified')::boolean, false);
        v_popularity := coalesce(nullif(p_row->>'xp', '')::double precision, 0);
      WHEN 'organization_pages' THEN
        v_type := 'organization_page';
        v_title := coalesce(nullif(p_row->>'name', ''), 'Organization');
        v_body := concat_ws(' ', p_row->>'slug', p_row->>'tagline', p_row->>'description', p_row->>'industry', p_row->>'location');
        v_is_verified := coalesce((p_row->>'is_verified')::boolean, false);
        v_popularity := coalesce(nullif(p_row->>'followers_count', '')::double precision, 0);
      WHEN 'channels' THEN
        v_type := 'channel';
        v_title := coalesce(nullif(p_row->>'name', ''), 'Channel');
        v_body := concat_ws(' ', p_row->>'handle', p_row->>'description');
        v_is_public := coalesce((p_row->>'is_public')::boolean, false);
        v_is_verified := coalesce((p_row->>'is_verified')::boolean, false);
        v_popularity := coalesce(nullif(p_row->>'subscriber_count', '')::double precision, 0);
      WHEN 'chats' THEN
        v_type := 'group';
        v_title := coalesce(nullif(p_row->>'name', ''), 'Group');
        v_body := concat_ws(' ', p_row->>'handle', p_row->>'description');
        v_is_public := coalesce((p_row->>'is_group')::boolean, false)
          AND coalesce((p_row->>'is_private')::boolean, true) = false
          AND coalesce((p_row->>'is_channel')::boolean, false) = false;
      WHEN 'digital_events' THEN
        v_type := 'event';
        v_title := coalesce(nullif(p_row->>'title', ''), 'Event');
        v_body := concat_ws(' ', p_row->>'description', p_row->>'category');
          v_is_public := coalesce((p_row->>'is_active')::boolean, false)
          AND coalesce(nullif(p_row->>'event_date', '')::timestamptz >= now(), false);
        v_popularity := coalesce(nullif(p_row->>'tickets_sold', '')::double precision, 0);
      WHEN 'gifts' THEN
        v_type := 'gift';
        v_title := coalesce(nullif(p_row->>'name', ''), 'Gift');
        v_body := concat_ws(' ', p_row->>'description', p_row->>'rarity', p_row->>'season');
      WHEN 'org_page_jobs' THEN
        v_type := 'job';
        v_title := coalesce(nullif(p_row->>'title', ''), 'Job');
        v_body := concat_ws(' ', p_row->>'description', p_row->>'job_type', p_row->>'location');
        v_is_public := coalesce((p_row->>'is_active')::boolean, false);
      WHEN 'shop_products' THEN
        v_type := 'product';
        v_title := coalesce(nullif(p_row->>'name', ''), 'Product');
        v_body := concat_ws(' ', p_row->>'description', p_row->>'category', p_row->>'tags');
        v_is_public := coalesce((p_row->>'is_available')::boolean, false);
        v_popularity := coalesce(nullif(p_row->>'sales_count', '')::double precision, 0);
      WHEN 'freelance_listings' THEN
        v_type := 'freelance';
        v_title := coalesce(nullif(p_row->>'title', ''), 'Freelance service');
        v_body := concat_ws(' ', p_row->>'description', p_row->>'category', p_row->>'tags');
        v_is_public := coalesce((p_row->>'is_active')::boolean, false);
        v_popularity := coalesce(nullif(p_row->>'orders_count', '')::double precision, 0);
      WHEN 'paid_communities' THEN
        v_type := 'paid_community';
        v_title := coalesce(nullif(p_row->>'name', ''), 'Community');
        v_body := concat_ws(' ', p_row->>'description', p_row->>'tags');
         v_is_public := coalesce((p_row->>'is_active')::boolean, false);
        v_popularity := coalesce(nullif(p_row->>'member_count', '')::double precision, 0);
      WHEN 'music_tracks' THEN
        v_type := 'music';
        v_title := coalesce(nullif(p_row->>'title', ''), 'Track');
        v_body := concat_ws(' ', p_row->>'artist', p_row->>'genre');
        v_is_public := coalesce(p_row->>'status' = 'published', false);
        v_popularity := coalesce(nullif(p_row->>'play_count', '')::double precision, nullif(p_row->>'usage_count', '')::double precision, 0);
      ELSE
        RETURN;
    END CASE;

    IF p_delete THEN
      DELETE FROM search_private.search_documents
      WHERE source_type = v_type AND source_id = v_id;
      RETURN;
    END IF;
    DELETE FROM search_private.search_documents
    WHERE source_type = v_type AND source_id = v_id;
  END IF;

  IF NOT v_is_public OR v_type IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO search_private.search_documents (
    source_type, source_id, title, body, created_at, popularity, is_verified
  )
  VALUES (
    v_type, v_id, coalesce(v_title, ''), coalesce(v_body, ''),
    v_created_at, v_popularity, v_is_verified
  )
  ON CONFLICT (source_type, source_id) DO UPDATE SET
    title = EXCLUDED.title,
    body = EXCLUDED.body,
    created_at = EXCLUDED.created_at,
    popularity = EXCLUDED.popularity,
    is_verified = EXCLUDED.is_verified;
END;
$$;

REVOKE ALL ON FUNCTION search_private.refresh_public_search_document(text, jsonb, boolean) FROM PUBLIC, anon, authenticated;

-- ─── 2. Keep profile documents current when ownership changes ────────────────

CREATE OR REPLACE FUNCTION search_private.sync_owned_username_search_document()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, search_private
AS $$
DECLARE
  v_owner_ids uuid[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_owner_ids := ARRAY[NEW.owner_id];
  ELSIF TG_OP = 'DELETE' THEN
    v_owner_ids := ARRAY[OLD.owner_id];
  ELSE
    v_owner_ids := ARRAY[NEW.owner_id, OLD.owner_id];
  END IF;

  -- Refresh the owner whose alias list changed. A transfer touches two owners.
  PERFORM search_private.refresh_public_search_document('profiles', to_jsonb(source_row), false)
  FROM public.profiles AS source_row
  WHERE source_row.id = ANY(v_owner_ids);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION search_private.sync_owned_username_search_document() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS search_document_sync ON public.owned_usernames;
CREATE TRIGGER search_document_sync
AFTER INSERT OR UPDATE OF handle, owner_id OR DELETE
ON public.owned_usernames
FOR EACH ROW EXECUTE FUNCTION search_private.sync_owned_username_search_document();

-- Backfill every existing profile document with its owned aliases.
DO $$
BEGIN
  PERFORM search_private.refresh_public_search_document('profiles', to_jsonb(source_row), false)
  FROM public.profiles AS source_row;
END;
$$;

-- ─── 3. Match owned aliases in profile search + autocomplete ─────────────────

CREATE OR REPLACE FUNCTION public.search_profiles(
  p_query text,
  p_verified_only boolean DEFAULT false,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  id uuid,
  handle text,
  display_name text,
  avatar_url text,
  bio text,
  show_bio_publicly boolean,
  is_private boolean,
  is_verified boolean,
  is_organization_verified boolean,
  current_grade text,
  country text,
  xp integer
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  WITH normalized AS (
    SELECT lower(btrim(regexp_replace(
      regexp_replace(normalize(coalesce(p_query, ''), NFKC), '[[:cntrl:]]', ' ', 'g'),
      '[[:space:]]+',
      ' ',
      'g'
    ))) AS full_query
  ),
  prepared AS (
    SELECT full_query, regexp_replace(full_query, '^@+', '') AS handle_query
    FROM normalized
  ),
  escaped AS (
    SELECT
      full_query,
      handle_query,
      replace(replace(replace(full_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') AS full_pattern,
      replace(replace(replace(handle_query, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') AS handle_pattern
    FROM prepared
  )
  SELECT
    p.id,
    p.handle,
    p.display_name,
    p.avatar_url,
    CASE WHEN coalesce(p.show_bio_publicly, true) THEN p.bio ELSE NULL END,
    coalesce(p.show_bio_publicly, true),
    coalesce(p.is_private, false),
    coalesce(p.is_verified, false),
    coalesce(p.is_organization_verified, false),
    p.current_grade,
    p.country,
    p.xp
  FROM public.profiles AS p
  CROSS JOIN escaped AS q
  WHERE q.full_query <> ''
    AND coalesce(p.hide_from_search, false) = false
    AND p.is_private = false
    AND coalesce(p.account_deleted, false) = false
    AND coalesce(p.is_banned, false) = false
    AND (NOT coalesce(p_verified_only, false) OR p.is_verified = true)
    AND (
      lower(p.handle) LIKE '%' || q.handle_pattern || '%' ESCAPE E'\\'
      OR lower(p.display_name) LIKE '%' || q.full_pattern || '%' ESCAPE E'\\'
      OR (
        coalesce(p.show_bio_publicly, true)
        AND lower(coalesce(p.bio, '')) LIKE '%' || q.full_pattern || '%' ESCAPE E'\\'
      )
      OR EXISTS (
        SELECT 1
        FROM public.owned_usernames AS owned
        WHERE owned.owner_id = p.id
          AND lower(owned.handle) LIKE '%' || q.handle_pattern || '%' ESCAPE E'\\'
      )
    )
  ORDER BY
    (lower(p.handle) = q.handle_query) DESC,
    EXISTS (
      SELECT 1
      FROM public.owned_usernames AS owned
      WHERE owned.owner_id = p.id
        AND lower(owned.handle) = q.handle_query
    ) DESC,
    (lower(p.display_name) = q.full_query) DESC,
    (lower(p.handle) LIKE q.handle_pattern || '%' ESCAPE E'\\') DESC,
    (lower(p.display_name) LIKE q.full_pattern || '%' ESCAPE E'\\') DESC,
    p.xp DESC
  LIMIT least(greatest(coalesce(p_limit, 25), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.search_profiles(text, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_profiles(text, boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_search_profile_suggestions(
  p_query text,
  p_limit integer DEFAULT 4
)
RETURNS TABLE (
  profile_id uuid,
  handle text,
  display_name text,
  avatar_url text,
  is_verified boolean,
  is_organization_verified boolean
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
  WITH normalized AS (
    SELECT lower(btrim(regexp_replace(
      regexp_replace(normalize(coalesce(p_query, ''), NFKC), '[[:cntrl:]]', ' ', 'g'),
      '[[:space:]]+',
      ' ',
      'g'
    ))) AS full_query
  ),
  prepared AS (
    SELECT full_query, regexp_replace(full_query, '^@+', '') AS prefix
    FROM normalized
  ),
  escaped AS (
    SELECT
      full_query,
      prefix,
      replace(replace(replace(prefix, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') AS prefix_pattern
    FROM prepared
  )
  SELECT
    p.id,
    p.handle,
    p.display_name,
    p.avatar_url,
    coalesce(p.is_verified, false),
    coalesce(p.is_organization_verified, false)
  FROM public.profiles AS p
  CROSS JOIN escaped AS q
  WHERE q.full_query NOT LIKE '#%'
    AND char_length(q.prefix) >= 2
    AND coalesce(p.hide_from_search, false) = false
    AND p.is_private = false
    AND coalesce(p.account_deleted, false) = false
    AND coalesce(p.is_banned, false) = false
    AND (
      lower(p.handle) LIKE q.prefix_pattern || '%' ESCAPE E'\\'
      OR lower(p.display_name) LIKE q.prefix_pattern || '%' ESCAPE E'\\'
      OR EXISTS (
        SELECT 1
        FROM public.owned_usernames AS owned
        WHERE owned.owner_id = p.id
          AND lower(owned.handle) LIKE q.prefix_pattern || '%' ESCAPE E'\\'
      )
    )
  ORDER BY
    (lower(p.handle) = q.prefix) DESC,
    EXISTS (
      SELECT 1
      FROM public.owned_usernames AS owned
      WHERE owned.owner_id = p.id
        AND lower(owned.handle) = q.prefix
    ) DESC,
    (lower(p.display_name) = q.prefix) DESC,
    p.created_at DESC,
    p.is_verified DESC
  LIMIT least(greatest(coalesce(p_limit, 4), 1), 8);
$$;

REVOKE ALL ON FUNCTION public.get_search_profile_suggestions(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_search_profile_suggestions(text, integer) TO authenticated;

-- ─── 4. Exact username resolver for AfuAI ────────────────────────────────────
-- Resolves a primary handle or any owned alias to its owner and returns only
-- publicly visible profile data. Private accounts expose nothing beyond the
-- name, avatar and handle their profile page already shows.

CREATE OR REPLACE FUNCTION public.get_public_profile_by_username(p_username text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_username text := lower(btrim(regexp_replace(coalesce(p_username, ''), '^@+', '')));
  v_profile public.profiles;
  v_alias text;
  v_is_public boolean;
  v_followers integer;
  v_following integer;
  v_posts integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;
  IF v_username !~ '^[a-z0-9_.]{2,30}$' THEN
    RETURN NULL;
  END IF;

  SELECT p.*
  INTO v_profile
  FROM public.profiles AS p
  WHERE lower(p.handle) = v_username
     OR EXISTS (
       SELECT 1
       FROM public.owned_usernames AS owned
       WHERE owned.owner_id = p.id
         AND lower(owned.handle) = v_username
     )
  ORDER BY (lower(p.handle) = v_username) DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF coalesce(v_profile.account_deleted, false) OR coalesce(v_profile.is_banned, false) THEN
    RETURN NULL;
  END IF;

  SELECT lower(owned.handle)
  INTO v_alias
  FROM public.owned_usernames AS owned
  WHERE owned.owner_id = v_profile.id
    AND lower(owned.handle) = v_username
  LIMIT 1;

  v_is_public := coalesce(v_profile.is_private, false) = false;

  IF NOT v_is_public THEN
    RETURN jsonb_build_object(
      'found', true,
      'is_private', true,
      'matched_username', v_username,
      'matched_alias', v_alias,
      'handle', v_profile.handle,
      'display_name', v_profile.display_name,
      'avatar_url', v_profile.avatar_url,
      'profile_path', '/' || v_profile.handle
    );
  END IF;

  SELECT count(*) INTO v_followers FROM public.follows WHERE following_id = v_profile.id;
  SELECT count(*) INTO v_following FROM public.follows WHERE follower_id = v_profile.id;
  SELECT count(*) INTO v_posts
  FROM public.posts
  WHERE author_id = v_profile.id
    AND coalesce(visibility, 'public') = 'public'
    AND coalesce(is_blocked, false) = false;

  RETURN jsonb_build_object(
    'found', true,
    'is_private', false,
    'matched_username', v_username,
    'matched_alias', v_alias,
    'handle', v_profile.handle,
    'display_name', v_profile.display_name,
    'avatar_url', v_profile.avatar_url,
    'banner_url', v_profile.banner_url,
    'bio', CASE WHEN coalesce(v_profile.show_bio_publicly, true) THEN v_profile.bio END,
    'is_verified', coalesce(v_profile.is_verified, false),
    'is_organization_verified', coalesce(v_profile.is_organization_verified, false),
    'is_business_mode', coalesce(v_profile.is_business_mode, false),
    'country', v_profile.country,
    'website_url', v_profile.website_url,
    'current_grade', v_profile.current_grade,
    'xp', coalesce(v_profile.xp, 0),
    'joined_at', v_profile.created_at,
    'followers_count', v_followers,
    'following_count', v_following,
    'public_posts_count', v_posts,
    'owned_usernames', coalesce((
      SELECT jsonb_agg(lower(owned.handle) ORDER BY lower(owned.handle))
      FROM public.owned_usernames AS owned
      WHERE owned.owner_id = v_profile.id
    ), '[]'::jsonb),
    'profile_path', '/' || v_profile.handle
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_profile_by_username(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_profile_by_username(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
