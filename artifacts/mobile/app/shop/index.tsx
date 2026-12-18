import { Redirect } from "expo-router";

/** Bare /shop URL — open the marketplace instead of falling into [handle]. */
export default function ShopIndex() {
  return <Redirect href="/app/afumarket" />;
}
