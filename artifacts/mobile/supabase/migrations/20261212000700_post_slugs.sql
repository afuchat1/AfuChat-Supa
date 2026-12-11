-- Readable post slugs.
--
-- Public post URLs used to carry the post UUID (or an encoded form of it).
-- Every post now gets a stable, human-readable slug derived from its text
-- (or article title), suffixed with a short token so duplicates stay unique:
--
--   /post/how-i-started-my-business-3f9a1c2b
--
-- The slug is generated once, on insert, and never changes afterwards so a
-- shared link keeps working even when the post is edited. Rows created before
-- this migration are backfilled from their current content.

create or replace function public.afu_slugify(input text)
returns text
language sql
immutable
as $$
  select coalesce(
    nullif(
      btrim(
        regexp_replace(
          lower(left(coalesce(input, ''), 200)),
          '[^a-z0-9]+', '-', 'g'
        ),
        '-'
      ),
      ''
    ),
    'post'
  );
$$;

alter table public.posts
  add column if not exists slug text;

create or replace function public.set_post_slug()
returns trigger
language plpgsql
as $$
declare
  base_text text;
  base_slug text;
  suffix text;
begin
  if new.slug is not null and btrim(new.slug) <> '' then
    return new;
  end if;

  base_text := case
    when new.post_type = 'article' then coalesce(nullif(btrim(new.article_title), ''), new.content, 'article')
    when new.post_type = 'video' then coalesce(nullif(btrim(new.content), ''), 'video')
    else coalesce(nullif(btrim(new.content), ''), 'post')
  end;

  base_slug := rtrim(left(public.afu_slugify(base_text), 60), '-');
  if base_slug = '' then
    base_slug := coalesce(new.post_type, 'post');
  end if;

  suffix := substr(replace(new.id::text, '-', ''), 1, 8);
  new.slug := base_slug || '-' || suffix;
  return new;
end;
$$;

drop trigger if exists set_post_slug_before_insert on public.posts;
create trigger set_post_slug_before_insert
  before insert on public.posts
  for each row
  execute function public.set_post_slug();

-- Backfill existing posts with the same rule the trigger uses.
update public.posts
set slug = (
  rtrim(
    left(
      public.afu_slugify(
        case
          when post_type = 'article' then coalesce(nullif(btrim(article_title), ''), content, 'article')
          when post_type = 'video' then coalesce(nullif(btrim(content), ''), 'video')
          else coalesce(nullif(btrim(content), ''), 'post')
        end
      ),
      60
    ),
    '-'
  )
  || '-' || substr(replace(id::text, '-', ''), 1, 8)
)
where slug is null or btrim(slug) = '';

create unique index if not exists posts_slug_key on public.posts (slug);
