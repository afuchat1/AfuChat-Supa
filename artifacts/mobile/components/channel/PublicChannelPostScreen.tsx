/**
 * Public channel post view — the screen behind /<channel-handle>/<number>.
 *
 * A post copied from a public channel must open for anyone holding the link,
 * signed in or not, so this reads the single message through the
 * get_public_channel_message RPC (public channels only) instead of the
 * member-gated chat screen.
 */
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/hooks/useTheme";
import { Avatar } from "@/components/ui/Avatar";
import Image from "@/components/ui/OptimizedImage";
import { RichText } from "@/components/ui/RichText";
import { GlassBackButton } from "@/components/ui/GlassBackButton";

type PublicChannelPost = {
  channel: {
    id: string;
    name: string | null;
    handle: string | null;
    avatar_url: string | null;
    description: string | null;
  };
  message: {
    id: string;
    content: string | null;
    sent_at: string;
    public_number: number;
    attachment_url: string | null;
    attachment_type: string | null;
    attachment_name: string | null;
    audio_url: string | null;
  };
  author: {
    id: string;
    display_name: string | null;
    handle: string | null;
    avatar_url: string | null;
    is_verified: boolean | null;
  } | null;
};

function formatSentAt(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PublicChannelPostScreen({ handle: rawHandle, number }: { handle: string; number: string }) {
  const handle = String(rawHandle ?? "").replace(/^@/, "").trim();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [post, setPost] = useState<PublicChannelPost | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const numeric = Number(String(number ?? "").trim());
    if (!handle || !Number.isFinite(numeric) || numeric <= 0) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void (async () => {
      try {
        const { data } = await supabase.rpc("get_public_channel_message", {
          p_handle: handle,
          p_number: numeric,
        });
        if (!active) return;
        setPost((data as PublicChannelPost | null) ?? null);
      } catch {
        if (!active) return;
        setPost(null);
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [handle, number]);

  const openChannel = () => router.push(`/@${handle}` as any);
  const openAuthor = () => {
    if (post?.author?.handle) router.push(`/@${post.author.handle}` as any);
  };

  const content = post?.message?.content ?? "";
  const attachmentUrl = post?.message?.attachment_url ?? "";
  const attachmentType = post?.message?.attachment_type ?? "";
  const isImage = !!attachmentUrl && ["image", "gif", "sticker"].includes(attachmentType);
  const isVideo = !!attachmentUrl && attachmentType === "video";
  const isAudio = !!post?.message?.audio_url;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 4, borderBottomColor: colors.border }]}>
        <GlassBackButton onPress={() => router.back()} icon="chevron-back" style={styles.backBtn} />
        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {post?.channel?.name || (handle ? `@${handle}` : "Post")}
        </Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.accent} />
          </View>
        ) : !post ? (
          <View style={styles.center}>
            <Ionicons name="link-outline" size={42} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>This post isn't available</Text>
            <Text style={[styles.emptySub, { color: colors.textMuted }]}>
              The link may be private or removed. Public channel posts stay reachable to anyone with the link.
            </Text>
            {!!handle && (
              <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: colors.accent }]} onPress={openChannel} activeOpacity={0.85}>
                <Text style={styles.primaryBtnText}>Open @{handle}</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <>
            {/* Channel header */}
            <TouchableOpacity style={styles.channelRow} onPress={openChannel} activeOpacity={0.8}>
              <Avatar uri={post.channel.avatar_url} name={post.channel.name || handle} size={46} square />
              <View style={{ flex: 1 }}>
                <Text style={[styles.channelName, { color: colors.text }]} numberOfLines={1}>
                  {post.channel.name || `@${handle}`}
                </Text>
                <Text style={[styles.channelHandle, { color: colors.textMuted }]} numberOfLines={1}>
                  @{post.channel.handle || handle}
                  {post.channel.description ? ` · ${post.channel.description}` : ""}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </TouchableOpacity>

            {/* Post */}
            <View style={[styles.postCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              {!!post.author && (
                <TouchableOpacity style={styles.authorRow} onPress={openAuthor} activeOpacity={0.8} disabled={!post.author.handle}>
                  <Avatar uri={post.author.avatar_url} name={post.author.display_name || post.author.handle || "AfuChat"} size={38} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
                        {post.author.display_name || post.author.handle || "AfuChat"}
                      </Text>
                      {!!post.author.is_verified && (
                        <Ionicons name="checkmark-circle" size={14} color={colors.accent} />
                      )}
                    </View>
                    <Text style={[styles.authorMeta, { color: colors.textMuted }]} numberOfLines={1}>
                      @{post.author.handle || handle} · {formatSentAt(post.message.sent_at)}
                    </Text>
                  </View>
                </TouchableOpacity>
              )}

              {!!content && (
                <RichText style={[styles.content, { color: colors.text }]} linkColor={colors.accent} mentionDisplay="name">
                  {content}
                </RichText>
              )}

              {isImage && (
                <Image source={{ uri: attachmentUrl }} style={styles.media} contentFit="cover" />
              )}
              {isVideo && (
                <TouchableOpacity style={[styles.mediaPlaceholder, { borderColor: colors.border }]} onPress={openChannel} activeOpacity={0.8}>
                  <Ionicons name="play-circle" size={44} color={colors.accent} />
                  <Text style={[styles.mediaLabel, { color: colors.textMuted }]}>Watch in the channel</Text>
                </TouchableOpacity>
              )}
              {isAudio && (
                <View style={[styles.mediaPlaceholder, { borderColor: colors.border }]}>
                  <Ionicons name="mic" size={32} color={colors.accent} />
                  <Text style={[styles.mediaLabel, { color: colors.textMuted }]}>Voice message — open the channel to listen</Text>
                </View>
              )}
              {!!attachmentUrl && !isImage && !isVideo && (
                <View style={[styles.fileRow, { borderColor: colors.border }]}>
                  <Ionicons name="document-outline" size={20} color={colors.textMuted} />
                  <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>
                    {post.message.attachment_name || "Attachment"}
                  </Text>
                </View>
              )}

              <Text style={[styles.postNumber, { color: colors.textMuted }]}>#{post.message.public_number}</Text>
            </View>

            <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: colors.accent }]} onPress={openChannel} activeOpacity={0.85}>
              <Text style={styles.primaryBtnText}>Open in AfuChat</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 6,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 40, height: 40 },
  headerTitle: { flex: 1, fontSize: 16, fontFamily: "Inter_700Bold", marginRight: 10 },
  center: { paddingHorizontal: 28, paddingTop: 80, alignItems: "center", gap: 10 },
  emptyTitle: { fontSize: 17, fontFamily: "Inter_700Bold", textAlign: "center" },
  emptySub: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 19 },
  channelRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  channelName: { fontSize: 15, fontFamily: "Inter_700Bold" },
  channelHandle: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  postCard: { marginHorizontal: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 12 },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  authorName: { fontSize: 14, fontFamily: "Inter_700Bold", flexShrink: 1 },
  authorMeta: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  content: { fontSize: 16, lineHeight: 24, fontFamily: "Inter_400Regular" },
  media: { width: "100%", aspectRatio: 4 / 3, borderRadius: 12 },
  mediaPlaceholder: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingVertical: 26, alignItems: "center", gap: 8 },
  mediaLabel: { fontSize: 12, fontFamily: "Inter_500Medium" },
  fileRow: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 10 },
  fileName: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium" },
  postNumber: { fontSize: 11, fontFamily: "Inter_500Medium", alignSelf: "flex-end" },
  primaryBtn: { marginHorizontal: 16, marginTop: 18, borderRadius: 24, paddingVertical: 13, alignItems: "center" },
  primaryBtnText: { color: "#fff", fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
