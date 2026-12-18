import { Redirect } from "expo-router";

/** Bare /stories URL — the story rail lives on the feed, not in the viewer. */
export default function StoriesIndex() {
  return <Redirect href="/(tabs)/discover" />;
}
