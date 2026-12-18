import { Redirect } from "expo-router";

/** Bare /chat URL — open the chats tab instead of falling into [handle]. */
export default function ChatIndex() {
  return <Redirect href="/(tabs)/chats" />;
}
