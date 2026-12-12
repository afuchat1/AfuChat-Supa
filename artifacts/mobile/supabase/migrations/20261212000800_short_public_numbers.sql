-- Short numeric public links.
--
-- Public post URLs carried a readable slug, but a slug built from a long post
-- grows with the text, so shared links became unwieldy. Posts now publish a
-- short sequential number instead (/post/1080). Public channel posts get the
-- same kind of short number so one can be shared as /<channel-handle>/12399.
--
-- Slugs, encoded ids and raw UUIDs stay resolvable, so every link already
-- shared keeps working.

-- ── Posts ────────────────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS public.posts_public_number_seq;

ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS public_number bigint;

WITH ordered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn
  FROM public.posts
  WHERE public_number IS NULL
)
UPDATE public.posts p
SET public_number = o.rn
FROM ordered o
WHERE p.id = o.id;

SELECT setval(
  'public.posts_public_number_seq',
  COALESCE((SELECT max(public_number) FROM public.posts), 0) + 1,
  false
);

ALTER TABLE public.posts
  ALTER COLUMN public_number SET DEFAULT nextval('public.posts_public_number_seq');
ALTER TABLE public.posts ALTER COLUMN public_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS posts_public_number_key
  ON public.posts (public_number);

COMMENT ON COLUMN public.posts.public_number IS
  'Short numeric id used in public links (/post/1080).';

-- ── Channel messages ─────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS public.messages_public_number_seq;

ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS public_number bigint;

WITH ordered AS (
  SELECT id, row_number() OVER (ORDER BY sent_at, id) AS rn
  FROM public.messages
  WHERE public_number IS NULL
)
UPDATE public.messages m
SET public_number = o.rn
FROM ordered o
WHERE m.id = o.id;

SELECT setval(
  'public.messages_public_number_seq',
  COALESCE((SELECT max(public_number) FROM public.messages), 0) + 1,
  false
);

ALTER TABLE public.messages
  ALTER COLUMN public_number SET DEFAULT nextval('public.messages_public_number_seq');
ALTER TABLE public.messages ALTER COLUMN public_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS messages_public_number_key
  ON public.messages (public_number);

COMMENT ON COLUMN public.messages.public_number IS
  'Short numeric id used in public channel links (/<channel-handle>/12399).';

-- ── Anonymous read of one public channel message ─────────────────────────────
-- A shared channel link has to open for a logged-out visitor, so this returns
-- one message from a public channel only. Private channels and every other
-- message stay behind the existing membership policies.
CREATE OR REPLACE FUNCTION public.get_public_channel_message(
  p_handle text,
  p_number bigint
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT jsonb_build_object(
    'message', jsonb_build_object(
      'id', m.id,
      'content', m.encrypted_content,
      'sent_at', m.sent_at,
      'public_number', m.public_number,
      'attachment_url', m.attachment_url,
      'attachment_type', m.attachment_type,
      'attachment_name', m.attachment_name,
      'attachment_mime_type', m.attachment_mime_type,
      'audio_url', m.audio_url,
      'music_track_id', m.music_track_id
    ),
    'channel', jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'handle', c.handle,
      'avatar_url', c.avatar_url,
      'description', c.description
    ),
    'author', jsonb_build_object(
      'id', pr.id,
      'display_name', pr.display_name,
      'handle', pr.handle,
      'avatar_url', pr.avatar_url,
      'is_verified', pr.is_verified
    )
  )
  FROM public.channels c
  JOIN public.messages m
    ON m.chat_id = c.id
   AND m.public_number = p_number
  LEFT JOIN public.profiles pr ON pr.id = m.sender_id
  WHERE c.is_public = true
    AND lower(trim(coalesce(c.handle, ''))) = lower(trim(coalesce(p_handle, '')))
  LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.get_public_channel_message(text, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_channel_message(text, bigint) TO anon, authenticated;
