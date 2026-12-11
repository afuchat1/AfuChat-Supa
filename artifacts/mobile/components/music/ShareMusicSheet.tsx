import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useTheme } from "@/hooks/useTheme";
import { getLocalConversations, type LocalConversation } from "@/lib/storage/localConversations";
import type { AfuMusicTrack } from "@/modules/afumusic";

type Props = {
  track: AfuMusicTrack | null;
  onClose: () => void;
};

/**
 * Sharing surface for a track. It never asks for a caption: the song and its
 * own details are handed to the destination as a draft, so the text is written
 * where the user can still review it — the post composer or the chat composer.
 */
export function ShareMusicSheet({ track, onClose }: Props) {
  const { colors, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const [conversations, setConversations] = useState<LocalConversation[]>([]);

  useEffect(() => {
    if (!track) return;
    getLocalConversations()
      .then((rows) => setConversations(rows.filter((row) => !row.is_archived).slice(0, 12)))
      .catch(() => setConversations([]));
  }, [track]);

  const trackLine = useMemo(
    () => (track ? `🎵 ${track.title} — ${track.artist}` : ""),
    [track],
  );

  const openDraftPost = useCallback(() => {
    if (!track) return;
    onClose();
    router.push({
      pathname: "/create-post",
      params: {
        prefill: trackLine,
        musicTrackId: track.id,
        musicTitle: track.title,
        musicArtist: track.artist,
        ...(track.coverUrl ? { musicCover: track.coverUrl } : {}),
      },
    } as any);
  }, [onClose, track, trackLine]);

  const openDraftChat = useCallback((conversation: LocalConversation) => {
    if (!track) return;
    const isGroup = !!conversation.is_group || !!conversation.is_channel;
    onClose();
    router.push({
      pathname: "/chat/[id]",
      params: {
        id: conversation.id,
        otherName: isGroup ? "" : conversation.other_display_name || "",
        otherAvatar: isGroup ? "" : conversation.other_avatar || "",
        otherId: isGroup ? "" : conversation.other_id || conversation.id,
        otherHandle: isGroup ? "" : String((conversation as any).other_handle ?? ""),
        isGroup: isGroup ? "true" : "false",
        isChannel: conversation.is_channel ? "true" : "false",
        chatName: isGroup ? conversation.name || "" : "",
        chatAvatar: isGroup ? conversation.avatar_url || "" : "",
        draftMusic: JSON.stringify({
          id: track.id,
          title: track.title,
          artist: track.artist,
          coverUrl: track.coverUrl ?? null,
        }),
      },
    } as any);
  }, [onClose, track]);

  if (!track) return null;

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close share sheet" />
      <View style={[styles.sheet, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, 12) + 10 }]}>
        <View style={styles.handleRow}>
          <View style={[styles.handle, { backgroundColor: colors.border === "transparent" ? colors.backgroundTertiary : colors.border }]} />
          <Text style={[styles.heading, { color: colors.text }]}>Share this song</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
        </View>

        <View style={styles.trackRow}>
          <View style={[styles.art, { backgroundColor: track.coverColor || accent }]}>
            {track.coverUrl ? (
              <Image source={{ uri: track.coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" transition={120} />
            ) : (
              <Ionicons name="musical-notes" size={22} color={track.accentColor || "#FFFFFF"} />
            )}
          </View>
          <View style={styles.trackCopy}>
            <Text numberOfLines={1} style={[styles.trackTitle, { color: colors.text }]}>{track.title}</Text>
            <Text numberOfLines={1} style={[styles.trackArtist, { color: colors.textMuted }]}>{track.artist} · {track.genre}</Text>
          </View>
        </View>

        <Pressable
          onPress={openDraftPost}
          accessibilityRole="button"
          accessibilityLabel="Open this song as a draft post"
          style={({ pressed }) => [styles.primary, { backgroundColor: accent }, pressed && styles.pressed]}
        >
          <Ionicons name="newspaper-outline" size={17} color="#FFFFFF" />
          <Text style={styles.primaryText}>Share to feed</Text>
        </Pressable>
        <Text style={[styles.hint, { color: colors.textMuted }]}>Opens a draft post with this song attached.</Text>

        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Send in chat</Text>
        <ScrollView style={styles.chatList} keyboardShouldPersistTaps="handled">
          {conversations.length === 0 ? (
            <Text style={[styles.empty, { color: colors.textMuted }]}>No conversations yet.</Text>
          ) : conversations.map((conversation) => {
            const name = conversation.name || conversation.other_display_name || "Chat";
            const avatar = conversation.avatar_url || conversation.other_avatar;
            return (
              <Pressable
                key={conversation.id}
                onPress={() => openDraftChat(conversation)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${name} with this song as a draft`}
                style={({ pressed }) => [styles.chatRow, pressed && styles.pressed]}
              >
                <View style={[styles.chatAvatar, { backgroundColor: colors.inputBg }]}>
                  {avatar ? (
                    <Image source={{ uri: avatar }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : (
                    <Text style={[styles.chatInitial, { color: colors.textSecondary }]}>
                      {name.slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>
                <Text numberOfLines={1} style={[styles.chatName, { color: colors.text }]}>{name}</Text>
                <Ionicons name="chevron-forward" size={17} color={colors.textMuted} />
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 10,
    maxHeight: "82%",
  },
  handleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  handle: {
    position: "absolute",
    top: -4,
    left: "50%",
    marginLeft: -18,
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  heading: { fontSize: 16, fontWeight: "700" },
  trackRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  art: { width: 52, height: 52, borderRadius: 10, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  trackCopy: { flex: 1, minWidth: 0 },
  trackTitle: { fontSize: 15, fontWeight: "700" },
  trackArtist: { fontSize: 12.5, marginTop: 2 },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    paddingVertical: 13,
  },
  primaryText: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "700" },
  hint: { fontSize: 11.5, textAlign: "center", marginTop: 6 },
  pressed: { opacity: 0.85 },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.5, textTransform: "uppercase", marginTop: 18, marginBottom: 6 },
  chatList: { maxHeight: 220 },
  empty: { fontSize: 13, paddingVertical: 14 },
  chatRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 9 },
  chatAvatar: { width: 38, height: 38, borderRadius: 19, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  chatInitial: { fontSize: 15, fontWeight: "700" },
  chatName: { flex: 1, fontSize: 14, fontWeight: "600" },
});
