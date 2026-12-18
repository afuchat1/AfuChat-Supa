/**
 * Following — the teams and competitions this person keeps close.
 */
import React, { useCallback, useState } from "react";
import { Alert, FlatList, Platform, RefreshControl, View } from "react-native";
import { router } from "expo-router";
import { safeRouter } from "@/lib/navUtils";
import { useFollowToggle, useFollows } from "../data";
import { useListScrollMemory } from "../scrollMemory";
import { FollowRow } from "../components/rows";
import { Group, LargeTitle, Screen, Skeleton, StateCard } from "../components/primitives";
import { radius, useFootballTheme } from "../theme";

export function FollowingScreen() {
  const t = useFootballTheme();
  const follows = useFollows();
  const { busyId, toggle } = useFollowToggle();
  const [refreshing, setRefreshing] = useState(false);
  const scroll = useListScrollMemory("afufootball:following");

  const open = useCallback((item: { entity_type: "team" | "league"; entity_id: string }) => {
    safeRouter.push(
      item.entity_type === "team"
        ? `/football/team/${item.entity_id}`
        : `/football/league/${item.entity_id}`,
    );
  }, []);

  const remove = useCallback(
    async (item: { entity_id: string; entity_type: "team" | "league"; entity_name: string; entity_logo: string | null }) => {
      try {
        await toggle(
          { id: item.entity_id, name: item.entity_name, logo: item.entity_logo },
          item.entity_type,
          true,
        );
        await follows.refresh();
      } catch (error) {
        Alert.alert(
          "Could not update follow",
          error instanceof Error ? error.message : "Please try again.",
        );
      }
    },
    [toggle, follows.refresh], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await follows.refresh();
    setRefreshing(false);
  }, [follows.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every followed team or competition belongs to one list card, the way the
  // provider's other grouped lists read, instead of a card per row.
  const renderItem = useCallback(
    ({ item, index }: { item: (typeof follows.items)[number]; index: number }) => (
      <FollowRow
        item={item}
        last={index === follows.items.length - 1}
        onOpen={open}
        onRemove={remove}
        busy={busyId === item.entity_id}
      />
    ),
    [follows.items.length, open, remove, busyId],
  );

  const empty = follows.loading ? (
    <Group>
      {[0, 1, 2].map((row) => (
        <View
          key={row}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, minHeight: 56 }}
        >
          <Skeleton width={34} height={34} />
          <View style={{ flex: 1, gap: 6 }}>
            <Skeleton width="58%" height={11} />
            <Skeleton width="28%" height={9} />
          </View>
        </View>
      ))}
    </Group>
  ) : (
    <StateCard
      icon="star-outline"
      title="Nothing followed yet"
      message="Follow a team or competition and it appears here, first thing on matchday."
      actionLabel="Find teams"
      onAction={() => router.setParams({ section: "search" })}
    />
  );

  return (
    <Screen>
      <LargeTitle
        title="Following"
        subtitle="Your teams and competitions"
        onBack={() => safeRouter.back("/apps")}
      />
      <FlatList
        ref={scroll.listRef}
        onScroll={scroll.onScroll}
        onScrollBeginDrag={scroll.onScrollBeginDrag}
        onContentSizeChange={scroll.onContentSizeChange}
        scrollEventThrottle={32}
        data={follows.items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListEmptyComponent={empty}
        contentContainerStyle={
          follows.items.length
            ? {
                marginHorizontal: 20,
                marginBottom: 18,
                borderRadius: radius.card,
                backgroundColor: t.card,
                overflow: "hidden",
              }
            : { paddingBottom: 24 }
        }
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.tertiary} />
        }
        removeClippedSubviews={Platform.OS !== "web"}
        style={{ flex: 1 }}
      />
    </Screen>
  );
}
