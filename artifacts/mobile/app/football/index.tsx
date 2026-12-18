import { Redirect } from "expo-router";

/** Bare /football URL — open AfuFootball instead of falling into [handle]. */
export default function FootballIndex() {
  return <Redirect href="/app/afufootball" />;
}
