import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { TextInput } from "@/components/ui/AfuTextInput";
import type { TextInputInstance } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/hooks/useTheme";
import { Avatar } from "@/components/ui/Avatar";
import { safeRouter } from "@/lib/navUtils";
import { getRecentChatListRows } from "@/lib/chatListSnapshot";
import { getLocalConversations } from "@/lib/storage/localConversations";

type ChatSearchItem = {
  id: string;
  title: string;
  handle: string | null;
  avatar_url: string | null;
  is_group: boolean;
  is_channel: boolean;
  other_id: string;
  created_by: string | null;
  last_message: string;
  last_message_at: string;
};

function stripMarkdown(value: string): string {
  return value
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/\*+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function previewText(raw: string | null, attachmentType: string | null): string {
  const text = stripMarkdown(raw || "");
  if (attachmentType === "image") return text ? `📷 ${text}` : "📷 Photo";
  if (attachmentType === "video") return "🎥 Video";
  if (attachmentType === "audio") return "🎤 Voice message";
  if (attachmentType === "file") return text ? `📎 ${text}` : "📎 File";
  if (attachmentType === "story_reply") return "📸 Story reply";
  return text;
}

/** Maps get_chat_list rows into the minimal shape this screen renders. */
function mapRows(rows: any[], userId: string): ChatSearchItem[] {
  return rows
    .filter((row) => row?.chat_id)
    .filter((row) => !(!row.is_group && !row.is_channel && row.other_id === userId))
    .map((row) => ({
      id: row.chat_id,
      title: row.is_group || row.is_channel
        ? row.chat_name || "Untitled chat"
        : row.other_display_name || "Unknown",
      handle: row.other_handle || null,
      avatar_url: row.is_group || row.is_channel ? row.avatar_url || null : row.other_avatar || null,
      is_group: !!row.is_group,
      is_channel: !!row.is_channel,
      other_id: row.other_id || "",
      created_by: row.created_by || null,
      last_message: previewText(row.last_message, row.last_message_attachment_type),
      last_message_at: row.last_message_at || row.chat_updated_at || "",
    }))
    .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());
}

export default function ChatSearchScreen() {
  const { colors, accent } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInputInstance>(null);
  const [query, setQuery] = useState("");
  const [chats, setChats] = useState<ChatSearchItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const snapshot = getRecentChatListRows(user.id);
    if (snapshot?.length) {
      setChats(mapRows(snapshot, user.id));
      setLoading(false);
    }

    (async () => {
      try {
        const { data, error } = await supabase.rpc("get_chat_list", {
          p_unread_excluded_ids: [],
        });
        if (cancelled) return;
        if (!error && Array.isArray(data) && data.length > 0) {
          setChats(mapRows(data, user.id));
        } else if (!snapshot?.length) {
          // Offline or empty server response — fall back to the device cache.
          const cached = await getLocalConversations();
          if (cancelled) return;
          setChats(
            cached
              .filter((item) => !(item.other_id === user.id && !item.is_group && !item.is_channel))
              .map((item) => ({
                id: item.id,
                title: item.is_group || item.is_channel
                  ? item.name || "Untitled chat"
                  : item.other_display_name || "Unknown",
                handle: null,
                avatar_url: item.is_group || item.is_channel ? item.avatar_url : item.other_avatar,
                is_group: item.is_group,
                is_channel: item.is_channel,
                other_id: item.other_id || "",
                created_by: item.created_by,
                last_message: previewText(item.last_message, null),
                last_message_at: item.last_message_at || "",
              })),
          );
        }
      } catch {
        // Keep whatever was painted from the snapshot.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const normalizedQuery = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!normalizedQuery) return chats;
    return chats.filter((chat) =>
      [chat.title, chat.handle].filter(Boolean).join(" ").toLowerCase().includes(normalizedQuery),
    );
  }, [chats, normalizedQuery]);

  const openChat = useCallback(
    (item: ChatSearchItem) => {
      safeRouter.push({
        pathname: "/chat/[id]",
        params: {
          id: item.id,
          otherName: item.title,
          otherAvatar: item.avatar_url || "",
          otherId: item.other_id || "",
          otherHandle: item.handle || "",
          isGroup: item.is_group ? "true" : "false",
          isChannel: item.is_channel ? "true" : "false",
          channelRole: item.is_channel
            ? item.created_by === user?.id
              ? "owner"
              : "member"
            : "",
          chatName: item.title,
          chatAvatar: item.avatar_url || "",
        },
      } as any);
    },
    [user?.id],
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 6 }]}>
      {/* Search bar replaces the chats header on this screen. */}
      <View style={styles.searchRow}>
        <View
          style={[
            styles.searchField,
            { backgroundColor: colors.backgroundSecondary, borderColor: colors.border },
          ]}
        >
          <Ionicons name="search" size={17} color={colors.textMuted} />
          <TextInput
            ref={inputRef}
            appearance="embedded"
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search chats"
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search chats"
            testID="chat-search-input"
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => setQuery("")}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={17} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity
          onPress={() => safeRouter.back("/(tabs)/chats")}
          hitSlop={8}
          style={styles.closeBtn}
          accessibilityRole="button"
          accessibilityLabel="Close search"
          testID="chat-search-close"
        >
          <Ionicons name="close" size={24} color={colors.text} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={accent} />
        </View>
      ) : results.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="search" size={28} color={colors.textMuted} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            {normalizedQuery ? "No chats found" : "No chats yet"}
          </Text>
          <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
            {normalizedQuery ? "Try a different name or @handle" : "Start a conversation from Contacts"}
          </Text>
        </View>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ItemSeparatorComponent={() => (
            <View style={[styles.separator, { backgroundColor: colors.separator }]} />
          )}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.row}
              activeOpacity={0.7}
              onPress={() => openChat(item)}
              accessibilityRole="button"
              accessibilityLabel={`Open chat with ${item.title}`}
            >
              <Avatar uri={item.avatar_url} name={item.title} size={46} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                  {item.title}
                </Text>
                {item.handle ? (
                  <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                    @{item.handle}
                  </Text>
                ) : item.last_message ? (
                  <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                    {item.last_message}
                  </Text>
                ) : null}
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  searchField: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 42,
    borderRadius: 21,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 13,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: "Inter_400Regular",
    height: 42,
  },
  closeBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  emptyTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  emptySubtitle: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15.5, fontFamily: "Inter_600SemiBold" },
  rowSubtitle: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 72 },
});
