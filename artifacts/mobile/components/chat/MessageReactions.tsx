import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { supabase } from "@/lib/supabase";
import { Avatar } from "@/components/ui/Avatar";
import UserName from "@/components/ui/UserName";
import SwipeableBottomSheet from "@/components/SwipeableBottomSheet";
import ReactionContextMenu, { type ReactionMenuAnchor } from "@/components/chat/ReactionContextMenu";

const NATIVE_DRIVER = Platform.OS !== "web";

export type ChatReaction = { emoji: string; count: number; myReaction: boolean };

type Reactor = { id: string; name: string; avatar: string | null };

// Reactor lists are cached per message + emoji so reopening a list is instant,
// and a press-in prefetch means the first open usually has data ready already.
const REACTOR_CACHE_TTL = 60_000;
const reactorCache = new Map<string, { at: number; rows: Reactor[] }>();

async function fetchReactorRows(messageId: string, emoji: string): Promise<any[]> {
  const { data } = await supabase
    .from("message_reactions")
    .select("user_id, profiles(id, display_name, avatar_url)")
    .eq("message_id", messageId)
    .eq("reaction", emoji);
  return (data || []) as any[];
}

type Props = {
  reactions: ChatReaction[];
  isMe: boolean;
  /** Message the reactions belong to — used to list who reacted. */
  messageId?: string;
  currentUserId?: string;
  /** Group/channel admins see every reactor; everyone else only their own. */
  isChatAdmin?: boolean;
  onReactionPress?: (emoji: string) => void;
  /** Fired as soon as a reaction gesture starts, so the message row can stand down. */
  onInteractionStart?: () => void;
};

/**
 * Reactions sit in their own row directly under the bubble, aligned to the
 * message's side. Keeping them out of the bubble means they can never cover
 * the timestamp or the read receipt, and giving them their own row means they
 * can never collide with the next message either.
 */
