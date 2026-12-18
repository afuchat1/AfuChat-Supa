/**
 * AfuFootball — native iOS-style football mini app.
 *
 * Screens live in `screens/`, shared rows in `components/`, the cache-backed
 * data layer in `data.ts`. This file only maps the app's section parameter to
 * a screen, keeping the import surface used by the app shell and the football
 * routes unchanged.
 */
import React from "react";
import { MatchdayScreen } from "./screens/MatchdayScreen";
import { LeaguesScreen } from "./screens/LeaguesScreen";
import { FollowingScreen } from "./screens/FollowingScreen";
import { MatchScreen } from "./screens/MatchScreen";
import { TeamScreen } from "./screens/TeamScreen";
import { LeagueScreen } from "./screens/LeagueScreen";
import { SearchScreen } from "./screens/SearchScreen";
import { SettingsScreen } from "./screens/SettingsScreen";

export type { FootballRecord } from "./data";

function resolveSection(section?: string) {
  if (section === "competitions" || section === "leagues") return "leagues";
  if (section === "followed" || section === "teams") return "following";
  if (section === "search") return "search";
  if (section === "settings") return "settings";
  return "matchday";
}

export function AfuFootballApp({ initialSection }: { initialSection?: string }) {
  const section = resolveSection(initialSection);
  if (section === "leagues") return <LeaguesScreen />;
  if (section === "following") return <FollowingScreen />;
  if (section === "search") return <SearchScreen embedded />;
  if (section === "settings") return <SettingsScreen embedded />;
  return <MatchdayScreen />;
}

export function FootballMatchScreen() {
  return <MatchScreen />;
}

export function FootballTeamScreen() {
  return <TeamScreen />;
}

export function FootballLeagueScreen() {
  return <LeagueScreen />;
}

export function FootballSearchScreen({ embedded = false }: { embedded?: boolean } = {}) {
  return <SearchScreen embedded={embedded} />;
}

export function FootballSettingsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  return <SettingsScreen embedded={embedded} />;
}
