// ─── Chat Search History ────────────────────────────────────────────────────────
// Stores the chats, people and public channels the user opened from chat search.
// The search screen shows these as "Recent" (newest first) until Clear All wipes
// them. Kept per-user so switching accounts never leaks history.

import AsyncStorage from "@react-native-async-storage/async-storage";

export type ChatSearchHistoryKind = "chat" | "user" | "channel";

export type ChatSearchHistoryEntry = {
  key: string;
  kind: ChatSearchHistoryKind;
  id: string;
  title: string;
  handle: string | null;
  subtitle: string;
  avatar_url: string | null;
  is_group?: boolean;
  is_channel?: boolean;
  searched_at: number;
};

const MAX_ENTRIES = 40;
const storageKey = (userId: string) => `afuchat:chat-search-history:${userId}`;

export async function loadChatSearchHistory(userId: string): Promise<ChatSearchHistoryEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is ChatSearchHistoryEntry =>
        !!entry && typeof entry.key === "string" && typeof entry.id === "string",
    );
  } catch {
    return [];
  }
}

export async function saveChatSearchHistory(
  userId: string,
  entries: ChatSearchHistoryEntry[],
): Promise<void> {
  try {
    await AsyncStorage.setItem(storageKey(userId), JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // History is best-effort; a storage failure must never break search.
  }
}

export async function clearChatSearchHistory(userId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(storageKey(userId));
  } catch {
    // Ignore — the in-memory list is already cleared by the caller.
  }
}
