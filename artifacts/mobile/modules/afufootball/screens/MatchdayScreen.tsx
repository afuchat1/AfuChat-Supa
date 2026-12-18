/**
 * Matchday — the football home screen.
 *
 * One native list: live matches pinned first, then the selected day's fixtures
 * grouped by competition. A date strip replaces the old carousels, quick-action
 * tiles and hero image, so the screen renders from cache in one frame.
 */
import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { router } from "expo-router";
import { selectionAsync } from "@/lib/haptics";
import { safeRouter } from "@/lib/navUtils";
import {
  addDays,
  dayNumber,
  fixtureRows,
  groupFixtures,
  isLive,
  localDateKey,
  localTimeZone,
  longDateLabel,
  useFootballQuery,
  weekdayLabel,
  type FootballRecord,
} from "../data";
import { useListScrollMemory } from "../scrollMemory";
import { FixtureRow } from "../components/rows";
import { SessionExpiredCard } from "../components/SessionExpiredCard";
import {
  Group,
  IconButton,
  LargeTitle,
  Screen,
  Skeleton,
  StateCard,
} from "../components/primitives";
import { typography as ty, useFootballTheme } from "../theme";

const DAY_OFFSETS = [-1, 0, 1, 2, 3, 4, 5];

function DateStrip({
  today,
  selectedOffset,
  onSelect,
}: {
  today: Date;
  selectedOffset: number;
  onSelect: (offset: number) => void;
}) {
  const t = useFootballTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // The web scroll container defaults to flexGrow: 1, which stretched the
      // day cards down the whole screen and pushed the fixtures list away.
      style={{ flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{
        paddingHorizontal: 20,
        gap: 8,
        paddingBottom: 14,
        alignItems: "center",
      }}
    >
      {DAY_OFFSETS.map((offset) => {
        const date = addDays(today, offset);
        const selected = offset === selectedOffset;
        return (
          <Pressable
            key={offset}
            onPress={() => {
              void selectionAsync();
              onSelect(offset);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${offset === 0 ? "Today" : weekdayLabel(date)} ${date.getDate()}`}
            style={({ pressed }) => ({
              width: 54,
              paddingVertical: 8,
              borderRadius: 12,
              alignItems: "center",
              backgroundColor: selected ? t.accent : t.card,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Text
              style={[
                ty.caption,
                { color: selected ? "rgba(255,255,255,0.82)" : t.tertiary },
              ]}
            >
              {offset === 0 ? "Today" : weekdayLabel(date)}
            </Text>
            <Text style={[ty.headline, { color: selected ? "#FFFFFF" : t.label, marginTop: 1 }]}>
              {dayNumber(date)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function LoadingRows() {
  return (
    <Group>
      {[0, 1, 2, 3].map((row) => (
        <View
          key={row}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingHorizontal: 14,
            minHeight: 56,
          }}
        >
          <Skeleton width={38} height={10} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width="70%" height={11} />
            <Skeleton width="52%" height={11} />
          </View>
        </View>
      ))}
    </Group>
  );
}

export function MatchdayScreen() {
  const t = useFootballTheme();
  const [today] = useState(() => new Date());
  const [dayOffset, setDayOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const scroll = useListScrollMemory("afufootball:matchday");

  const date = useMemo(() => addDays(today, dayOffset), [today, dayOffset]);
  const dateKey = useMemo(() => localDateKey(date), [date]);
  const timeZone = useMemo(localTimeZone, []);

  const live = useFootballQuery<FootballRecord>("football:live", "live");
  const fixtures = useFootballQuery<FootballRecord>(
    `football:fixtures:${dateKey}:${timeZone ?? "provider-default"}`,
    "fixtures",
    { date: dateKey, timezone: timeZone },
  );

  const liveMatches = useMemo(
    () => fixtureRows(live.result?.response).filter(isLive),
    [live.result],
  );
  const liveIds = useMemo(
    () => new Set(liveMatches.map((match) => String(match.fixture?.id))),
    [liveMatches],
  );
  const groups = useMemo(
    () =>
      groupFixtures(
        fixtureRows(fixtures.result?.response).filter(
          (match) => !liveIds.has(String(match.fixture?.id)),
        ),
      ),
    [fixtures.result, liveIds],
  );

  const openMatch = useCallback((id: string) => {
    if (id) safeRouter.push(`/football/match/${id}`);
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([live.refresh(), fixtures.refresh()]);
    setRefreshing(false);
  }, [live.refresh, fixtures.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const renderItem = useCallback(
    ({ item }: { item: ReturnType<typeof groupFixtures>[number] }) => (
      <Group title={item.league.name ?? "Competition"}>
        {item.items.map((match, index) => (
          <FixtureRow
            key={String(match.fixture?.id)}
            item={match}
            last={index === item.items.length - 1}
            onOpen={openMatch}
          />
        ))}
      </Group>
    ),
    [openMatch],
  );

  const header = (
    <View>
      {liveMatches.length ? (
        <Group title="Live now">
          {liveMatches.map((match, index) => (
            <FixtureRow
              key={String(match.fixture?.id)}
              item={match}
              last={index === liveMatches.length - 1}
              onOpen={openMatch}
            />
          ))}
        </Group>
      ) : null}
    </View>
  );

  const empty = fixtures.loading ? (
    <LoadingRows />
  ) : fixtures.sessionExpired ? (
    <SessionExpiredCard />
  ) : fixtures.error ? (
    <StateCard
      tone="error"
      icon="cloud-offline-outline"
      title="Couldn't load fixtures"
      message={fixtures.error}
      actionLabel="Try again"
      onAction={fixtures.refresh}
    />
  ) : (
    <StateCard
      icon="calendar-outline"
      title="No fixtures on this day"
      message="Choose another day from the strip above."
    />
  );

  return (
    <Screen>
      <LargeTitle
        title="Football"
        subtitle={`${longDateLabel(date)} · Live scores & fixtures`}
        onBack={() => safeRouter.back("/apps")}
        right={
          <View style={{ flexDirection: "row", gap: 8 }}>
            <IconButton
              icon="search"
              label="Search football"
              onPress={() => router.setParams({ section: "search" })}
            />
            <IconButton
              icon="notifications-outline"
              label="Football settings"
              onPress={() => router.setParams({ section: "settings" })}
            />
          </View>
        }
      />

      <DateStrip today={today} selectedOffset={dayOffset} onSelect={setDayOffset} />

      <FlatList
        ref={scroll.listRef}
        onScroll={scroll.onScroll}
        onScrollBeginDrag={scroll.onScrollBeginDrag}
        onContentSizeChange={scroll.onContentSizeChange}
        scrollEventThrottle={32}
        data={groups}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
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
