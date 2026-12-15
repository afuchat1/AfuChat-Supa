/**
 * Public channel page — the guest view behind /channel/<id>.
 *
 * The sitemap lists every public channel at that URL, so a visitor without an
 * account (and a crawler) has to get the real page instead of a sign-in
 * redirect. The channel row is anon-readable through the channels RLS policy;
 * recent posts come from the get_public_channel_page RPC, which only answers
 * for channels explicitly marked public. Reading is all a guest can do — the
 * call to action hands them to sign-in and back to this channel.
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
import { useLanguage } from "@/context/LanguageContext";
import { Avatar } from "@/components/ui/Avatar";
import Image from "@/components/ui/OptimizedImage";
import { RichText } from "@/components/ui/RichText";
import { GlassBackButton } from "@/components/ui/GlassBackButton";
import { loginRouteWithNext } from "@/lib/authRedirectTarget";

type PublicChannel = {
  id: string;
  name: string | null;
  handle: string | null;
  description: string | null;
  avatar_url: string | null;
  is_verified: boolean | null;
  subscriber_count: number | null;
};

type PublicChannelMessage = {
  id: string;
  content: string | null;
  sent_at: string;
  public_number: number | null;
  attachment_url: string | null;
  attachment_type: string | null;
  attachment_name: string | null;
  audio_url: string | null;
  author: {
    id: string;
    display_name: string | null;
    handle: string | null;
    avatar_url: string | null;
    is_verified: boolean | null;
  } | null;
};

type PublicChannelPage = {
  channel: PublicChannel;
  messages: PublicChannelMessage[];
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

export function PublicChannelScreen({ channelId }: { channelId: string }) {
  const { colors, accent } = useTheme();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<PublicChannelPage | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const id = String(channelId ?? "").trim();
      if (!id) {
        if (active) setLoading(false);
        return;
      }
      setLoading(true);
      const { data, error } = await supabase.rpc("get_public_channel_page", {
        p_channel_id: id,
        p_limit: 20,
      });
      if (!active) return;
      if (error) {
        if (__DEV__) console.warn("[PublicChannel] page unavailable", error.message);
        setPage(null);
      } else {
        const result = (data ?? null) as PublicChannelPage | null;
        setPage(result?.channel ? result : null);
      }
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [channelId]);

  const channel = page?.channel ?? null;
  const messages = page?.messages ?? [];
  const title = channel?.name || channel?.handle || t("channel.public_label");
  const openSignIn = () => {
    router.push(loginRouteWithNext(`/channel/${channelId}`) as any);
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 4, borderBottomColor: colors.border }]}>
        <GlassBackButton onPress={() => router.back()} icon="chevron-back" style={styles.backBtn} />
        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={accent} />
          </View>
        ) : !channel ? (
          <View style={styles.center}>
            <Ionicons name="megaphone-outline" size={42} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {t("channel.unavailable_title")}
            </Text>
            <Text style={[styles.emptySub, { color: colors.textMuted }]}>
              {t("channel.unavailable_body")}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.channelHead}>
              <Avatar uri={channel.avatar_url} name={title} size={72} square />
              <View style={styles.channelHeadText}>
                <View style={styles.channelNameRow}>
                  <Text style={[styles.channelName, { color: colors.text }]} numberOfLines={1}>
                    {title}
                  </Text>
                  {!!channel.is_verified && (
                    <Ionicons name="checkmark-circle" size={16} color={accent} />
                  )}
                </View>
                {!!channel.handle && (
                  <Text style={[styles.channelHandle, { color: colors.textMuted }]} numberOfLines={1}>
                    @{channel.handle}
                  </Text>
                )}
                <Text style={[styles.channelLabel, { color: accent }]}>
                  {t("channel.public_label")}
                </Text>
              </View>
            </View>

            {!!channel.description && (
              <Text style={[styles.channelDescription, { color: colors.textSecondary }]}>
                {channel.description}
              </Text>
            )}

            {messages.map((message) => {
              const attachmentUrl = message.attachment_url;
              const isImage = !!attachmentUrl && ["image", "gif", "sticker"].includes(String(message.attachment_type));
              const isVideo = !!attachmentUrl && String(message.attachment_type) === "video";
              return (
                <View
                  key={message.id}
                  style={[styles.postCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  <View style={styles.authorRow}>
                    <Avatar
                      uri={message.author?.avatar_url}
                      name={message.author?.display_name || message.author?.handle || title}
                      size={36}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={styles.authorNameRow}>
                        <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
                          {message.author?.display_name || message.author?.handle || title}
                        </Text>
                        {!!message.author?.is_verified && (
                          <Ionicons name="checkmark-circle" size={13} color={accent} />
                        )}
                      </View>
                      <Text style={[styles.authorMeta, { color: colors.textMuted }]} numberOfLines={1}>
                        {formatSentAt(message.sent_at)}
                      </Text>
                    </View>
                  </View>

                  {!!message.content && (
                    <RichText
                      style={[styles.content, { color: colors.text }]}
                      linkColor={accent}
                      mentionDisplay="name"
                    >
                      {message.content}
                    </RichText>
                  )}

                  {isImage && (
                    <Image source={{ uri: attachmentUrl as string }} style={styles.media} contentFit="cover" />
                  )}

                  {isVideo && (
                    <TouchableOpacity
                      style={[styles.mediaNote, { borderColor: colors.border }]}
                      onPress={openSignIn}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="play-circle" size={22} color={accent} />
                      <Text style={[styles.mediaNoteText, { color: colors.textMuted }]} numberOfLines={1}>
                        {t("channel.video_placeholder")}
                      </Text>
                    </TouchableOpacity>
                  )}

                  {!!message.audio_url && (
                    <View style={[styles.mediaNote, { borderColor: colors.border }]}>
                      <Ionicons name="mic" size={18} color={accent} />
                      <Text style={[styles.mediaNoteText, { color: colors.textMuted }]} numberOfLines={1}>
                        {message.attachment_name || "Audio"}
                      </Text>
                    </View>
                  )}
                </View>
              );
            })}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: accent }]}
              onPress={openSignIn}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryBtnText}>{t("channel.sign_in_cta")}</Text>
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
  channelHead: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingTop: 18 },
  channelHeadText: { flex: 1, minWidth: 0, gap: 3 },
  channelNameRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  channelName: { fontSize: 18, fontFamily: "Inter_700Bold", flexShrink: 1 },
  channelHandle: { fontSize: 12.5, fontFamily: "Inter_400Regular" },
  channelLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 0.3, textTransform: "uppercase" },
  channelDescription: {
    fontSize: 13.5,
    fontFamily: "Inter_400Regular",
    lineHeight: 20,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  postCard: {
    marginHorizontal: 12,
    marginTop: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  authorNameRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  authorName: { fontSize: 14, fontFamily: "Inter_700Bold", flexShrink: 1 },
  authorMeta: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  content: { fontSize: 16, lineHeight: 24, fontFamily: "Inter_400Regular" },
  media: { width: "100%", aspectRatio: 4 / 3, borderRadius: 12 },
  mediaNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    padding: 10,
  },
  mediaNoteText: { flex: 1, fontSize: 13, fontFamily: "Inter_500Medium" },
  primaryBtn: { marginHorizontal: 16, marginTop: 20, borderRadius: 24, paddingVertical: 13, alignItems: "center" },
  primaryBtnText: { color: "#FFFFFF", fontSize: 14, fontFamily: "Inter_600SemiBold" },
});
