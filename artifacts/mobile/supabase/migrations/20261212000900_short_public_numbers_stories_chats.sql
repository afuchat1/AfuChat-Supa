-- Short numeric ids for stories and chats.
--
-- Public post and channel-message links already carry a short sequential
-- number. Stories and chats get the same treatment so a shared story opens as
-- /stories/412 and a conversation link reads /chat/912 instead of a long
-- identifier.
--
-- The change is additive on purpose: both columns are new, have a default and
-- are filled for every existing row, so a client that still sends UUIDs (or the
-- older base62 encoded ids) keeps reading and writing exactly as before. Old
-- links keep resolving because the resolvers accept a number, an encoded id and
-- a raw UUID.

-- ── Stories ──────────────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS public.stories_public_number_seq;

ALTER TABLE public.stories ADD COLUMN IF NOT EXISTS public_number bigint;

WITH ordered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn
  FROM public.stories
  WHERE public_number IS NULL
)
UPDATE public.stories s
SET public_number = o.rn
FROM ordered o
WHERE s.id = o.id;

SELECT setval(
  'public.stories_public_number_seq',
  COALESCE((SELECT max(public_number) FROM public.stories), 0) + 1,
  false
);

ALTER TABLE public.stories
  ALTER COLUMN public_number SET DEFAULT nextval('public.stories_public_number_seq');
ALTER TABLE public.stories ALTER COLUMN public_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS stories_public_number_key
  ON public.stories (public_number);

COMMENT ON COLUMN public.stories.public_number IS
  'Short numeric id used in story links (/stories/412).';

-- ── Chats ────────────────────────────────────────────────────────────────────
CREATE SEQUENCE IF NOT EXISTS public.chats_public_number_seq;

ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS public_number bigint;

WITH ordered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn
  FROM public.chats
  WHERE public_number IS NULL
)
UPDATE public.chats c
SET public_number = o.rn
FROM ordered o
WHERE c.id = o.id;

SELECT setval(
  'public.chats_public_number_seq',
  COALESCE((SELECT max(public_number) FROM public.chats), 0) + 1,
  false
);

ALTER TABLE public.chats
  ALTER COLUMN public_number SET DEFAULT nextval('public.chats_public_number_seq');
ALTER TABLE public.chats ALTER COLUMN public_number SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS chats_public_number_key
  ON public.chats (public_number);

COMMENT ON COLUMN public.chats.public_number IS
  'Short numeric id used in conversation links (/chat/912).';
