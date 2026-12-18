import { Redirect } from "expo-router";

/** Bare /channel URL — channels live in Communities. */
export default function ChannelIndex() {
  return <Redirect href="/(tabs)/communities" />;
}
