import { Redirect } from "expo-router";

/** Bare /post URL — post detail needs an id, so show the feed. */
export default function PostIndex() {
  return <Redirect href="/(tabs)/discover" />;
}
