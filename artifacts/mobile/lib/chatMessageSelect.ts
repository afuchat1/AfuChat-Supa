/**
 * Column lists for chat message reads.
 *
 * `music_track_id` is added by the music sharing migration. A database that has
 * not applied it yet rejects the whole select, which used to blank the whole
 * conversation with "Couldn't load messages". Reads retry with the legacy column
 * list when that column is the reason the query failed.
 */

export const MESSAGE_SELECT =
  "id, chat_id, sender_id, encrypted_content, sent_at, reply_to_message_id, attachment_url, attachment_type, attachment_name, attachment_mime_type, attachment_size, music_track_id, public_number, edited_at, profiles!messages_sender_id_fkey(display_name, avatar_url, handle)";

export const LEGACY_MESSAGE_SELECT =
  "id, chat_id, sender_id, encrypted_content, sent_at, reply_to_message_id, attachment_url, attachment_type, attachment_name, attachment_mime_type, attachment_size, edited_at, profiles!messages_sender_id_fkey(display_name, avatar_url, handle)";

type MessageQueryResult<T> = { data: T | null; error: { message?: string } | null };

export function isMissingMusicTrackColumn(error: { message?: string } | null | undefined): boolean {
  const message = String(error?.message ?? "").toLowerCase();
  return message.includes("music_track_id") || message.includes("public_number");
}

/**
 * Runs the message read built by `build` with the music column, falling back to
 * the legacy column list when the database does not have that column yet.
 */
export async function selectChatMessages<T>(
  build: (columns: string) => PromiseLike<MessageQueryResult<T>>,
): Promise<MessageQueryResult<T>> {
  const primary = await build(MESSAGE_SELECT);
  if (!isMissingMusicTrackColumn(primary.error)) return primary;
  return await build(LEGACY_MESSAGE_SELECT);
}
