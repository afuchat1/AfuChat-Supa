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
import { findDirectChatId } from "@/lib/directChat";
import { AiOverviewCard } from "@/components/search/AiOverviewCard";
import { AiOverviewLockedCard } from "@/components/search/AiOverviewLockedCard";
import { fetchAiOverviewInsight, type AiInsight, type AiSearchContext } from "@/lib/aiSearchOverview";
import { AiQuotaError } from "@/lib/aiHelper";
import { useAiQuota } from "@/lib/useAiQuota";
import {
  clearChatSearchHistory,
  loadChatSearchHistory,
  saveChatSearchHistory,
  type ChatSearchHistoryEntry,
} from "@/lib/storage/chatSearchHistory";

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

type SearchRow = {
  key: string;
  kind: ChatSearchHistoryEntry["kind"];
  id: string;
  title: string;
  handle: string | null;
  subtitle: string;
  avatar_url: string | null;
  is_group?: boolean;
  is_channel?: boolean;
  other_id?: string;
  created_by?: string | null;
  unread_count?: number;
  /** Discovery groups only: false when the user hasn't joined yet. */
  am_member?: boolean;
};

type GlobalUser = {
  id: string;
  display_name: string | null;
  handle: string | null;
  avatar_url: string | null;
  is_verified: boolean | null;
};

