/**
 * Match centre — scoreboard first, then one panel at a time.
 *
 * The old build requested events, statistics and lineups together and stacked
 * every panel on one page. Now each tab loads only its own feed, so the match
 * opens on the score without waiting for three extra provider calls.
 */
import React, { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { safeRouter } from "@/lib/navUtils";
import {
  isFinished,
  isLive,
  kickoffTime,
  shareLink,
  statusLabel,
  useFootballQuery,
  type FootballRecord,
} from "../data";
import {
  CompactBar,
  Crest,
  Group,
  Row,
  Screen,
  Segmented,
  StateCard,
} from "../components/primitives";
import { SessionExpiredCard } from "../components/SessionExpiredCard";
import { typography as ty, useFootballTheme } from "../theme";

type Tab = "summary" | "stats" | "lineups";

const TABS = [
  { value: "summary" as const, label: "Summary" },
  { value: "stats" as const, label: "Stats" },
  { value: "lineups" as const, label: "Lineups" },
];

function eventIcon(type?: string, detail?: string): { name: React.ComponentProps<typeof Ionicons>["name"]; color?: string } {
  const normalized = `${type ?? ""} ${detail ?? ""}`.toLowerCase();
  if (normalized.includes("goal")) return { name: "football" };
  if (normalized.includes("card")) {
    if (normalized.includes("red")) return { name: "square", color: "#FF3B30" };
    return { name: "square", color: "#FFCC00" };
  }
  if (normalized.includes("subst")) return { name: "swap-horizontal" };
  if (normalized.includes("var")) return { name: "videocam-outline" };
  return { name: "ellipse-outline" };
}

/** The provider sends snake_case stat keys; show them the way people read them. */
function humanizeStat(type: string) {
  const cleaned = String(type ?? "").replace(/_/g, " ").trim();
  if (!cleaned) return "Stat";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function StatBar({ label, home, away }: { label: string; home: string; away: string }) {
  const t = useFootballTheme();
  const homeNumber = Number.parseFloat(String(home).replace("%", "")) || 0;
  const awayNumber = Number.parseFloat(String(away).replace("%", "")) || 0;
  const total = homeNumber + awayNumber;
  const share = total > 0 ? homeNumber / total : 0.5;

  return (
    <View style={{ paddingHorizontal: 14, paddingVertical: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={[ty.subheadStrong, { color: t.label, fontVariant: ["tabular-nums"] }]}>{home}</Text>
        <Text numberOfLines={1} style={[ty.caption, { color: t.tertiary, flex: 1, textAlign: "center" }]}>
          {humanizeStat(label)}
        </Text>
        <Text style={[ty.subheadStrong, { color: t.label, fontVariant: ["tabular-nums"] }]}>{away}</Text>
      </View>
      <View
        style={{
          flexDirection: "row",
          height: 5,
          borderRadius: 3,
          overflow: "hidden",
          backgroundColor: t.chip,
          marginTop: 6,
        }}
      >
        <View style={{ width: `${Math.round(share * 100)}%`, backgroundColor: t.accent }} />
      </View>
    </View>
  );
}

export function MatchScreen() {
  const t = useFootballTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const [tab, setTab] = useState<Tab>("summary");

  const match = useFootballQuery<FootballRecord>(`football:fixture:${id}`, "fixture", { id }, !!id);
  const events = useFootballQuery<FootballRecord>(
    `football:events:${id}`,
    "events",
    { fixture: id },
    !!id && tab === "summary",
  );
  const statistics = useFootballQuery<FootballRecord>(
    `football:statistics:${id}`,
    "statistics",
    { fixture: id },
    !!id && tab === "stats",
  );
  const lineups = useFootballQuery<FootballRecord>(
    `football:lineups:${id}`,
    "lineups",
    { fixture: id },
    !!id && tab === "lineups",
  );

  const item = match.result?.response?.[0];
  const home = item?.teams?.home ?? {};
  const away = item?.teams?.away ?? {};
  const live = item ? isLive(item) : false;
  const finished = item ? isFinished(item) : false;
  const started = live || finished;

  const eventRows = events.result?.response ?? [];
  const statPairs = useMemo(() => {
    const rows = statistics.result?.response ?? [];
    if (rows.length < 2) return [];
    const pairs = new Map<string, { label: string; home: string; away: string }>();
    for (const stat of rows[0]?.statistics ?? []) {
      pairs.set(stat.type, { label: stat.type, home: String(stat.value ?? "0"), away: "0" });
    }
    for (const stat of rows[1]?.statistics ?? []) {
      const existing = pairs.get(stat.type);
      if (existing) existing.away = String(stat.value ?? "0");
      else pairs.set(stat.type, { label: stat.type, home: "0", away: String(stat.value ?? "0") });
    }
    return [...pairs.values()];
  }, [statistics.result]);
  const lineupRows = lineups.result?.response ?? [];

  const openTeam = useCallback((teamId?: string | number) => {
    if (teamId) safeRouter.push(`/football/team/${teamId}`);
  }, []);

  const share = useCallback(async () => {
    try {
      await Share.share({
        message: `${home.name ?? "Home"} vs ${away.name ?? "Away"} on AfuFootball\n${shareLink(
          `/football/match/${id}`,
        )}`,
        title: "Share match",
      });
    } catch {
      // Sharing was dismissed; nothing to do.
    }
  }, [home.name, away.name, id]);

  const statusText = live
    ? `LIVE ${statusLabel(item ?? {})}`
    : finished
      ? "Full time"
      : item?.fixture?.date
        ? new Date(item.fixture.date).toLocaleString([], {
            weekday: "short",
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "Kick-off TBC";

  return (
    <Screen>
      <CompactBar
        title={item?.league?.name ?? "Match"}
        subtitle={item?.league?.round}
        right={
          <Pressable
            onPress={share}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Share match"
            style={{ padding: 6 }}
          >
            <Ionicons name="share-outline" size={19} color={t.label} />
          </Pressable>
        }
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 28 }}>
        {match.sessionExpired ? (
          <SessionExpiredCard />
        ) : match.error ? (
          <StateCard
            tone="error"
            icon="cloud-offline-outline"
            title="Couldn't load this match"
            message={match.error}
            actionLabel="Try again"
            onAction={match.refresh}
          />
        ) : null}

        {!item && match.loading ? (
          <View style={{ paddingVertical: 48, alignItems: "center" }}>
            <ActivityIndicator color={t.tertiary} />
          </View>
        ) : null}

        {item ? (
          <>
            <View
              style={{
                marginHorizontal: 20,
                marginBottom: 16,
                padding: 16,
                borderRadius: 16,
                backgroundColor: t.card,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Pressable
                  onPress={() => openTeam(home.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${home.name ?? "home team"}`}
                  style={{ width: "32%", alignItems: "center", gap: 8 }}
                >
                  <Crest uri={home.logo} label={home.name} size={52} />
                  <Text numberOfLines={2} style={[ty.caption, { color: t.label, textAlign: "center" }]}>
                    {home.name ?? "Home"}
                  </Text>
                </Pressable>

                <View style={{ flex: 1, alignItems: "center" }}>
                  {started ? (
                    <Text style={[ty.bigScore, { color: t.label, fontVariant: ["tabular-nums"] }]}>
                      {item.goals?.home ?? 0} – {item.goals?.away ?? 0}
                    </Text>
                  ) : (
                    <Text style={[ty.bigScore, { color: t.label, fontVariant: ["tabular-nums"] }]}>
                      {kickoffTime(item.fixture?.date)}
                    </Text>
                  )}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                      marginTop: 6,
                      paddingHorizontal: 9,
                      paddingVertical: 3,
                      borderRadius: 999,
                      backgroundColor: live ? t.liveSoft : t.field,
                    }}
                  >
                    {live ? (
                      <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: t.live }} />
                    ) : null}
                    <Text
                      style={[
                        ty.overline,
                        { color: live ? t.live : t.secondary, letterSpacing: 0.3, fontSize: 10 },
                      ]}
                    >
                      {statusText}
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => openTeam(away.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${away.name ?? "away team"}`}
                  style={{ width: "32%", alignItems: "center", gap: 8 }}
                >
                  <Crest uri={away.logo} label={away.name} size={52} />
                  <Text numberOfLines={2} style={[ty.caption, { color: t.label, textAlign: "center" }]}>
                    {away.name ?? "Away"}
                  </Text>
                </Pressable>
              </View>

              {item.fixture?.venue?.name ? (
                <Text style={[ty.caption, { color: t.tertiary, textAlign: "center", marginTop: 12 }]}>
                  {[item.fixture.venue.name, item.fixture.venue.city].filter(Boolean).join(" · ")}
                </Text>
              ) : null}
            </View>

            <View style={{ paddingHorizontal: 20, paddingBottom: 16 }}>
              <Segmented options={TABS} value={tab} onChange={setTab} />
            </View>

            {tab === "summary" ? (
              events.error ? (
                <StateCard
                  tone="error"
                  icon="cloud-offline-outline"
                  title="Couldn't load match events"
                  message={events.error}
                  actionLabel="Try again"
                  onAction={events.refresh}
                />
              ) : events.loading ? (
                <View style={{ paddingVertical: 32, alignItems: "center" }}>
                  <ActivityIndicator color={t.tertiary} />
                </View>
              ) : eventRows.length ? (
                <Group title="Timeline">
                  {eventRows.map((event, index) => {
                    const icon = eventIcon(event.type, event.detail);
                    return (
                      <Row
                        key={`${event.time?.elapsed}-${index}`}
                        last={index === eventRows.length - 1}
                        style={{ minHeight: 50, paddingVertical: 8 }}
                      >
                        <Text
                          style={[
                            ty.subheadStrong,
                            { width: 30, color: t.secondary, fontVariant: ["tabular-nums"] },
                          ]}
                        >
                          {event.time?.elapsed ?? "–"}'
                        </Text>
                        <Ionicons name={icon.name} size={16} color={icon.color ?? t.tertiary} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={[ty.subheadStrong, { color: t.label }]}>
                            {[event.type, event.detail].filter(Boolean).join(" · ") || "Event"}
                          </Text>
                          {event.player?.name ? (
                            <Text numberOfLines={1} style={[ty.caption, { color: t.tertiary, marginTop: 2 }]}>
                              {[event.player.name, event.assist?.name].filter(Boolean).join(" · ")}
                            </Text>
                          ) : null}
                        </View>
                        <Text numberOfLines={1} style={[ty.caption, { color: t.tertiary, maxWidth: 92 }]}>
                          {event.team?.name ?? ""}
                        </Text>
                      </Row>
                    );
                  })}
                </Group>
              ) : (
                <StateCard
                  icon="time-outline"
                  title="No events yet"
                  message="Goals, cards and substitutions appear here as the match unfolds."
                />
              )
            ) : null}

            {tab === "stats" ? (
              statistics.error ? (
                <StateCard
                  tone="error"
                  icon="cloud-offline-outline"
                  title="Couldn't load statistics"
                  message={statistics.error}
                  actionLabel="Try again"
                  onAction={statistics.refresh}
                />
              ) : statistics.loading ? (
                <View style={{ paddingVertical: 32, alignItems: "center" }}>
                  <ActivityIndicator color={t.tertiary} />
                </View>
              ) : statPairs.length ? (
                <Group title="Match statistics">
                  {statPairs.map((pair, index) => (
                    <View key={pair.label}>
                      <StatBar label={pair.label} home={pair.home} away={pair.away} />
                      {index < statPairs.length - 1 ? (
                        <View style={{ height: 0.5, backgroundColor: t.separator, marginLeft: 14 }} />
                      ) : null}
                    </View>
                  ))}
                </Group>
              ) : (
                <StateCard
                  icon="stats-chart-outline"
                  title="No statistics"
                  message="The provider has not published figures for this match."
                />
              )
            ) : null}

            {tab === "lineups" ? (
              lineups.error ? (
                <StateCard
                  tone="error"
                  icon="cloud-offline-outline"
                  title="Couldn't load lineups"
                  message={lineups.error}
                  actionLabel="Try again"
                  onAction={lineups.refresh}
                />
              ) : lineups.loading ? (
                <View style={{ paddingVertical: 32, alignItems: "center" }}>
                  <ActivityIndicator color={t.tertiary} />
                </View>
              ) : lineupRows.length ? (
                lineupRows.map((lineup, index) => (
                  <Group
                    key={`${lineup.team?.id ?? index}`}
                    title={[lineup.team?.name, lineup.formation].filter(Boolean).join(" · ") || "Lineup"}
                    footer={lineup.coach?.name ? `Coach · ${lineup.coach.name}` : undefined}
                  >
                    {(lineup.startXI ?? []).map((entry: FootballRecord, playerIndex: number) => (
                      <Row
                        key={`start-${entry.player?.id ?? playerIndex}`}
                        last={playerIndex === (lineup.startXI ?? []).length - 1}
                        style={{ minHeight: 46, paddingVertical: 6 }}
                      >
                        <Text
                          style={[
                            ty.caption,
                            { width: 22, color: t.tertiary, fontVariant: ["tabular-nums"] },
                          ]}
                        >
                          {entry.player?.number ?? "–"}
                        </Text>
                        <Text numberOfLines={1} style={[ty.subheadStrong, { flex: 1, minWidth: 0, color: t.label }]}>
                          {entry.player?.name ?? "Player"}
                        </Text>
                        <Text style={[ty.caption, { color: t.tertiary }]}>{entry.player?.pos ?? ""}</Text>
                      </Row>
                    ))}
                  </Group>
                ))
              ) : (
                <StateCard
                  icon="people-outline"
                  title="Lineups not available"
                  message="Lineups are usually published about an hour before kick-off."
                />
              )
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
