/**
 * Public post links.
 *
 * Every public post, article and video is addressed by its readable slug
 * (e.g. /post/how-i-started-my-business-3f9a1c2b) instead of its UUID.
 * Older links that carry an encoded id or a raw UUID keep working: the
 * resolvers below accept all three forms.
 */

import { supabase } from "@/lib/supabase";
import { decodeId, encodeId, isUuid } from "@/lib/shortId";

export const PUBLIC_WEB_BASE = "https://afuchat.com";

type PostLike = { id: string; slug?: string | null };

/**
 * Path for a post. Falls back to the encoded id when a caller only has the
 * row id, so no URL ever contains a raw UUID.
 */
/**
 * The URL segment for a post: its readable slug, or an encoded id when the
 * caller only has the row id (never a raw UUID).
 */
export function postKey(post: PostLike): string {
  const slug = (post.slug ?? "").trim();
  return slug || encodeId(post.id);
}

const contentKey = postKey;

export function postPath(post: PostLike): string {
  return `/post/${contentKey(post)}`;
}

export function articlePath(post: PostLike): string {
  return `/article/${contentKey(post)}`;
}

export function videoPath(post: PostLike): string {
  return `/video/${contentKey(post)}`;
}

/** Absolute, shareable URL for a post. */
export function postShareUrl(post: PostLike): string {
  return `${PUBLIC_WEB_BASE}${postPath(post)}`;
}

/**
 * Resolves whatever a public link carries — a slug, a legacy encoded id, or a
 * raw UUID — into the post's UUID. Returns null when nothing matches.
 */
export async function resolvePostId(param: string): Promise<string | null> {
  const value = (param ?? "").trim();
  if (!value) return null;
  if (isUuid(value)) return value;

  // Encoded ids are base62 with no dashes; slugs are dash-separated words.
  if (!value.includes("-")) {
    const decoded = decodeId(value);
    if (isUuid(decoded)) return decoded;
  }

  const { data } = await supabase
    .from("posts")
    .select("id")
    .eq("slug", value)
    .maybeSingle();
  if (data?.id) return data.id;

  const decoded = decodeId(value);
  return isUuid(decoded) ? decoded : null;
}
