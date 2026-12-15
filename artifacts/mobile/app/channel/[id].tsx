import React, { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { PublicChannelPostScreen } from "@/components/channel/PublicChannelPostScreen";
import { PublicChannelScreen } from "@/components/channel/PublicChannelScreen";

/**
 * Compatibility bridge for old channel links.
 *
 * Channels are now first-class chat conversations. The UUID is intentionally
 * shared by the channel and its chat row, so every entry point lands in the
 * same chat list / chat room experience.
 *
 * `/channel/<number>` is also the public link for a post in the channel whose
 * handle is literally "channel" — that segment is reserved by this route, so a
 * shared post link must open the public post view instead of the chat bridge.
 *
 * The sitemap lists every public channel at `/channel/<id>`, so a visitor
 * without an account gets the read-only public channel page there instead of
 * a sign-in redirect. Signed-in users keep landing in the chat.
 */
export default function ChannelRoute() {
  const params = useLocalSearchParams<Record<string, string>>();
  const { id } = params;
  const { user, loading } = useAuth();
  const isPostNumber = /^\d+$/.test(String(id ?? ""));

  useEffect(() => {
    if (isPostNumber) return;
    if (loading || !id) return;
    // A visitor without a session stays on the public channel page below.
    if (!user) return;

    // Channels use the same chat screen and cache-first hydration as every
    // other conversation. Forward the caller's route hints (name, avatar,
    // membership) so the header and Join/Mute action render on the first frame
    // without fetching channel metadata on this bridge route.
    router.replace({
      pathname: "/chat/[id]",
      params: { ...params, id, isChannel: "true", chatName: params.chatName || "Channel" },
    } as any);
  }, [id, isPostNumber, user?.id, loading, params]);

  if (isPostNumber) {
    return <PublicChannelPostScreen handle="channel" number={String(id)} />;
  }
  if (!loading && !user && id) {
    return <PublicChannelScreen channelId={String(id)} />;
  }
  return null;
}
