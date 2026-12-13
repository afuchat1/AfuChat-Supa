/**
 * Chats screen — lives at the /chats URL.
 *
 * The root index (/) is now the landing page; this file owns the
 * chat-list route so it gets a clean URL and the desktop shell can
 * wrap it properly with the sidebar + split panel.
 */
import React from "react";
import { Platform, useWindowDimensions } from "react-native";
import { ChatsScreen } from "./index";
import ChatsWelcomePane from "@/components/chat/ChatsWelcomePane";
import { DESKTOP_SHELL_BREAKPOINT } from "@/components/web/DesktopShell";

export { ChatsListPanel } from "./index";

export default function ChatsRoute() {
  const { width } = useWindowDimensions();

  // On desktop the shell keeps a single chats list mounted beside the route,
  // so this route only supplies the empty pane. That way opening a chat swaps
  // the conversation pane without remounting or refetching the list.
  if (Platform.OS === "web" && width >= DESKTOP_SHELL_BREAKPOINT) {
    return <ChatsWelcomePane />;
  }

  return <ChatsScreen />;
}
