import { Redirect } from "expo-router";

/** Bare /article URL — articles are created and listed in Moments. */
export default function ArticleIndex() {
  return <Redirect href="/moments" />;
}
