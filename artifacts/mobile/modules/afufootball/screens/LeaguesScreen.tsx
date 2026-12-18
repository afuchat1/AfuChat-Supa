/**
 * Leagues — every competition the provider serves, grouped by country.
 * Filtering happens locally on the cached list, so typing never hits the
 * network.
 */
import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Platform, RefreshControl, Text, View } from "react-native";
import { safeRouter } from "@/lib/navUtils";
import { COMPETITIONS_KEY, useFootballQuery, type FootballRecord } from "../data";
import { useListScrollMemory } from "../scrollMemory";
import { CompetitionRow } from "../components/rows";
import { SessionExpiredCard } from "../components/SessionExpiredCard";
import {
  Group,
  LargeTitle,
  Screen,
  SearchField,
  Skeleton,
  StateCard,
} from "../components/primitives";
import { typography as ty, useFootballTheme } from "../theme";

type LeagueGroup = { key: string; title: string; items: FootballRecord[] };

export function LeaguesScreen() {
  const t = useFootballTheme();
  const competitions = useFootballQuery<FootballRecord>(COMPETITIONS_KEY, "competitions");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const scroll = useListScrollMemory("afufootball:leagues");

  const groups = useMemo<LeagueGroup[]>(() => {
    const needle = query.trim().toLowerCase();
    const rows = (competitions.result?.response ?? []).filter((row) => {
      if (!needle) return true;
      const league = row.league ?? row;
      const haystack = `${league.name ?? ""} ${row.country?.name ?? league.country ?? ""}`.toLowerCase();
      return haystack.includes(needle);
    });

    const byCountry = new Map<string, LeagueGroup>();
    for (const row of rows) {
      const league = row.league ?? row;
      const title = row.country?.name ?? league.country ?? "Other competitions";
      const existing = byCountry.get(title);
      if (existing) existing.items.push(row);
      else byCountry.set(title, { key: title, title, items: [row] });
    }
    return [...byCountry.values()];
  }, [competitions.result, query]);

  const openLeague = useCallback((id: string) => {
    if (id) safeRouter.push(`/football/league/${id}`);
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await competitions.refresh();
    setRefreshing(false);
  }, [competitions.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const renderItem = useCallback(
    ({ item }: { item: LeagueGroup }) => (
      <Group title={item.title}>
        {item.items.map((row, index) => (
          <CompetitionRow
            key={String((row.league ?? row).id ?? `${item.key}-${index}`)}
            item={row}
            last={index === item.items.length - 1}
            onOpen={openLeague}
          />
        ))}
      </Group>
    ),
    [openLeague],
  );

  const empty = competitions.loading ? (
    <Group>
      {[0, 1, 2, 3, 4].map((row) => (
        <View
          key={row}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 56 }}
        >
          <Skeleton width={34} height={34} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width="62%" height={11} />
            <Skeleton width="34%" height={9} />
          </View>
        </View>
      ))}
    </Group>
  ) : competitions.sessionExpired ? (
    <SessionExpiredCard />
  ) : competitions.error ? (
    <StateCard
      tone="error"
      icon="cloud-offline-outline"
      title="Couldn't load competitions"
      message={competitions.error}
      actionLabel="Try again"
      onAction={competitions.refresh}
    />
  ) : (
    <StateCard
      icon="trophy-outline"
      title={query ? "No matching competition" : "No competitions available"}
      message={query ? "Try a different name or country." : "Competitions appear once the provider returns them."}
    />
  );

  return (
    <Screen>
      <LargeTitle
        title="Leagues"
        subtitle="Competitions from the football provider"
        onBack={() => safeRouter.back("/apps")}
      />
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder="Search competitions"
      />
      <FlatList
        ref={scroll.listRef}
        onScroll={scroll.onScroll}
        onScrollBeginDrag={scroll.onScrollBeginDrag}
        onContentSizeChange={scroll.onContentSizeChange}
        scrollEventThrottle={32}
        data={groups}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.tertiary} />
        }
        initialNumToRender={6}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS !== "web"}
        style={{ flex: 1 }}
      />
    </Screen>
  );
}
