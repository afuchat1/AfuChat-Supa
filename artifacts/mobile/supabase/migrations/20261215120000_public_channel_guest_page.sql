-- ── Public channel page for visitors without an account ─────────────────────
-- The sitemap lists every public channel at /channel/<id>, so that URL has to
-- render for a logged-out visitor and a crawler instead of bouncing to sign-in.
-- Channel metadata is already anon-readable through the channels RLS policy,
-- but messages stay members-only, so this returns the recent posts of a channel
-- whose channels row is explicitly public. Private channels and every other
-- chat stay behind the existing membership policies.
CREATE OR REPLACE FUNCTION public.get_public_channel_page(
  p_channel_id uuid,
  p_limit integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'channel', jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'handle', c.handle,
      'description', c.description,
      'avatar_url', c.avatar_url,
      'is_verified', c.is_verified,
      'subscriber_count', c.subscriber_count
    ),
    'messages', COALESCE(
      (
        SELECT jsonb_agg(recent.message ORDER BY recent.sent_at DESC)
        FROM (
          SELECT
            m.sent_at,
            jsonb_build_object(
              'id', m.id,
              'content', m.encrypted_content,
              'sent_at', m.sent_at,
              'public_number', m.public_number,
              'attachment_url', m.attachment_url,
              'attachment_type', m.attachment_type,
              'attachment_name', m.attachment_name,
              'audio_url', m.audio_url,
              'music_track_id', m.music_track_id,
              'author', jsonb_build_object(
                'id', pr.id,
                'display_name', pr.display_name,
                'handle', pr.handle,
                'avatar_url', pr.avatar_url,
                'is_verified', pr.is_verified
              )
            ) AS message
          FROM public.messages m
          LEFT JOIN public.profiles pr ON pr.id = m.sender_id
          WHERE m.chat_id = c.id
          ORDER BY m.sent_at DESC
          LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 50)
        ) recent
      ),
      '[]'::jsonb
    )
  )
  FROM public.channels c
  WHERE c.id = p_channel_id
    AND c.is_public = true;
$function$;

REVOKE ALL ON FUNCTION public.get_public_channel_page(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_channel_page(uuid, integer) TO anon, authenticated;
