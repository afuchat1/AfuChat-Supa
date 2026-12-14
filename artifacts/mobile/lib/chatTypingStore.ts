import type { ChatActivity } from "./chatActivity";

/**
 * Local (in-app) chat activity that the chat list should show even though it is
 * not a Supabase broadcast — currently AfuAI "typing" while it generates a
 * reply. The responder keeps running after the chat screen unmounts, so the
 * list can still show the indicator while the user is back on Chats.
 */

type Listener = (chatId: string, activity: ChatActivity | null) => void;

const activities = new Map<string, ChatActivity>();
const listeners = new Set<Listener>();

export function getLocalChatActivities(): Record<string, ChatActivity> {
  return Object.fromEntries(activities);
}

export function emitLocalChatActivity(
  chatId: string | null | undefined,
  activity: ChatActivity | null,
): void {
  if (!chatId) return;
  if ((activities.get(chatId) ?? null) === activity) return;
  if (activity) activities.set(chatId, activity);
  else activities.delete(chatId);
  listeners.forEach((listener) => listener(chatId, activity));
}

export function subscribeLocalChatActivity(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
