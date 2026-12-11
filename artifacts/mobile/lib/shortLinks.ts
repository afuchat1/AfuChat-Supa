/**
 * Short public links for stories and chats.
 *
 * Posts and public channel messages already publish a short sequential number
 * (/post/1080, /@handle/12399). Stories and chats carry the same kind of number
 * so a story opens as /stories/412 and a conversation link reads /chat/912
 * instead of a long identifier.
 *
 * Older app versions keep working: every resolver below still accepts a raw
 * UUID and the base62 encoded id they send, so links created before the numbers
 * existed resolve exactly as they did.
 */

import { supabase } from "@/lib/supabase";
import { decodeId, encodeId, isUuid } from "@/lib/shortId";

export const PUBLIC_WEB_BASE = "https://afuchat.com";

type ShareableStory = { user_id: string; public_number?: number | null };
type ShareableChat = { id: string; public_number?: number | null };

function shortNumber(value?: number | null): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return String(value);
  return null;
}

/** True when a route segment is a short numeric id (e.g. 412). */
export function isShortNumber(value: string | null | undefined): boolean {
  return /^\d+$/.test(String(value ?? "").trim());
}

/**
 * The URL segment for a story: its short number, or the legacy encoded owner
 * id when the row carries no number yet.
 */
export function storyPath(story: ShareableStory): string {
  const number = shortNumber(story.public_number);
  return `/stories/${number ?? encodeId(story.user_id)}`;
}

export function storyShareUrl(story: ShareableStory): string {
  return `${PUBLIC_WEB_BASE}${storyPath(story)}`;
}

/** The URL segment for a conversation: its short number, then an encoded id. */
export function chatPath(chat: ShareableChat): string {
  return `/chat/${shortNumber(chat.public_number) ?? encodeId(chat.id)}`;
}

export type StoryLinkTarget = { userId: string; storyId?: string };

/**
 * Resolves a /stories/<segment> link.
 *
 * - short number: the story it points at, plus its owner
 * - raw UUID: a legacy link to that user's story list
 * - base62 code: the same legacy owner link, decoded
 */
export async function resolveStoryLink(param: string): Promise<StoryLinkTarget | null> {
  const value = (param ?? "").trim();
  if (!value) return null;

  if (isShortNumber(value)) {
    const { data } = await supabase
      .from("stories")
      .select("id, user_id")
      .eq("public_number", Number(value))
      .maybeSingle();
    if (!data?.id || !data?.user_id) return null;
    return { userId: data.user_id, storyId: data.id };
  }

  if (isUuid(value)) return { userId: value };

  const decoded = decodeId(value);
  return isUuid(decoded) ? { userId: decoded } : null;
}

/**
 * Resolves a /chat/<segment> link to the conversation's UUID.
 *
 * A short number is looked up in the chats table, where row-level security
 * still decides whether the viewer may open that conversation. Anything else is
 * an encoded id or a raw UUID, exactly as older builds send.
 */
export async function resolveChatId(param: string): Promise<string | null> {
  const value = (param ?? "").trim();
  if (!value) return null;
  if (isUuid(value)) return value;

  if (isShortNumber(value)) {
    // Chats are not directly readable by client roles; this function returns
    // the id only for a conversation the caller may open.
    const { data } = await supabase.rpc("get_chat_id_by_public_number", {
      p_number: Number(value),
    });
    return typeof data === "string" && data ? data : null;
  }

  const decoded = decodeId(value);
  return isUuid(decoded) ? decoded : null;
}
