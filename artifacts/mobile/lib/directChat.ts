import { supabase } from "@/lib/supabase";

type ChatListRow = {
  chat_id: string;
  other_id: string | null;
  is_group?: boolean | null;
  is_channel?: boolean | null;
};

/**
 * Read-only lookup of an existing one-to-one conversation.
 *
 * Opening a chat must never create one, so entry points (profiles, contacts,
 * search) use this to find a conversation that already exists. `null` means
 * the two users have never talked and the caller should open the draft screen
 * instead — nothing is written until the first message is sent.
 */
export async function findDirectChatId(otherUserId: string): Promise<string | null> {
  if (!otherUserId) return null;
  try {
    const { data, error } = await supabase.rpc("get_chat_list", {
      p_unread_excluded_ids: [],
    });
    if (error || !data) return null;
    const match = (data as ChatListRow[]).find(
      (row) =>
        row.other_id === otherUserId &&
        !row.is_group &&
        !row.is_channel,
    );
    return match?.chat_id ?? null;
  } catch {
    return null;
  }
}
