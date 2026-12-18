/**
 * Football settings — iOS grouped switches over the saved notification
 * preferences.
 */
import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import { router } from "expo-router";
import { safeRouter } from "@/lib/navUtils";
import {
  DEFAULT_FOOTBALL_NOTIFICATION_PREFERENCES,
  getFootballNotificationPreferences,
  saveFootballNotificationPreferences,
  type FootballNotificationPreferences,
} from "@/lib/afuFootball";
import { useQueryCache } from "@/lib/hooks/useQueryCache";
import { queryCacheInvalidate } from "@/lib/storage/queryCache";
import { Group, LargeTitle, PrimaryButton, Row, Screen, StateCard } from "../components/primitives";
import { typography as ty, useFootballTheme } from "../theme";

const PREFERENCES_KEY = "football:notification-preferences";

const OPTIONS: Array<{ key: keyof typeof DEFAULT_FOOTBALL_NOTIFICATION_PREFERENCES; title: string; detail: string }> = [
  { key: "kickoff", title: "Kick-off reminders", detail: "A reminder before the match starts." },
  { key: "goals", title: "Goals", detail: "An alert for every goal." },
  { key: "half_time", title: "Half-time", detail: "The half-time score." },
  { key: "full_time", title: "Full-time", detail: "The final result." },
  { key: "followed_teams", title: "Followed teams", detail: "Updates only from teams you follow." },
];

export function SettingsScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const t = useFootballTheme();
  const preferencesQuery = useQueryCache<{
    value: FootballNotificationPreferences | null;
    error: string | null;
  }>(
    PREFERENCES_KEY,
    async () => {
      try {
        return { value: await getFootballNotificationPreferences(), error: null };
      } catch (error) {
        return {
          value: null,
          error: error instanceof Error ? error.message : "Could not load saved preferences.",
        };
      }
    },
    { ttlMs: 120_000 },
  );

  const [preferences, setPreferences] = useState(DEFAULT_FOOTBALL_NOTIFICATION_PREFERENCES);
  const [initialized, setInitialized] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const value = preferencesQuery.data?.value;
    if (!value || initialized) return;
    setPreferences({
      kickoff: value.kickoff,
      goals: value.goals,
      half_time: value.half_time,
      full_time: value.full_time,
      followed_teams: value.followed_teams,
    });
    setInitialized(true);
  }, [preferencesQuery.data, initialized]);

  const save = useCallback(async () => {
    setSaving(true);
    setSaveError(null);
    setSaved(false);
    try {
      await saveFootballNotificationPreferences(preferences);
      queryCacheInvalidate(PREFERENCES_KEY);
      setSaved(true);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save preferences.");
    } finally {
      setSaving(false);
    }
  }, [preferences]);

  const goBack = embedded
    ? () => router.setParams({ section: undefined })
    : () => safeRouter.back("/app/afufootball");

  return (
    <Screen>
      <LargeTitle title="Football settings" subtitle="Matchday notifications" onBack={goBack} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 28 }}>
        {preferencesQuery.data?.error ? (
          <StateCard
            tone="error"
            icon="cloud-offline-outline"
            title="Couldn't load your preferences"
            message={preferencesQuery.data.error}
            actionLabel="Try again"
            onAction={() => {
              queryCacheInvalidate(PREFERENCES_KEY);
              void preferencesQuery.refresh();
            }}
          />
        ) : null}

        <Group title="Notifications" footer="Delivery depends on the notification services enabled for your account.">
          {OPTIONS.map((option, index) => (
            <Row key={option.key} last={index === OPTIONS.length - 1}>
              <View style={{ flex: 1, minWidth: 0, paddingVertical: 10 }}>
                <Text style={[ty.bodyStrong, { color: t.label }]}>{option.title}</Text>
                <Text style={[ty.caption, { color: t.tertiary, marginTop: 2 }]}>{option.detail}</Text>
              </View>
              <Switch
                value={preferences[option.key]}
                onValueChange={(value) => {
                  setPreferences((current) => ({ ...current, [option.key]: value }));
                  setSaved(false);
                }}
                trackColor={{ false: t.chip, true: t.success }}
                thumbColor="#FFFFFF"
                accessibilityLabel={option.title}
              />
            </Row>
          ))}
        </Group>

        <View style={{ paddingHorizontal: 20 }}>
          <PrimaryButton label="Save preferences" onPress={save} loading={saving} />
          {saveError ? (
            <Text style={[ty.caption, { color: t.live, marginTop: 10 }]}>{saveError}</Text>
          ) : null}
          {saved ? (
            <Text style={[ty.caption, { color: t.success, marginTop: 10 }]}>
              Preferences saved.
            </Text>
          ) : null}
        </View>
      </ScrollView>
    </Screen>
  );
}
