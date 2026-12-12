/**
 * Public post links.
 *
 * A post is addressed by a short sequential number (e.g. /post/1080) so a long
 * post never turns into a long link. Rows that do not carry a number (older
 * cached payloads) fall back to their slug, then to an encoded id. The
 * resolvers below accept numbers, slugs, encoded ids and raw UUIDs, so every
 * link already shared keeps working.
 */

import { supabase } from "@/lib/supabase";
import { decodeId, encodeId, isUuid } from "@/lib/shortId";

export const PUBLIC_WEB_BASE = "https://afuchat.com";

type PostLike = { id: string; slug?: string | null; public_number?: number | null };

function postNumber(post: PostLike): string | null {
  const value = post.public_number;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(value);
  return null;
}

/** Slug-based key, kept for content that has no short number yet. */
function slugKey(post: PostLike): string {
  const slug = (post.slug ?? "").trim();
  return slug || encodeId(post.id);
}

/**
 * The URL segment for a post: its short number, then its slug, then an encoded
 * id when the caller only has the row id (never a raw UUID).
 */
export function postKey(post: PostLike): string {
  return postNumber(post) ?? slugKey(post);
}

export function postPath(post: PostLike): string {
  return `/post/${postKey(post)}`;
}

export function articlePath(post: PostLike): string {
  return `/article/${postKey(post)}`;
}

export function videoPath(post: PostLike): string {
  return `/video/${postKey(post)}`;
}

/** Absolute, shareable URL for a post. */
export function postShareUrl(post: PostLike): string {
  return `${PUBLIC_WEB_BASE}${postPath(post)}`;
}

/**
 * Resolves whatever a public link carries — a short number, a slug, a legacy
 * encoded id, or a raw UUID — into the post's UUID. Returns null when nothing
 * matches.
 */
export async function resolvePostId(param: string): Promise<string | null> {
  const value = (param ?? "").trim();
  if (!value) return null;
  if (isUuid(value)) return value;

  // Short public links are plain digits (e.g. /post/1080).
  if (/^\d+$/.test(value)) {
    const { data } = await supabase
      .from("posts")
      .select("id")
      .eq("public_number", Number(value))
      .maybeSingle();
    return data?.id ?? null;
  }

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
