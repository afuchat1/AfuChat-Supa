import { Redirect } from "expo-router";

/** Bare /call URL — call history lives in Chats. */
export default function CallIndex() {
  return <Redirect href="/(tabs)/chats" />;
}
