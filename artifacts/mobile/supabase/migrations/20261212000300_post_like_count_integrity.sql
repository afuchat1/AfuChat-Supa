-- Post like counters were silently frozen.
--
-- fn_increment_post_like_count / fn_decrement_post_like_count ran as the
-- invoking user (SECURITY INVOKER). The only UPDATE policy on public.posts is
-- "author can update their own post", so the counter update matched zero rows
-- for every like cast by someone other than the post author: no error, no
-- counter change. posts.like_count therefore stayed at 0/1 forever while the
-- real rows lived in post_acknowledgments, and every surface that renders
-- posts.like_count (feed cards, video feed, signed-out post detail) showed
-- "0 likes".
--
-- Fix: run the counter triggers as the table owner with a pinned search_path
-- so they are not subject to the caller's RLS, then backfill the column from
-- the authoritative acknowledgment rows.

CREATE OR REPLACE FUNCTION public.fn_increment_post_like_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  UPDATE public.posts
     SET like_count = COALESCE(like_count, 0) + 1
   WHERE id = NEW.post_id;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.fn_decrement_post_like_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
BEGIN
  UPDATE public.posts
     SET like_count = GREATEST(0, COALESCE(like_count, 0) - 1)
   WHERE id = OLD.post_id;
  RETURN OLD;
END;
$function$;

-- Repair every post whose counter drifted from the real acknowledgments.
UPDATE public.posts p
   SET like_count = counts.total
  FROM (
        SELECT post_id, COUNT(*)::integer AS total
          FROM public.post_acknowledgments
         WHERE post_id IS NOT NULL
         GROUP BY post_id
       ) counts
 WHERE p.id = counts.post_id
   AND p.like_count IS DISTINCT FROM counts.total;

UPDATE public.posts
   SET like_count = 0
 WHERE like_count IS NULL;
