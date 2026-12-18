/**
 * Search — teams and competitions only (the provider plan serves those two).
 * Typing is debounced, so one request fires per settled query instead of one
 * per keystroke.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { safeRouter } from "@/lib/navUtils";
import { useFootballQuery, type FootballRecord } from "../data";
import { CompetitionRow, TeamRow } from "../components/rows";
import {
  Group,
  LargeTitle,
  Screen,
  SearchField,
  Segmented,
  Skeleton,
  StateCard,
} from "../components/primitives";
import { SessionExpiredCard } from "../components/SessionExpiredCard";
import { useFootballTheme } from "../theme";

const SCOPES = [
  { value: "all" as const, label: "All" },
  { value: "teams" as const, label: "Teams" },
  { value: "leagues" as const, label: "Leagues" },
];

function LoadingGroup() {
  return (
    <Group>
      {[0, 1, 2].map((row) => (
        <View
          key={row}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 56 }}
        >
          <Skeleton width={34} height={34} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width="56%" height={11} />
            <Skeleton width="30%" height={9} />
          </View>
        </View>
      ))}
    </Group>
  );
}

export function SearchScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const t = useFootballTheme();
  const params = useLocalSearchParams<{ q?: string }>();
  const initial = useMemo(() => {
    const value = Array.isArray(params.q) ? params.q[0] : params.q;
    return value ?? "";
  }, [params.q]);

  const [query, setQuery] = useState(initial);
  const [settled, setSettled] = useState(initial.trim());
  const [scope, setScope] = useState<"all" | "teams" | "leagues">("all");

  useEffect(() => {
    const timer = setTimeout(() => setSettled(query.trim()), 320);
    return () => clearTimeout(timer);
  }, [query]);

  const search = settled.length >= 2 ? settled : "";
  const teams = useFootballQuery<FootballRecord>(
    `football:search-teams:${search}`,
    "searchTeams",
    { search },
    !!search && scope !== "leagues",
  );
  const leagues = useFootballQuery<FootballRecord>(
    `football:search-leagues:${search}`,
    "searchCompetitions",
    { search },
    !!search && scope !== "teams",
  );

  const teamRows = teams.result?.response ?? [];
  const leagueRows = leagues.result?.response ?? [];
  const loading = !!search && (teams.loading || leagues.loading);
  const error = teams.error ?? leagues.error;
  const sessionExpired = teams.sessionExpired || leagues.sessionExpired;
  const nothingFound = !!search && !loading && !error && !teamRows.length && !leagueRows.length;

  const openTeam = useCallback((id: string) => {
    if (id) safeRouter.push(`/football/team/${id}`);
  }, []);
  const openLeague = useCallback((id: string) => {
    if (id) safeRouter.push(`/football/league/${id}`);
  }, []);

  const goBack = embedded
    ? () => router.setParams({ section: undefined })
    : () => safeRouter.back("/app/afufootball");

  return (
    <Screen>
      <LargeTitle title="Search" subtitle="Find teams and competitions" onBack={goBack} />
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder="Team or competition"
        autoFocus={!embedded}
      />
      <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}>
        <Segmented options={SCOPES} value={scope} onChange={setScope} />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 28 }}
        style={{ flex: 1 }}
      >
        {!search ? (
          <StateCard
            icon="search-outline"
            title="Search the football index"
            message="Type at least two letters to look up a club or a competition."
          />
        ) : null}

        {loading ? <LoadingGroup /> : null}

        {sessionExpired ? (
          <SessionExpiredCard />
        ) : error ? (
          <StateCard
            tone="error"
            icon="cloud-offline-outline"
            title="Search is unavailable"
            message={error}
            actionLabel="Try again"
            onAction={() => {
              void teams.refresh();
              void leagues.refresh();
            }}
          />
        ) : null}

        {nothingFound ? (
          <StateCard
            icon="alert-circle-outline"
            title="No matches"
            message={`Nothing found for “${search}”. Check the spelling or try another name.`}
          />
        ) : null}

        {teamRows.length ? (
          <Group title="Teams">
            {teamRows.map((row, index) => (
              <TeamRow
                key={String((row.team ?? row).id ?? index)}
                item={row}
                last={index === teamRows.length - 1}
                onOpen={openTeam}
              />
            ))}
          </Group>
        ) : null}

        {leagueRows.length ? (
          <Group title="Competitions">
            {leagueRows.map((row, index) => (
              <CompetitionRow
                key={String((row.league ?? row).id ?? index)}
                item={row}
                last={index === leagueRows.length - 1}
                onOpen={openLeague}
              />
            ))}
          </Group>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
