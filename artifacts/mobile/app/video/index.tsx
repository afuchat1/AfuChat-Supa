import { Redirect } from "expo-router";

/** Bare /video URL — video content lives in Shorts. */
export default function VideoIndex() {
  return <Redirect href="/(tabs)/shorts" />;
}
