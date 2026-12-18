import { Redirect } from "expo-router";

/** Bare /group URL — groups live in Communities. */
export default function GroupIndex() {
  return <Redirect href="/(tabs)/communities" />;
}
