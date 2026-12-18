import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "@/hooks/useTheme";
import { MusicShareCard } from "@/components/music/MusicShareCard";
import type { AfuMusicTrack } from "@/modules/afumusic";

type Props = {
  track: AfuMusicTrack;
  isOwn?: boolean;
  onEdit?: () => void;
  onOpenTrack?: () => void;
  /** Drops the card's own surface so a parent card can dock it flush. */
  docked?: boolean;
};

/**
 * The profile favorite song. It only ever renders when the profile owner has
 * saved a track, so profiles without one keep their normal layout.
 */
export function FavoriteSongCard({ track, isOwn = false, onEdit, onOpenTrack, docked = false }: Props) {
  const { colors, accent } = useTheme();
  return (
    <View style={[styles.card, docked ? styles.docked : { backgroundColor: colors.surface }]}>
      {docked ? null : (
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={[styles.heartBadge, { backgroundColor: `${accent}1F` }]}>
              <Ionicons name="heart" size={12} color={accent} />
            </View>
            <Text style={[styles.headerText, { color: colors.textMuted }]}>Favorite song</Text>
          </View>
          {isOwn ? (
            <Pressable onPress={onEdit} hitSlop={8} accessibilityRole="button" accessibilityLabel="Change favorite song">
              <Text style={[styles.editText, { color: accent }]}>{onEdit ? "Change" : ""}</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      {/* Docked, the song sits bare on the parent card: tapping it changes it. */}
      <MusicShareCard
        track={track}
        tone={docked ? "plain" : "surface"}
        compact={docked}
        onOpen={docked && isOwn ? onEdit : onOpenTrack}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    padding: 12,
    gap: 8,
  },
  // Bare song row: inset matches the premium row below it (6 + 8 padding).
  docked: { borderRadius: 0, paddingHorizontal: 6, paddingVertical: 6, gap: 0 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 7 },
  heartBadge: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  headerText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.5, textTransform: "uppercase" },
  editText: { fontSize: 12.5, fontWeight: "700" },
});
