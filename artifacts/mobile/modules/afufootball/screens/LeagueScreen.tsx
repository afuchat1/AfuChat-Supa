/**
 * Competition profile. The competition list is the one league query this plan
 * serves, so the profile is read from the cached list instead of asking the
 * provider for a league by id.
 */
import React, { useCallback, useMemo } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import {
  COMPETITIONS_KEY,
  shareLink,
  useFollowToggle,
  useFollows,
  useFootballQuery,
  type FootballRecord,
} from "../data";
import {
  CompactBar,
  Crest,
  Group,
  PillButton,
  Row,
  Screen,
  StateCard,
} from "../components/primitives";
import { SessionExpiredCard } from "../components/SessionExpiredCard";
import { typography as ty, useFootballTheme } from "../theme";

export function LeagueScreen() {
  const t = useFootballTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const competition = useFootballQuery<FootballRecord>(COMPETITIONS_KEY, "competitions", {}, !!id);
  const follows = useFollows();
  const { busyId, toggle } = useFollowToggle();

  const record = useMemo(
    () =>
      (competition.result?.response ?? []).find(
        (row) => String((row.league ?? row).id) === String(id),
      ),
    [competition.result, id],
  );
  const league = record?.league ?? record;
  const isFollowing = follows.items.some(
    (follow) => follow.entity_type === "league" && follow.entity_id === String(id),
  );

  const facts = [
    { label: "Country", value: record?.country?.name ?? league?.country },
    { label: "Type", value: league?.type },
    { label: "Season", value: record?.season ?? league?.season },
  ].filter((fact) => !!fact.value);

  const onToggle = useCallback(async () => {
    try {
      await toggle(league ?? { id }, "league", isFollowing);
      await follows.refresh();
    } catch (error) {
      Alert.alert(
        "Could not update follow",
        error instanceof Error ? error.message : "Please try again.",
      );
    }
  }, [league, id, isFollowing, toggle, follows.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const share = useCallback(async () => {
    try {
      await Share.share({
        message: `${league?.name ?? "Competition"} on AfuFootball\n${shareLink(
          `/football/league/${id}`,
        )}`,
        title: "Share competition",
      });
    } catch {
      // Dismissed.
    }
  }, [league?.name, id]);

  return (
    <Screen>
      <CompactBar
        title={league?.name ?? "Competition"}
        subtitle={record?.country?.name ?? league?.country}
        right={
          <View style={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
            <PillButton
              label={isFollowing ? "Following" : "Follow"}
              icon={isFollowing ? "checkmark" : "add"}
              active={isFollowing}
              busy={busyId === String(id)}
              onPress={onToggle}
            />
            <Pressable
              onPress={share}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Share competition"
              style={{ padding: 6 }}
            >
              <Ionicons name="share-outline" size={19} color={t.label} />
            </Pressable>
          </View>
        }
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 28 }}>
        {competition.sessionExpired ? (
          <SessionExpiredCard />
        ) : competition.error ? (
          <StateCard
            tone="error"
            icon="cloud-offline-outline"
            title="Couldn't load this competition"
            message={competition.error}
            actionLabel="Try again"
            onAction={competition.refresh}
          />
        ) : null}

        {!league && competition.loading ? (
          <View style={{ paddingVertical: 48, alignItems: "center" }}>
            <ActivityIndicator color={t.tertiary} />
          </View>
        ) : null}

        {league ? (
          <>
            <View style={{ alignItems: "center", paddingHorizontal: 20, paddingBottom: 20 }}>
              <Crest uri={league.logo} label={league.name} size={84} />
              <Text style={[ty.title, { color: t.label, marginTop: 12, textAlign: "center" }]}>
                {league.name}
              </Text>
            </View>

            {facts.length ? (
              <Group title="Competition">
                {facts.map((fact, index) => (
                  <Row key={fact.label} last={index === facts.length - 1}>
                    <Text style={[ty.body, { color: t.secondary, flex: 1 }]}>{fact.label}</Text>
                    <Text numberOfLines={1} style={[ty.bodyStrong, { color: t.label, maxWidth: "58%" }]}>
                      {fact.value}
                    </Text>
                  </Row>
                ))}
              </Group>
            ) : null}
          </>
        ) : null}

        {!league && !competition.loading && !competition.error ? (
          <StateCard
            icon="trophy-outline"
            title="Competition not found"
            message="It is no longer in the provider's current competitions list."
          />
        ) : null}
      </ScrollView>
    </Screen>
  );
}