type GlobalChannel = {
  id: string;
  name: string | null;
  handle: string | null;
  avatar_url: string | null;
  is_verified: boolean | null;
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

function chatToRow(chat: ChatSearchItem): SearchRow {
  return {
    key: `chat:${chat.id}`,
    kind: "chat",
    id: chat.id,
    title: chat.title,
    handle: chat.handle,
    subtitle: subtitleFor(chat),
    avatar_url: chat.avatar_url,
    is_group: chat.is_group,
    is_channel: chat.is_channel,
    other_id: chat.other_id,
    created_by: chat.created_by,
    unread_count: chat.unread_count,
  };
}

function historyToRow(entry: ChatSearchHistoryEntry): SearchRow {
  return {
    key: entry.key,
    kind: entry.kind,
    id: entry.id,
    title: entry.title,
    handle: entry.handle,
    subtitle: entry.subtitle,
    avatar_url: entry.avatar_url,
    is_group: entry.is_group,
    is_channel: entry.is_channel,
  };
}

function rowToHistory(row: SearchRow): ChatSearchHistoryEntry {
  return {
    key: row.key,
    kind: row.kind,
    id: row.id,
    title: row.title,
    handle: row.handle,
    subtitle: row.subtitle,
    avatar_url: row.avatar_url,
    is_group: row.is_group,
    is_channel: row.is_channel,
    searched_at: Date.now(),
  };
}

/** Discovery subtitle: "1.2K subscribers", "84 members". */
function formatCount(value: number, noun: "member" | "subscriber"): string {
  if (!value) return noun === "member" ? "public group" : "public channel";
  const shown = value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}K` : `${value}`;
  return `${shown} ${noun}${value === 1 ? "" : "s"}`;
}

function matchesTab(row: SearchRow, tab: TabKey): boolean {
  if (tab === "groups") return row.kind === "chat" && !!row.is_group;
  if (tab === "channels") return row.kind === "channel" || (row.kind === "chat" && !!row.is_channel);
  return row.kind === "user" || (row.kind === "chat" && !row.is_group && !row.is_channel);
}

export default function ChatSearchScreen() {
  const { colors, accent } = useTheme();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInputInstance>(null);
  const requestId = useRef(0);
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<TabKey>("chats");
  const [chats, setChats] = useState<ChatSearchItem[]>([]);
  const [history, setHistory] = useState<ChatSearchHistoryEntry[]>([]);
  const [globalUsers, setGlobalUsers] = useState<GlobalUser[]>([]);
  const [globalChannels, setGlobalChannels] = useState<GlobalChannel[]>([]);
  const [searching, setSearching] = useState(false);
  const [discovery, setDiscovery] = useState<SearchRow[]>([]);
  const [discoveryLoading, setDiscoveryLoading] = useState(true);

  // ── AI Overview ───────────────────────────────────────────────────────────
  // The same overview AfuSearch shows, written from what this search actually
  // returned plus the platform's live public data. One AI action per new term,
  // cached for the session.
  const [overview, setOverview] = useState<AiInsight | null>(null);
  const overviewCache = useRef(new Map<string, AiInsight | null>());
  const overviewTerm = useRef("");
  const overviewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const overviewBlocked = useRef(false);
  // The rows the overview is grounded in, readable from the debounced fetch.
  const rowsRef = useRef<SearchRow[]>([]);
  // The shared daily AI allowance. A spent allowance never reaches the AI at
  // all: the overview stays a locked, blurred placeholder instead.
  const { budget: aiBudget, refresh: refreshAiQuota } = useAiQuota();
  const aiBudgetRef = useRef(aiBudget);
  aiBudgetRef.current = aiBudget;
  const aiAllowanceSpent =
    !!aiBudget && Number.isFinite(aiBudget.limit) && aiBudget.remaining <= 0;

  // ── Conversations already on the device / server ──────────────────────────
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const snapshot = getRecentChatListRows(user.id);
    if (snapshot?.length) {
      setChats(mapRows(snapshot, user.id));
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
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  // ── Recent searches (only what the user actually opened from search) ──────
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    loadChatSearchHistory(user.id).then((entries) => {
      if (!cancelled) setHistory(entries);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // ── Discovery: every public group and public channel ──────────────────────
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setDiscoveryLoading(true);

    (async () => {
      try {
        const [groupRes, channelRes, memberRes, subscriptionRes] = await Promise.all([
          supabase
            .from("chats")
            .select("id, name, handle, avatar_url, is_group, chat_members(count)")
            .eq("is_group", true)
            .eq("is_private", false)
            .order("updated_at", { ascending: false })
            .limit(50),
          supabase
            .from("channels")
            .select("id, name, handle, avatar_url, subscriber_count")
            .eq("is_public", true)
            .order("subscriber_count", { ascending: false })
            .limit(60),
          supabase.from("chat_members").select("chat_id").eq("user_id", user.id),
          supabase.from("channel_subscriptions").select("channel_id").eq("user_id", user.id),
        ]);
        if (cancelled) return;

        const myGroups = new Set(
          ((memberRes.data as any[]) || []).map((row) => row.chat_id),
        );
        const myChannels = new Set(
          ((subscriptionRes.data as any[]) || []).map((row) => row.channel_id),
        );

        const groupRows: SearchRow[] = ((groupRes.data as any[]) || []).map((row) => {
          const countArr = row.chat_members;
          const memberCount =
            Array.isArray(countArr) && countArr[0]?.count != null ? Number(countArr[0].count) : 0;
          return {
            key: `chat:${row.id}`,
            kind: "chat",
            id: row.id,
            title: row.name || "Untitled group",
            handle: row.handle || null,
            subtitle: formatCount(memberCount, "member"),
            avatar_url: row.avatar_url || null,
            is_group: true,
            is_channel: false,
            other_id: "",
            created_by: null,
            am_member: myGroups.has(row.id),
          };
        });

        const channelRows: SearchRow[] = ((channelRes.data as any[]) || []).map((row) => ({
          key: `channel:${row.id}`,
          kind: "channel",
          id: row.id,
          title: row.name || (row.handle ? `@${row.handle}` : "Channel"),
          handle: row.handle || null,
          subtitle: formatCount(Number(row.subscriber_count) || 0, "subscriber"),
          avatar_url: row.avatar_url || null,
          is_channel: true,
          am_member: myChannels.has(row.id),
        }));

        setDiscovery([...groupRows, ...channelRows]);
      } catch {
        if (!cancelled) setDiscovery([]);
      } finally {
        if (!cancelled) setDiscoveryLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  const normalizedQuery = query.trim().replace(/^@/, "").toLowerCase();
  const searchingNow = normalizedQuery.length > 0;

  // ── Global search: users by @handle/name + public channels ────────────────
  useEffect(() => {
    const q = query.trim().replace(/^@/, "");
    if (!q) {
      requestId.current += 1;
      setGlobalUsers([]);
      setGlobalChannels([]);
      setSearching(false);
      return;
    }

    const safe = q.replace(/[,%()]/g, "").trim();
    if (!safe) return;

    setSearching(true);
    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      try {
        const [peopleRes, channelRes] = await Promise.all([
          supabase
            .from("profiles")
            .select("id, display_name, handle, avatar_url, is_verified")
            .or(`handle.ilike.%${safe}%,display_name.ilike.%${safe}%`)
            .neq("id", user?.id ?? "")
            .limit(20),
          supabase
            .from("channels")
            .select("id, name, handle, avatar_url, is_verified")
            .eq("is_public", true)
            .or(`handle.ilike.%${safe}%,name.ilike.%${safe}%`)
            .limit(20),
        ]);
        if (requestId.current !== id) return;
        setGlobalUsers((peopleRes.data as GlobalUser[]) || []);
        setGlobalChannels((channelRes.data as GlobalChannel[]) || []);
      } catch {
        if (requestId.current === id) {
          setGlobalUsers([]);
          setGlobalChannels([]);
        }
      } finally {
        if (requestId.current === id) setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query, user?.id]);

  // ── Result rows: your chats first, then people, then public channels ──────
  const resultRows = useMemo<SearchRow[]>(() => {
    if (!searchingNow) return [];
    const chatMatches = chats
      .filter((chat) =>
        [chat.title, chat.handle].filter(Boolean).join(" ").toLowerCase().includes(normalizedQuery),
      )
      .map(chatToRow);

    // Skip people/channels already listed as one of your chats.
    const directChatUserIds = new Set(
      chats.filter((chat) => !chat.is_group && !chat.is_channel).map((chat) => chat.other_id),
    );
    const channelChatIds = new Set(
      chats.filter((chat) => chat.is_channel).map((chat) => chat.id),
    );

    const userRows: SearchRow[] = globalUsers.filter((item) => !directChatUserIds.has(item.id)).map((item) => ({
      key: `user:${item.id}`,
      kind: "user",
      id: item.id,
      title: item.display_name || (item.handle ? `@${item.handle}` : "Unknown"),
      handle: item.handle,
      subtitle: item.handle ? `@${item.handle}` : "user",
      avatar_url: item.avatar_url,
    }));

    const channelRows: SearchRow[] = globalChannels.filter((item) => !channelChatIds.has(item.id)).map((item) => ({
      key: `channel:${item.id}`,
      kind: "channel",
      id: item.id,
      title: item.name || (item.handle ? `@${item.handle}` : "Channel"),
      handle: item.handle,
      subtitle: item.handle ? `@${item.handle}` : "public channel",
      avatar_url: item.avatar_url,
    }));

    return [...chatMatches, ...userRows, ...channelRows].filter((row) => matchesTab(row, activeTab));
  }, [activeTab, chats, globalChannels, globalUsers, normalizedQuery, searchingNow]);

  // ── Discovery rows when nothing is typed (groups + channels) ──────────────
  const discoveryRows = useMemo<SearchRow[]>(() => {
    if (activeTab === "groups") return discovery.filter((row) => row.kind === "chat");
    if (activeTab === "channels") return discovery.filter((row) => row.kind === "channel");
    return discovery;
  }, [activeTab, discovery]);

  const stripItems = useMemo(() => (searchingNow ? [] : history.slice(0, 12)), [history, searchingNow]);

  // Keep the debounced overview fetch grounded in the rows currently shown.
  rowsRef.current = searchingNow ? resultRows : [];

  useEffect(() => {
    const term = query.trim().replace(/^@/, "");
    if (overviewTimer.current) {
      clearTimeout(overviewTimer.current);
      overviewTimer.current = null;
    }
    if (!user || overviewBlocked.current || term.length < 3) {
      overviewTerm.current = "";
      setOverview(null);
      return;
    }
    // A spent allowance never reaches the AI: the card stays a locked,
    // blurred placeholder so the search simply shows its plain results.
    const budget = aiBudgetRef.current;
    if (budget && Number.isFinite(budget.limit) && budget.remaining <= 0) {
      overviewBlocked.current = true;
      overviewTerm.current = "";
      setOverview(null);
      return;
    }
    const cacheKey = term.toLowerCase();
    const cached = overviewCache.current.get(cacheKey);
    if (cached !== undefined) {
      overviewTerm.current = term;
      setOverview(cached);
      return;
    }
    // A new term: drop the previous answer so the card never describes
    // different words while the next one is being written.
    setOverview(null);
    overviewTimer.current = setTimeout(async () => {
      overviewTimer.current = null;
      overviewTerm.current = term;
      const current = rowsRef.current;
      const context: AiSearchContext | undefined = current.length > 0
        ? {
          matchedQuery: term,
          resultCount: current.length,
          categoryCounts: [
            `people: ${current.filter((row) => row.kind === "user").length}`,
            `groups: ${current.filter((row) => row.kind === "chat" && row.is_group).length}`,
            `channels: ${current.filter((row) => row.kind === "channel" || row.is_channel).length}`,
            `chats: ${current.filter((row) => row.kind === "chat" && !row.is_group && !row.is_channel).length}`,
          ].join(", "),
          topResults: current.slice(0, 5).map((row) => `${row.title}${row.handle ? ` (@${row.handle})` : ""}`),
        }
        : undefined;
      try {
        const insight = await fetchAiOverviewInsight(term, context);
        if (overviewTerm.current !== term) return;
        if (overviewCache.current.size >= 24) {
          const oldest = overviewCache.current.keys().next().value;
          if (oldest !== undefined) overviewCache.current.delete(oldest);
        }
        if (insight) overviewCache.current.set(cacheKey, insight);
        setOverview(insight);
        void refreshAiQuota();
      } catch (error) {
        // A spent allowance is not a search failure: plain results stay and
        // the locked placeholder explains why there is no overview.
        if (error instanceof AiQuotaError) {
          overviewBlocked.current = true;
          setOverview(null);
          void refreshAiQuota();
        }
      }
    }, 700);
    return () => {
      if (overviewTimer.current) {
        clearTimeout(overviewTimer.current);
        overviewTimer.current = null;
      }
    };
  }, [query, user]);

  const recordHistory = useCallback(
    (row: SearchRow) => {
      if (!user) return;
      const entry = rowToHistory(row);
      setHistory((prev) => {
        const next = [entry, ...prev.filter((item) => item.key !== entry.key)].slice(0, 40);
        void saveChatSearchHistory(user.id, next);
        return next;
      });
    },
    [user],
  );

  const openRow = useCallback(
    async (row: SearchRow) => {
      if (!user) return;

      if (row.kind === "user") {
        // Existing conversations open normally; otherwise a local draft opens
        // and the direct chat is only created by the first message, so opening
        // a person from search never creates one.
        recordHistory(row);
        const existingChatId = await findDirectChatId(row.id);
        safeRouter.push(
          existingChatId
            ? {
                pathname: "/chat/[id]",
                params: {
                  id: existingChatId,
                  otherName: row.title,
                  otherAvatar: row.avatar_url || "",
                  otherId: row.id,
                  otherHandle: row.handle || "",
                },
              }
            : {
                pathname: "/chat/[id]",
                params: {
                  id: "draft",
                  contactId: row.id,
                  contactName: row.title,
                  contactAvatar: row.avatar_url || "",
                  otherHandle: row.handle || "",
                },
              },
        );
        return;
      }

      recordHistory(row);

      // Public groups and channels open read-only: the chat screen shows the
      // history with a Join action, so nobody is subscribed just for tapping
      // a row in discovery.
      if (row.kind === "channel") {
        safeRouter.push({
          pathname: "/chat/[id]",
          params: {
            id: row.id,
            isChannel: "true",
            channelRole: "",
            // Known membership keeps the Join/Mute bar correct on the first frame.
            ...(row.am_member === undefined ? {} : { isMember: row.am_member ? "true" : "false" }),
            chatName: row.title,
            chatAvatar: row.avatar_url || "",
          },
        } as any);
        return;
      }

      safeRouter.push({
        pathname: "/chat/[id]",
        params: {
          id: row.id,
          otherName: row.title,
          otherAvatar: row.avatar_url || "",
          otherId: row.other_id || "",
          otherHandle: row.handle || "",
          isGroup: row.is_group ? "true" : "false",
          isChannel: row.is_channel ? "true" : "false",
          isMember: row.am_member === false ? "false" : "true",
          channelRole: row.is_channel
            ? row.created_by === user.id
              ? "owner"
              : "member"
            : "",
          chatName: row.title,
          chatAvatar: row.avatar_url || "",
        },
      } as any);
    },
    [recordHistory, user],
  );

  const clearAll = useCallback(async () => {
    setHistory([]);
    if (user) await clearChatSearchHistory(user.id);
  }, [user]);

  const closeSearch = useCallback(() => {
    safeRouter.back("/(tabs)/chats");
  }, []);

  const onPressClearField = useCallback(() => {
    if (query.length > 0) {
      setQuery("");
      return;
    }
    closeSearch();
  }, [query.length, closeSearch]);

  const rows = searchingNow ? resultRows : discoveryRows;
  const showSpinner = searchingNow
    ? searching && rows.length === 0
    : discoveryLoading && rows.length === 0;

  const emptyTitle = searchingNow ? "No results found" : "Nothing to discover yet";
  const emptySubtitle = searchingNow
    ? "Try a username, channel name or chat"
    : "Public groups and channels will show up here";

  // The assistant answers the search in place — an overview, not a bare icon —
  // whether or not the search itself matched any chat. Once the shared AI
  // allowance is spent the card stays as a locked, blurred placeholder and no
  // AI request is ever made.
  const lockedOverviewCard = aiAllowanceSpent && aiBudget && normalizedQuery.length >= 3
    ? <AiOverviewLockedCard budget={aiBudget} />
    : null;
  const overviewCard = overview ? (
    <AiOverviewCard
      insight={overview}
      query={query}
      onSuggestion={(term) => setQuery(term)}
      onNavigate={(route) => safeRouter.push(route as any)}
      onQuotaSpent={() => { void refreshAiQuota(); }}
    />
  ) : lockedOverviewCard;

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
            onPress={onPressClearField}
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
              style={[styles.tabPill, active && { backgroundColor: `${accent}26` }]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={tab.label}
              testID={`chat-search-tab-${tab.key}`}
            >
              <Text style={[styles.tabLabel, { color: active ? accent : colors.textSecondary }]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Most recent clicked search results */}
      {stripItems.length > 0 && (
        <View style={styles.stripHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Recent</Text>
          <TouchableOpacity
            onPress={clearAll}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear recent searches"
            testID="chat-search-clear-all"
          >
            <Text style={[styles.clearAll, { color: accent }]}>Clear All</Text>
          </TouchableOpacity>
        </View>
      )}
      {stripItems.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={styles.peopleScroll}
          contentContainerStyle={styles.peopleRow}
        >
          {stripItems.map((item) => (
            <TouchableOpacity
              key={`recent-${item.key}`}
              style={styles.personItem}
              activeOpacity={0.7}
              onPress={() => openRow(historyToRow(item))}
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.title}`}
            >
              <Avatar
                uri={item.avatar_url}
                name={item.title}
                size={54}
                square={item.kind === "channel"}
              />
              <Text style={[styles.personName, { color: colors.textSecondary }]} numberOfLines={1}>
                {item.title}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Section header */}
      {searchingNow && (
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Results</Text>
        </View>
      )}

      {showSpinner ? (
        <View style={styles.center}>
          <ActivityIndicator color={accent} />
        </View>
      ) : rows.length === 0 ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        >
          {overviewCard}
          <View style={styles.emptyBlock}>
            <Ionicons name="search" size={28} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>{emptyTitle}</Text>
            <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
              {emptySubtitle}
            </Text>
          </View>
        </ScrollView>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.key}
          ListHeaderComponent={overviewCard ? <View>{overviewCard}</View> : undefined}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          ItemSeparatorComponent={() => (
            <View style={[styles.separator, { backgroundColor: `${colors.textMuted}1F` }]} />
          )}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.row}
              activeOpacity={0.7}
              onPress={() => openRow(item)}
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.title}`}
            >
              <Avatar
                uri={item.avatar_url}
                name={item.title}
                size={54}
                square={item.kind === "channel"}
              />
              <View style={styles.rowText}>
                <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
                  {item.title}
                </Text>
                {item.subtitle ? (
                  <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                ) : null}
              </View>
              {(item.unread_count ?? 0) > 0 ? (
                <View style={[styles.unreadBadge, { backgroundColor: accent }]}>
                  <Text style={styles.unreadBadgeText}>
                    {(item.unread_count ?? 0) > 99 ? "99+" : item.unread_count}
                  </Text>
                </View>
              ) : null}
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
  stripHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 6,
  },
  sectionTitle: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  clearAll: { fontSize: 13, fontFamily: "Inter_500Medium" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  emptyBlock: { alignItems: "center", gap: 8, padding: 24 },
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
