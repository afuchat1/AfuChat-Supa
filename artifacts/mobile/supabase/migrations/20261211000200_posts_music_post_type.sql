-- Music sharing creates feed posts with post_type = 'music' (the feed renders
-- those with the playable MusicShareCard), and duet publishing writes
-- post_type = 'duet'. The original check only allowed post/article/video, so
-- every one of those inserts failed with
-- "new row for relation \"posts\" violates check constraint
--  \"posts_post_type_check\"".

ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_post_type_check;

ALTER TABLE public.posts
  ADD CONSTRAINT posts_post_type_check
  CHECK (post_type = ANY (ARRAY['post'::text, 'article'::text, 'video'::text, 'music'::text, 'duet'::text]));
