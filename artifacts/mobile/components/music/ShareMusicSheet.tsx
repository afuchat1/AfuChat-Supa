import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { OptimizedImage as Image } from "@/components/ui/OptimizedImage";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/hooks/useTheme";
import { showAlert, showToast } from "@/lib/alert";
import { supabase } from "@/lib/supabase";
import { notifyChatRecipients } from "@/lib/pushNotifications";
import { createLocalMessageId } from "@/lib/storage/messageIds";
import { getLocalConversations, type LocalConversation } from "@/lib/storage/localConversations";
import type { AfuMusicTrack } from "@/modules/afumusic";

type Props = {
  track: AfuMusicTrack | null;
  onClose: () => void;
};

/**
 * Sharing surface for a track: one caption, then either a feed post or a direct
 * send into any recent conversation. Both paths store the track id so the
 * receiver sees a playable music card, never a dead link.
 */
export function ShareMusicSheet({ track, onClose }: Props) {
  const { colors, accent } = useTheme();
  const insets = useSafeAreaInsets();
  const [caption, setCaption] = useState("");
  const [conversations, setConversations] = useState<LocalConversation[]>([]);
  const [posting, setPosting] = useState(false);
  const [sendingTo, setSendingTo] = useState<string | null>(null);

  useEffect(() => {
    if (!track) return;
    setCaption("");
    setSendingTo(null);
    setPosting(false);
    getLocalConversations()
      .then((rows) => setConversations(rows.filter((row) => !row.is_archived).slice(0, 12)))
      .catch(() => setConversations([]));
  }, [track]);

  const messageBody = useMemo(
    () => caption.trim() || (track ? `🎵 ${track.title} — ${track.artist}` : ""),
    [caption, track],
  );

  const shareToFeed = useCallback(async () => {
    if (!track || posting) return;
    setPosting(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in to share.");
      const { error } = await supabase.from("posts").insert({
        author_id: auth.user.id,
        content: messageBody,
        post_type: "music",
        music_track_id: track.id,
        image_url: track.coverUrl ?? null,
        visibility: "public",
      });
      if (error) throw error;
      showToast("Shared to your feed");
      onClose();
    } catch (error) {
      showAlert("Could not share to feed", error);
    } finally {
      setPosting(false);
    }
  }, [messageBody, onClose, posting, track]);

  const sendToChat = useCallback(async (conversation: LocalConversation) => {
    if (!track || sendingTo) return;
    setSendingTo(conversation.id);
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in to share.");
      const messageId = createLocalMessageId();
      const { error } = await supabase.from("messages").insert({
        id: messageId,
        chat_id: conversation.id,
        sender_id: auth.user.id,
        encrypted_content: messageBody,
        attachment_type: "music",
        attachment_url: track.coverUrl ?? null,
        music_track_id: track.id,
      });
      if (error) throw error;

      const { data: members } = await supabase
        .from("chat_members")
        .select("user_id")
        .eq("chat_id", conversation.id);
      const { data: profile } = await supabase
        .from("profiles")
        .select("display_name, avatar_url")
        .eq("id", auth.user.id)
        .maybeSingle();
      void notifyChatRecipients({
        recipientIds: (members ?? []).map((member: any) => member.user_id),
        senderName: profile?.display_name ?? "Someone",
        senderAvatarUrl: profile?.avatar_url ?? null,
        body: messageBody,
        chatId: conversation.id,
        messageId,
        senderId: auth.user.id,
        attachmentType: "music",
      });

      showToast(`Sent to ${conversation.name || conversation.other_display_name || "chat"}`);
      onClose();
    } catch (error) {
      showAlert("Could not send the song", error);
    } finally {
      setSendingTo(null);
    }
  }, [messageBody, onClose, sendingTo, track]);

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

        <TextInput
          value={caption}
          onChangeText={setCaption}
          placeholder="Add a caption…"
          placeholderTextColor={colors.textMuted}
          multiline
          maxLength={280}
          style={[styles.caption, { color: colors.text, backgroundColor: colors.inputBg }]}
        />

        <Pressable
          onPress={shareToFeed}
          disabled={posting}
          accessibilityRole="button"
          accessibilityLabel="Share song to feed"
          style={({ pressed }) => [styles.primary, { backgroundColor: accent }, (pressed || posting) && styles.pressed]}
        >
          {posting ? <ActivityIndicator size="small" color="#FFFFFF" /> : (
            <>
              <Ionicons name="newspaper-outline" size={17} color="#FFFFFF" />
              <Text style={styles.primaryText}>Share to feed</Text>
            </>
          )}
        </Pressable>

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
                onPress={() => void sendToChat(conversation)}
                disabled={!!sendingTo}
                accessibilityRole="button"
                accessibilityLabel={`Send song to ${name}`}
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
                {sendingTo === conversation.id ? (
                  <ActivityIndicator size="small" color={accent} />
                ) : (
                  <Ionicons name="paper-plane-outline" size={17} color={colors.textMuted} />
                )}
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
  trackRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  art: { width: 52, height: 52, borderRadius: 10, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  trackCopy: { flex: 1, minWidth: 0 },
  trackTitle: { fontSize: 15, fontWeight: "700" },
  trackArtist: { fontSize: 12.5, marginTop: 2 },
  caption: {
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingTop: Platform.OS === "ios" ? 12 : 10,
    paddingBottom: 10,
    fontSize: 14,
    minHeight: 66,
    textAlignVertical: "top",
    marginBottom: 12,
  },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    paddingVertical: 13,
  },
  primaryText: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "700" },
  pressed: { opacity: 0.85 },
  sectionLabel: { fontSize: 11, fontWeight: "700", letterSpacing: 0.5, textTransform: "uppercase", marginTop: 18, marginBottom: 6 },
  chatList: { maxHeight: 220 },
  empty: { fontSize: 13, paddingVertical: 14 },
  chatRow: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 9 },
  chatAvatar: { width: 38, height: 38, borderRadius: 19, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  chatInitial: { fontSize: 15, fontWeight: "700" },
  chatName: { flex: 1, fontSize: 14, fontWeight: "600" },
});
