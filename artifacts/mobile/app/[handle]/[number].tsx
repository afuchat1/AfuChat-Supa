/**
 * Public channel post link — /<channel-handle>/<number> (e.g. /afuchat/12399).
 *
 * A post copied from a public channel must open for anyone holding the link,
 * signed in or not, so the screen reads one message through the
 * get_public_channel_message RPC instead of the member-gated chat.
 */
import React from "react";
import { useLocalSearchParams } from "expo-router";
import { PublicChannelPostScreen } from "@/components/channel/PublicChannelPostScreen";

export default function ChannelPostRoute() {
  const { handle, number } = useLocalSearchParams<{ handle: string; number: string }>();
  return <PublicChannelPostScreen handle={String(handle ?? "")} number={String(number ?? "")} />;
}
