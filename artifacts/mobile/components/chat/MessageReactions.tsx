import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTheme } from "@/hooks/useTheme";
import { supabase } from "@/lib/supabase";
import { Avatar } from "@/components/ui/Avatar";
import UserName from "@/components/ui/UserName";
import SwipeableBottomSheet from "@/components/SwipeableBottomSheet";

const NATIVE_DRIVER = Platform.OS !== "web";

export type ChatReaction = { emoji: string; count: number; myReaction: boolean };

type Reactor = { id: string; name: string; avatar: string | null };

type Props = {
  reactions: ChatReaction[];
  isMe: boolean;
  /** Message the reactions belong to — used to list who reacted. */
  messageId?: string;
  currentUserId?: string;
  /** Group/channel admins see every reactor; everyone else only their own. */
  isChatAdmin?: boolean;
  onReactionPress?: (emoji: string) => void;
};

/**
 * Reactions sit in their own row directly under the bubble, aligned to the
 * message's side. Keeping them out of the bubble means they can never cover
 * the timestamp or the read receipt, and giving them their own row means they
 * can never collide with the next message either.
 */
export default function MessageReactions({ reactions, isMe, messageId, currentUserId, isChatAdmin, onReactionPress }: Props) {
  const { colors, isDark } = useTheme();
  // Reactions already on screen when the message appears are shown at rest —
  // only a reaction that arrives afterwards animates in, so scrolling through
  // history never makes every bubble sparkle.
  const seenEmojis = useRef<Set<string> | null>(null);
  const isFirstRender = seenEmojis.current === null;
  if (seenEmojis.current === null) seenEmojis.current = new Set();

  const [reactorEmoji, setReactorEmoji] = useState<string | null>(null);
  const [reactors, setReactors] = useState<Reactor[]>([]);
  const [loadingReactors, setLoadingReactors] = useState(false);

  const openReactors = useCallback(async (emoji: string) => {
    if (!messageId) return;
    setReactorEmoji(emoji);
    setReactors([]);
    setLoadingReactors(true);
    const { data } = await supabase
      .from("message_reactions")
      .select("user_id, profiles(id, display_name, avatar_url)")
      .eq("message_id", messageId)
      .eq("reaction", emoji);
    // Admins see everyone who reacted; everyone else only sees their own.
    const rows = ((data || []) as any[])
      .filter((row) => isChatAdmin || row.user_id === currentUserId)
      .map((row) => ({
        id: row.user_id,
        name: row.profiles?.display_name ?? "AfuChat user",
        avatar: row.profiles?.avatar_url ?? null,
      }));
    setReactors(rows);
    setLoadingReactors(false);
  }, [messageId, isChatAdmin, currentUserId]);

  if (!reactions || reactions.length === 0) return null;

  // Ranked by how many people used each reaction — the most used always leads.
  const ordered = [...reactions].sort((a, b) => b.count - a.count);

  return (
    <>
      <View pointerEvents="box-none" style={[st.overlay, isMe ? st.overlayMe : st.overlayOther]}>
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
            />
          );
        })}
      </View>
      {reactorEmoji && (
        <SwipeableBottomSheet
          visible
          onClose={() => setReactorEmoji(null)}
          maxHeight="60%"
          backgroundColor={colors.surface}
        >
          <View style={st.sheet}>
            <Text style={[st.sheetTitle, { color: colors.text }]}>{reactorEmoji}  Reactions</Text>
            {loadingReactors ? (
              <ActivityIndicator color={colors.accent} style={st.sheetSpinner} />
            ) : reactors.length === 0 ? (
              <Text style={[st.sheetEmpty, { color: colors.textMuted }]}>
                {isChatAdmin ? "No one has reacted with this yet." : "Only admins can see who reacted."}
              </Text>
            ) : (
              reactors.map((reactor) => (
                <View key={reactor.id} style={st.reactorRow}>
                  <Avatar uri={reactor.avatar} name={reactor.name} size={32} userId={reactor.id} />
                  <UserName
                    userId={reactor.id}
                    name={reactor.name}
                    numberOfLines={1}
                    style={[st.reactorName, { color: colors.text }]}
                  />
                </View>
              ))
            )}
          </View>
        </SwipeableBottomSheet>
      )}
    </>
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
}: {
  reaction: ChatReaction;
  animateIn: boolean;
  isDark: boolean;
  accent: string;
  textColor: string;
  borderColor: string;
  onPress?: (emoji: string) => void;
  onLongPress?: (emoji: string) => void;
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

  return (
    <Animated.View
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
        onLongPress={() => onLongPress?.(reaction.emoji)}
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
  sheet: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 28, gap: 12 },
  sheetTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  sheetSpinner: { marginVertical: 18 },
  sheetEmpty: { fontSize: 13, fontFamily: "Inter_400Regular", paddingVertical: 8 },
  reactorRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  reactorName: { fontSize: 14, fontFamily: "Inter_500Medium", flex: 1 },
});
