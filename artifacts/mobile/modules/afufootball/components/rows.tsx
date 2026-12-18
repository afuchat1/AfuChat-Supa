/**
 * List rows for AfuFootball. Memoised so a cached list re-renders only the
 * rows whose data actually changed — the main reason the old build felt slow
 * when scrolling long fixture and competition lists.
 */
import React from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Crest, LivePill, Row } from "./primitives";
import { isFinished, isLive, statusLabel, type FootballRecord } from "../data";
import { typography as ty, useFootballTheme } from "../theme";

export const FixtureRow = React.memo(function FixtureRow({
  item,
  last,
  onOpen,
}: {
  item: FootballRecord;
  last?: boolean;
  onOpen: (id: string) => void;
}) {
  const t = useFootballTheme();
  const home = item.teams?.home ?? {};
  const away = item.teams?.away ?? {};
  const live = isLive(item);
  const finished = isFinished(item);
  const id = String(item.fixture?.id ?? "");
  const showScore = live || finished;

  return (
    <Row
      last={last}
      onPress={() => onOpen(id)}
      accessibilityLabel={`Open ${home.name ?? "home team"} versus ${away.name ?? "away team"}`}
      testID={`football-fixture-${id}`}
    >
      <View style={{ width: 46, alignItems: "flex-start" }}>
        {live ? <LivePill /> : null}
        <Text
          style={[
            ty.subheadStrong,
            { color: live ? t.live : t.secondary, marginTop: live ? 3 : 0, fontVariant: ["tabular-nums"] },
          ]}
        >
          {statusLabel(item)}
        </Text>
      </View>

      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Crest uri={home.logo} label={home.name} size={20} />
          <Text numberOfLines={1} style={[ty.subheadStrong, { flex: 1, minWidth: 0, color: t.label }]}>
            {home.name ?? "Home"}
          </Text>
          {showScore ? (
            <Text style={[ty.subheadStrong, { color: t.label, fontVariant: ["tabular-nums"] }]}>
              {item.goals?.home ?? 0}
            </Text>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Crest uri={away.logo} label={away.name} size={20} />
          <Text numberOfLines={1} style={[ty.subheadStrong, { flex: 1, minWidth: 0, color: t.label }]}>
            {away.name ?? "Away"}
          </Text>
          {showScore ? (
            <Text style={[ty.subheadStrong, { color: t.label, fontVariant: ["tabular-nums"] }]}>
              {item.goals?.away ?? 0}
            </Text>
          ) : null}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={15} color={t.tertiary} />
    </Row>
  );
});

export const CompetitionRow = React.memo(function CompetitionRow({
  item,
  last,
  onOpen,
}: {
  item: FootballRecord;
  last?: boolean;
  onOpen: (id: string) => void;
}) {
  const t = useFootballTheme();
  const league = item.league ?? item;
  const country = item.country?.name ?? league.country;
  const meta = [country, league.season].filter(Boolean).join(" · ");

  return (
    <Row
      last={last}
      chevron
      onPress={() => onOpen(String(league.id ?? ""))}
      accessibilityLabel={`Open ${league.name ?? "competition"}`}
      testID={`football-league-${league.id}`}
    >
      <Crest uri={league.logo} label={league.name} size={34} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[ty.bodyStrong, { color: t.label }]}>
          {league.name ?? "Competition"}
        </Text>
        {meta ? (
          <Text numberOfLines={1} style={[ty.caption, { color: t.tertiary, marginTop: 2 }]}>
            {meta}
          </Text>
        ) : null}
      </View>
    </Row>
  );
});

export const TeamRow = React.memo(function TeamRow({
  item,
  last,
  onOpen,
}: {
  item: FootballRecord;
  last?: boolean;
  onOpen: (id: string) => void;
}) {
  const t = useFootballTheme();
  const team = item.team ?? item;
  const country = item.country?.name ?? item.venue?.city ?? team.country;

  return (
    <Row
      last={last}
      chevron
      onPress={() => onOpen(String(team.id ?? ""))}
      accessibilityLabel={`Open ${team.name ?? "team"}`}
      testID={`football-team-${team.id}`}
    >
      <Crest uri={team.logo} label={team.name} size={34} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[ty.bodyStrong, { color: t.label }]}>
          {team.name ?? "Team"}
        </Text>
        {country ? (
          <Text numberOfLines={1} style={[ty.caption, { color: t.tertiary, marginTop: 2 }]}>
            {country}
          </Text>
        ) : null}
      </View>
    </Row>
  );
});

export const FollowRow = React.memo(function FollowRow({
  item,
  last,
  onOpen,
  onRemove,
  busy,
}: {
  item: { id: string; entity_id: string; entity_type: "team" | "league"; entity_name: string; entity_logo: string | null };
  last?: boolean;
  onOpen: (item: { entity_type: "team" | "league"; entity_id: string }) => void;
  onRemove: (item: {
    id: string;
    entity_id: string;
    entity_type: "team" | "league";
    entity_name: string;
    entity_logo: string | null;
  }) => void;
  busy?: boolean;
}) {
  const t = useFootballTheme();
  // The unfollow control sits beside the row button, never inside it: a nested
  // pressable renders a button inside a button on web.
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Pressable
          onPress={() => onOpen(item)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${item.entity_name}`}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            paddingLeft: 14,
            minHeight: 56,
            backgroundColor: pressed ? t.pressed : "transparent",
          })}
        >
          <Crest uri={item.entity_logo} label={item.entity_name} size={34} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[ty.bodyStrong, { color: t.label }]}>
              {item.entity_name}
            </Text>
            <Text style={[ty.caption, { color: t.tertiary, marginTop: 2 }]}>
              {item.entity_type === "team" ? "Team" : "Competition"}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={15} color={t.tertiary} />
        </Pressable>
        <Pressable
          onPress={() => onRemove(item)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`Unfollow ${item.entity_name}`}
          style={{ paddingHorizontal: 14, paddingVertical: 14 }}
        >
          {busy ? (
            <ActivityIndicator size="small" color={t.tertiary} />
          ) : (
            <Ionicons name="star" size={18} color={t.accent} />
          )}
        </Pressable>
      </View>
      {!last ? (
        <View style={{ height: 0.5, backgroundColor: t.separator, marginLeft: 14 }} />
      ) : null}
    </View>
  );
});
