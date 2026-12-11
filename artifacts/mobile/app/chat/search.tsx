import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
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
  unread_count: number;
};

const TABS = [
  { key: "chats", label: "Chats" },
  { key: "groups", label: "Groups" },
  { key: "channels", label: "Channels" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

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
      unread_count: Number(row.unread_count) || 0,
    }))
    .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime());
}

/** Telegram-style secondary line: @handle, last message, or chat kind. */
function subtitleFor(item: ChatSearchItem): string {
  if (item.handle) return `@${item.handle}`;
  if (item.last_message) return item.last_message;
  if (item.is_channel) return "public channel";
  if (item.is_group) return "group";
  return "";
}

export default function ChatSearchScreen() {
  const { colors, accent } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInputInstance>(null);
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("chats");
  const [recentCleared, setRecentCleared] = useState(false);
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
                unread_count: item.unread_count || 0,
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
  const searching = normalizedQuery.length > 0;

  const tabChats = useMemo(() => {
    if (activeTab === "groups") return chats.filter((chat) => chat.is_group);
    if (activeTab === "channels") return chats.filter((chat) => chat.is_channel);
    return chats;
  }, [chats, activeTab]);

  const results = useMemo(() => {
    if (!searching) return tabChats;
    return tabChats.filter((chat) =>
      [chat.title, chat.handle].filter(Boolean).join(" ").toLowerCase().includes(normalizedQuery),
    );
  }, [tabChats, normalizedQuery, searching]);

  const data = !searching && recentCleared ? [] : results;

  // Telegram keeps a strip of recent conversations above the list.
  const recentPeople = useMemo(
    () => (searching || recentCleared ? [] : chats.slice(0, 12)),
    [chats, searching, recentCleared],
  );

  const closeSearch = useCallback(() => {
    safeRouter.back("/(tabs)/chats");
  }, []);

  const onPressClear = useCallback(() => {
    if (query.length > 0) {
      setQuery("");
      return;
    }
    closeSearch();
  }, [query.length, closeSearch]);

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

  const emptyTitle = searching
    ? "No chats found"
    : recentCleared
      ? "No recent chats"
      : "No chats yet";
  const emptySubtitle = searching
    ? "Try a different name or @handle"
    : recentCleared
      ? "Search to find a chat"
      : "Start a conversation from Contacts";

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 6 }]}>
      {/* Search bar replaces the chats header on this screen. */}
      <View style={styles.searchRow}>
        <View style={[styles.searchField, { backgroundColor: colors.inputBg }]}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            ref={inputRef}
            appearance="embedded"
            style={[styles.searchInput, { color: colors.text }]}
            placeholder="Search Chats"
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
          <TouchableOpacity
            onPress={onPressClear}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={query.length > 0 ? "Clear search" : "Close search"}
            testID="chat-search-close"
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Filter pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabsRow}
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setActiveTab(tab.key)}
              activeOpacity={0.7}
              style={[
                styles.tabPill,
                active && { backgroundColor: `${accent}26` },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={tab.label}
              testID={`chat-search-tab-${tab.key}`}
            >
              <Text
                style={[
                  styles.tabLabel,
                  { color: active ? accent : colors.textSecondary },
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Recent conversations strip */}
      {recentPeople.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.peopleScroll}
          contentContainerStyle={styles.peopleRow}
        >
          {recentPeople.map((item) => (
            <TouchableOpacity
              key={`person-${item.id}`}
              style={styles.personItem}
              activeOpacity={0.7}
              onPress={() => openChat(item)}
              accessibilityRole="button"
              accessibilityLabel={`Open chat with ${item.title}`}
            >
              <Avatar uri={item.avatar_url} name={item.title} size={54} />
              <Text style={[styles.personName, { color: colors.textSecondary }]} numberOfLines={1}>
                {item.title}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Section header */}
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
          {searching ? "Results" : "Recent"}
        </Text>
        {!searching && !recentCleared && (
          <TouchableOpacity
            onPress={() => setRecentCleared(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear recent chats"
            testID="chat-search-clear-all"
          >
            <Text style={[styles.clearAll, { color: accent }]}>Clear All</Text>
          </TouchableOpacity>
        )}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={accent} />
        </View>
      ) : data.length === 0 ? (
        <View style={styles.center}>
          <Ionicons name="search" size={28} color={colors.textMuted} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>{emptyTitle}</Text>
          <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
            {emptySubtitle}
          </Text>
        </View>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ItemSeparatorComponent={() => (
            <View style={[styles.separator, { backgroundColor: `${colors.textMuted}1F` }]} />
          )}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.row}
              activeOpacity={0.7}
              onPress={() => openChat(item)}
              accessibilityRole="button"
              accessibilityLabel={`Open chat with ${item.title}`}
            >
              <Avatar uri={item.avatar_url} name={item.title} size={54} />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                  {item.title}
                </Text>
                {subtitleFor(item) ? (
                  <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                    {subtitleFor(item)}
                  </Text>
                ) : null}
              </View>
              {item.unread_count > 0 && (
                <View style={[styles.unreadBadge, { backgroundColor: accent }]}>
                  <Text style={styles.unreadBadgeText}>
                    {item.unread_count > 99 ? "99+" : item.unread_count}
                  </Text>
                </View>
              )}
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
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  searchField: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 46,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    fontFamily: "Inter_400Regular",
    height: 46,
  },
  tabsScroll: { flexGrow: 0, flexShrink: 0 },
  tabsRow: {
    gap: 6,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  tabPill: {
    height: 32,
    borderRadius: 16,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  tabLabel: { fontSize: 14, fontFamily: "Inter_500Medium" },
  // Fixed height keeps the strip from being squeezed by the list below it
  // (a flex:1 ScrollView would compress the avatars into the section header).
  peopleScroll: { flexGrow: 0, flexShrink: 0, height: 90 },
  peopleRow: {
    gap: 4,
    paddingHorizontal: 10,
    paddingBottom: 10,
    alignItems: "flex-start",
  },
  personItem: {
    width: 68,
    alignItems: "center",
    gap: 5,
  },
  personName: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center" },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
  sectionTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  clearAll: { fontSize: 13, fontFamily: "Inter_500Medium" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  emptyTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  emptySubtitle: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 16, fontFamily: "Inter_600SemiBold" },
  rowSubtitle: { fontSize: 13.5, fontFamily: "Inter_400Regular", marginTop: 2 },
  unreadBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  unreadBadgeText: { color: "#FFFFFF", fontSize: 12, fontFamily: "Inter_600SemiBold" },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 80 },
});
