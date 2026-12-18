/**
 * Team profile — crest, club facts and a follow control. Everything the
 * provider plan actually returns for a team.
 */
import React, { useCallback } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import {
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

export function TeamScreen() {
  const t = useFootballTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const teamQuery = useFootballQuery<FootballRecord>(`football:team:${id}`, "team", { id }, !!id);
  const follows = useFollows();
  const { busyId, toggle } = useFollowToggle();

  const record = teamQuery.result?.response?.[0];
  const team = record?.team ?? record;
  const venue = record?.venue ?? team?.venue;
  const isFollowing = follows.items.some(
    (follow) => follow.entity_type === "team" && follow.entity_id === String(id),
  );

  const facts = [
    { label: "Country", value: team?.country },
    { label: "Founded", value: team?.founded ? String(team.founded) : undefined },
    { label: "Stadium", value: venue?.name },
    { label: "City", value: venue?.city },
    { label: "Capacity", value: venue?.capacity ? String(venue.capacity) : undefined },
  ].filter((fact) => !!fact.value);

  const onToggle = useCallback(async () => {
    try {
      await toggle(team ?? { id }, "team", isFollowing);
      await follows.refresh();
    } catch (error) {
      Alert.alert(
        "Could not update follow",
        error instanceof Error ? error.message : "Please try again.",
      );
    }
  }, [team, id, isFollowing, toggle, follows.refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const share = useCallback(async () => {
    try {
      await Share.share({
        message: `${team?.name ?? "Team"} on AfuFootball\n${shareLink(`/football/team/${id}`)}`,
        title: "Share team",
      });
    } catch {
      // Dismissed.
    }
  }, [team?.name, id]);

  return (
    <Screen>
      <CompactBar
        title={team?.name ?? "Team"}
        subtitle={team?.country}
        right={
          <View style={{ flexDirection: "row", gap: 4 }}>
            <PillButton
              label={isFollowing ? "Following" : "Follow"}
              icon={isFollowing ? "checkmark" : "add"}
              active={isFollowing}
              busy={busyId === String(id)}
              onPress={onToggle}
            />
            <PressableShare onPress={share} />
          </View>
        }
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 28 }}>
        {teamQuery.sessionExpired ? (
          <SessionExpiredCard />
        ) : teamQuery.error ? (
          <StateCard
            tone="error"
            icon="cloud-offline-outline"
            title="Couldn't load this team"
            message={teamQuery.error}
            actionLabel="Try again"
            onAction={teamQuery.refresh}
          />
        ) : null}

        {!team && teamQuery.loading ? (
          <View style={{ paddingVertical: 48, alignItems: "center" }}>
            <ActivityIndicator color={t.tertiary} />
          </View>
        ) : null}

        {team ? (
          <>
            <View style={{ alignItems: "center", paddingHorizontal: 20, paddingBottom: 20 }}>
              <Crest uri={team.logo} label={team.name} size={84} />
              <Text style={[ty.title, { color: t.label, marginTop: 12, textAlign: "center" }]}>
                {team.name}
              </Text>
              {team.code ? (
                <Text style={[ty.caption, { color: t.tertiary, marginTop: 2 }]}>{team.code}</Text>
              ) : null}
            </View>

            {facts.length ? (
              <Group title="Club">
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
      </ScrollView>
    </Screen>
  );
}

function PressableShare({ onPress }: { onPress: () => void }) {
  const t = useFootballTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Share team"
      style={{ padding: 6, justifyContent: "center" }}
    >
      <Ionicons name="share-outline" size={19} color={t.label} />
    </Pressable>
  );
}
