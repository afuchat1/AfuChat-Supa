/**
 * Short story links — /stories/412.
 *
 * A story shared from the app carries its short sequential number. The viewer
 * itself is addressed by owner + story id, so this route resolves the number
 * (and the legacy base62 / UUID owner links older builds share) and forwards to
 * it. A segment that resolves to nothing falls back the way the viewer does when
 * a story expired: leave the screen.
 */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { resolveStoryLink } from "@/lib/shortLinks";
import { useTheme } from "@/hooks/useTheme";

export default function StoryLinkScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const [unresolved, setUnresolved] = useState(false);

  useEffect(() => {
    let active = true;
    resolveStoryLink(id)
      .then((target) => {
        if (!active) return;
        if (!target) {
          setUnresolved(true);
          return;
        }
        router.replace({
          pathname: "/stories/view",
          params: {
            userId: target.userId,
            ...(target.storyId ? { storyId: target.storyId } : {}),
          },
        } as any);
      })
      .catch(() => {
        if (active) setUnresolved(true);
      });
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (!unresolved) return;
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/discover" as any);
  }, [unresolved]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ActivityIndicator size="large" color={colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center" },
});