export default function MessageReactions({ reactions, isMe, messageId, currentUserId, isChatAdmin, onReactionPress, onInteractionStart }: Props) {
  const { colors, isDark } = useTheme();
  // Reactions already on screen when the message appears are shown at rest —
  // only a reaction that arrives afterwards animates in, so scrolling through
  // history never makes every bubble sparkle.
  const seenEmojis = useRef<Set<string> | null>(null);
  const isFirstRender = seenEmojis.current === null;
  if (seenEmojis.current === null) seenEmojis.current = new Set();

  const [reactorEmoji, setReactorEmoji] = useState<string | null>(null);
  // Desktop/web: the reactor list opens as a menu beside the pointer instead
  // of a bottom sheet.
  const [menuAnchor, setMenuAnchor] = useState<ReactionMenuAnchor | null>(null);
  const [reactors, setReactors] = useState<Reactor[]>([]);
  const [loadingReactors, setLoadingReactors] = useState(false);
  const requestIdRef = useRef(0);
  const inflightRef = useRef<Map<string, Promise<any[]>>>(new Map());

  // Admins see everyone who reacted; everyone else only sees their own.
  const resolveRows = useCallback(
    (data: any[]): Reactor[] =>
      data
        .filter((row) => isChatAdmin || row.user_id === currentUserId)
        .map((row) => ({
          id: row.user_id,
          name: row.profiles?.display_name ?? "AfuChat user",
          avatar: row.profiles?.avatar_url ?? null,
        })),
    [isChatAdmin, currentUserId],
  );

  // Cache entries are scoped to the viewer's permission level, so an admin
  // never inherits a non-admin's own-reaction-only list.
  const cacheKeyFor = useCallback(
    (messageId: string, emoji: string) =>
      `${messageId}:${emoji}:${currentUserId ?? ""}:${isChatAdmin ? "admin" : "self"}`,
    [currentUserId, isChatAdmin],
  );

  const startFetch = useCallback(
    (messageId: string, emoji: string) => {
      const key = `${messageId}:${emoji}`;
      const existing = inflightRef.current.get(key);
      if (existing) return existing;
      const request = fetchReactorRows(messageId, emoji).finally(() => inflightRef.current.delete(key));
      inflightRef.current.set(key, request);
      return request;
    },
    [],
  );

  // Long-press begins with a press-in, so we start the lookup a beat early and
  // the sheet normally opens with the list already resolved.
  const prefetchReactors = useCallback(
    (emoji: string) => {
      if (!messageId) return;
      if (!isChatAdmin && !reactions?.find((r) => r.emoji === emoji)?.myReaction) return;
      const key = cacheKeyFor(messageId, emoji);
      const cached = reactorCache.get(key);
      if (cached && Date.now() - cached.at < REACTOR_CACHE_TTL) return;
      void startFetch(messageId, emoji)
        .then((data) => reactorCache.set(key, { at: Date.now(), rows: resolveRows(data) }))
        .catch(() => {});
    },
    [messageId, isChatAdmin, reactions, startFetch, resolveRows, cacheKeyFor],
  );

  const openReactors = useCallback(
    async (emoji: string, point?: ReactionMenuAnchor | null) => {
      if (!messageId) return;
      const requestId = ++requestIdRef.current;
      setReactorEmoji(emoji);
      setMenuAnchor(Platform.OS === "web" ? point ?? { x: 24, y: 120 } : null);
      // Non-admins only ever see their own reaction: when it isn't theirs there
      // is nothing to wait for, and when it is we can reuse the cached lookup.
      const isMine = !!reactions?.find((r) => r.emoji === emoji)?.myReaction;
      if (!isChatAdmin && !isMine) {
        setReactors([]);
        setLoadingReactors(false);
        return;
      }
      const key = cacheKeyFor(messageId, emoji);
      const cached = reactorCache.get(key);
      if (cached) {
        setReactors(cached.rows);
        setLoadingReactors(false);
        if (Date.now() - cached.at < REACTOR_CACHE_TTL) return;
      } else {
        setReactors([]);
        setLoadingReactors(true);
      }
      try {
        const data = await startFetch(messageId, emoji);
        if (requestId !== requestIdRef.current) return;
        const rows = resolveRows(data);
        reactorCache.set(key, { at: Date.now(), rows });
        setReactors(rows);
      } catch {
        // Keep whatever is already on screen if the refresh fails.
      } finally {
        if (requestId === requestIdRef.current) setLoadingReactors(false);
      }
    },
    [messageId, isChatAdmin, reactions, startFetch, resolveRows, cacheKeyFor],
  );

  if (!reactions || reactions.length === 0) return null;

  // Ranked by how many people used each reaction — the most used always leads.
  const ordered = [...reactions].sort((a, b) => b.count - a.count);

  // Reactions are their own surface. The message behind them opens its options
  // on a right click or a touch long press, so this row keeps that gesture to
  // itself: nothing inside it — a chip or the space around one — ever opens the
  // message options. `dataSet` lets the chat row recognise the area too.
  const rowWebProps =
    Platform.OS === "web"
      ? ({
          dataSet: { afuReactionsRow: "1" },
          onContextMenu: (event: any) => {
            event?.preventDefault?.();
            event?.stopPropagation?.();
            onInteractionStart?.();
          },
        } as any)
      : {};

  return (
    <>
      <View {...rowWebProps} style={[st.overlay, isMe ? st.overlayMe : st.overlayOther]}>
        {ordered.map((reaction) => {
          const shouldAnimateIn = !isFirstRender && !seenEmojis.current!.has(reaction.emoji);
          seenEmojis.current!.add(reaction.emoji);
          return (
            <ReactionChip
              key={reaction.emoji}
              reaction={reaction}
              animateIn={shouldAnimateIn}
              isDark={isDark}
              accent={colors.accent}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={onReactionPress}
              onLongPress={openReactors}
              onPrefetch={prefetchReactors}
              onInteract={onInteractionStart}
            />
          );
        })}
      </View>
      {reactorEmoji && (
        <ReactorPanel
          emoji={reactorEmoji}
          loading={loadingReactors}
          reactors={reactors}
          isChatAdmin={isChatAdmin}
          surfaceColor={colors.surface}
          onClose={() => setReactorEmoji(null)}
          anchor={menuAnchor}
        />
      )}
    </>
  );
}

/**
 * Who reacted with one emoji. On desktop/web it is a menu beside the pointer;
 * on mobile it stays a bottom sheet. Both show reaction content only.
 */
function ReactorPanel({
  emoji,
  loading,
  reactors,
  isChatAdmin,
  surfaceColor,
  onClose,
  anchor,
}: {
  emoji: string;
  loading: boolean;
  reactors: Reactor[];
  isChatAdmin?: boolean;
  surfaceColor: string;
  onClose: () => void;
  anchor: ReactionMenuAnchor | null;
}) {
  const { colors } = useTheme();

  const content = (
    <View style={st.sheet}>
      <View style={st.sheetHeader}>
        <Text style={st.sheetEmoji}>{emoji}</Text>
        <Text style={[st.sheetTitle, { color: colors.text }]}>
          {loading
            ? "Reactions"
            : `${reactors.length} ${reactors.length === 1 ? "reaction" : "reactions"}`}
        </Text>
      </View>
      {loading ? (
        <View style={st.list}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={st.reactorRow}>
              <View style={[st.skeletonAvatar, { backgroundColor: colors.border }]} />
              <View style={[st.skeletonBar, { backgroundColor: colors.border, width: 96 + i * 26 }]} />
            </View>
          ))}
        </View>
      ) : reactors.length === 0 ? (
        <Text style={[st.sheetEmpty, { color: colors.textMuted }]}>
          {isChatAdmin ? "No one has reacted with this yet." : "Only admins can see who reacted."}
        </Text>
      ) : (
        <View style={st.list}>
          {reactors.map((reactor) => (
            <View key={reactor.id} style={st.reactorRow}>
              <Avatar uri={reactor.avatar} name={reactor.name} size={28} userId={reactor.id} />
              <UserName
                userId={reactor.id}
                name={reactor.name}
                numberOfLines={1}
                style={[st.reactorName, { color: colors.text }]}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );

  if (Platform.OS === "web") {
    return (
      <ReactionContextMenu anchor={anchor} onClose={onClose}>
        {content}
      </ReactionContextMenu>
    );
  }

  return (
    <SwipeableBottomSheet visible onClose={onClose} maxHeight="60%" backgroundColor={surfaceColor}>
      {content}
    </SwipeableBottomSheet>
  );
}

function ReactionChip({
  reaction,
  animateIn,
  isDark,
  accent,
  textColor,
  borderColor,
  onPress,
  onLongPress,
  onPrefetch,
  onInteract,
}: {
  reaction: ChatReaction;
  animateIn: boolean;
  isDark: boolean;
  accent: string;
  textColor: string;
  borderColor: string;
  onPress?: (emoji: string) => void;
  onLongPress?: (emoji: string, point?: ReactionMenuAnchor | null) => void;
  onPrefetch?: (emoji: string) => void;
  onInteract?: () => void;
}) {
  const scale = useRef(new Animated.Value(animateIn ? 0.2 : 1)).current;
  const opacity = useRef(new Animated.Value(animateIn ? 0 : 1)).current;
  const lift = useRef(new Animated.Value(animateIn ? 7 : 0)).current;
  const countScale = useRef(new Animated.Value(1)).current;
  const firstRender = useRef(true);
  const previousCount = useRef(reaction.count);

  // Pop in the first time this emoji appears on the message.
  useEffect(() => {
    if (!animateIn) return;
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, friction: 5, tension: 180, useNativeDriver: NATIVE_DRIVER }),
      Animated.timing(opacity, { toValue: 1, duration: 140, useNativeDriver: NATIVE_DRIVER }),
      Animated.spring(lift, { toValue: 0, friction: 6, tension: 160, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [animateIn, scale, opacity, lift]);

  // Someone else reacted too — nudge the counter so the change is noticeable.
  useEffect(() => {
    if (previousCount.current === reaction.count) return;
    previousCount.current = reaction.count;
    countScale.setValue(1.45);
    Animated.spring(countScale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: NATIVE_DRIVER }).start();
  }, [reaction.count, countScale]);

  // The viewer's own reaction gets a soft bounce, so the tap feels answered.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!reaction.myReaction) return;
    Animated.sequence([
      Animated.spring(scale, { toValue: 1.32, friction: 4, tension: 200, useNativeDriver: NATIVE_DRIVER }),
      Animated.spring(scale, { toValue: 1, friction: 5, tension: 160, useNativeDriver: NATIVE_DRIVER }),
    ]).start();
  }, [reaction.myReaction, scale]);

  const chipColor = isDark ? "#22222A" : "#FFFFFF";

  // Web: a right click (or a long press on a touch screen, which fires
  // `contextmenu`) opens the reaction's own menu at the pointer. Stopping the
  // event keeps the message row from opening its options instead.
  // This lives on the wrapping view, not the touchable: the touchable's own
  // press handlers replace any `onContextMenu` passed to it, so a guard there
  // never ran and the row opened its message options anyway.
  const webMenuProps =
    Platform.OS === "web"
      ? ({
          onContextMenu: (event: any) => {
            event?.preventDefault?.();
            event?.stopPropagation?.();
            onInteract?.();
            onLongPress?.(reaction.emoji, {
              x: event?.clientX ?? 0,
              y: event?.clientY ?? 0,
            });
          },
        } as any)
      : {};

  // A long press reports the pointer, so the desktop menu can open beside it.
  const pressPoint = (event: any): ReactionMenuAnchor | null => {
    const native = event?.nativeEvent ?? event;
    const x = typeof native?.clientX === "number" ? native.clientX : native?.pageX;
    const y = typeof native?.clientY === "number" ? native.clientY : native?.pageY;
    return typeof x === "number" && typeof y === "number" ? { x, y } : null;
  };

  // A long press starts as a press-in, so warm the reactor lookup a beat early.
  // Quick taps cancel it and never hit the network.
  const prefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPrefetch = useCallback(() => {
    if (prefetchTimer.current) clearTimeout(prefetchTimer.current);
    prefetchTimer.current = null;
  }, []);
  const startPrefetch = useCallback(() => {
    // The gesture belongs to the reaction from the first touch, so the message
    // row can ignore any options trigger the same press produces.
    onInteract?.();
    cancelPrefetch();
    prefetchTimer.current = setTimeout(() => onPrefetch?.(reaction.emoji), 120);
  }, [onPrefetch, reaction.emoji, cancelPrefetch, onInteract]);
  useEffect(() => cancelPrefetch, [cancelPrefetch]);

  return (
    <Animated.View
      {...webMenuProps}
      style={{
        opacity,
        transform: [{ translateY: lift }, { scale }],
      }}
    >
      <TouchableOpacity
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${reaction.emoji} reaction${reaction.count > 1 ? `, ${reaction.count}` : ""}`}
        onPress={() => onPress?.(reaction.emoji)}
        onLongPress={(event: any) => onLongPress?.(reaction.emoji, pressPoint(event))}
        onPressIn={startPrefetch}
        onPressOut={cancelPrefetch}
        delayLongPress={350}
        style={[
          st.chip,
          {
            backgroundColor: chipColor,
            borderColor: reaction.myReaction ? accent : borderColor,
          },
        ]}
      >
        <Text style={st.emoji}>{reaction.emoji}</Text>
        {reaction.count > 1 && (
          <Animated.Text style={[st.count, { color: textColor, transform: [{ scale: countScale }] }]}>
            {reaction.count}
          </Animated.Text>
        )}
      </TouchableOpacity>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  overlay: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 3,
    marginTop: 4,
    zIndex: 4,
  },
  overlayMe: { alignSelf: "flex-end", marginRight: 1 },
  overlayOther: { alignSelf: "flex-start", marginLeft: 1 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 11,
    borderWidth: 1,
    ...Platform.select({
      web: { boxShadow: "0 1px 3px rgba(0,0,0,0.18)" } as any,
      default: { elevation: 3, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.18, shadowRadius: 3 },
    }),
  },
  emoji: { fontSize: 12, lineHeight: 16 },
  count: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  sheet: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 22, gap: 8 },
  sheetHeader: { flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 2 },
  sheetEmoji: { fontSize: 16, lineHeight: 20 },
  sheetTitle: { fontSize: 14, fontFamily: "Inter_700Bold" },
  sheetEmpty: { fontSize: 13, fontFamily: "Inter_400Regular", paddingVertical: 6 },
  list: { gap: 2 },
  reactorRow: { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: 3 },
  reactorName: { fontSize: 13, fontFamily: "Inter_500Medium", flex: 1 },
  skeletonAvatar: { width: 28, height: 28, borderRadius: 14, opacity: 0.5 },
  skeletonBar: { height: 10, borderRadius: 5, opacity: 0.5 },
});
